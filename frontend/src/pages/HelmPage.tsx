import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { cn, formatAge, statusBg } from '@/lib/utils';
import { useNamespaces } from '@/hooks/useClusterData';
import { useSearchParams } from 'react-router-dom';
import { useState } from 'react';
import { Anchor, Ship, Search, Download, Trash2, RotateCcw, Play } from 'lucide-react';
import type { HelmRelease, HelmChart } from '@/types';

type TabKey = 'charts' | 'releases';

export function HelmPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = (searchParams.get('tab') || 'charts') as TabKey;
  const { data: nsData } = useNamespaces();
  const [ns, setNs] = useState('');
  const currentNs = ns || (nsData?.items?.[0]?.name ?? '');
  const [output, setOutput] = useState('');
  const [installing, setInstalling] = useState(false);

  const installChart = async (chart: HelmChart) => {
    setInstalling(true);
    setOutput(`Installing ${chart.name}...`);
    try {
      const res = await api.execute(`helm install ${chart.name} ${chart.id} -n ${chart.namespace || currentNs}`);
      setOutput(res.output || res.error || 'Done');
    } catch {
      setOutput('Install failed');
    }
    setInstalling(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Anchor size={18} className="text-indigo-400" />
          <h1 className="text-lg font-bold text-white">Helm</h1>
        </div>
        <select className="h-7 px-2 text-xs bg-[#060d1f] border border-[rgba(99,102,241,0.15)] rounded text-slate-300" value={currentNs} onChange={e => setNs(e.target.value)}>
          <option value="">Select namespace</option>
          {(nsData?.items || []).map((n: { name: string }) => <option key={n.name} value={n.name}>{n.name}</option>)}
        </select>
      </div>

      <div className="flex gap-1 border-b border-[rgba(99,102,241,0.15)]">
        {([
          { key: 'charts' as const, label: 'Charts', icon: Anchor },
          { key: 'releases' as const, label: 'Releases', icon: Ship },
        ]).map(t => (
          <button key={t.key} onClick={() => setSearchParams({ tab: t.key })}
            className={cn('flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors', tab === t.key ? 'border-indigo-500 text-indigo-400' : 'border-transparent text-slate-500 hover:text-slate-300')}>
            <t.icon size={13} />{t.label}
          </button>
        ))}
      </div>

      {tab === 'charts' && <ChartsGrid onInstall={installChart} installing={installing} />}
      {tab === 'releases' && <ReleasesTable ns={currentNs} onAction={setOutput} />}

      {output && (
        <div className="k-card">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] text-slate-500 uppercase font-bold">Output</span>
            <button onClick={() => setOutput('')} className="text-[10px] text-slate-500 hover:text-slate-300">Clear</button>
          </div>
          <pre className="text-xs text-slate-400 font-mono whitespace-pre-wrap bg-[#060d1f] rounded p-3 max-h-48 overflow-auto">{output}</pre>
        </div>
      )}
    </div>
  );
}

function ChartsGrid({ onInstall, installing }: { onInstall: (c: HelmChart) => void; installing: boolean }) {
  const { data, isLoading } = useQuery<HelmChart[]>({ queryKey: ['helm-charts'], queryFn: api.helmCharts, refetchInterval: 60_000 });
  const [filter, setFilter] = useState('');
  const charts = (data || []).filter(c => !filter || c.name.toLowerCase().includes(filter.toLowerCase()));

  if (isLoading) return <div className="grid grid-cols-3 gap-3">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="k-card h-32 animate-pulse bg-white/[0.02]" />)}</div>;

  return (
    <>
      <div className="relative mb-3">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
        <input className="w-full h-8 pl-9 pr-3 text-sm bg-[#0d1b2e] border border-[rgba(99,102,241,0.15)] rounded-lg text-slate-300 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500/40" placeholder="Search charts..." value={filter} onChange={e => setFilter(e.target.value)} />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {charts.map(chart => (
          <div key={chart.id} className="k-card flex flex-col">
            <div className="flex items-center gap-2 mb-2">
              <div className="w-8 h-8 rounded bg-indigo-500/15 flex items-center justify-center text-indigo-400">
                <Anchor size={16} />
              </div>
              <div>
                <div className="text-sm font-semibold text-white">{chart.name}</div>
                <div className="text-[10px] text-slate-500">{chart.namespace || 'default'}</div>
              </div>
            </div>
            <p className="text-xs text-slate-400 flex-1 mb-3 line-clamp-2">{chart.description}</p>
            <button
              onClick={() => onInstall(chart)}
              disabled={installing}
              className="h-7 w-full bg-indigo-600 hover:bg-indigo-500 rounded text-xs text-white flex items-center justify-center gap-1 disabled:opacity-50"
            >
              <Download size={12} /> Install
            </button>
          </div>
        ))}
        {charts.length === 0 && <div className="col-span-3 text-center text-slate-500 py-8">No charts available</div>}
      </div>
    </>
  );
}

function ReleasesTable({ ns, onAction }: { ns: string; onAction: (msg: string) => void }) {
  const { data, isLoading, refetch } = useQuery<{ items: HelmRelease[] }>({
    queryKey: ['helm-releases', ns], queryFn: () => api.helmReleases(ns), enabled: !!ns, refetchInterval: 30_000,
  });
  const [filter, setFilter] = useState('');
  const items = (data?.items || []).filter(d => !filter || d.name.toLowerCase().includes(filter.toLowerCase()));

  const doAction = async (action: string, release: string) => {
    onAction(`Running helm ${action} ${release}...`);
    try {
      const res = await api.execute(`helm ${action} ${release} -n ${ns}`);
      onAction(res.output || res.error || 'Done');
      refetch();
    } catch {
      onAction(`${action} failed`);
    }
  };

  if (isLoading) return <div className="animate-pulse text-slate-500 text-sm py-4">Loading...</div>;

  return (
    <div className="k-card">
      <div className="relative mb-3">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
        <input className="w-full h-8 pl-9 pr-3 text-sm bg-[#060d1f] border border-[rgba(99,102,241,0.15)] rounded-lg text-slate-300 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500/40" placeholder="Filter releases..." value={filter} onChange={e => setFilter(e.target.value)} />
      </div>
      <table className="k-table">
        <thead><tr><th>Name</th><th>Chart</th><th>Version</th><th>Status</th><th>Updated</th><th>Actions</th></tr></thead>
        <tbody>
          {items.map(r => (
            <tr key={r.name}>
              <td className="font-mono text-xs text-indigo-400">{r.name}</td>
              <td className="text-xs text-slate-400">{r.chart}</td>
              <td className="text-xs font-mono">{r.version}</td>
              <td><span className={cn('kyma-badge text-[10px]', statusBg(r.status))}>{r.status}</span></td>
              <td className="text-xs text-slate-500">{r.updated}</td>
              <td>
                <div className="flex items-center gap-1">
                  <button onClick={() => doAction('upgrade', r.name)} className="text-slate-500 hover:text-cyan-400" title="Upgrade"><Play size={12} /></button>
                  <button onClick={() => doAction('rollback', r.name)} className="text-slate-500 hover:text-amber-400" title="Rollback"><RotateCcw size={12} /></button>
                  <button onClick={() => doAction('uninstall', r.name)} className="text-slate-500 hover:text-red-400" title="Uninstall"><Trash2 size={12} /></button>
                </div>
              </td>
            </tr>
          ))}
          {items.length === 0 && <tr><td colSpan={6} className="text-center text-slate-500 py-4">No releases</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
