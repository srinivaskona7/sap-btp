import { useState } from 'react';
import { CloudCog, Play, AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useSearchParams } from 'react-router-dom';

export function TerraformPage() {
  const [searchParams] = useSearchParams();
  const action = searchParams.get('action') || 'plan';
  const [output, setOutput] = useState('');
  const [running, setRunning] = useState(false);

  const runAction = async (tfAction: string) => {
    setRunning(true);
    setOutput(`Running terraform ${tfAction}...`);
    try {
      const res = await fetch('/api/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: `cd terraform && terraform ${tfAction}` }),
      });
      const data = await res.json();
      setOutput(data.output || data.error || 'Done');
    } catch {
      setOutput('Terraform action failed');
    }
    setRunning(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <CloudCog size={18} className="text-indigo-400" />
        <h1 className="text-lg font-bold text-white">Terraform</h1>
      </div>

      <div className="flex gap-3">
        <button onClick={() => runAction('plan')} disabled={running}
          className={cn('h-9 px-4 rounded-lg text-sm font-medium flex items-center gap-2 disabled:opacity-50', action === 'plan' ? 'bg-indigo-600 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10')}>
          <Play size={14} /> Plan
        </button>
        <button onClick={() => runAction('apply -auto-approve')} disabled={running}
          className={cn('h-9 px-4 rounded-lg text-sm font-medium flex items-center gap-2 disabled:opacity-50', action === 'apply' ? 'bg-emerald-600 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10')}>
          <Play size={14} /> Apply
        </button>
        <button onClick={() => runAction('destroy -auto-approve')} disabled={running}
          className={cn('h-9 px-4 rounded-lg text-sm font-medium flex items-center gap-2 disabled:opacity-50', 'bg-white/5 text-red-400 hover:bg-red-500/10 border border-red-500/20')}>
          <AlertTriangle size={14} /> Destroy
        </button>
      </div>

      <div className="k-card bg-[#060d1f] min-h-[400px] max-h-[calc(100vh-250px)] overflow-auto">
        {output ? (
          <pre className="text-xs text-slate-400 font-mono whitespace-pre-wrap">{output}</pre>
        ) : (
          <div className="text-slate-600 text-sm py-8 text-center">Select a Terraform action to run</div>
        )}
        {running && <div className="text-indigo-400 animate-pulse text-sm mt-2">Running...</div>}
      </div>
    </div>
  );
}
