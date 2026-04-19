import { describe, expect, it } from 'vitest';
import { NO_REPLY_SENTINEL_REGEX, shouldSuppress } from './no-reply';

const ctx = { accountId: 'x', peer: { kind: 'direct' as const, id: 'conv_1' } };

describe('shouldSuppress', () => {
  it('returns true when ctx.suppressOutbound is set', () => {
    expect(shouldSuppress({ ...ctx, suppressOutbound: true }, { text: 'anything' })).toBe(true);
  });

  it('returns true on empty or whitespace-only text', () => {
    expect(shouldSuppress(ctx, { text: '' })).toBe(true);
    expect(shouldSuppress(ctx, { text: '   ' })).toBe(true);
    expect(shouldSuppress(ctx, {})).toBe(true);
  });

  it('returns true on exact [NO_REPLY] sentinel (whitespace tolerant)', () => {
    expect(shouldSuppress(ctx, { text: '[NO_REPLY]' })).toBe(true);
    expect(shouldSuppress(ctx, { text: '  [NO_REPLY]  ' })).toBe(true);
  });

  it('returns false on normal reply text', () => {
    expect(shouldSuppress(ctx, { text: 'Hi Alice' })).toBe(false);
  });

  it('returns false when the sentinel appears inside other text', () => {
    // Deliberate design: only the exact whole-message sentinel suppresses.
    // "[NO_REPLY] but here's something" would post the full text verbatim.
    expect(shouldSuppress(ctx, { text: 'I would reply [NO_REPLY] but here we are' })).toBe(false);
  });
});

describe('NO_REPLY_SENTINEL_REGEX', () => {
  it('matches the canonical forms', () => {
    expect(NO_REPLY_SENTINEL_REGEX.test('[NO_REPLY]')).toBe(true);
    expect(NO_REPLY_SENTINEL_REGEX.test('\n[NO_REPLY]\n')).toBe(true);
  });
  it('rejects partial forms', () => {
    expect(NO_REPLY_SENTINEL_REGEX.test('[NO_REPLY] more')).toBe(false);
    expect(NO_REPLY_SENTINEL_REGEX.test('NO_REPLY')).toBe(false);
  });
});
