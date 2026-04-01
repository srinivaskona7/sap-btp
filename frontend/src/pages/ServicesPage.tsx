import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { cn, formatAge } from '@/lib/utils';
import { useNamespaces } from '@/hooks/useClusterData';
import { useSearchParams } from 'react-router-dom';
import { useState } from 'react';
import { Globe, Search, Network, Shield } from 'lucide-react';
import type { Service, Ingress, NetworkPolicy } from '@/types';

type TabKey = 'services' | 'ingresses' | 'networkpolicies';

export function ServicesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = (searchParams.get('tab') || 'services') as TabKey;
  const { data: nsData } = useNamespaces();
  const [ns, setNs] = useState('');
  const currentNs = ns || (nsData?.items?.[0]?.name ?? '');

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Globe size={18} className="text-indigo-400" />
          <h1 className="text-lg font-bold text-white">Discovery & Network</h1>
        </div>
        <select
          className="h-7 px-2 text-xs bg-[#060d1f] border border-[rgba(99,102,241,0.15)] rounded text-slate-300"
          value={currentNs}
          onChange={e => setNs(e.target.value)}
        >
          <option value="">Select namespace</option>
          {(nsData?.items || []).map((n: { name: string }) => (
            <option key={n.name} value={n.name}>{n.name}</option>
          ))}
        </select>
      </div>

      <div className="flex gap-1 border-b border-[rgba(99,102,241,0.15)]">
        {([
          { key: 'services' as const, label: 'Services', icon: Globe },
          { key: 'ingresses' as const, label: 'Ingresses', icon: Network },
          { key: 'networkpolicies' as const, label: 'Network Policies', icon: Shield },
        ]).map(t => (
          <button
            key={t.key}
            onClick={() => setSearchParams({ tab: t.key })}
            className={cn(
              'flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors',
              tab === t.key ? 'border-indigo-500 text-indigo-400' : 'border-transparent text-slate-500 hover:text-slate-300'
            )}
          >
            <t.icon size={13} />
            {t.label}
          </button>
        ))}
      </div>

      <div className="k-card">
        {tab === 'services' && <ServicesTable ns={currentNs} />}
        {tab === 'ingresses' && <IngressesTable ns={currentNs} />}
        {tab === 'networkpolicies' && <NetworkPoliciesTable ns={currentNs} />}
      </div>
    </div>
  );
}

function ServicesTable({ ns }: { ns: string }) {
  const { data, isLoading } = useQuery<{ items: Service[] }>({
    queryKey: ['services', ns], queryFn: () => api.services(ns), enabled: !!ns, refetchInterval: 30_000,
  });
  const [filter, setFilter] = useState('');
  const items = (data?.items || []).filter(d => !filter || d.name.toLowerCase().includes(filter.toLowerCase()));
  if (isLoading) return <div className="animate-pulse text-slate-500 text-sm py-4">Loading...</div>;
  return (
    <>
      <FilterInput value={filter} onChange={setFilter} />
      <table className="k-table">
        <thead><tr><th>Name</th><th>Type</th><th>Cluster IP</th><th>External IP</th><th>Ports</th><th>Age</th></tr></thead>
        <tbody>
          {items.map(d => (
            <tr key={d.name}>
              <td className="font-mono text-xs text-indigo-400">{d.name}</td>
              <td><span className={cn('kyma-badge text-[10px]', d.type === 'LoadBalancer' ? 'badge-info' : d.type === 'NodePort' ? 'badge-warn' : 'bg-slate-500/15 text-slate-400 border border-slate-500/25')}>{d.type}</span></td>
              <td className="text-xs font-mono text-slate-400">{d.clusterIP}</td>
              <td className="text-xs font-mono text-cyan-400">{d.externalIP || '-'}</td>
              <td className="text-xs font-mono text-slate-400">{d.ports}</td>
              <td className="text-xs text-slate-500">{d.created ? formatAge(d.created) : '-'}</td>
            </tr>
          ))}
          {items.length === 0 && <tr><td colSpan={6} className="text-center text-slate-500 py-4">No services</td></tr>}
        </tbody>
      </table>
    </>
  );
}

function IngressesTable({ ns }: { ns: string }) {
  const { data, isLoading } = useQuery<{ items: Ingress[] }>({
    queryKey: ['ingresses', ns], queryFn: () => api.ingresses(ns), enabled: !!ns, refetchInterval: 30_000,
  });
  const [filter, setFilter] = useState('');
  const items = (data?.items || []).filter(d => !filter || d.name.toLowerCase().includes(filter.toLowerCase()));
  if (isLoading) return <div className="animate-pulse text-slate-500 text-sm py-4">Loading...</div>;
  return (
    <>
      <FilterInput value={filter} onChange={setFilter} />
      <table className="k-table">
        <thead><tr><th>Name</th><th>Hosts</th><th>Address</th><th>Ports</th><th>Age</th></tr></thead>
        <tbody>
          {items.map(d => (
            <tr key={d.name}>
              <td className="font-mono text-xs text-indigo-400">{d.name}</td>
              <td className="text-xs text-cyan-400">{d.hosts}</td>
              <td className="text-xs font-mono text-slate-400">{d.address || '-'}</td>
              <td className="text-xs font-mono text-slate-400">{d.ports}</td>
              <td className="text-xs text-slate-500">{d.created ? formatAge(d.created) : '-'}</td>
            </tr>
          ))}
          {items.length === 0 && <tr><td colSpan={5} className="text-center text-slate-500 py-4">No ingresses</td></tr>}
        </tbody>
      </table>
    </>
  );
}

function NetworkPoliciesTable({ ns }: { ns: string }) {
  const { data, isLoading } = useQuery<{ items: NetworkPolicy[] }>({
    queryKey: ['networkpolicies', ns], queryFn: () => api.networkpolicies(ns), enabled: !!ns, refetchInterval: 30_000,
  });
  const [filter, setFilter] = useState('');
  const items = (data?.items || []).filter(d => !filter || d.name.toLowerCase().includes(filter.toLowerCase()));
  if (isLoading) return <div className="animate-pulse text-slate-500 text-sm py-4">Loading...</div>;
  return (
    <>
      <FilterInput value={filter} onChange={setFilter} />
      <table className="k-table">
        <thead><tr><th>Name</th><th>Pod Selector</th><th>Policy Types</th><th>Age</th></tr></thead>
        <tbody>
          {items.map(d => (
            <tr key={d.name}>
              <td className="font-mono text-xs text-indigo-400">{d.name}</td>
              <td className="text-xs text-slate-400">{d.podSelector || '-'}</td>
              <td className="text-xs">{d.policyTypes?.join(', ') || '-'}</td>
              <td className="text-xs text-slate-500">{d.created ? formatAge(d.created) : '-'}</td>
            </tr>
          ))}
          {items.length === 0 && <tr><td colSpan={4} className="text-center text-slate-500 py-4">No network policies</td></tr>}
        </tbody>
      </table>
    </>
  );
}

function FilterInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="relative mb-3">
      <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
      <input className="w-full h-8 pl-9 pr-3 text-sm bg-[#060d1f] border border-[rgba(99,102,241,0.15)] rounded-lg text-slate-300 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500/40" placeholder="Filter..." value={value} onChange={e => onChange(e.target.value)} />
    </div>
  );
}
