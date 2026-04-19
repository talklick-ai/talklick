import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { talklickConfigAdapter } from './config';

describe('talklickConfigAdapter', () => {
  const origEnv = { ...process.env };
  beforeEach(() => {
    delete process.env.TALKLICK_API_KEY;
    delete process.env.TALKLICK_BASE_URL;
  });
  afterEach(() => {
    process.env = { ...origEnv };
  });

  it('lists accounts in sorted order', () => {
    const cfg = {
      channels: {
        talklick: {
          accounts: {
            butler: { apiKey: 'tlk_live_aaa' },
            'agent-helper': { apiKey: 'tlk_live_bbb' },
          },
        },
      },
    };
    expect(talklickConfigAdapter.listAccountIds(cfg)).toEqual(['agent-helper', 'butler']);
  });

  it('falls back to env-var single-account when config is empty', () => {
    process.env.TALKLICK_API_KEY = 'tlk_live_zzz';
    expect(talklickConfigAdapter.listAccountIds({})).toEqual(['default']);
    const acc = talklickConfigAdapter.resolveAccount({}, 'default');
    expect(acc?.apiKey).toBe('tlk_live_zzz');
  });

  it('applies per-account baseUrl override', () => {
    const cfg = {
      channels: {
        talklick: {
          baseUrl: 'https://talklick.example',
          accounts: {
            butler: {
              apiKey: 'tlk_live_aaa',
              baseUrl: 'https://staging.talklick.example',
            },
          },
        },
      },
    };
    const acc = talklickConfigAdapter.resolveAccount(cfg, 'butler');
    expect(acc?.baseUrl).toBe('https://staging.talklick.example');
  });

  it('defaultAccountId respects explicit pick before sort', () => {
    const cfg = {
      channels: {
        talklick: {
          defaultAccount: 'butler',
          accounts: {
            butler: { apiKey: 'tlk_live_aaa' },
            'agent-helper': { apiKey: 'tlk_live_bbb' },
          },
        },
      },
    };
    expect(talklickConfigAdapter.defaultAccountId(cfg)).toBe('butler');
  });

  it('returns undefined when no accounts + no env', () => {
    expect(talklickConfigAdapter.listAccountIds({})).toEqual([]);
    expect(talklickConfigAdapter.defaultAccountId({})).toBeUndefined();
  });
});
