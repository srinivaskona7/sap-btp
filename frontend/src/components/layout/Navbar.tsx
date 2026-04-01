import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Menu, Cpu, MemoryStick, Terminal, RefreshCw, Play, Settings } from 'lucide-react';

interface NavbarProps {
  onMenuClick: () => void;
}

export function Navbar({ onMenuClick }: NavbarProps) {
  const queryClient = useQueryClient();
  const [cmd, setCmd] = useState('');
  const [cmdOutput, setCmdOutput] = useState('');
  const [running, setRunning] = useState(false);

  const { data: status } = useQuery({
    queryKey: ['cluster-status'],
    queryFn: api.clusterStatus,
    refetchInterval: 30000,
  });

  const connected = status?.connected ?? status?.connection_alive ?? false;
  const clusterName = status?.cluster_name ?? status?.clusterName ?? 'Loading...';
  const cpuPct = status?.avg_cpu_percent ?? status?.cpu_percent ?? 0;
  const memPct = status?.avg_memory_percent ?? status?.memory_percent ?? 0;
  const daysLeft = status?.days_left ?? 0;

  const runCmd = async () => {
    if (!cmd.trim() || running) return;
    setRunning(true);
    setCmdOutput('');
    try {
      const res = await api.execute(cmd.startsWith('kubectl') ? cmd : `kubectl ${cmd}`);
      setCmdOutput(res.output || res.error || 'Done');
    } catch {
      setCmdOutput('Command failed');
    }
    setRunning(false);
  };

  return (
    <>
      <header className="h-[52px] bg-sidebar border-b border-accent/[0.15] flex items-center px-4 gap-3 flex-shrink-0 z-[100]">
        <button onClick={onMenuClick} className="p-1.5 rounded-md hover:bg-accent/15 text-kyma-muted hover:text-accent-hover transition-colors">
          <Menu className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-2.5 flex-shrink-0">
          <div className="w-8 h-8 bg-gradient-to-br from-accent to-kyma-violet rounded-lg flex items-center justify-center shadow-[0_0_14px_rgba(99,102,241,0.4)]">
            <Terminal className="h-3.5 w-3.5 text-white" />
          </div>
          <div className="text-[15px] font-bold text-kyma-text whitespace-nowrap hidden sm:block">
            Kyma<span className="text-accent-hover">Manager</span>
          </div>
        </div>

        <div className="flex items-center gap-2 bg-[rgba(15,25,50,0.8)] border border-accent/25 rounded-full px-3.5 py-1 cursor-pointer hover:border-accent/50 transition-colors">
          <span className={cn('w-2 h-2 rounded-full flex-shrink-0', connected ? 'bg-kyma-green shadow-[0_0_6px_rgba(34,197,94,0.6)]' : 'bg-kyma-red')} />
          <span className="text-xs font-semibold text-kyma-text">{clusterName}</span>
        </div>

        <div className="flex-1" />

        {/* CPU */}
        <div className="hidden md:flex items-center gap-1.5 bg-[rgba(15,25,50,0.6)] border border-white/[0.06] rounded-lg px-2.5 py-1">
          <Cpu className="h-3 w-3 text-kyma-cyan" />
          <span className="text-[11px] font-bold text-kyma-text">{cpuPct}%</span>
          <div className="w-7 h-1 bg-white/10 rounded-full overflow-hidden">
            <div className={cn('h-full rounded-full transition-all duration-500', cpuPct > 80 ? 'bg-kyma-red' : cpuPct > 60 ? 'bg-kyma-amber' : 'bg-kyma-cyan')} style={{ width: `${cpuPct}%` }} />
          </div>
        </div>

        {/* Memory */}
        <div className="hidden md:flex items-center gap-1.5 bg-[rgba(15,25,50,0.6)] border border-white/[0.06] rounded-lg px-2.5 py-1">
          <MemoryStick className="h-3 w-3 text-kyma-violet" />
          <span className="text-[11px] font-bold text-kyma-text">{memPct}%</span>
          <div className="w-7 h-1 bg-white/10 rounded-full overflow-hidden">
            <div className={cn('h-full rounded-full transition-all duration-500', memPct > 80 ? 'bg-kyma-red' : memPct > 60 ? 'bg-kyma-amber' : 'bg-kyma-violet')} style={{ width: `${memPct}%` }} />
          </div>
        </div>

        {/* Expiry */}
        {daysLeft > 0 && (
          <span className={cn('text-[11px] font-semibold px-2.5 py-1 rounded-xl border',
            daysLeft <= 3 ? 'bg-kyma-red/10 text-kyma-red border-kyma-red/25' :
            daysLeft <= 7 ? 'bg-kyma-amber/10 text-kyma-amber border-kyma-amber/25' :
            'bg-kyma-green/10 text-kyma-green border-kyma-green/25'
          )}>
            {daysLeft}d left
          </span>
        )}

        {/* Quick kubectl */}
        <div className="hidden lg:flex items-center bg-black/30 border border-white/[0.07] rounded-lg overflow-hidden">
          <span className="px-2 text-kyma-subtle text-[11px] font-mono">$</span>
          <input
            value={cmd}
            onChange={(e) => setCmd(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && runCmd()}
            placeholder="kubectl ..."
            className="bg-transparent border-none outline-none text-kyma-text text-xs font-mono py-1.5 pr-2 w-40 placeholder:text-kyma-subtle"
          />
          <button onClick={runCmd} disabled={running} className="bg-accent/20 border-l border-accent/20 text-accent-hover px-2.5 py-1.5 text-[11px] hover:bg-accent/40 transition-colors disabled:opacity-50">
            {running ? <RefreshCw className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
          </button>
        </div>

        <button onClick={() => queryClient.invalidateQueries()} className="text-kyma-muted hover:text-kyma-text transition-colors">
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
        <button className="text-kyma-muted hover:text-kyma-text transition-colors">
          <Settings className="h-3.5 w-3.5" />
        </button>
      </header>

      {cmdOutput && (
        <div className="bg-background border-b border-accent/[0.15] px-4 py-2 max-h-32 overflow-auto">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] text-kyma-subtle uppercase font-bold">Output</span>
            <button onClick={() => setCmdOutput('')} className="text-[10px] text-kyma-subtle hover:text-kyma-text">Clear</button>
          </div>
          <pre className="text-xs text-kyma-muted font-mono whitespace-pre-wrap">{cmdOutput}</pre>
        </div>
      )}
    </>
  );
}
