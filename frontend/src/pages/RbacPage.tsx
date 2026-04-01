import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatAge } from '@/lib/utils';
import { Users, Search, Shield, Link as LinkIcon } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { cn } from '@/lib/utils';
import type { ClusterRole, ClusterRoleBinding } from '@/types';

type TabKey = 'clusterroles' | 'clusterrolebindings';

export function RbacPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = (searchParams.get('tab') || 'clusterroles') as TabKey;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Users size={18} className="text-indigo-400" />
        <h1 className="text-lg font-bold text-white">RBAC</h1>
      </div>

      <div className="flex gap-1 border-b border-[rgba(99,102,241,0.15)]">
        {([
          { key: 'clusterroles' as const, label: 'Cluster Roles', icon: Shield },
          { key: 'clusterrolebindings' as const, label: 'Cluster Role Bindings', icon: LinkIcon },
        ]).map(t => (
          <button key={t.key} onClick={() => setSearchParams({ tab: t.key })}
            className={cn('flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors', tab === t.key ? 'border-indigo-500 text-indigo-400' : 'border-transparent text-slate-500 hover:text-slate-300')}>
            <t.icon size={13} />{t.label}
          </button>
        ))}
      </div>

      <div className="k-card">
        {tab === 'clusterroles' && <ClusterRolesTable />}
        {tab === 'clusterrolebindings' && <ClusterRoleBindingsTable />}
      </div>
    </div>
  );
}

function ClusterRolesTable() {
  const { data, isLoading } = useQuery<{ items: ClusterRole[] }>({ queryKey: ['clusterroles'], queryFn: api.clusterroles, refetchInterval: 30_000 });
  const [filter, setFilter] = useState('');
  const items = (data?.items || []).filter(d => !filter || d.name.toLowerCase().includes(filter.toLowerCase()));
  if (isLoading) return <div className="animate-pulse text-slate-500 text-sm py-4">Loading...</div>;
  return (
    <>
      <div className="relative mb-3">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
        <input className="w-full h-8 pl-9 pr-3 text-sm bg-[#060d1f] border border-[rgba(99,102,241,0.15)] rounded-lg text-slate-300 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500/40" placeholder="Filter..." value={filter} onChange={e => setFilter(e.target.value)} />
      </div>
      <table className="k-table">
        <thead><tr><th>Name</th><th>Rules</th><th>Age</th></tr></thead>
        <tbody>
          {items.map(d => (
            <tr key={d.name}>
              <td className="font-mono text-xs text-indigo-400">{d.name}</td>
              <td className="text-xs">{d.rules}</td>
              <td className="text-xs text-slate-500">{d.created ? formatAge(d.created) : '-'}</td>
            </tr>
          ))}
          {items.length === 0 && <tr><td colSpan={3} className="text-center text-slate-500 py-4">No cluster roles</td></tr>}
        </tbody>
      </table>
    </>
  );
}

function ClusterRoleBindingsTable() {
  const { data, isLoading } = useQuery<{ items: ClusterRoleBinding[] }>({ queryKey: ['clusterrolebindings'], queryFn: api.clusterrolebindings, refetchInterval: 30_000 });
  const [filter, setFilter] = useState('');
  const items = (data?.items || []).filter(d => !filter || d.name.toLowerCase().includes(filter.toLowerCase()));
  if (isLoading) return <div className="animate-pulse text-slate-500 text-sm py-4">Loading...</div>;
  return (
    <>
      <div className="relative mb-3">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
        <input className="w-full h-8 pl-9 pr-3 text-sm bg-[#060d1f] border border-[rgba(99,102,241,0.15)] rounded-lg text-slate-300 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500/40" placeholder="Filter..." value={filter} onChange={e => setFilter(e.target.value)} />
      </div>
      <table className="k-table">
        <thead><tr><th>Name</th><th>Role Ref</th><th>Subjects</th><th>Age</th></tr></thead>
        <tbody>
          {items.map(d => (
            <tr key={d.name}>
              <td className="font-mono text-xs text-indigo-400">{d.name}</td>
              <td className="text-xs text-slate-400">{d.roleRef}</td>
              <td className="text-xs text-slate-400 max-w-xs truncate">{d.subjects}</td>
              <td className="text-xs text-slate-500">{d.created ? formatAge(d.created) : '-'}</td>
            </tr>
          ))}
          {items.length === 0 && <tr><td colSpan={4} className="text-center text-slate-500 py-4">No cluster role bindings</td></tr>}
        </tbody>
      </table>
    </>
  );
}
