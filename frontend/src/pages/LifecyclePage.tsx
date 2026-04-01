import { useState } from 'react';
import { Plus, AlertTriangle, Rocket, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useSearchParams } from 'react-router-dom';

export function LifecyclePage() {
  const [searchParams] = useSearchParams();
  const action = searchParams.get('action') || 'create';
  const [output, setOutput] = useState('');
  const [running, setRunning] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const runAction = async (cmd: string) => {
    setRunning(true);
    setOutput(`Running: ${cmd}...`);
    try {
      const res = await fetch('/api/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: cmd }),
      });
      const data = await res.json();
      setOutput(data.output || data.error || 'Done');
    } catch {
      setOutput('Action failed');
    }
    setRunning(false);
    setConfirmDelete(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Rocket size={18} className="text-indigo-400" />
        <h1 className="text-lg font-bold text-white">Lifecycle</h1>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="k-card">
          <h3 className="section-title">Create Cluster</h3>
          <p className="text-xs text-slate-400 mb-4">Provision a new BTP Kyma cluster using Terraform.</p>
          <button onClick={() => runAction('bash manage.sh create')} disabled={running}
            className="h-9 px-4 bg-indigo-600 hover:bg-indigo-500 rounded-lg text-sm text-white flex items-center gap-2 disabled:opacity-50">
            <Plus size={14} /> Create Cluster
          </button>
        </div>

        <div className="k-card border-red-500/20">
          <h3 className="section-title">Delete All Resources</h3>
          <p className="text-xs text-slate-400 mb-4">Destroy the cluster and all associated resources. This action is irreversible.</p>
          {!confirmDelete ? (
            <button onClick={() => setConfirmDelete(true)} disabled={running}
              className="h-9 px-4 bg-red-600/20 hover:bg-red-600/30 border border-red-500/30 rounded-lg text-sm text-red-400 flex items-center gap-2 disabled:opacity-50">
              <Trash2 size={14} /> Delete All
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <AlertTriangle size={14} className="text-red-400" />
              <span className="text-xs text-red-400">Are you sure?</span>
              <button onClick={() => runAction('bash manage.sh destroy')} className="h-7 px-3 bg-red-600 rounded text-xs text-white">Yes, Delete</button>
              <button onClick={() => setConfirmDelete(false)} className="h-7 px-3 bg-white/5 rounded text-xs text-slate-300">Cancel</button>
            </div>
          )}
        </div>
      </div>

      {output && (
        <div className="k-card bg-[#060d1f] max-h-[calc(100vh-400px)] overflow-auto">
          <pre className="text-xs text-slate-400 font-mono whitespace-pre-wrap">{output}</pre>
          {running && <div className="text-indigo-400 animate-pulse text-sm mt-2">Running...</div>}
        </div>
      )}
    </div>
  );
}
