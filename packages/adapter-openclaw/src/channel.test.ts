import { afterEach, describe, expect, it } from 'vitest';
import { talklickChannel } from './channel';

describe('talklickChannel', () => {
  const origEnv = { ...process.env };
  afterEach(() => {
    process.env = { ...origEnv };
  });

  it('declares the expected plugin shape', () => {
    expect(talklickChannel.id).toBe('talklick');
    expect(talklickChannel.meta.label).toBe('Talklick');
    expect(talklickChannel.capabilities.supportsGroups).toBe(true);
    expect(typeof talklickChannel.config.listAccountIds).toBe('function');
    expect(typeof talklickChannel.gateway.startAccount).toBe('function');
    expect(typeof talklickChannel.outbound.send).toBe('function');
    expect(typeof talklickChannel.messaging.parseTarget).toBe('function');
    expect(talklickChannel.directory).toBeDefined();
    expect(talklickChannel.agentPrompt).toBeDefined();
    expect(talklickChannel.agentTools).toBeDefined();
  });

  it('agentTools factory returns at least the no-reply escape hatch', () => {
    process.env.TALKLICK_API_KEY = 'tlk_live_xxx';
    const factory = talklickChannel.agentTools;
    if (typeof factory !== 'function') throw new Error('expected factory');
    const tools = factory({ cfg: {} });
    const names = tools.map((t) => t.name);
    expect(names).toContain('talklick_no_reply');
    expect(names).toContain('talklick_read_conversation');
    expect(names).toContain('talklick_list_conversations');
    expect(names).toContain('talklick_list_members');
    expect(names).toContain('talklick_get_actor');
  });

  it('agentPrompt hints include the no_reply contract for the model', () => {
    const hints = talklickChannel.agentPrompt?.inboundFormattingHints?.({});
    expect(hints).not.toBeNull();
    const rulesJoined = (hints?.rules ?? []).join(' | ');
    expect(rulesJoined).toContain('talklick_no_reply');
    expect(rulesJoined).toContain('[NO_REPLY]');
  });

  it('messaging.parseTarget parses account:conv and bare conv forms', () => {
    expect(talklickChannel.messaging.parseTarget('conv_abc')).toEqual({
      accountId: 'default',
      peer: { kind: 'group', id: 'conv_abc' },
    });
    expect(talklickChannel.messaging.parseTarget('butler:conv_abc')).toEqual({
      accountId: 'butler',
      peer: { kind: 'group', id: 'conv_abc' },
    });
  });
});
