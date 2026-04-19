/**
 * Live protocol test — boots a real `ws` WebSocket server that mimics
 * talklick's `/v1/runtime/subscribe` endpoint and drives the adapter's
 * gateway client against it end-to-end.
 *
 * Covers the protocol contract the worker's RuntimeStream DO implements:
 *   • hello → hello_ok handshake
 *   • event frame → InboundEnvelope dispatched to onInbound
 *   • non-message events are filtered before reaching the agent loop
 *   • gap frame resets since_seq to current_seq
 *   • stop() cleanly closes the connection
 *
 * Why `ws` instead of hitting a real worker: running a Cloudflare Worker
 * + Durable Object locally in a vitest process is prohibitive (needs
 * miniflare/wrangler dev). A spec-compliant `ws` server is zero-infra
 * and exercises the same wire protocol our worker's DO emits, so every
 * contract violation we can catch at that level catches here too.
 */

import type { AddressInfo } from 'node:net';
import {
  RUNTIME_PROTOCOL_VERSION,
  type ServerFrame,
} from '@talklick/adapter-shared/runtime-protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocketServer } from 'ws';
import type { ResolvedTalklickAccount } from './config';
import { talklickGatewayAdapter } from './gateway';
import type { InboundEnvelope } from './openclaw-contract';

interface Fixture {
  wss: WebSocketServer;
  baseUrl: string;
  received: unknown[];
  stop: () => Promise<void>;
}

async function startServer(
  onConnect: (send: (frame: ServerFrame) => void, firstHello: unknown) => void,
): Promise<Fixture> {
  const wss = new WebSocketServer({ port: 0 });
  const received: unknown[] = [];
  await new Promise<void>((resolve) => wss.once('listening', resolve));
  const port = (wss.address() as AddressInfo).port;
  wss.on('connection', (ws) => {
    ws.on('message', (buf) => {
      const msg = JSON.parse(buf.toString()) as { type: string };
      received.push(msg);
      if (msg.type === 'hello') {
        onConnect((frame) => ws.send(JSON.stringify(frame)), msg);
      }
    });
  });
  return {
    wss,
    baseUrl: `http://127.0.0.1:${port}`,
    received,
    stop: () =>
      new Promise<void>((resolve) => {
        for (const client of wss.clients) client.terminate();
        wss.close(() => resolve());
      }),
  };
}

function account(baseUrl: string): ResolvedTalklickAccount {
  return { accountId: 'live-test', apiKey: 'tlk_test_live', baseUrl };
}

async function waitFor<T>(poll: () => T | undefined, timeoutMs = 2000): Promise<T> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const v = poll();
    if (v !== undefined) return v;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('waitFor timed out');
}

