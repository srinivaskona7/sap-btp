import { useState } from 'react';
import Editor from '@monaco-editor/react';
import { FileText, Play, Eye, Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { api } from '@/lib/api';

const defaultYaml = `apiVersion: v1
kind: Pod
metadata:
  name: example-pod
  namespace: default
spec:
  containers:
  - name: nginx
    image: nginx:latest
    ports:
    - containerPort: 80
`;

export function YamlApplyPage() {
  const [yaml, setYaml] = useState(defaultYaml);
  const [output, setOutput] = useState('');
  const [running, setRunning] = useState(false);

  const doAction = async (action: 'apply' | 'dry-run' | 'validate') => {
    setRunning(true);
    setOutput(`Running ${action}...`);
    try {
      let cmd: string;
      if (action === 'apply') cmd = `echo '${yaml.replace(/'/g, "'\\''")}' | kubectl apply -f -`;
      else if (action === 'dry-run') cmd = `echo '${yaml.replace(/'/g, "'\\''")}' | kubectl apply --dry-run=client -f -`;
      else cmd = `echo '${yaml.replace(/'/g, "'\\''")}' | kubectl apply --dry-run=server -f -`;

      const res = await api.execute(cmd);
      setOutput(res.output || res.error || 'Done');
    } catch {
      setOutput('Action failed');
    }
    setRunning(false);
  };

  return (
    <div className="flex flex-col h-[calc(100vh-120px)]">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <FileText size={18} className="text-indigo-400" />
          <h1 className="text-lg font-bold text-white">YAML Apply</h1>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => doAction('validate')} disabled={running}
            className="h-7 px-3 bg-white/5 hover:bg-white/10 rounded text-xs text-slate-300 flex items-center gap-1 disabled:opacity-50">
            <Check size={12} /> Validate
          </button>
          <button onClick={() => doAction('dry-run')} disabled={running}
            className="h-7 px-3 bg-white/5 hover:bg-white/10 rounded text-xs text-slate-300 flex items-center gap-1 disabled:opacity-50">
            <Eye size={12} /> Dry Run
          </button>
          <button onClick={() => doAction('apply')} disabled={running}
            className="h-7 px-3 bg-indigo-600 hover:bg-indigo-500 rounded text-xs text-white flex items-center gap-1 disabled:opacity-50">
            <Play size={12} /> Apply
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 border border-[rgba(99,102,241,0.15)] rounded-xl overflow-hidden">
        <Editor
          height="100%"
          defaultLanguage="yaml"
          value={yaml}
          onChange={v => setYaml(v || '')}
          theme="vs-dark"
          options={{
            minimap: { enabled: false },
            fontSize: 13,
            fontFamily: "'JetBrains Mono', monospace",
            lineNumbers: 'on',
            scrollBeyondLastLine: false,
            padding: { top: 12 },
            renderLineHighlight: 'all',
            tabSize: 2,
          }}
        />
      </div>

      {output && (
        <div className="mt-3 k-card">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] text-slate-500 uppercase font-bold">Output</span>
            <button onClick={() => setOutput('')} className="text-[10px] text-slate-500 hover:text-slate-300">Clear</button>
          </div>
          <pre className="text-xs text-slate-400 font-mono whitespace-pre-wrap bg-[#060d1f] rounded p-3 max-h-40 overflow-auto">{output}</pre>
        </div>
      )}
    </div>
  );
}
