import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useNamespaces, useClusterStatus } from '@/hooks/useClusterData';
import { cn } from '@/lib/utils';
import { BarChart3, Clock, Search, RefreshCw } from 'lucide-react';
import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PieChart, Pie, Cell } from 'recharts';
import type { Pod } from '@/types';

type TabKey = 'metrics' | 'logs';

export function ObservePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = (searchParams.get('tab') || 'metrics') as TabKey;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <BarChart3 size={18} className="text-indigo-400" />
        <h1 className="text-lg font-bold text-white">Observe</h1>
      </div>

      <div className="flex gap-1 border-b border-[rgba(99,102,241,0.15)]">
        {([
          { key: 'metrics' as const, label: 'Metrics', icon: BarChart3 },
          { key: 'logs' as const, label: 'Log Follow', icon: Clock },
        ]).map(t => (
          <button key={t.key} onClick={() => setSearchParams({ tab: t.key })}
            className={cn('flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors', tab === t.key ? 'border-indigo-500 text-indigo-400' : 'border-transparent text-slate-500 hover:text-slate-300')}>
            <t.icon size={13} />{t.label}
          </button>
        ))}
      </div>

      {tab === 'metrics' && <MetricsPanel />}
      {tab === 'logs' && <LogFollowPanel />}
    </div>
  );
}

function MetricsPanel() {
  const { data: status } = useClusterStatus();
  const cpuPct = status?.avg_cpu_percent ?? 0;
  const memPct = status?.avg_memory_percent ?? 0;
  const nodes = status?.node_resources || [];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="k-card flex flex-col items-center">
          <h3 className="text-sm font-bold text-slate-200 mb-4">CPU Usage</h3>
          <div className="relative w-32 h-32 flex items-center justify-center">
            <PieChart width={128} height={128}>
              <Pie data={[{ v: cpuPct }, { v: 100 - cpuPct }]} cx={64} cy={64} innerRadius={46} outerRadius={60} startAngle={90} endAngle={-270} dataKey="v" strokeWidth={0}>
                <Cell fill="#06b6d4" />
                <Cell fill="rgba(255,255,255,0.06)" />
              </Pie>
            </PieChart>
            <div className="absolute text-center">
              <div className="text-2xl font-black text-white font-mono">{cpuPct}%</div>
              <div className="text-[9px] text-slate-500 uppercase">CPU</div>
            </div>
          </div>
        </div>
        <div className="k-card flex flex-col items-center">
          <h3 className="text-sm font-bold text-slate-200 mb-4">Memory Usage</h3>
          <div className="relative w-32 h-32 flex items-center justify-center">
            <PieChart width={128} height={128}>
              <Pie data={[{ v: memPct }, { v: 100 - memPct }]} cx={64} cy={64} innerRadius={46} outerRadius={60} startAngle={90} endAngle={-270} dataKey="v" strokeWidth={0}>
                <Cell fill="#8b5cf6" />
                <Cell fill="rgba(255,255,255,0.06)" />
              </Pie>
            </PieChart>
            <div className="absolute text-center">
              <div className="text-2xl font-black text-white font-mono">{memPct}%</div>
              <div className="text-[9px] text-slate-500 uppercase">Memory</div>
            </div>
          </div>
        </div>
      </div>

      <div className="k-card">
        <h3 className="section-title">Node Metrics</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {nodes.map((node: { name: string; cpu_percent: number; memory_percent: number }) => (
            <div key={node.name} className="p-3 bg-[#060d1f] rounded-lg">
              <div className="text-xs font-semibold text-white mb-2 truncate">{node.name}</div>
              <div className="flex items-center gap-3">
                <div className="flex-1">
                  <div className="text-[10px] text-slate-500 mb-1">CPU {node.cpu_percent}%</div>
                  <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                    <div className={cn('h-full rounded-full', node.cpu_percent > 80 ? 'bg-red-500' : 'bg-cyan-400')} style={{ width: `${node.cpu_percent}%` }} />
                  </div>
                </div>
                <div className="flex-1">
                  <div className="text-[10px] text-slate-500 mb-1">MEM {node.memory_percent}%</div>
                  <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                    <div className={cn('h-full rounded-full', node.memory_percent > 80 ? 'bg-red-500' : 'bg-purple-400')} style={{ width: `${node.memory_percent}%` }} />
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function LogFollowPanel() {
  const { data: nsData } = useNamespaces();
  const [ns, setNs] = useState('');
  const [selectedPod, setSelectedPod] = useState('');
  const [logs, setLogs] = useState('');
  const [following, setFollowing] = useState(false);
  const intervalRef = useRef<number>();
  const currentNs = ns || (nsData?.items?.[0]?.name ?? '');

  const { data: podsData } = useQuery<{ items: Pod[] }>({
    queryKey: ['pods-log', currentNs],
    queryFn: () => api.pods(currentNs),
    enabled: !!currentNs,
  });

  const pods = podsData?.items || [];

  const fetchLogs = async () => {
    if (!selectedPod) return;
    try {
      const res = await api.podLogs(currentNs, selectedPod, '', 100);
      setLogs(res.logs || 'No logs');
    } catch {
      setLogs('Failed to fetch logs');
    }
  };

  useEffect(() => {
    if (following && selectedPod) {
      fetchLogs();
      intervalRef.current = window.setInterval(fetchLogs, 3000);
    }
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [following, selectedPod, currentNs]);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <select className="h-7 px-2 text-xs bg-[#060d1f] border border-[rgba(99,102,241,0.15)] rounded text-slate-300" value={currentNs} onChange={e => { setNs(e.target.value); setSelectedPod(''); }}>
          <option value="">Select namespace</option>
          {(nsData?.items || []).map((n: { name: string }) => <option key={n.name} value={n.name}>{n.name}</option>)}
        </select>
        <select className="h-7 px-2 text-xs bg-[#060d1f] border border-[rgba(99,102,241,0.15)] rounded text-slate-300" value={selectedPod} onChange={e => setSelectedPod(e.target.value)}>
          <option value="">Select pod</option>
          {pods.map(p => <option key={p.name} value={p.name}>{p.name}</option>)}
        </select>
        <button onClick={() => setFollowing(p => !p)} disabled={!selectedPod}
          className={cn('h-7 px-3 rounded text-xs flex items-center gap-1 disabled:opacity-50', following ? 'bg-red-600 text-white' : 'bg-indigo-600 text-white')}>
          <Clock size={12} /> {following ? 'Stop' : 'Follow'}
        </button>
        <button onClick={fetchLogs} disabled={!selectedPod}
          className="h-7 px-2 bg-white/5 hover:bg-white/10 rounded text-xs text-slate-300 disabled:opacity-50">
          <RefreshCw size={12} />
        </button>
      </div>

      <div className="k-card bg-[#060d1f] min-h-[400px] max-h-[calc(100vh-300px)] overflow-auto">
        {logs ? (
          <pre className="text-xs text-slate-400 font-mono whitespace-pre-wrap">{logs}</pre>
        ) : (
          <div className="text-slate-600 text-sm py-8 text-center">Select a pod and click Follow to stream logs</div>
        )}
      </div>
    </div>
  );
}
