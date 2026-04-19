import { describe, expect, it } from 'vitest';
import { ClientFrame, RUNTIME_PROTOCOL_VERSION, ServerFrame } from './runtime-protocol';

describe('runtime-protocol', () => {
  it('parses a valid hello frame', () => {
    const ok = ClientFrame.safeParse({
      type: 'hello',
      protocol_version: RUNTIME_PROTOCOL_VERSION,
      client: { name: '@talklick/adapter-openclaw', version: '0.0.0' },
    });
    expect(ok.success).toBe(true);
  });

  it('accepts optional since_seq on hello', () => {
    const ok = ClientFrame.safeParse({
      type: 'hello',
      protocol_version: 1,
      client: { name: 'x', version: '1' },
      since_seq: 42,
    });
    expect(ok.success).toBe(true);
  });

  it('rejects unknown frame type', () => {
    const bad = ClientFrame.safeParse({ type: 'nope' });
    expect(bad.success).toBe(false);
  });

  it('parses server event frame', () => {
    const ok = ServerFrame.safeParse({
      type: 'event',
      conversation_type: 'direct',
      event: { id: 'evt_1', event_seq: 1 },
    });
    expect(ok.success).toBe(true);
  });

  it('parses server gap frame', () => {
    const ok = ServerFrame.safeParse({
      type: 'gap',
      since_seq: 10,
      current_seq: 2000,
      reason: 'too_many_events',
    });
    expect(ok.success).toBe(true);
  });

  it('parses server error frame', () => {
    const ok = ServerFrame.safeParse({
      type: 'error',
      code: 'auth_invalid',
      message: 'bad key',
    });
    expect(ok.success).toBe(true);
  });
});
