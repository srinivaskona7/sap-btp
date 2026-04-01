import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { cn, formatAge, statusBg } from '@/lib/utils';
import { useSearchParams } from 'react-router-dom';
import { useState } from 'react';
import { HardDrive, Package, Archive, Search } from 'lucide-react';
import type { PV, PVC, StorageClass } from '@/types';
import { useNamespaces } from '@/hooks/useClusterData';

type TabKey = 'pvs' | 'pvcs' | 'storageclasses';

export function StoragePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = (searchParams.get('tab') || 'pvs') as TabKey;
  const { data: nsData } = useNamespaces();
  const [ns, setNs] = useState('');
  const currentNs = ns || (nsData?.items?.[0]?.name ?? '');

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <HardDrive size={18} className="text-indigo-400" />
          <h1 className="text-lg font-bold text-white">Storage</h1>
        </div>
        {tab === 'pvcs' && (
          <select className="h-7 px-2 text-xs bg-[#060d1f] border border-[rgba(99,102,241,0.15)] rounded text-slate-300" value={currentNs} onChange={e => setNs(e.target.value)}>
            <option value="">Select namespace</option>
            {(nsData?.items || []).map((n: { name: string }) => <option key={n.name} value={n.name}>{n.name}</option>)}
          </select>
        )}
      </div>

      <div className="flex gap-1 border-b border-[rgba(99,102,241,0.15)]">
        {([
          { key: 'pvs' as const, label: 'Persistent Volumes', icon: HardDrive },
          { key: 'pvcs' as const, label: 'Volume Claims', icon: Package },
          { key: 'storageclasses' as const, label: 'Storage Classes', icon: Archive },
        ]).map(t => (
          <button key={t.key} onClick={() => setSearchParams({ tab: t.key })}
            className={cn('flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors', tab === t.key ? 'border-indigo-500 text-indigo-400' : 'border-transparent text-slate-500 hover:text-slate-300')}>
            <t.icon size={13} />{t.label}
          </button>
        ))}
      </div>

      <div className="k-card">
        {tab === 'pvs' && <PVsTable />}
        {tab === 'pvcs' && <PVCsTable ns={currentNs} />}
        {tab === 'storageclasses' && <StorageClassesTable />}
      </div>
    </div>
  );
}

function PVsTable() {
  const { data, isLoading } = useQuery<{ items: PV[] }>({ queryKey: ['pvs'], queryFn: api.pvs, refetchInterval: 30_000 });
  const [filter, setFilter] = useState('');
  const items = (data?.items || []).filter(d => !filter || d.name.toLowerCase().includes(filter.toLowerCase()));
  if (isLoading) return <div className="animate-pulse text-slate-500 text-sm py-4">Loading...</div>;
  return (
    <>
      <FilterInput value={filter} onChange={setFilter} />
      <table className="k-table">
        <thead><tr><th>Name</th><th>Capacity</th><th>Access Modes</th><th>Reclaim Policy</th><th>Status</th><th>Claim</th><th>Age</th></tr></thead>
        <tbody>
          {items.map(d => (
            <tr key={d.name}>
              <td className="font-mono text-xs text-indigo-400">{d.name}</td>
              <td className="text-xs font-mono">{d.capacity}</td>
              <td className="text-xs">{d.accessModes?.join(', ')}</td>
              <td className="text-xs">{d.reclaimPolicy}</td>
              <td><span className={cn('kyma-badge text-[10px]', statusBg(d.status))}>{d.status}</span></td>
              <td className="text-xs text-slate-400">{d.claim || '-'}</td>
              <td className="text-xs text-slate-500">{d.created ? formatAge(d.created) : '-'}</td>
            </tr>
          ))}
          {items.length === 0 && <tr><td colSpan={7} className="text-center text-slate-500 py-4">No persistent volumes</td></tr>}
        </tbody>
      </table>
    </>
  );
}

function PVCsTable({ ns }: { ns: string }) {
  const { data, isLoading } = useQuery<{ items: PVC[] }>({ queryKey: ['pvcs', ns], queryFn: () => api.pvcs(ns), enabled: !!ns, refetchInterval: 30_000 });
  const [filter, setFilter] = useState('');
  const items = (data?.items || []).filter(d => !filter || d.name.toLowerCase().includes(filter.toLowerCase()));
  if (isLoading) return <div className="animate-pulse text-slate-500 text-sm py-4">Loading...</div>;
  return (
    <>
      <FilterInput value={filter} onChange={setFilter} />
      <table className="k-table">
        <thead><tr><th>Name</th><th>Status</th><th>Volume</th><th>Capacity</th><th>Access Modes</th><th>Storage Class</th><th>Age</th></tr></thead>
        <tbody>
          {items.map(d => (
            <tr key={d.name}>
              <td className="font-mono text-xs text-indigo-400">{d.name}</td>
              <td><span className={cn('kyma-badge text-[10px]', statusBg(d.status))}>{d.status}</span></td>
              <td className="text-xs font-mono text-slate-400">{d.volume}</td>
              <td className="text-xs font-mono">{d.capacity}</td>
              <td className="text-xs">{d.accessModes?.join(', ')}</td>
              <td className="text-xs text-slate-400">{d.storageClass}</td>
              <td className="text-xs text-slate-500">{d.created ? formatAge(d.created) : '-'}</td>
            </tr>
          ))}
          {items.length === 0 && <tr><td colSpan={7} className="text-center text-slate-500 py-4">No PVCs</td></tr>}
        </tbody>
      </table>
    </>
  );
}

function StorageClassesTable() {
  const { data, isLoading } = useQuery<{ items: StorageClass[] }>({ queryKey: ['storageclasses'], queryFn: () => api.pvs().then(() => ({ items: [] })), refetchInterval: 30_000 });
  const [filter, setFilter] = useState('');
  const items = (data?.items || []).filter(d => !filter || d.name.toLowerCase().includes(filter.toLowerCase()));
  if (isLoading) return <div className="animate-pulse text-slate-500 text-sm py-4">Loading...</div>;
  return (
    <>
      <FilterInput value={filter} onChange={setFilter} />
      <table className="k-table">
        <thead><tr><th>Name</th><th>Provisioner</th><th>Reclaim Policy</th><th>Volume Binding</th><th>Allow Expansion</th><th>Age</th></tr></thead>
        <tbody>
          {items.map(d => (
            <tr key={d.name}>
              <td className="font-mono text-xs text-indigo-400">{d.name}</td>
              <td className="text-xs text-slate-400">{d.provisioner}</td>
              <td className="text-xs">{d.reclaimPolicy}</td>
              <td className="text-xs">{d.volumeBindingMode}</td>
              <td className="text-xs">{d.allowVolumeExpansion ? 'Yes' : 'No'}</td>
              <td className="text-xs text-slate-500">{d.created ? formatAge(d.created) : '-'}</td>
            </tr>
          ))}
          {items.length === 0 && <tr><td colSpan={6} className="text-center text-slate-500 py-4">No storage classes</td></tr>}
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
