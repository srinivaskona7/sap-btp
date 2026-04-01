import { useClusterStatus, useNodes, useEvents } from '@/hooks/useClusterData';
import { DonutChart } from '@/components/charts/DonutChart';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { RefreshCw, Server, Layers, Box, Activity, Clock, Wifi, Search, Upload } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { formatAge } from '@/lib/utils';

export function ClusterOverview() {
  const { data: status, isLoading } = useClusterStatus();
  const { data: nodesData } = useNodes();
  const { data: eventsData } = useEvents('-all-');
  const queryClient = useQueryClient();
  const [eventFilter, setEventFilter] = useState('');

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <RefreshCw className="h-6 w-6 animate-spin text-accent" />
      </div>
    );
  }

  const connected = status?.connected ?? status?.connection_alive ?? false;
  const clusterName = status?.cluster_name ?? status?.clusterName ?? 'Unknown';
  const cpuPct = status?.avg_cpu_percent ?? status?.cpu_percent ?? 0;
  const memPct = status?.avg_memory_percent ?? status?.memory_percent ?? 0;
  const nodeCount = status?.node_count ?? 0;
  const nsCount = status?.namespace_count ?? 0;
  const podCount = status?.pod_count ?? status?.total_pods ?? 0;
  const runningPods = status?.running_pods ?? 0;
  const latency = status?.latency_ms ?? 0;
  const k8sVersion = status?.k8s_version ?? '';
  const nodes = status?.nodes ?? nodesData?.items ?? [];
  const events = status?.events ?? eventsData?.items ?? [];

  const filteredEvents = events.filter((e: Record<string, unknown>) => {
    if (!eventFilter) return true;
    const term = eventFilter.toLowerCase();
    return (
      String(e.reason || '').toLowerCase().includes(term) ||
      String(e.message || '').toLowerCase().includes(term) ||
      String(e.namespace || '').toLowerCase().includes(term)
    );
  });

  return (
    <div className="flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-accent/10 border border-accent/20 flex items-center justify-center">
            <Server className="h-4 w-4 text-accent" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-kyma-text">Cluster Overview</h1>
            <p className="text-xs text-kyma-muted">{clusterName}</p>
          </div>
          <StatusBadge status={connected ? 'Connected' : 'Disconnected'} />
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm">
            <Upload className="h-3.5 w-3.5" /> Upload YAML
          </Button>
          <Button variant="outline" size="sm" onClick={() => queryClient.invalidateQueries()}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
        </div>
      </div>

      {/* Cluster metadata + modules */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Cluster Metadata</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <span className="text-kyma-muted text-xs">Name</span>
                <p className="text-kyma-text font-medium">{clusterName}</p>
              </div>
              <div>
                <span className="text-kyma-muted text-xs">K8s Version</span>
                <p className="text-kyma-text font-medium">{k8sVersion || 'N/A'}</p>
              </div>
              <div>
                <span className="text-kyma-muted text-xs">Status</span>
                <p><StatusBadge status={connected ? 'Active' : 'Disconnected'} /></p>
              </div>
              <div>
                <span className="text-kyma-muted text-xs">API Latency</span>
                <p className="text-kyma-text font-medium">{latency}ms</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Resource Usage</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-around">
              <DonutChart value={cpuPct} total={100} label="CPU Usage" color="#06b6d4" />
              <DonutChart value={memPct} total={100} label="Memory Usage" color="#8b5cf6" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Metric cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {[
          { label: 'Nodes', value: nodeCount, icon: Server, color: 'text-kyma-cyan', bg: 'bg-kyma-cyan/10' },
          { label: 'Namespaces', value: nsCount, icon: Layers, color: 'text-kyma-violet', bg: 'bg-kyma-violet/10' },
          { label: 'Total Pods', value: podCount, icon: Box, color: 'text-kyma-indigo', bg: 'bg-kyma-indigo/10' },
          { label: 'Running', value: runningPods, icon: Activity, color: 'text-kyma-green', bg: 'bg-kyma-green/10' },
          { label: 'Pending', value: podCount - runningPods, icon: Clock, color: 'text-kyma-amber', bg: 'bg-kyma-amber/10' },
          { label: 'Latency', value: `${latency}ms`, icon: Wifi, color: 'text-kyma-cyan', bg: 'bg-kyma-cyan/10' },
          { label: 'Version', value: k8sVersion || 'N/A', icon: Server, color: 'text-kyma-muted', bg: 'bg-kyma-subtle/10' },
        ].map((m) => (
          <Card key={m.label} className="p-3">
            <div className="flex items-center gap-2.5">
              <div className={`w-9 h-9 rounded-lg ${m.bg} flex items-center justify-center`}>
                <m.icon className={`h-4 w-4 ${m.color}`} />
              </div>
              <div>
                <p className="text-[11px] text-kyma-muted">{m.label}</p>
                <p className="text-lg font-bold text-kyma-text">{m.value}</p>
              </div>
            </div>
          </Card>
        ))}
      </div>

      {/* Nodes table */}
      <Card>
        <CardHeader>
          <CardTitle>Nodes</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Roles</TableHead>
                  <TableHead>CPU</TableHead>
                  <TableHead>Memory</TableHead>
                  <TableHead>Version</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(Array.isArray(nodes) ? nodes : []).map((node: Record<string, unknown>, i: number) => {
                  const name = String(node.name || (node.metadata as Record<string, unknown>)?.name || '');
                  const nodeStatus = String(node.status || 'Unknown');
                  const cpuP = Number(node.cpu_percent || 0);
                  const memP = Number(node.memory_percent || 0);
                  return (
                    <TableRow key={i}>
                      <TableCell className="text-accent-hover font-medium">{name}</TableCell>
                      <TableCell><StatusBadge status={nodeStatus} /></TableCell>
                      <TableCell><Badge variant="muted">{String(node.roles || 'worker')}</Badge></TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2 min-w-[120px]">
                          <Progress value={cpuP} indicatorClassName="bg-kyma-cyan" className="flex-1" />
                          <span className="text-xs text-kyma-muted w-10 text-right">{cpuP}%</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2 min-w-[120px]">
                          <Progress value={memP} indicatorClassName="bg-kyma-violet" className="flex-1" />
                          <span className="text-xs text-kyma-muted w-10 text-right">{memP}%</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">{String(node.version || '')}</TableCell>
                    </TableRow>
                  );
                })}
                {(!Array.isArray(nodes) || nodes.length === 0) && (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-8 text-kyma-subtle">No nodes data</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Events table */}
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle>Recent Events</CardTitle>
          <div className="flex items-center gap-2">
            <Search className="h-3.5 w-3.5 text-kyma-muted" />
            <Input
              placeholder="Filter events..."
              value={eventFilter}
              onChange={(e) => setEventFilter(e.target.value)}
              className="h-7 text-xs w-48"
            />
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-auto max-h-64">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Type</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Object</TableHead>
                  <TableHead>Message</TableHead>
                  <TableHead>Count</TableHead>
                  <TableHead>Age</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredEvents.slice(0, 50).map((ev: Record<string, unknown>, i: number) => (
                  <TableRow key={i}>
                    <TableCell>
                      <Badge variant={ev.type === 'Warning' ? 'warning' : ev.type === 'Normal' ? 'success' : 'muted'}>
                        {String(ev.type || '')}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-medium text-kyma-text">{String(ev.reason || '')}</TableCell>
                    <TableCell className="text-accent-hover">{String(ev.namespace || '')}/{String(ev.name || '')}</TableCell>
                    <TableCell className="max-w-xs truncate">{String(ev.message || '')}</TableCell>
                    <TableCell>{String(ev.count || 1)}</TableCell>
                    <TableCell>{String(ev.age || (ev.lastTimestamp ? formatAge(String(ev.lastTimestamp)) : ''))}</TableCell>
                  </TableRow>
                ))}
                {filteredEvents.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-8 text-kyma-subtle">No events</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
