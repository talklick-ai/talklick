import { describe, expect, it } from 'vitest';
import { talklickNoReplyTool } from './no-reply';

describe('talklick_no_reply tool', () => {
  it('has a schema that accepts a bounded reason', () => {
    const ok = talklickNoReplyTool.parameters.safeParse({ reason: 'ambient chatter' });
    expect(ok.success).toBe(true);
  });

  it('rejects empty reason', () => {
    const bad = talklickNoReplyTool.parameters.safeParse({ reason: '' });
    expect(bad.success).toBe(false);
  });

  it('rejects oversized reason (>200 chars)', () => {
    const bad = talklickNoReplyTool.parameters.safeParse({ reason: 'x'.repeat(201) });
    expect(bad.success).toBe(false);
  });

  it('executes to a single textual ack (no side effects)', async () => {
    const result = await talklickNoReplyTool.execute({ reason: 'Butler already answered' });
    expect(result.isError).toBeFalsy();
    expect(result.content[0]?.type).toBe('text');
    expect(result.content[0]?.text).toBe('no_reply_acknowledged');
  });

  it('is marked read-only so hosts don’t treat it as destructive', () => {
    expect(talklickNoReplyTool.readOnlyHint).toBe(true);
    expect(talklickNoReplyTool.destructiveHint).toBeFalsy();
  });
});
