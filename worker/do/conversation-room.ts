/**
 * ConversationRoom — one Durable Object per conversation.
 *
 * Responsibility: hold the open WebSockets for that conversation and
 * broadcast thin "something changed" notifications to them. The main
 * Worker POSTs to `/broadcast` after every event insert; the DO fans
 * the message out.
 *
 * What the client receives is intentionally minimal:
 *
 *   { type: 'event', conversation_id: string, event_seq: number }
 *
 * The client is already keyed by `qk.events.list(conversation_id)`, so
 * on receipt it simply invalidates the query and refetches the freshest
 * page via the existing REST route. One source of truth for event shape
 * (the REST response); WS is a tap-on-the-shoulder, not a data channel.
 *
 * Hibernation: `acceptWebSocket` enables Cloudflare's hibernation so idle
 * sockets don't keep the DO hot — billing drops dramatically for quiet
 * conversations.
 */

type Broadcast = { type: 'event'; conversation_id: string; event_seq: number };

export class ConversationRoom implements DurableObject {
  constructor(private state: DurableObjectState) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/broadcast' && request.method === 'POST') {
      const body = (await request.json()) as Broadcast;
      this.broadcast(JSON.stringify(body));
      return new Response(null, { status: 204 });
    }

    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.state.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  // We don't read client messages in this pass — the protocol is one-way
  // from server to client. Typing indicators / presence will go here later.
  webSocketMessage(_ws: WebSocket, _message: string | ArrayBuffer) {}

  webSocketClose(ws: WebSocket, code: number, reason: string, wasClean: boolean) {
    // `close()` from the server side makes the peer see `onclose` with our
    // code; otherwise the socket would stay half-open until the runtime
    // reaped it. Details ignored — the arguments are here for runtime
    // hibernation compatibility.
    void code;
    void reason;
    void wasClean;
    try {
      ws.close(1011, 'closing');
    } catch {
      /* already closed */
    }
  }

  webSocketError(_ws: WebSocket, _err: unknown) {}

  private broadcast(msg: string) {
    for (const ws of this.state.getWebSockets()) {
      try {
        ws.send(msg);
      } catch {
        // Client vanished — the runtime cleans up; nothing to do here.
      }
    }
  }
}