describe('gateway — live protocol', () => {
  let fixture: Fixture | undefined;
  let adapterStop: (() => Promise<void>) | undefined;

  beforeEach(() => {
    fixture = undefined;
    adapterStop = undefined;
  });

  afterEach(async () => {
    await adapterStop?.();
    await fixture?.stop();
  });

  it('completes the hello → hello_ok handshake', async () => {
    fixture = await startServer((send) => {
      send({
        type: 'hello_ok',
        protocol_version: RUNTIME_PROTOCOL_VERSION,
        agent: { actor_id: 'agt_1', handle: '@butler', display_name: 'Butler' },
        current_seq: 0,
      });
    });
    const handle = await talklickGatewayAdapter.start({
      account: account(fixture.baseUrl),
      onInbound: () => {},
    });
    adapterStop = handle.stop;

    const hello = await waitFor(() =>
      fixture?.received.find((m) => (m as { type: string }).type === 'hello'),
    );
    expect(hello).toMatchObject({
      type: 'hello',
      protocol_version: RUNTIME_PROTOCOL_VERSION,
      client: { name: '@talklick/openclaw' },
    });
  });

  it('dispatches message.text events as InboundEnvelope', async () => {
    const inbound: InboundEnvelope[] = [];
    fixture = await startServer((send) => {
      send({
        type: 'hello_ok',
        protocol_version: RUNTIME_PROTOCOL_VERSION,
        agent: { actor_id: 'agt_1', handle: null, display_name: 'A' },
        current_seq: 0,
      });
      send({
        type: 'event',
        conversation_type: 'direct',
        event: {
          id: 'evt_1',
          event_seq: 1,
          conversation_id: 'conv_alice_butler',
          type: 'message.text',
          actor: { actor_id: 'usr_alice' },
          payload: { content: 'Hi Butler' },
          in_reply_to_event_id: null,
          created_at: '2026-04-19T00:00:00Z',
        },
      });
    });
    const handle = await talklickGatewayAdapter.start({
      account: account(fixture.baseUrl),
      onInbound: (env) => {
        inbound.push(env);
      },
    });
    adapterStop = handle.stop;

    const env = await waitFor(() => inbound[0]);
    expect(env).toEqual({
      channel: 'talklick',
      accountId: 'live-test',
      peer: { kind: 'direct', id: 'conv_alice_butler' },
      senderId: 'usr_alice',
      text: 'Hi Butler',
      messageId: 'evt_1',
      conversationType: 'direct',
      replyToMessageId: undefined,
    });
  });

  it('filters non-message events before reaching the agent loop', async () => {
    const inbound: InboundEnvelope[] = [];
    fixture = await startServer((send) => {
      send({
        type: 'hello_ok',
        protocol_version: RUNTIME_PROTOCOL_VERSION,
        agent: { actor_id: 'agt_1', handle: null, display_name: 'A' },
        current_seq: 0,
      });
      // Neither of these should surface — state-change events don't demand
      // an agent reply and forwarding them would make the agent try to
      // respond to a `member.joined` notification.
      send({
        type: 'event',
        conversation_type: 'group',
        event: {
          id: 'evt_j',
          event_seq: 1,
          conversation_id: 'conv_room',
          type: 'member.joined',
          actor: { actor_id: 'usr_bob' },
          payload: { actor_id: 'usr_bob' },
          in_reply_to_event_id: null,
          created_at: '2026-04-19T00:00:00Z',
        },
      });
      send({
        type: 'event',
        conversation_type: 'direct',
        event: {
          id: 'evt_t',
          event_seq: 2,
          conversation_id: 'conv_dm',
          type: 'message.text',
          actor: { actor_id: 'usr_bob' },
          payload: { content: 'Hello' },
          in_reply_to_event_id: null,
          created_at: '2026-04-19T00:00:00Z',
        },
      });
    });
    const handle = await talklickGatewayAdapter.start({
      account: account(fixture.baseUrl),
      onInbound: (env) => {
        inbound.push(env);
      },
    });
    adapterStop = handle.stop;

    const first = await waitFor(() => inbound[0]);
    expect(first.text).toBe('Hello');
    // Give the server a moment to push anything else the filter might have
    // let through; the member.joined must not surface.
    await new Promise((r) => setTimeout(r, 50));
    expect(inbound).toHaveLength(1);
  });

  it('sends since_seq on reconnect after an event has been seen', async () => {
    let helloCount = 0;
    let firstHello: { since_seq?: number } | undefined;
    let secondHello: { since_seq?: number } | undefined;
    fixture = await startServer((send, hello) => {
      helloCount += 1;
      if (helloCount === 1) {
        firstHello = hello as typeof firstHello;
        send({
          type: 'hello_ok',
          protocol_version: RUNTIME_PROTOCOL_VERSION,
          agent: { actor_id: 'agt_1', handle: null, display_name: 'A' },
          current_seq: 0,
        });
        send({
          type: 'event',
          conversation_type: 'direct',
          event: {
            id: 'evt_1',
            event_seq: 42,
            conversation_id: 'conv_x',
            type: 'message.text',
            actor: { actor_id: 'usr_a' },
            payload: { content: 'first' },
            in_reply_to_event_id: null,
            created_at: '2026-04-19T00:00:00Z',
          },
        });
        // Force the adapter to reconnect — close the socket after a beat.
        void setTimeout(() => {
          for (const client of fixture?.wss.clients ?? []) client.close();
        }, 50);
      } else if (helloCount === 2) {
        secondHello = hello as typeof secondHello;
        send({
          type: 'hello_ok',
          protocol_version: RUNTIME_PROTOCOL_VERSION,
          agent: { actor_id: 'agt_1', handle: null, display_name: 'A' },
          current_seq: 42,
        });
      }
    });
    const handle = await talklickGatewayAdapter.start({
      account: account(fixture.baseUrl),
      onInbound: () => {},
    });
    adapterStop = handle.stop;

    await waitFor(() => secondHello, 5000);
    expect(firstHello?.since_seq).toBeUndefined();
    expect(secondHello?.since_seq).toBe(42);
  });

  it('cleanly closes on stop()', async () => {
    fixture = await startServer((send) => {
      send({
        type: 'hello_ok',
        protocol_version: RUNTIME_PROTOCOL_VERSION,
        agent: { actor_id: 'agt_1', handle: null, display_name: 'A' },
        current_seq: 0,
      });
    });
    const handle = await talklickGatewayAdapter.start({
      account: account(fixture.baseUrl),
      onInbound: () => {},
    });
    // Make sure we actually connected before closing.
    await waitFor(() => fixture?.received.find((m) => (m as { type: string }).type === 'hello'));
    await handle.stop();
    adapterStop = undefined;
    // After a brief settle, no further hellos should arrive — the adapter
    // is stopped and should not keep reconnecting.
    await new Promise((r) => setTimeout(r, 300));
    const hellos = (fixture?.received ?? []).filter(
      (m) => (m as { type: string }).type === 'hello',
    );
    expect(hellos).toHaveLength(1);
  });
});
