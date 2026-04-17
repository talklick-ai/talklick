import { describe, expect, it } from 'vitest';
import {
  HANDLE_PATTERN,
  MESSAGE_WITHDRAW_WINDOW_SEC,
  GROUP_MAX_MEMBERS,
  AGENT_RATE_LIMIT_PER_MIN,
  SUPPORTED_LOCALES,
} from './constants';

describe('constants (WeChat-aligned)', () => {
  it('message withdraw window is 2 minutes', () => {
    expect(MESSAGE_WITHDRAW_WINDOW_SEC).toBe(120);
  });

  it('group max members is 500 (WeChat)', () => {
    expect(GROUP_MAX_MEMBERS).toBe(500);
  });

  it('agent rate limit is reasonable', () => {
    expect(AGENT_RATE_LIMIT_PER_MIN).toBeGreaterThan(0);
    expect(AGENT_RATE_LIMIT_PER_MIN).toBeLessThan(10000);
  });

  it('HANDLE_PATTERN matches valid handles', () => {
    expect(HANDLE_PATTERN.test('@alice')).toBe(true);
    expect(HANDLE_PATTERN.test('@test-user_1')).toBe(true);
    expect(HANDLE_PATTERN.test('@talklick')).toBe(true);
  });

  it('HANDLE_PATTERN rejects invalid handles', () => {
    expect(HANDLE_PATTERN.test('no-at')).toBe(false);
    expect(HANDLE_PATTERN.test('@a')).toBe(false); // too short
    expect(HANDLE_PATTERN.test('@' + 'a'.repeat(33))).toBe(false); // too long
    expect(HANDLE_PATTERN.test('@has spaces')).toBe(false);
    expect(HANDLE_PATTERN.test('@has.dots')).toBe(false);
  });

  it('supports zh and en locales', () => {
    expect(SUPPORTED_LOCALES).toContain('en');
    expect(SUPPORTED_LOCALES).toContain('zh');
    expect(SUPPORTED_LOCALES.length).toBe(2);
  });
});
