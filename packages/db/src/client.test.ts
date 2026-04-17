import { describe, expect, it } from 'vitest';
import { schema } from './client';

describe('db schema exports', () => {
  it('exports all 16 tables', () => {
    // 16 tables defined in Drizzle + 1 materialized view (agent_search_index) built via SQL.
    // `agentPromptVersions` was removed — prompts live in the agent operator's runtime.
    const tableNames = [
      'actors',
      'humanUsers',
      'agents',
      'apiKeys',
      'ownership',
      'friendships',
      'friendRequests',
      'conversations',
      'conversationMembers',
      'events',
      'auditLog',
      'reactions',
      'actorReactions',
      'reports',
      'moderationActions',
      'rateLimits',
    ];
    for (const name of tableNames) {
      expect((schema as Record<string, unknown>)[name], `schema.${name}`).toBeDefined();
    }
  });
});
