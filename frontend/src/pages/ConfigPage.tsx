import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { cn, formatAge } from '@/lib/utils';
import { useNamespaces } from '@/hooks/useClusterData';
import { useSearchParams } from 'react-router-dom';
import { useState } from 'react';
import { FileText, Lock, BarChart3, Ruler, UserCheck, Search } from 'lucide-react';
import type { ConfigMap, Secret, ResourceQuota, LimitRange, ServiceAccount } from '@/types';

type TabKey = 'configmaps' | 'secrets' | 'resourcequotas' | 'limitranges' | 'serviceaccounts';

export function ConfigPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = (searchParams.get('tab') || 'configmaps') as TabKey;
  const { data: nsData } = useNamespaces();
  const [ns, setNs] = useState('');
  const currentNs = ns || (nsData?.items?.[0]?.name ?? '');

  const tabDefs = [
    { key: 'configmaps' as const, label: 'ConfigMaps', icon: FileText },
    { key: 'secrets' as const, label: 'Secrets', icon: Lock },
    { key: 'resourcequotas' as const, label: 'Resource Quotas', icon: BarChart3 },
    { key: 'limitranges' as const, label: 'Limit Ranges', icon: Ruler },
    { key: 'serviceaccounts' as const, label: 'Service Accounts', icon: UserCheck },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <FileText size={18} className="text-indigo-400" />
          <h1 className="text-lg font-bold text-white">Configuration</h1>
        </div>
        <select className="h-7 px-2 text-xs bg-[#060d1f] border border-[rgba(99,102,241,0.15)] rounded text-slate-300" value={currentNs} onChange={e => setNs(e.target.value)}>
          <option value="">Select namespace</option>
          {(nsData?.items || []).map((n: { name: string }) => <option key={n.name} value={n.name}>{n.name}</option>)}
        </select>
      </div>

      <div className="flex gap-1 border-b border-[rgba(99,102,241,0.15)] overflow-x-auto">
        {tabDefs.map(t => (
          <button key={t.key} onClick={() => setSearchParams({ tab: t.key })}
            className={cn('flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap', tab === t.key ? 'border-indigo-500 text-indigo-400' : 'border-transparent text-slate-500 hover:text-slate-300')}>
            <t.icon size={13} />{t.label}
          </button>
        ))}
      </div>

      <div className="k-card">
        {tab === 'configmaps' && <ConfigMapsTable ns={currentNs} />}
        {tab === 'secrets' && <SecretsTable ns={currentNs} />}
        {tab === 'resourcequotas' && <ResourceQuotasTable ns={currentNs} />}
        {tab === 'limitranges' && <LimitRangesTable ns={currentNs} />}
        {tab === 'serviceaccounts' && <ServiceAccountsTable ns={currentNs} />}
      </div>
    </div>
  );
}

function ConfigMapsTable({ ns }: { ns: string }) {
  const { data, isLoading } = useQuery<{ items: ConfigMap[] }>({ queryKey: ['configmaps', ns], queryFn: () => api.configmaps(ns), enabled: !!ns, refetchInterval: 30_000 });
  const [filter, setFilter] = useState('');
  const items = (data?.items || []).filter(d => !filter || d.name.toLowerCase().includes(filter.toLowerCase()));
  if (isLoading) return <Loading />;
  return (
    <>
      <FilterInput value={filter} onChange={setFilter} />
      <table className="k-table">
        <thead><tr><th>Name</th><th>Data Keys</th><th>Age</th></tr></thead>
        <tbody>
          {items.map(d => (
            <tr key={d.name}>
              <td className="font-mono text-xs text-indigo-400">{d.name}</td>
              <td className="text-xs text-slate-400">{d.dataKeys?.length ?? 0} keys</td>
              <td className="text-xs text-slate-500">{d.created ? formatAge(d.created) : '-'}</td>
            </tr>
          ))}
          {items.length === 0 && <tr><td colSpan={3} className="text-center text-slate-500 py-4">No configmaps</td></tr>}
        </tbody>
      </table>
    </>
  );
}

function SecretsTable({ ns }: { ns: string }) {
  const { data, isLoading } = useQuery<{ items: Secret[] }>({ queryKey: ['secrets', ns], queryFn: () => api.secrets(ns), enabled: !!ns, refetchInterval: 30_000 });
  const [filter, setFilter] = useState('');
  const items = (data?.items || []).filter(d => !filter || d.name.toLowerCase().includes(filter.toLowerCase()));
  if (isLoading) return <Loading />;
  return (
    <>
      <FilterInput value={filter} onChange={setFilter} />
      <table className="k-table">
        <thead><tr><th>Name</th><th>Type</th><th>Data Keys</th><th>Age</th></tr></thead>
        <tbody>
          {items.map(d => (
            <tr key={d.name}>
              <td className="font-mono text-xs text-indigo-400">{d.name}</td>
              <td className="text-xs text-slate-400">{d.type}</td>
              <td className="text-xs text-slate-400">{d.dataKeys?.length ?? 0} keys</td>
              <td className="text-xs text-slate-500">{d.created ? formatAge(d.created) : '-'}</td>
            </tr>
          ))}
          {items.length === 0 && <tr><td colSpan={4} className="text-center text-slate-500 py-4">No secrets</td></tr>}
        </tbody>
      </table>
    </>
  );
}

