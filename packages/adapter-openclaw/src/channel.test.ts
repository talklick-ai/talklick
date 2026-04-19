import { AGENT_OP_IDS } from '@talklick/adapter-shared/agent-ops';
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
    expect(talklickChannel.capabilities.chatTypes).toEqual(['direct', 'group']);
    expect(talklickChannel.capabilities.reactions).toBe(true);
    expect(talklickChannel.capabilities.media).toBe(true);
    expect(talklickChannel.capabilities.threads).toBe(false);
    expect(talklickChannel.capabilities.nativeCommands).toBe(false);
    expect(talklickChannel.reload).toEqual({ configPrefixes: ['channels.talklick'] });
    expect(typeof talklickChannel.config.listAccountIds).toBe('function');
    expect(typeof talklickChannel.gateway.startAccount).toBe('function');
    expect(typeof talklickChannel.outbound.send).toBe('function');
    expect(typeof talklickChannel.messaging.parseTarget).toBe('function');
    expect(talklickChannel.directory).toBeDefined();
    expect(talklickChannel.agentPrompt).toBeDefined();
    expect(talklickChannel.agentTools).toBeDefined();
  });

  it('agentTools factory returns no-reply + unified talklick tool when configured', () => {
    process.env.TALKLICK_API_KEY = 'tlk_live_xxx';
    const factory = talklickChannel.agentTools;
    if (typeof factory !== 'function') throw new Error('expected a factory');
    const tools = factory({ cfg: {} });
    expect(tools.map((t) => t.name)).toEqual(['talklick_no_reply', 'talklick']);
  });

  it('unified talklick tool accepts every op in the manifest and rejects unknown ones', () => {
    process.env.TALKLICK_API_KEY = 'tlk_live_xxx';
    const factory = talklickChannel.agentTools;
    if (typeof factory !== 'function') throw new Error('expected a factory');
    const tools = factory({ cfg: {} });
    const unified = tools.find((t) => t.name === 'talklick');
    if (!unified) throw new Error('unified tool missing');

    for (const id of AGENT_OP_IDS) {
      const result = unified.parameters.safeParse({ op: id, args: {} });
      if (!result.success) {
        throw new Error(`op ${id} failed schema parse: ${result.error.message}`);
      }
    }
    const unknownResult = unified.parameters.safeParse({ op: 'definitely_not_an_op', args: {} });
    expect(unknownResult.success).toBe(false);
  });

  it('agentTools factory degrades to just no-reply when unconfigured', () => {
    const factory = talklickChannel.agentTools;
    if (typeof factory !== 'function') throw new Error('expected a factory');
    const tools = factory({ cfg: {} });
    expect(tools.map((t) => t.name)).toEqual(['talklick_no_reply']);
  });

  it('agentPrompt hints pin the no-reply contract + unified tool usage', () => {
    const hints = talklickChannel.agentPrompt?.inboundFormattingHints?.({});
    expect(hints).not.toBeNull();
    const rulesJoined = (hints?.rules ?? []).join(' | ');
    expect(rulesJoined).toContain('talklick_no_reply');
    expect(rulesJoined).toContain('[NO_REPLY]');

    const toolHints = talklickChannel.agentPrompt?.messageToolHints?.({ cfg: {} }) ?? [];
    const toolHintsJoined = toolHints.join(' | ');
    expect(toolHintsJoined).toContain('`talklick` tool');
    expect(toolHintsJoined).toContain('`op`');
  });

  it('messaging.parseTarget handles account:conv and bare conv forms', () => {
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
