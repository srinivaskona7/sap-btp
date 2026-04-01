import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { cn, formatAge } from '@/lib/utils';
import { useNamespaces } from '@/hooks/useClusterData';
import { Activity, Search } from 'lucide-react';
import { useState } from 'react';
import type { KEvent } from '@/types';

export function EventsPage() {
  const { data: nsData } = useNamespaces();
  const [ns, setNs] = useState('');
  const [filter, setFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');

  const { data, isLoading } = useQuery<{ items: KEvent[] }>({
    queryKey: ['events', ns],
    queryFn: () => api.events(ns),
    refetchInterval: 15_000,
  });

  const events = (data?.items || []).filter(e => {
    if (typeFilter !== 'all' && e.type?.toLowerCase() !== typeFilter) return false;
    if (filter && !e.message?.toLowerCase().includes(filter.toLowerCase()) && !e.reason?.toLowerCase().includes(filter.toLowerCase())) return false;
    return true;
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Activity size={18} className="text-indigo-400" />
          <h1 className="text-lg font-bold text-white">Events</h1>
          <span className="text-xs text-slate-500">({events.length})</span>
        </div>
        <select className="h-7 px-2 text-xs bg-[#060d1f] border border-[rgba(99,102,241,0.15)] rounded text-slate-300" value={ns} onChange={e => setNs(e.target.value)}>
          <option value="">All Namespaces</option>
          {(nsData?.items || []).map((n: { name: string }) => <option key={n.name} value={n.name}>{n.name}</option>)}
        </select>
      </div>

      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input className="w-full h-8 pl-9 pr-3 text-sm bg-[#0d1b2e] border border-[rgba(99,102,241,0.15)] rounded-lg text-slate-300 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500/40" placeholder="Filter events..." value={filter} onChange={e => setFilter(e.target.value)} />
        </div>
        <select className="h-8 px-2 text-xs bg-[#0d1b2e] border border-[rgba(99,102,241,0.15)] rounded-lg text-slate-300" value={typeFilter} onChange={e => setTypeFilter(e.target.value)}>
          <option value="all">All Types</option>
          <option value="normal">Normal</option>
          <option value="warning">Warning</option>
        </select>
      </div>

      <div className="k-card p-0 overflow-hidden">
        {isLoading ? (
          <div className="p-4 space-y-2">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-8 bg-white/[0.02] rounded animate-pulse" />)}</div>
        ) : (
          <table className="k-table">
            <thead>
              <tr><th className="pl-4">Type</th><th>Reason</th><th>Object</th><th>Message</th><th>Count</th><th>Age</th></tr>
            </thead>
            <tbody>
              {events.slice(0, 100).map((e, i) => (
                <tr key={i}>
                  <td className="pl-4">
                    <span className={cn('kyma-badge text-[10px]', e.type === 'Warning' ? 'bg-amber-500/15 text-amber-400 border border-amber-500/25' : 'bg-slate-500/15 text-slate-400 border border-slate-500/25')}>
                      {e.type}
                    </span>
                  </td>
                  <td className="text-xs font-medium">{e.reason}</td>
                  <td className="text-xs font-mono text-indigo-400">{e.involvedObject}</td>
                  <td className="text-xs max-w-md truncate">{e.message}</td>
                  <td className="text-xs text-slate-500">{e.count || 1}</td>
                  <td className="text-xs text-slate-500">{e.lastTimestamp ? formatAge(e.lastTimestamp) : '-'}</td>
                </tr>
              ))}
              {events.length === 0 && <tr><td colSpan={6} className="text-center text-slate-500 py-8">No events found</td></tr>}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
