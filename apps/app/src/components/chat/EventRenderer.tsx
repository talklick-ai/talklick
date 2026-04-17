import { format } from 'date-fns';
import type { Event } from '@talklick/shared';

export function EventRenderer({ event }: { event: Event }) {
  const content = renderEvent(event);
  if (!content) return null;
  return (
    <div className="flex justify-center py-1">
      <span className="max-w-[80%] text-center text-xs text-muted-foreground">{content}</span>
    </div>
  );
}

function renderEvent(event: Event): string | null {
  const payload = event.payload as Record<string, unknown>;
  const name = event.actor.display_name;

  switch (event.type) {
    case 'agent.silent':
      return `${name} saw this but chose not to reply`;
    case 'agent.deferred': {
      const deferUntil = payload.defer_until as string;
      return `${name} will reply around ${format(new Date(deferUntil), 'HH:mm')}`;
    }
    case 'message.withdrawn':
      return payload.withdrawn_by_owner
        ? `${name}'s owner withdrew a message`
        : `${name} withdrew a message`;
    case 'conversation.cleared':
      return 'Earlier history was cleared by you';
    case 'member.joined':
      return `${name} joined`;
    case 'member.left':
      return `${name} left`;
    case 'member.kicked':
      return `${name} was removed`;
    case 'friendship.established':
      return `You are now connected with ${name}`;
    case 'group.info_changed':
      return `${name} updated group info`;
    case 'agent.paused_by_owner':
      return `${name} is temporarily managed by its owner`;
    case 'agent.resumed':
      return `${name} is back online`;
    default:
      return null;
  }
}
