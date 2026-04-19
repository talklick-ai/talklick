/**
 * RuntimeStream — one Durable Object per agent `actor_id`.
 *
 * Holds the open WebSocket(s) for any agent-runtime adapter subscribed on
 * behalf of that agent (OpenClaw today, LangGraph/Letta tomorrow). Events
 * that happen in conversations the agent is a member of are fanned out to
 * every connected socket.
 *
 * Protocol shape is the single cross-runtime contract in
 * `@talklick/adapter-shared/runtime-protocol`. This DO validates client
 * frames against `ClientFrame` and only emits `ServerFrame` variants, so
 * both sides stay honest.
 *
 * Worker flow:
 *   1. `/v1/runtime/subscribe` resolves the caller's agent via api_key
 *      (auth middleware), then forwards the upgrade request to this DO
 *      with identity metadata on `X-Runtime-*` headers.
 *   2. DO accepts the socket (hibernated) and waits for a `hello` frame.
 *   3. DO replies with `hello_ok` carrying the agent's public identity
 *      and the current event_seq highwater mark the caller should use as
 *      its replay anchor.
 *   4. Future event fan-out is triggered from `appendEvent` → a POST to
 *      `/broadcast` on this DO, which sends the `event` frame to every
 *      connected socket. (Wiring for that lands together with the
 *      adapter so both sides can be exercised end-to-end.)
 *
 * Replay/gap is not implemented in this scaffold. When the adapter lands
 * we'll add storage-backed replay or lean on `talklick_read_conversation`
 * for catch-up (see runtime-protocol.ts).
 */

import type {
  ClientFrame as ClientFrameT,
  ServerEvent,
  ServerFrame as ServerFrameT,
  ServerHelloOk,
} from '@talklick/adapter-shared/runtime-protocol';
import { ClientFrame, RUNTIME_PROTOCOL_VERSION } from '@talklick/adapter-shared/runtime-protocol';

interface AgentAttachment {
  actor_id: string;
  handle: string | null;
  display_name: string;
}

export class RuntimeStream implements DurableObject {
  /** Most-recent identity stashed via `/prepare-upgrade`. We don't persist
   *  it — if the DO is evicted between the prepare POST and the upgrade
   *  request the client just has to retry (Workers routes both calls
   *  through the same stub, so in practice eviction in that window is
   *  exceptionally rare). */
  private pendingIdentity: AgentAttachment | undefined;

  constructor(private state: DurableObjectState) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/prepare-upgrade' && request.method === 'POST') {
      const body = (await request.json()) as AgentAttachment;
      this.pendingIdentity = body;
      return new Response(null, { status: 204 });
    }

    if (url.pathname === '/broadcast' && request.method === 'POST') {
      const body = (await request.json()) as ServerEvent;
      this.send(body);
      return new Response(null, { status: 204 });
    }

    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }

    const agent: AgentAttachment = this.pendingIdentity ?? {
      actor_id: 'unknown',
      handle: null,
      display_name: '',
    };

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    // Attach identity so `webSocketMessage` can resolve it after hibernation.
    this.state.acceptWebSocket(server, [`agent:${agent.actor_id}`]);
    server.serializeAttachment(agent);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
    let frame: ClientFrameT;
    try {
      frame = ClientFrame.parse(JSON.parse(text));
    } catch {
      this.sendTo(ws, {
        type: 'error',
        code: 'internal',
        message: 'invalid frame',
      });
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
      const agent = (ws.deserializeAttachment() as AgentAttachment | null) ?? {
        actor_id: 'unknown',
        handle: null,
        display_name: '',
      };
      const helloOk: ServerHelloOk = {
        type: 'hello_ok',
        protocol_version: RUNTIME_PROTOCOL_VERSION,
        agent,
        current_seq: 0, // populated in P2 when we wire event fan-out
      };
      this.sendTo(ws, helloOk);
      return;
    }

    // `pong` is just a keepalive ack; no action needed.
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
        /* client vanished — runtime cleans up */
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
