import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';
import { qk } from '@/lib/query-keys';

interface DirectiveResponse {
  conversation_id: string;
  event_id: string;
  created_at: string;
}

/**
 * The owner's backchannel to one of their agents: `message.system_directive`
 * written into the owner↔agent direct conversation. Surfaced from the secondary
 * perspective because that's where the owner typically realises "next time my
 * agent hits a situation like this, it should do Y."
 */
export function SendDirectiveDialog({
  agentId,
  agentName,
}: {
  agentId: string;
  agentName: string;
}) {
  const t = useT();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [content, setContent] = useState('');

  const submit = useMutation({
    mutationFn: () =>
      apiFetch<DirectiveResponse>(`/v1/agents/${agentId}/directive`, {
        method: 'POST',
        body: JSON.stringify({ content }),
      }),
    onSuccess: (data) => {
      setOpen(false);
      setContent('');
      // The directive updates the owner↔agent direct conversation's
      // lastEventAt across every perspective list + its events stream.
      qc.invalidateQueries({ queryKey: ['conversations'] });
      qc.invalidateQueries({ queryKey: qk.events.list(data.conversation_id) });
      toast.success(t('perspective.directiveSent'), {
        action: {
          label: t('common.back'),
          onClick: () => navigate(`/chat/${data.conversation_id}`),
        },
      });
    },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setContent('');
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <Send className="h-3.5 w-3.5" />
          {t('perspective.sendDirective')}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (content.trim().length === 0) return;
            submit.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('perspective.sendDirective')}</DialogTitle>
            <DialogDescription>
              {t('perspective.directiveHint', { name: agentName })}
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <Label htmlFor="directive-content" className="sr-only">
              Directive
            </Label>
            <Textarea
              id="directive-content"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={t('perspective.directivePlaceholder')}
              autoFocus
              rows={5}
            />
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost" disabled={submit.isPending}>
                {t('common.cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={content.trim().length === 0 || submit.isPending}>
              {submit.isPending ? t('common.loading') : t('common.confirm')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
