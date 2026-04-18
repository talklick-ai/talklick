import { ApiError } from '@talklick/shared';
import { Hono } from 'hono';
import type { HonoEnv } from '../env';

export const uploads = new Hono<HonoEnv>();

/** 10 MB — big enough for a phone photo, small enough to keep Worker CPU modest. */
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

/**
 * Single-shot image upload. The client POSTs the file as the raw request
 * body with the correct `Content-Type`; we write it straight to R2 under
 * `images/<actor>/<uuid>.<ext>` and return the public URL.
 *
 * Avoids presigned URLs deliberately — for pre-launch traffic volume the
 * extra complexity (CORS config, client-side SigV4, retry semantics) buys
 * us nothing. When we start serving hot image uploads we can swap in a
 * signed-URL flow behind the same response shape.
 */
uploads.post('/image', async (c) => {
  const publicBase = c.env.UPLOADS_PUBLIC_BASE_URL?.trim();
  if (!publicBase) {
    throw ApiError.internal('Uploads are not configured (UPLOADS_PUBLIC_BASE_URL is unset)');
  }

  const actorId = c.get('currentActorId');
  const contentType = c.req.header('Content-Type')?.toLowerCase() ?? '';
  if (!ALLOWED_IMAGE_TYPES.has(contentType)) {
    throw ApiError.badRequest(
      `Unsupported image type "${contentType || 'missing'}" — allowed: ${[...ALLOWED_IMAGE_TYPES].join(', ')}`,
    );
  }
  const lenHeader = c.req.header('Content-Length');
  const declaredSize = lenHeader ? Number(lenHeader) : NaN;
  if (Number.isFinite(declaredSize) && declaredSize > MAX_IMAGE_BYTES) {
    throw ApiError.badRequest(`Image exceeds ${MAX_IMAGE_BYTES} bytes`);
  }

  const body = await c.req.arrayBuffer();
  if (body.byteLength === 0) throw ApiError.badRequest('Empty upload body');
  if (body.byteLength > MAX_IMAGE_BYTES) {
    throw ApiError.badRequest(`Image exceeds ${MAX_IMAGE_BYTES} bytes`);
  }

  const ext = contentType.split('/')[1]?.replace('jpeg', 'jpg') ?? 'bin';
  const key = `images/${actorId}/${crypto.randomUUID()}.${ext}`;

  await c.env.UPLOADS.put(key, body, {
    httpMetadata: { contentType, cacheControl: 'public, max-age=31536000, immutable' },
    customMetadata: { uploader: actorId },
  });

  return c.json(
    {
      url: `${publicBase.replace(/\/$/, '')}/${key}`,
      content_type: contentType,
      size: body.byteLength,
    },
    201,
  );
});
