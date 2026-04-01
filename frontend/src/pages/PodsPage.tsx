import { useState } from 'react';
import { usePods } from '@/hooks/useClusterData';
import { useAppStore } from '@/store/useAppStore';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { NamespaceSelect } from '@/components/shared/NamespaceSelect';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Box, RefreshCw, Search, FileText, Terminal } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { formatAge } from '@/lib/utils';
import { api } from '@/lib/api';

export function PodsPage() {
  const { activeNamespace } = useAppStore();
  const ns = activeNamespace || '-all-';
  const { data, isLoading } = usePods(ns);
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState('');
  const [logPod, setLogPod] = useState<Record<string, unknown> | null>(null);
  const [logs, setLogs] = useState('');
  const [logsLoading, setLogsLoading] = useState(false);
  const [execPod, setExecPod] = useState<Record<string, unknown> | null>(null);
  const [execCmd, setExecCmd] = useState('');
  const [execOutput, setExecOutput] = useState('');

  const pods = data?.items || [];
  const filtered = pods.filter((p: Record<string, unknown>) => {
    const meta = (p.metadata || p) as Record<string, unknown>;
    const name = String(meta.name || '');
    return name.toLowerCase().includes(filter.toLowerCase());
  });

  const viewLogs = async (pod: Record<string, unknown>) => {
    setLogPod(pod);
    setLogs('');
    setLogsLoading(true);
    try {
      const meta = (pod.metadata || pod) as Record<string, unknown>;
      const podNs = String(meta.namespace || ns);
      const podName = String(meta.name || '');
      const containers = (pod.spec as Record<string, unknown>)?.containers as Array<Record<string, unknown>> | undefined;
      const container = containers?.[0]?.name ? String(containers[0].name) : '';
      const result = await api.podLogs(podNs, podName, container, 200);
      setLogs(result.logs || result.output || JSON.stringify(result));
    } catch {
      setLogs('Failed to fetch logs');
    }
    setLogsLoading(false);
  };

  const runExec = async () => {
    if (!execPod || !execCmd) return;
    const meta = (execPod.metadata || execPod) as Record<string, unknown>;
    const podNs = String(meta.namespace || ns);
    const podName = String(meta.name || '');
    const containers = (execPod.spec as Record<string, unknown>)?.containers as Array<Record<string, unknown>> | undefined;
    const container = containers?.[0]?.name ? String(containers[0].name) : '';
    try {
      const result = await api.execPod(podNs, podName, container, execCmd);
      setExecOutput(result.output || result.error || JSON.stringify(result));
    } catch {
      setExecOutput('Exec failed');
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-kyma-indigo/10 border border-kyma-indigo/20 flex items-center justify-center">
            <Box className="h-4 w-4 text-kyma-indigo" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-kyma-text">Pods</h1>
            <p className="text-xs text-kyma-muted">{filtered.length} pods</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <NamespaceSelect />
          <Button variant="outline" size="sm" onClick={() => queryClient.invalidateQueries({ queryKey: ['pods'] })}>
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <Card>
        <div className="p-3 border-b border-white/[0.05] flex items-center gap-2">
          <Search className="h-3.5 w-3.5 text-kyma-muted" />
          <Input placeholder="Filter pods..." value={filter} onChange={(e) => setFilter(e.target.value)} className="h-7 text-xs max-w-xs" />
          <span className="text-[11px] text-kyma-muted ml-auto">{filtered.length} items</span>
        </div>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex items-center justify-center py-12"><RefreshCw className="h-5 w-5 animate-spin text-accent" /></div>
          ) : (
            <div className="overflow-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Namespace</TableHead>
                    <TableHead>Ready</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Restarts</TableHead>
                    <TableHead>Node</TableHead>
                    <TableHead>Age</TableHead>
                    <TableHead>Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((pod: Record<string, unknown>, i: number) => {
                    const meta = (pod.metadata || pod) as Record<string, unknown>;
                    const status = pod.status as Record<string, unknown> || {};
                    const spec = pod.spec as Record<string, unknown> || {};
                    const name = String(meta.name || '');
                    const namespace = String(meta.namespace || '');
                    const phase = String(status.phase || pod.phase || 'Unknown');
                    const containerStatuses = (status.containerStatuses || []) as Array<Record<string, unknown>>;
                    const readyCount = containerStatuses.filter((c) => c.ready).length;
                    const totalContainers = containerStatuses.length || ((spec.containers as Array<unknown>) || []).length || 0;
                    const restarts = containerStatuses.reduce((sum, c) => sum + Number(c.restartCount || 0), 0);
                    const created = String(meta.creationTimestamp || '');

                    return (
                      <TableRow key={i}>
                        <TableCell className="text-accent-hover font-medium">{name}</TableCell>
                        <TableCell><Badge variant="muted">{namespace}</Badge></TableCell>
                        <TableCell>
                          <span className={readyCount === totalContainers && totalContainers > 0 ? 'text-kyma-green' : 'text-kyma-amber'}>
                            {readyCount}/{totalContainers}
                          </span>
                        </TableCell>
                        <TableCell><StatusBadge status={phase} /></TableCell>
                        <TableCell className={restarts > 0 ? 'text-kyma-amber font-medium' : ''}>{restarts}</TableCell>
                        <TableCell className="text-xs">{String(spec.nodeName || '-')}</TableCell>
                        <TableCell className="text-xs">{created ? formatAge(created) : '-'}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1">
                            <Button variant="ghost" size="sm" onClick={() => viewLogs(pod)} title="View Logs">
                              <FileText className="h-3.5 w-3.5" />
                            </Button>
                            <Button variant="ghost" size="sm" onClick={() => { setExecPod(pod); setExecOutput(''); setExecCmd(''); }} title="Exec">
                              <Terminal className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {filtered.length === 0 && (
                    <TableRow><TableCell colSpan={8} className="text-center py-8 text-kyma-subtle">No pods found</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Log viewer dialog */}
      <Dialog open={!!logPod} onOpenChange={() => setLogPod(null)}>
        <DialogContent className="max-w-4xl max-h-[80vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="h-4 w-4" />
              Logs: {String((logPod?.metadata as Record<string, unknown>)?.name || '')}
            </DialogTitle>
          </DialogHeader>
          <div className="flex-1 overflow-auto bg-black/40 rounded-lg p-4 font-mono text-xs text-kyma-text whitespace-pre-wrap max-h-[60vh]">
            {logsLoading ? <RefreshCw className="h-4 w-4 animate-spin text-accent" /> : logs || 'No logs available'}
          </div>
        </DialogContent>
      </Dialog>

      {/* Exec dialog */}
      <Dialog open={!!execPod} onOpenChange={() => setExecPod(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Terminal className="h-4 w-4" />
              Exec: {String((execPod?.metadata as Record<string, unknown>)?.name || '')}
            </DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3 p-4">
            <div className="flex items-center gap-2">
              <Input
                placeholder="Command (e.g. ls -la)"
                value={execCmd}
                onChange={(e) => setExecCmd(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && runExec()}
                className="flex-1"
              />
              <Button onClick={runExec} size="sm">Run</Button>
            </div>
            {execOutput && (
              <div className="bg-black/40 rounded-lg p-4 font-mono text-xs text-kyma-text whitespace-pre-wrap max-h-64 overflow-auto">
                {execOutput}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
