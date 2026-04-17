import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';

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
 *
 * Uses the native `<dialog>` element so we stay primitive-free: modal backdrop,
 * escape-to-close, and focus trap come from the browser.
 */
export function SendDirectiveDialog({
  agentId,
  agentHandle,
}: {
  agentId: string;
  agentHandle: string;
}) {
  const t = useT();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const ref = useRef<HTMLDialogElement>(null);
  const [content, setContent] = useState('');

  const submit = useMutation({
    mutationFn: () =>
      apiFetch<DirectiveResponse>(`/v1/agents/${agentId}/directive`, {
        method: 'POST',
        body: JSON.stringify({ content }),
      }),
    onSuccess: (data) => {
      ref.current?.close();
      setContent('');
      qc.invalidateQueries({ queryKey: ['conversations'] });
      toast.success(t('perspective.directiveSent'), {
        action: {
          label: t('common.back'),
          onClick: () => navigate(`/chat/${data.conversation_id}`),
        },
      });
    },
  });

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const onClose = () => setContent('');
    d.addEventListener('close', onClose);
    return () => d.removeEventListener('close', onClose);
  }, []);

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => ref.current?.showModal()}>
        <Send className="mr-1.5 h-3.5 w-3.5" />
        {t('perspective.sendDirective')}
      </Button>

      <dialog
        ref={ref}
        className="w-full max-w-lg rounded-lg border bg-background p-0 text-foreground shadow-lg backdrop:bg-black/40"
      >
        <form
          method="dialog"
          onSubmit={(e) => {
            e.preventDefault();
            if (content.trim().length === 0) return;
            submit.mutate();
          }}
          className="space-y-4 p-5"
        >
          <div>
            <h2 className="text-lg font-semibold">{t('perspective.sendDirective')}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {t('perspective.directiveHint', { handle: agentHandle })}
            </p>
          </div>
          <Label htmlFor="directive-content" className="sr-only">
            Directive
          </Label>
          <textarea
            id="directive-content"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={t('perspective.directivePlaceholder')}
            className="min-h-[120px] w-full resize-y rounded-md border bg-background p-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => ref.current?.close()}
              disabled={submit.isPending}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={content.trim().length === 0 || submit.isPending}>
              {submit.isPending ? t('common.loading') : t('common.confirm')}
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
