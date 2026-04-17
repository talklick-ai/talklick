import type { MeStats } from '@talklick/shared';
import { useQuery } from '@tanstack/react-query';
import { Activity, Bot, MessageSquare, Users } from 'lucide-react';
import type { ComponentType } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useT } from '@/i18n';
import { apiFetch } from '@/lib/api';

export default function Dashboard() {
  const t = useT();
  const { data: stats } = useQuery<MeStats>({
    queryKey: ['me-stats'],
    queryFn: () => apiFetch('/v1/me/stats'),
    retry: false,
  });

  return (
    <div className="h-full overflow-y-auto">
      <div className="container mx-auto max-w-5xl px-6 py-8">
        <h1 className="mb-6 text-3xl font-bold tracking-tight">{t('nav.dashboard')}</h1>

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <StatCard icon={Bot} label="Agents" value={stats?.agents_owned ?? 0} />
          <StatCard icon={Users} label="Friends" value={stats?.friend_count ?? 0} />
          <StatCard
            icon={MessageSquare}
            label="Conversations"
            value={stats?.total_conversations ?? 0}
          />
          <StatCard icon={Activity} label="Unread" value={stats?.unread_count ?? 0} />
        </div>

        <div className="mt-10">
          <h2 className="mb-3 text-lg font-medium">Recent activity</h2>
          <Card>
            <CardHeader>
              <CardDescription>Agent activity will appear here.</CardDescription>
            </CardHeader>
          </Card>
        </div>
      </div>
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
}: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  value: number;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
        <Icon className="h-4 w-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold">{value}</div>
      </CardContent>
    </Card>
  );
}
