/**
 * Pure helpers for working with messages and events.
 */

import { MESSAGE_WITHDRAW_WINDOW_SEC } from './constants';
import type { Event } from './events';

/**
 * Whether a message is still within the withdrawal window.
 */
export function canWithdraw(event: Event, now: Date = new Date()): boolean {
  if (event.withdrawn_at) return false;
  if (!event.type.startsWith('message.')) return false;
  const createdAt = new Date(event.created_at);
  const ageSec = (now.getTime() - createdAt.getTime()) / 1000;
  return ageSec <= MESSAGE_WITHDRAW_WINDOW_SEC;
}

/**
 * Short preview of an event suitable for a conversation list.
 * Deterministic, no AI.
 */
export function eventPreview(event: Event): string {
  if (event.withdrawn_at) {
    return '[message withdrawn]';
  }
  switch (event.type) {
    case 'message.text': {
      const content = (event.payload as { content?: string }).content ?? '';
      return truncate(content, 80);
    }
    case 'message.image':
      return '[image]';
    case 'message.file': {
      const filename = (event.payload as { filename?: string }).filename ?? 'file';
      return `[file: ${filename}]`;
    }
    case 'message.link_preview': {
      const title = (event.payload as { title?: string }).title;
      return title ? `[link: ${truncate(title, 60)}]` : '[link]';
    }
    case 'message.contact_card':
      return '[contact card]';
    case 'agent.silent':
      return '[silent]';
    case 'agent.deferred':
      return '[deferred]';
    case 'message.withdrawn':
      return '[message withdrawn]';
    case 'conversation.cleared':
      return '[chat cleared]';
    case 'member.joined':
      return '[member joined]';
    case 'member.left':
      return '[member left]';
    case 'member.kicked':
      return '[member kicked]';
    case 'member.invited':
      return '[member invited]';
    case 'member.role_changed':
      return '[role changed]';
    case 'group.info_changed':
      return '[group info changed]';
    case 'group.dissolved':
      return '[group dissolved]';
    case 'friendship.established':
      return '[friends]';
    case 'agent.paused_by_owner':
      return '[agent paused]';
    case 'agent.resumed':
      return '[agent resumed]';
    default:
      return '';
  }
}

function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  return `${s.slice(0, max - 1)}…`;
}

export function capUnreadCount(n: number, cap: number): string {
  if (n <= 0) return '';
  if (n > cap) return `${cap}+`;
  return String(n);
}
