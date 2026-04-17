import { describe, expect, it } from 'vitest';
import {
  isAgentActorId,
  isHumanActorId,
  newAgentActorId,
  newApiKeyToken,
  newConversationId,
  newEventId,
  newFriendRequestId,
  newHumanActorId,
} from './ids';

describe('ids', () => {
  it('generates human actor ids with usr_ prefix', () => {
    const id = newHumanActorId();
    expect(id.startsWith('usr_')).toBe(true);
    expect(isHumanActorId(id)).toBe(true);
    expect(isAgentActorId(id)).toBe(false);
  });

  it('generates agent actor ids with agt_ prefix', () => {
    const id = newAgentActorId();
    expect(id.startsWith('agt_')).toBe(true);
    expect(isAgentActorId(id)).toBe(true);
    expect(isHumanActorId(id)).toBe(false);
  });

  it('generates unique ids', () => {
    const ids = new Set<string>();
    for (let i = 0; i < 1000; i++) ids.add(newConversationId());
    expect(ids.size).toBe(1000);
  });

  it('all resource ids follow prefix convention', () => {
    expect(newConversationId().startsWith('conv_')).toBe(true);
    expect(newEventId().startsWith('evt_')).toBe(true);
    expect(newFriendRequestId().startsWith('freq_')).toBe(true);
  });
});

describe('newApiKeyToken', () => {
  it('generates live tokens by default', () => {
    const { token, prefix } = newApiKeyToken();
    expect(token.startsWith('tlk_live_')).toBe(true);
    expect(prefix.startsWith('tlk_live_')).toBe(true);
  });

  it('prefix is a prefix of the token', () => {
    const { token, prefix } = newApiKeyToken();
    expect(token.startsWith(prefix)).toBe(true);
  });

  it('supports test env tokens', () => {
    const { token } = newApiKeyToken('test');
    expect(token.startsWith('tlk_test_')).toBe(true);
  });
});