function ResourceQuotasTable({ ns }: { ns: string }) {
  const { data, isLoading } = useQuery<{ items: ResourceQuota[] }>({ queryKey: ['resourcequotas', ns], queryFn: () => api.resourcequotas(ns), enabled: !!ns, refetchInterval: 30_000 });
  const [filter, setFilter] = useState('');
  const items = (data?.items || []).filter(d => !filter || d.name.toLowerCase().includes(filter.toLowerCase()));
  if (isLoading) return <Loading />;
  return (
    <>
      <FilterInput value={filter} onChange={setFilter} />
      <table className="k-table">
        <thead><tr><th>Name</th><th>Hard</th><th>Used</th><th>Age</th></tr></thead>
        <tbody>
          {items.map(d => (
            <tr key={d.name}>
              <td className="font-mono text-xs text-indigo-400">{d.name}</td>
              <td className="text-xs text-slate-400">{d.hard ? Object.entries(d.hard).map(([k, v]) => `${k}: ${v}`).join(', ') : '-'}</td>
              <td className="text-xs text-slate-400">{d.used ? Object.entries(d.used).map(([k, v]) => `${k}: ${v}`).join(', ') : '-'}</td>
              <td className="text-xs text-slate-500">{d.created ? formatAge(d.created) : '-'}</td>
            </tr>
          ))}
          {items.length === 0 && <tr><td colSpan={4} className="text-center text-slate-500 py-4">No resource quotas</td></tr>}
        </tbody>
      </table>
    </>
  );
}

function LimitRangesTable({ ns }: { ns: string }) {
  const { data, isLoading } = useQuery<{ items: LimitRange[] }>({ queryKey: ['limitranges', ns], queryFn: () => api.limitranges(ns), enabled: !!ns, refetchInterval: 30_000 });
  const [filter, setFilter] = useState('');
  const items = (data?.items || []).filter(d => !filter || d.name.toLowerCase().includes(filter.toLowerCase()));
  if (isLoading) return <Loading />;
  return (
    <>
      <FilterInput value={filter} onChange={setFilter} />
      <table className="k-table">
        <thead><tr><th>Name</th><th>Limits</th><th>Age</th></tr></thead>
        <tbody>
          {items.map(d => (
            <tr key={d.name}>
              <td className="font-mono text-xs text-indigo-400">{d.name}</td>
              <td className="text-xs text-slate-400">{d.limits?.length ?? 0} limits</td>
              <td className="text-xs text-slate-500">{d.created ? formatAge(d.created) : '-'}</td>
            </tr>
          ))}
          {items.length === 0 && <tr><td colSpan={3} className="text-center text-slate-500 py-4">No limit ranges</td></tr>}
        </tbody>
      </table>
    </>
  );
}

function ServiceAccountsTable({ ns }: { ns: string }) {
  const { data, isLoading } = useQuery<{ items: ServiceAccount[] }>({ queryKey: ['serviceaccounts', ns], queryFn: () => api.serviceaccounts(ns), enabled: !!ns, refetchInterval: 30_000 });
  const [filter, setFilter] = useState('');
  const items = (data?.items || []).filter(d => !filter || d.name.toLowerCase().includes(filter.toLowerCase()));
  if (isLoading) return <Loading />;
  return (
    <>
      <FilterInput value={filter} onChange={setFilter} />
      <table className="k-table">
        <thead><tr><th>Name</th><th>Secrets</th><th>Age</th></tr></thead>
        <tbody>
          {items.map(d => (
            <tr key={d.name}>
              <td className="font-mono text-xs text-indigo-400">{d.name}</td>
              <td className="text-xs text-slate-400">{d.secrets ?? 0}</td>
              <td className="text-xs text-slate-500">{d.created ? formatAge(d.created) : '-'}</td>
            </tr>
          ))}
          {items.length === 0 && <tr><td colSpan={3} className="text-center text-slate-500 py-4">No service accounts</td></tr>}
        </tbody>
      </table>
    </>
  );
}

function Loading() { return <div className="animate-pulse text-slate-500 text-sm py-4">Loading...</div>; }
function FilterInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="relative mb-3">
      <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
      <input className="w-full h-8 pl-9 pr-3 text-sm bg-[#060d1f] border border-[rgba(99,102,241,0.15)] rounded-lg text-slate-300 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500/40" placeholder="Filter..." value={value} onChange={e => onChange(e.target.value)} />
    </div>
  );
}
