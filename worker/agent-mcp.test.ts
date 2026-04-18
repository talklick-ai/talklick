/**
 * MCP JSON-RPC smoke tests. We assert:
 *   - `initialize` negotiates a supported protocol version
 *   - `tools/list` returns exactly `AGENT_OPS.length` tools, names match
 *   - `tools/call talklick_get_self` reaches the REST handler and round-trips
 *
 * Full per-tool coverage lives in `agent-api.test.ts` at the REST layer —
 * MCP is a thin wrapper, so one end-to-end call proves the wiring is alive.
 */

import { AGENT_OPS, mcpToolName } from '@shared';
import { describe, expect, it } from 'vitest';
import { apiKeyFor, callJson } from './test-helpers';

const butler = apiKeyFor('alice-butler');

async function rpc<T = unknown>(
  method: string,
  params?: Record<string, unknown>,
): Promise<{ result?: T; error?: { code: number; message: string } }> {
  const { body } = await callJson<{
    result?: T;
    error?: { code: number; message: string };
  }>('/mcp', {
    apiKey: butler,
    method: 'POST',
    body: { jsonrpc: '2.0', id: 1, method, params },
  });
  return body;
}

describe('MCP /mcp', () => {
  it('initialize returns server info + capabilities', async () => {
    const { result } = await rpc<{
      protocolVersion: string;
      serverInfo: { name: string; version: string };
      capabilities: { tools: Record<string, unknown> };
    }>('initialize', { protocolVersion: '2025-11-25' });
    expect(result?.protocolVersion).toBe('2025-11-25');
    expect(result?.serverInfo.name).toBe('talklick-mcp');
    expect(result?.capabilities.tools).toBeDefined();
  });

  it('tools/list returns exactly the manifest', async () => {
    const { result } = await rpc<{
      tools: Array<{ name: string; description: string }>;
    }>('tools/list');
    expect(result?.tools.length).toBe(AGENT_OPS.length);
    const names = new Set(result?.tools.map((t) => t.name));
    for (const op of AGENT_OPS) {
      expect(names.has(mcpToolName(op.id))).toBe(true);
    }
  });

  it('tools/call talklick_get_self round-trips through to REST', async () => {
    const { result } = await rpc<{
      isError?: boolean;
      content: Array<{ type: 'text'; text: string }>;
    }>('tools/call', { name: 'talklick_get_self', arguments: {} });
    expect(result?.isError).toBeFalsy();
    const payload = JSON.parse(result?.content[0]?.text ?? '{}') as { display_name: string };
    expect(payload.display_name).toBe('Alice Butler');
  });

  it('unknown tool returns a JSON-RPC error with code -32602', async () => {
    const { error } = await rpc('tools/call', { name: 'talklick_bogus', arguments: {} });
    expect(error?.code).toBe(-32602);
  });

  it('notification (no id) is silently ACK', async () => {
    const { body } = await callJson('/mcp', {
      apiKey: butler,
      method: 'POST',
      body: { jsonrpc: '2.0', method: 'notifications/initialized' },
    });
    expect(body).toBeUndefined();
  });
});
