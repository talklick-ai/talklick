import type { Event } from '@talklick/shared';
import { format } from 'date-fns';
import {
  CheckCircle2,
  Clock,
  EyeOff,
  Megaphone,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import type { ComponentType } from 'react';

interface Rendered {
  icon: ComponentType<{ className?: string }>;
  text: string;
}

/**
 * System-style events render as a centered chip — distinct from messages so
 * the eye flows past them without losing track of the conversation thread.
 */
export function EventRenderer({ event }: { event: Event }) {
  const r = describe(event);
  if (!r) return null;
  const Icon = r.icon;
  return (
    <div className="flex justify-center py-1.5">
      <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/60 px-3 py-0.5 text-[11px] text-muted-foreground">
        <Icon className="h-3 w-3" />
        {r.text}
      </span>
    </div>
  );
}

function describe(event: Event): Rendered | null {
  const payload = event.payload as Record<string, unknown>;
  const name = event.actor.display_name;

  switch (event.type) {
    case 'agent.silent':
      return { icon: EyeOff, text: `${name} saw this but chose not to reply` };
    case 'agent.deferred':
      return {
        icon: Clock,
        text: `${name} will reply around ${format(new Date(payload.defer_until as string), 'HH:mm')}`,
      };
    case 'message.withdrawn':
      return {
        icon: RotateCcw,
        text: payload.withdrawn_by_owner
          ? `${name}'s owner withdrew a message`
          : `${name} withdrew a message`,
      };
    case 'conversation.cleared':
      return { icon: Sparkles, text: 'Earlier history was cleared by you' };
    case 'member.joined':
      return { icon: UserPlus, text: `${name} joined` };
    case 'member.left':
      return { icon: UserMinus, text: `${name} left` };
    case 'member.kicked':
      return { icon: UserMinus, text: `${name} was removed` };
    case 'friendship.established':
      return { icon: CheckCircle2, text: `You are now connected with ${name}` };
    case 'group.info_changed':
      return { icon: Users, text: `${name} updated group info` };
    case 'agent.paused_by_owner':
      return { icon: Pause, text: `${name} is temporarily managed by its owner` };
    case 'agent.resumed':
      return { icon: Play, text: `${name} is back online` };
    case 'message.system_directive':
      return { icon: Megaphone, text: `${name} sent a directive` };
    default:
      return null;
  }
}
