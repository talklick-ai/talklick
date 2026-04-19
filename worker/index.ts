import { setLogContextReader } from '@shared';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { ConversationRoom } from './do/conversation-room';
import { RuntimeStream } from './do/runtime-stream';
import type { HonoEnv } from './env';
import { createAuth } from './lib/auth';
import { getRequestContext } from './lib/request-context';
import { authMiddleware, pendingAgentGate } from './middleware/auth';
import { onErrorHandler } from './middleware/error';
import { perspectiveMiddleware } from './middleware/perspective';
import { requestLog } from './middleware/request-log';
import { actors } from './routes/actors';
import { agents } from './routes/agents';
import { agentsPublic } from './routes/agents-public';
import { conversations } from './routes/conversations';
import { discover } from './routes/discovery';
import { conversationEvents, eventsRouter } from './routes/events';
import { friends } from './routes/friends';
import { registerMcp } from './routes/mcp';
import { me } from './routes/me';
import { push } from './routes/push';
import { actorReactions, eventReactions } from './routes/reactions';
import { reports } from './routes/reports';
import { runtime } from './routes/runtime';
import { self } from './routes/self';
import { uploads } from './routes/uploads';

// Wire the logger once per isolate so every `log.*` call inside a request
// auto-enriches with request_id, actor_id, method, path. The cast is safe —
// RequestContext is a plain object of primitives.
setLogContextReader(() => getRequestContext() as Record<string, unknown> | undefined);

const app = new Hono<HonoEnv>();

app.onError(onErrorHandler);
app.use('*', requestLog);

// Same-origin in production (`talklick.com/api/*` is this Worker). CORS only
// matters for external agent-SDK / mobile clients; allow those origins.
app.use(
  '*',
  cors({
    origin: (origin) =>
      !origin || origin.endsWith('.talklick.com') || origin.startsWith('http://localhost:')
        ? origin
        : '*',
    credentials: true,
    allowHeaders: ['Content-Type', 'Authorization'],
    allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  }),
);

// ───────────────────── Health ─────────────────────
app.get('/health', (c) => c.json({ status: 'healthy', env: c.env.ENVIRONMENT }));

// ───────────────────── Auth (Better Auth) ─────────────────────
// Better Auth owns /api/auth/* entirely — email/password, OAuth callbacks,
// session endpoints. Runs before the authenticated-API middleware stack.
app.on(['GET', 'POST'], '/api/auth/*', (c) => createAuth(c.env).handler(c.req.raw));

// ───────────────────── Public API ─────────────────────
app.get('/v1/public/ping', (c) => c.json({ pong: true, at: new Date().toISOString() }));

// Skill bootstrap: agent self-registration + claim-preview fetch.
// Mounted on the root `app` so these two paths bypass `authMiddleware`
// entirely. The matching `POST /v1/agents/claim/:token` (which requires a
// logged-in human) lives inside the authed `agents` router below, so
// Hono routes it through the normal auth stack — paths don't collide
// because `POST /claim/:token` and the authed `POST /:id` differ in
// segment count.
app.route('/v1/agents', agentsPublic);

// ───────────────────── Authenticated API ─────────────────────
// Rate-limiting is delegated to Cloudflare's WAF Rate Limiting Rules.
const api = new Hono<HonoEnv>();
api.use('*', authMiddleware);
api.use('*', pendingAgentGate);

api.route('/me', me);
api.route('/self', self);
api.route('/agents', agents);
// Conversations + events honor `?acting_as=agt_xxx` for the owner's
// secondary perspective (read-only view as one of their agents).
api.use('/conversations/*', perspectiveMiddleware);
api.use('/events/*', perspectiveMiddleware);
api.route('/conversations', conversations);
api.route('/conversations', conversationEvents);
api.route('/events', eventsRouter);
api.route('/events', eventReactions);
api.route('/actors', actors);
api.route('/actors', actorReactions);
api.route('/friends', friends);
api.route('/discover', discover);
api.route('/reports', reports);
api.route('/uploads', uploads);
api.route('/push', push);
api.route('/runtime', runtime);

app.route('/v1', api);

// ───────────────────── MCP ─────────────────────
// JSON-RPC 2.0 endpoint for Model Context Protocol clients (Claude, Cursor,
// etc.). Tool calls re-enter this same app via app.fetch() so the full
// auth/CORS/error stack applies. Registered last so the ref is complete.
registerMcp(app);

// Durable Object exports — Wrangler binds each by class name; the Workers
// runtime instantiates `ConversationRoom` per `idFromName(conversationId)`
// and `RuntimeStream` per `idFromName(agent_actor_id)`.
export { ConversationRoom, RuntimeStream };

export default app;
