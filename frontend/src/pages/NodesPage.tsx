import { useClusterStatus } from '@/hooks/useClusterData';
import { cn } from '@/lib/utils';
import { Server, RefreshCw } from 'lucide-react';
import type { NodeResource } from '@/types';

export function NodesPage() {
  const { data: status, isLoading, refetch } = useClusterStatus();
  const nodes: NodeResource[] = status?.node_resources || [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Server size={18} className="text-indigo-400" />
          <h1 className="text-lg font-bold text-white">Nodes</h1>
          <span className="text-xs text-slate-500">({nodes.length})</span>
        </div>
        <button onClick={() => refetch()} className="h-7 px-2 bg-white/5 hover:bg-white/10 rounded text-xs text-slate-300 flex items-center gap-1">
          <RefreshCw size={12} />
        </button>
      </div>

      {isLoading ? (
        <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="k-card h-24 animate-pulse bg-white/[0.02]" />)}</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {nodes.map((node: { name: string; cpu_cores: string; cpu_percent: number; memory_bytes: string; memory_percent: number }) => (
            <div key={node.name} className="k-card">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-8 h-8 rounded-lg bg-cyan-500/15 flex items-center justify-center text-cyan-400">
                  <Server size={16} />
                </div>
                <div>
                  <div className="text-sm font-semibold text-white truncate max-w-[200px]">{node.name}</div>
                  <div className="text-[10px] text-slate-500">{node.cpu_cores} cores</div>
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-[10px] text-slate-500 uppercase font-bold">CPU</span>
                    <span className="text-xs font-mono text-slate-300">{node.cpu_percent}%</span>
                  </div>
                  <div className="w-full h-2 bg-white/5 rounded-full overflow-hidden">
                    <div className={cn('h-full rounded-full transition-all', node.cpu_percent > 80 ? 'bg-red-500' : node.cpu_percent > 60 ? 'bg-amber-500' : 'bg-cyan-400')} style={{ width: `${node.cpu_percent}%` }} />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-[10px] text-slate-500 uppercase font-bold">Memory</span>
                    <span className="text-xs font-mono text-slate-300">{node.memory_percent}%</span>
                  </div>
                  <div className="w-full h-2 bg-white/5 rounded-full overflow-hidden">
                    <div className={cn('h-full rounded-full transition-all', node.memory_percent > 80 ? 'bg-red-500' : node.memory_percent > 60 ? 'bg-amber-500' : 'bg-purple-400')} style={{ width: `${node.memory_percent}%` }} />
                  </div>
                  <div className="text-[10px] text-slate-500 mt-1">{node.memory_bytes}</div>
                </div>
              </div>
            </div>
          ))}
          {nodes.length === 0 && <div className="col-span-3 text-center text-slate-500 py-8">No nodes found</div>}
        </div>
      )}
    </div>
  );
}
