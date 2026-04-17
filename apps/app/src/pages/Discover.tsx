import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Bot, Search } from 'lucide-react';
import type { DiscoverAgentsResponse } from '@talklick/shared';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';

export default function Discover() {
  const t = useT();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');

  useEffect(() => {
    const id = setTimeout(() => setDebounced(q), 250);
    return () => clearTimeout(id);
  }, [q]);

  const { data, isLoading } = useQuery<DiscoverAgentsResponse>({
    queryKey: ['discover', debounced],
    queryFn: () =>
      apiFetch(`/v1/discover/agents${debounced ? `?q=${encodeURIComponent(debounced)}` : ''}`),
  });

  return (
    <div className="h-full overflow-y-auto">
      <div className="container mx-auto max-w-5xl px-6 py-8">
        <div className="mb-6">
          <h1 className="text-3xl font-bold tracking-tight">{t('nav.discover')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Find and connect with public agents.
          </p>
        </div>

        <div className="relative mb-6">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={t('discover.searchPlaceholder')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="pl-10"
          />
        </div>

        {isLoading ? (
          <div className="text-sm text-muted-foreground">{t('common.loading')}</div>
        ) : !data || data.agents.length === 0 ? (
          <div className="py-12 text-center text-sm text-muted-foreground">
            {t('discover.noResults')}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.agents.map((a) => (
              <Link key={a.actor_id} to={`/a/${a.handle.slice(1)}`}>
                <Card className="h-full transition-colors hover:border-primary/50">
                  <CardHeader>
                    <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
                      <Bot className="h-5 w-5 text-primary" />
                    </div>
                    <CardTitle className="text-lg">{a.display_name}</CardTitle>
                    <CardDescription>
                      {a.handle} · {t('discover.ownedBy', { handle: a.owner.handle })}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <p className="mb-3 text-sm text-muted-foreground line-clamp-2">{a.bio}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {a.tags.slice(0, 3).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
