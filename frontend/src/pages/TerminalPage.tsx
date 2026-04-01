import { useEffect, useRef, useState } from 'react';
import { Terminal as TerminalIcon, Maximize2, Minimize2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export function TerminalPage() {
  const termRef = useRef<HTMLDivElement>(null);
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<{ cmd: string; output: string }[]>([]);
  const [running, setRunning] = useState(false);
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const [fullscreen, setFullscreen] = useState(false);
  const outputRef = useRef<HTMLDivElement>(null);

  const runCommand = async () => {
    const cmd = input.trim();
    if (!cmd || running) return;
    setInput('');
    setRunning(true);
    setCmdHistory(prev => [cmd, ...prev]);
    setHistIdx(-1);

    setHistory(prev => [...prev, { cmd, output: '' }]);

    try {
      const res = await fetch('/api/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: cmd }),
      });
      const data = await res.json();
      setHistory(prev => {
        const updated = [...prev];
        updated[updated.length - 1] = { cmd, output: data.output || data.error || 'No output' };
        return updated;
      });
    } catch {
      setHistory(prev => {
        const updated = [...prev];
        updated[updated.length - 1] = { cmd, output: 'Command failed' };
        return updated;
      });
    }
    setRunning(false);
  };

  const handleKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      runCommand();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (cmdHistory.length > 0) {
        const newIdx = Math.min(histIdx + 1, cmdHistory.length - 1);
        setHistIdx(newIdx);
        setInput(cmdHistory[newIdx]);
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (histIdx > 0) {
        const newIdx = histIdx - 1;
        setHistIdx(newIdx);
        setInput(cmdHistory[newIdx]);
      } else {
        setHistIdx(-1);
        setInput('');
      }
    }
  };

  useEffect(() => {
    outputRef.current?.scrollTo(0, outputRef.current.scrollHeight);
  }, [history]);

  return (
    <div className={cn('flex flex-col', fullscreen ? 'fixed inset-0 z-50 bg-[#060d1f] p-4' : 'h-[calc(100vh-120px)]')}>
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <TerminalIcon size={18} className="text-indigo-400" />
          <h1 className="text-lg font-bold text-white">Terminal</h1>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setHistory([])} className="h-7 px-2 text-xs text-slate-400 hover:text-white bg-white/5 rounded">Clear</button>
          <button onClick={() => setFullscreen(p => !p)} className="text-slate-400 hover:text-white">
            {fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
        </div>
      </div>

      <div ref={outputRef} className="flex-1 bg-[#060d1f] border border-[rgba(99,102,241,0.15)] rounded-xl p-4 overflow-auto font-mono text-sm">
        {history.length === 0 && (
          <div className="text-slate-600 mb-2">
            Welcome to BTP Kyma Manager Terminal. Type kubectl, helm, or manage.sh commands.
          </div>
        )}
        {history.map((entry, i) => (
          <div key={i} className="mb-3">
            <div className="flex items-center gap-2 text-emerald-400">
              <span className="text-slate-600">$</span>
              <span>{entry.cmd}</span>
            </div>
            {entry.output && (
              <pre className="text-slate-400 whitespace-pre-wrap mt-1 text-xs leading-relaxed">{entry.output}</pre>
            )}
          </div>
        ))}
        {running && <div className="text-slate-500 animate-pulse">Running...</div>}
      </div>

      <div className="mt-2 flex items-center gap-2">
        <span className="text-emerald-400 font-mono text-sm">$</span>
        <input
          ref={termRef as unknown as React.RefObject<HTMLInputElement>}
          className="flex-1 h-9 px-3 bg-[#0d1b2e] border border-[rgba(99,102,241,0.15)] rounded-lg text-slate-200 font-mono text-sm placeholder:text-slate-600 focus:outline-none focus:border-indigo-500/40"
          placeholder="Enter command... (kubectl, helm, bash)"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={handleKey}
          autoFocus
        />
        <button
          onClick={runCommand}
          disabled={running}
          className="h-9 px-4 bg-indigo-600 hover:bg-indigo-500 rounded-lg text-sm text-white font-medium disabled:opacity-50"
        >
          Run
        </button>
      </div>
    </div>
  );
}
