import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useNamespaces } from '@/hooks/useClusterData';
import { Terminal, Play } from 'lucide-react';
import type { Pod } from '@/types';

export function ExecPodPage() {
  const { data: nsData } = useNamespaces();
  const [ns, setNs] = useState('');
  const [selectedPod, setSelectedPod] = useState('');
  const [container, setContainer] = useState('');
  const [command, setCommand] = useState('');
  const [output, setOutput] = useState('');
  const [running, setRunning] = useState(false);
  const [history, setHistory] = useState<{ cmd: string; output: string }[]>([]);

  const currentNs = ns || (nsData?.items?.[0]?.name ?? '');

  const { data: podsData } = useQuery<{ items: Pod[] }>({
    queryKey: ['pods', currentNs],
    queryFn: () => api.pods(currentNs),
    enabled: !!currentNs,
  });

  const pods = podsData?.items || [];
  const selectedPodObj = pods.find(p => p.name === selectedPod);
  const containers = selectedPodObj?.containers?.map(c => c.name) || [];

  const execCommand = async () => {
    if (!selectedPod || !command.trim() || running) return;
    setRunning(true);
    try {
      const res = await api.execPod(currentNs, selectedPod, container || containers[0] || '', command);
      const out = res.output || res.error || 'No output';
      setHistory(prev => [...prev, { cmd: command, output: out }]);
      setOutput(out);
    } catch {
      setHistory(prev => [...prev, { cmd: command, output: 'Exec failed' }]);
      setOutput('Exec failed');
    }
    setCommand('');
    setRunning(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Terminal size={18} className="text-indigo-400" />
        <h1 className="text-lg font-bold text-white">Pod Exec</h1>
      </div>

      <div className="k-card">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
          <div>
            <label className="text-[10px] text-slate-500 uppercase font-bold block mb-1">Namespace</label>
            <select className="w-full h-8 px-2 text-sm bg-[#060d1f] border border-[rgba(99,102,241,0.15)] rounded text-slate-300" value={currentNs} onChange={e => { setNs(e.target.value); setSelectedPod(''); }}>
              <option value="">Select namespace</option>
              {(nsData?.items || []).map((n: { name: string }) => <option key={n.name} value={n.name}>{n.name}</option>)}
            </select>
          </div>
          <div>
            <label className="text-[10px] text-slate-500 uppercase font-bold block mb-1">Pod</label>
            <select className="w-full h-8 px-2 text-sm bg-[#060d1f] border border-[rgba(99,102,241,0.15)] rounded text-slate-300" value={selectedPod} onChange={e => setSelectedPod(e.target.value)}>
              <option value="">Select pod</option>
              {pods.map(p => <option key={p.name} value={p.name}>{p.name}</option>)}
            </select>
          </div>
          <div>
            <label className="text-[10px] text-slate-500 uppercase font-bold block mb-1">Container</label>
            <select className="w-full h-8 px-2 text-sm bg-[#060d1f] border border-[rgba(99,102,241,0.15)] rounded text-slate-300" value={container} onChange={e => setContainer(e.target.value)}>
              {containers.map(c => <option key={c} value={c}>{c}</option>)}
              {containers.length === 0 && <option value="">No containers</option>}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-emerald-400 font-mono text-sm">$</span>
          <input
            className="flex-1 h-9 px-3 bg-[#060d1f] border border-[rgba(99,102,241,0.15)] rounded-lg text-slate-200 font-mono text-sm placeholder:text-slate-600 focus:outline-none focus:border-indigo-500/40"
            placeholder="Enter command..."
            value={command}
            onChange={e => setCommand(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && execCommand()}
          />
          <button onClick={execCommand} disabled={running || !selectedPod}
            className="h-9 px-4 bg-indigo-600 hover:bg-indigo-500 rounded-lg text-sm text-white flex items-center gap-1 disabled:opacity-50">
            <Play size={12} /> Exec
          </button>
        </div>
      </div>

      <div className="k-card bg-[#060d1f] max-h-[calc(100vh-400px)] overflow-auto">
        {history.length === 0 ? (
          <div className="text-slate-600 text-sm py-4 text-center">Select a pod and run a command</div>
        ) : (
          history.map((entry, i) => (
            <div key={i} className="mb-3">
              <div className="flex items-center gap-2 text-emerald-400 font-mono text-sm">
                <span className="text-slate-600">$</span>
                <span>{entry.cmd}</span>
              </div>
              <pre className="text-xs text-slate-400 font-mono whitespace-pre-wrap mt-1">{entry.output}</pre>
            </div>
          ))
        )}
        {running && <div className="text-slate-500 animate-pulse text-sm">Running...</div>}
      </div>
    </div>
  );
}
