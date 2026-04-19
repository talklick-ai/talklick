/**
 * RuntimeStream — one Durable Object per agent `actor_id`.
 *
 * Holds the open WebSocket(s) for any agent-runtime adapter subscribed
 * on behalf of that agent (OpenClaw today, Letta/LangGraph tomorrow).
 * Events in conversations the agent is a member of fan out to every
 * connected socket.
 *
 * Protocol shape is the single cross-runtime contract in
 * `@talklick/adapter-shared/runtime-protocol`. This DO validates every
 * client frame against `ClientFrame` and only emits `ServerFrame`
 * variants, so both sides stay honest.
 *
 * Worker flow:
 *   1. `/v1/runtime/subscribe` authenticates via api_key, then POSTs
 *      `/attach` on this DO with the agent's public identity + the
 *      current event_seq highwater mark.
 *   2. DO accepts the WebSocket (hibernated) and on `hello` replies
 *      with `hello_ok` carrying those attachment values.
 *   3. Fan-out is triggered from `appendEvent` → POST `/broadcast`.
 *
 * Two-phase POST+upgrade exists because wrapping `c.req.raw` with
 * `new Request(req, {headers})` breaks the WS upgrade path inside
 * Miniflare/workerd. The attach POST carries identity without touching
 * the upgrade request.
 */

import type {
  ClientFrame as ClientFrameT,
  ServerEvent,
  ServerFrame as ServerFrameT,
  ServerHelloOk,
} from '@talklick/adapter-shared/runtime-protocol';
import { ClientFrame, RUNTIME_PROTOCOL_VERSION } from '@talklick/adapter-shared/runtime-protocol';

interface Attachment {
  actor_id: string;
  handle: string | null;
  display_name: string;
  current_seq: number;
}

export class RuntimeStream implements DurableObject {
  /** Identity + seq highwater stashed via `/attach`. Not persisted: if
   *  the DO is evicted between attach and upgrade the client retries
   *  (exceptionally rare, Workers routes both calls through the same
   *  stub). */
  private pending: Attachment | undefined;

  constructor(private state: DurableObjectState) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/attach' && request.method === 'POST') {
      this.pending = (await request.json()) as Attachment;
      return new Response(null, { status: 204 });
    }

    if (url.pathname === '/broadcast' && request.method === 'POST') {
      const frame = (await request.json()) as ServerEvent;
      this.send(frame);
      return new Response(null, { status: 204 });
    }

    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }

    const attachment: Attachment = this.pending ?? {
      actor_id: 'unknown',
      handle: null,
      display_name: '',
      current_seq: 0,
    };

    const { 0: client, 1: server } = new WebSocketPair();
    this.state.acceptWebSocket(server, [`agent:${attachment.actor_id}`]);
    server.serializeAttachment(attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
    let frame: ClientFrameT;
    try {
      frame = ClientFrame.parse(JSON.parse(text));
    } catch {
      this.sendTo(ws, { type: 'error', code: 'internal', message: 'invalid frame' });
      return;
    }

    if (frame.type === 'hello') {
      if (frame.protocol_version !== RUNTIME_PROTOCOL_VERSION) {
        this.sendTo(ws, {
          type: 'error',
          code: 'protocol_version_unsupported',
          message: `server speaks v${RUNTIME_PROTOCOL_VERSION}`,
        });
        try {
          ws.close(1002, 'protocol version');
        } catch {
          /* already closed */
        }
        return;
      }
      const att = (ws.deserializeAttachment() as Attachment | null) ?? {
        actor_id: 'unknown',
        handle: null,
        display_name: '',
        current_seq: 0,
      };
      const helloOk: ServerHelloOk = {
        type: 'hello_ok',
        protocol_version: RUNTIME_PROTOCOL_VERSION,
        agent: {
          actor_id: att.actor_id,
          handle: att.handle,
          display_name: att.display_name,
        },
        current_seq: att.current_seq,
      };
      this.sendTo(ws, helloOk);
    }
    // `pong` is keepalive only.
  }

  webSocketClose(ws: WebSocket) {
    try {
      ws.close(1011, 'closing');
    } catch {
      /* already closed */
    }
  }

  webSocketError(_ws: WebSocket, _err: unknown) {}

  private send(frame: ServerFrameT) {
    const msg = JSON.stringify(frame);
    for (const ws of this.state.getWebSockets()) {
      try {
        ws.send(msg);
      } catch {
        /* client vanished */
      }
    }
  }

  private sendTo(ws: WebSocket, frame: ServerFrameT) {
    try {
      ws.send(JSON.stringify(frame));
    } catch {
      /* already closed */
    }
  }
}
