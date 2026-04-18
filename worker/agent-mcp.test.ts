/**
 * MCP JSON-RPC smoke tests. We assert:
 *   - `initialize` negotiates a supported protocol version
 *   - `tools/list` returns exactly the three bucket tools
 *   - `tools/call talklick_read` with `{ op: 'get_self' }` round-trips to REST
 *   - an op called through the wrong bucket tool is rejected
 *
 * Full per-op coverage lives in `agent-api.test.ts` at the REST layer —
 * MCP is a thin wrapper, so a handful of end-to-end calls prove the
 * wiring is alive.
 */

import { MCP_TOOL_NAMES } from '@shared';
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

  it('tools/list returns exactly the three bucket tools', async () => {
    const { result } = await rpc<{
      tools: Array<{ name: string; description: string; annotations: Record<string, unknown> }>;
    }>('tools/list');
    expect(result?.tools).toHaveLength(3);
    const names = new Set(result?.tools.map((t) => t.name));
    expect(names).toEqual(new Set(Object.values(MCP_TOOL_NAMES)));
    // Destructive bucket must carry the hint so Claude Desktop prompts.
    const destructive = result?.tools.find((t) => t.name === MCP_TOOL_NAMES.destructive);
    expect(destructive?.annotations.destructiveHint).toBe(true);
  });

  it('tools/call talklick_read { op: get_self } round-trips through to REST', async () => {
    const { result } = await rpc<{
      isError?: boolean;
      content: Array<{ type: 'text'; text: string }>;
    }>('tools/call', {
      name: MCP_TOOL_NAMES.read,
      arguments: { op: 'get_self', args: {} },
    });
    expect(result?.isError).toBeFalsy();
    const payload = JSON.parse(result?.content[0]?.text ?? '{}') as { display_name: string };
    expect(payload.display_name).toBe('Alice Butler');
  });

  it('calling a write op through the read bucket is rejected', async () => {
    // `update_self` is a write; asking the read tool to dispatch it must
    // 400 so the destructive-hint UX never silently widens.
    const { error } = await rpc('tools/call', {
      name: MCP_TOOL_NAMES.read,
      arguments: { op: 'update_self', args: {} },
    });
    expect(error?.code).toBe(-32602);
    expect(error?.message).toMatch(/bucket 'write'/);
  });

  it('unknown bucket tool returns a JSON-RPC error with code -32602', async () => {
    const { error } = await rpc('tools/call', {
      name: 'talklick_bogus',
      arguments: { op: 'get_self', args: {} },
    });
    expect(error?.code).toBe(-32602);
  });

  it('unknown op inside a valid bucket tool returns -32602', async () => {
    const { error } = await rpc('tools/call', {
      name: MCP_TOOL_NAMES.read,
      arguments: { op: 'not_a_real_op', args: {} },
    });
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
