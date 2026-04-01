import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { cn, formatAge } from '@/lib/utils';
import { useNamespaces } from '@/hooks/useClusterData';
import { useSearchParams } from 'react-router-dom';
import { useState } from 'react';
import { Zap, Code2, Bell, Search } from 'lucide-react';

type TabKey = 'apirules' | 'functions' | 'subscriptions';

export function KymaPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = (searchParams.get('tab') || 'apirules') as TabKey;
  const { data: nsData } = useNamespaces();
  const [ns, setNs] = useState('');
  const currentNs = ns || (nsData?.items?.[0]?.name ?? '');

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Zap size={18} className="text-indigo-400" />
          <h1 className="text-lg font-bold text-white">Kyma</h1>
        </div>
        <select className="h-7 px-2 text-xs bg-[#060d1f] border border-[rgba(99,102,241,0.15)] rounded text-slate-300" value={currentNs} onChange={e => setNs(e.target.value)}>
          <option value="">Select namespace</option>
          {(nsData?.items || []).map((n: { name: string }) => <option key={n.name} value={n.name}>{n.name}</option>)}
        </select>
      </div>

      <div className="flex gap-1 border-b border-[rgba(99,102,241,0.15)]">
        {([
          { key: 'apirules' as const, label: 'API Rules', icon: Zap },
          { key: 'functions' as const, label: 'Functions', icon: Code2 },
          { key: 'subscriptions' as const, label: 'Subscriptions', icon: Bell },
        ]).map(t => (
          <button key={t.key} onClick={() => setSearchParams({ tab: t.key })}
            className={cn('flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors', tab === t.key ? 'border-indigo-500 text-indigo-400' : 'border-transparent text-slate-500 hover:text-slate-300')}>
            <t.icon size={13} />{t.label}
          </button>
        ))}
      </div>

      <div className="k-card">
        <KymaResourceTable ns={currentNs} tab={tab} />
      </div>
    </div>
  );
}

function KymaResourceTable({ ns, tab }: { ns: string; tab: TabKey }) {
  const fetchers: Record<TabKey, (ns: string) => Promise<{ items: unknown[]; notFound?: boolean }>> = {
    apirules: api.kymaApiRules,
    functions: api.kymaFunctions,
    subscriptions: api.kymaSubscriptions,
  };

  const { data, isLoading } = useQuery<{ items: unknown[]; notFound?: boolean }>({
    queryKey: ['kyma', tab, ns], queryFn: () => fetchers[tab](ns), enabled: !!ns, refetchInterval: 30_000,
  });
  const [filter, setFilter] = useState('');

  if (isLoading) return <div className="animate-pulse text-slate-500 text-sm py-4">Loading...</div>;
  if (data?.notFound) return <div className="text-slate-500 text-sm py-8 text-center">Kyma CRDs not found. Kyma modules may not be installed.</div>;

  const items = (data?.items || []) as Record<string, string>[];
  const filtered = items.filter(d => !filter || JSON.stringify(d).toLowerCase().includes(filter.toLowerCase()));

  return (
    <>
      <div className="relative mb-3">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
        <input className="w-full h-8 pl-9 pr-3 text-sm bg-[#060d1f] border border-[rgba(99,102,241,0.15)] rounded-lg text-slate-300 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500/40" placeholder="Filter..." value={filter} onChange={e => setFilter(e.target.value)} />
      </div>
      <table className="k-table">
        <thead><tr><th>Name</th><th>Namespace</th><th>Status</th><th>Age</th></tr></thead>
        <tbody>
          {filtered.map((d, i) => (
            <tr key={i}>
              <td className="font-mono text-xs text-indigo-400">{d.name || '-'}</td>
              <td className="text-xs text-slate-400">{d.namespace || '-'}</td>
              <td className="text-xs">{d.status || '-'}</td>
              <td className="text-xs text-slate-500">{d.created ? formatAge(d.created) : '-'}</td>
            </tr>
          ))}
          {filtered.length === 0 && <tr><td colSpan={4} className="text-center text-slate-500 py-4">No resources found</td></tr>}
        </tbody>
      </table>
    </>
  );
}
