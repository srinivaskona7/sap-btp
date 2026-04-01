import { useSearchParams } from 'react-router-dom';
import { useAppStore } from '@/store/useAppStore';
import { useDeployments, useStatefulSets, useDaemonSets, useReplicaSets, useJobs, useCronJobs } from '@/hooks/useClusterData';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { NamespaceSelect } from '@/components/shared/NamespaceSelect';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Container, RefreshCw, Search } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { formatAge } from '@/lib/utils';

function ResourceTable({ items, columns }: { items: Record<string, unknown>[]; columns: { key: string; header: string; render?: (row: Record<string, unknown>) => React.ReactNode }[] }) {
  const [filter, setFilter] = useState('');
  const filtered = items.filter((item) => {
    const meta = (item.metadata || item) as Record<string, unknown>;
    return String(meta.name || '').toLowerCase().includes(filter.toLowerCase());
  });

  return (
    <Card>
      <div className="p-3 border-b border-white/[0.05] flex items-center gap-2">
        <Search className="h-3.5 w-3.5 text-kyma-muted" />
        <Input placeholder="Filter..." value={filter} onChange={(e) => setFilter(e.target.value)} className="h-7 text-xs max-w-xs" />
        <span className="text-[11px] text-kyma-muted ml-auto">{filtered.length} items</span>
      </div>
      <CardContent className="p-0">
        <div className="overflow-auto">
          <Table>
            <TableHeader>
              <TableRow>
                {columns.map((col) => <TableHead key={col.key}>{col.header}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((item, i) => (
                <TableRow key={i}>
                  {columns.map((col) => (
                    <TableCell key={col.key}>
                      {col.render ? col.render(item) : String((item.metadata as Record<string, unknown>)?.[col.key] || item[col.key] || '-')}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
              {filtered.length === 0 && (
                <TableRow><TableCell colSpan={columns.length} className="text-center py-8 text-kyma-subtle">No resources found</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

export function WorkloadsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get('tab') || 'deployments';
  const { activeNamespace } = useAppStore();
  const ns = activeNamespace || '-all-';
  const queryClient = useQueryClient();

  const { data: depsData, isLoading: depsLoading } = useDeployments(ns);
  const { data: stsData } = useStatefulSets(ns);
  const { data: dsData } = useDaemonSets(ns);
  const { data: rsData } = useReplicaSets(ns);
  const { data: jobsData } = useJobs(ns);
  const { data: cronData } = useCronJobs(ns);

  const getMeta = (item: Record<string, unknown>) => (item.metadata || item) as Record<string, unknown>;
  const getStatus = (item: Record<string, unknown>) => (item.status || {}) as Record<string, unknown>;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-kyma-cyan/10 border border-kyma-cyan/20 flex items-center justify-center">
            <Container className="h-4 w-4 text-kyma-cyan" />
          </div>
          <h1 className="text-lg font-semibold text-kyma-text">Workloads</h1>
        </div>
        <div className="flex items-center gap-2">
          <NamespaceSelect />
          <Button variant="outline" size="sm" onClick={() => queryClient.invalidateQueries()}>
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <Tabs value={tab} onValueChange={(v) => setSearchParams({ tab: v })}>
        <TabsList>
          <TabsTrigger value="deployments">Deployments ({depsData?.items?.length || 0})</TabsTrigger>
          <TabsTrigger value="statefulsets">StatefulSets ({stsData?.items?.length || 0})</TabsTrigger>
          <TabsTrigger value="daemonsets">DaemonSets ({dsData?.items?.length || 0})</TabsTrigger>
          <TabsTrigger value="replicasets">ReplicaSets ({rsData?.items?.length || 0})</TabsTrigger>
          <TabsTrigger value="jobs">Jobs ({jobsData?.items?.length || 0})</TabsTrigger>
          <TabsTrigger value="cronjobs">CronJobs ({cronData?.items?.length || 0})</TabsTrigger>
        </TabsList>

        <TabsContent value="deployments">
          {depsLoading ? (
            <div className="flex items-center justify-center py-12"><RefreshCw className="h-5 w-5 animate-spin text-accent" /></div>
          ) : (
            <ResourceTable
              items={depsData?.items || []}
              columns={[
                { key: 'name', header: 'Name', render: (r) => <span className="text-accent-hover font-medium">{String(getMeta(r).name)}</span> },
                { key: 'namespace', header: 'Namespace', render: (r) => String(getMeta(r).namespace || '-') },
                { key: 'ready', header: 'Ready', render: (r) => {
                  const s = getStatus(r);
                  return `${s.readyReplicas || 0}/${(r.spec as Record<string, unknown>)?.replicas || 0}`;
                }},
                { key: 'status', header: 'Status', render: (r) => {
                  const s = getStatus(r);
                  const available = Number(s.availableReplicas || 0);
                  const desired = Number((r.spec as Record<string, unknown>)?.replicas || 0);
                  return <StatusBadge status={available >= desired ? 'Available' : 'Progressing'} />;
                }},
                { key: 'age', header: 'Age', render: (r) => getMeta(r).creationTimestamp ? formatAge(String(getMeta(r).creationTimestamp)) : '-' },
              ]}
            />
          )}
        </TabsContent>

        <TabsContent value="statefulsets">
          <ResourceTable
            items={stsData?.items || []}
            columns={[
              { key: 'name', header: 'Name', render: (r) => <span className="text-accent-hover font-medium">{String(getMeta(r).name)}</span> },
              { key: 'namespace', header: 'Namespace', render: (r) => String(getMeta(r).namespace || '-') },
              { key: 'ready', header: 'Ready', render: (r) => `${getStatus(r).readyReplicas || 0}/${(r.spec as Record<string, unknown>)?.replicas || 0}` },
              { key: 'age', header: 'Age', render: (r) => getMeta(r).creationTimestamp ? formatAge(String(getMeta(r).creationTimestamp)) : '-' },
            ]}
          />
        </TabsContent>

        <TabsContent value="daemonsets">
          <ResourceTable
            items={dsData?.items || []}
            columns={[
              { key: 'name', header: 'Name', render: (r) => <span className="text-accent-hover font-medium">{String(getMeta(r).name)}</span> },
              { key: 'namespace', header: 'Namespace', render: (r) => String(getMeta(r).namespace || '-') },
              { key: 'desired', header: 'Desired', render: (r) => String(getStatus(r).desiredNumberScheduled || 0) },
              { key: 'ready', header: 'Ready', render: (r) => String(getStatus(r).numberReady || 0) },
              { key: 'age', header: 'Age', render: (r) => getMeta(r).creationTimestamp ? formatAge(String(getMeta(r).creationTimestamp)) : '-' },
            ]}
          />
        </TabsContent>

        <TabsContent value="replicasets">
          <ResourceTable
            items={rsData?.items || []}
            columns={[
              { key: 'name', header: 'Name', render: (r) => <span className="text-accent-hover font-medium">{String(getMeta(r).name)}</span> },
              { key: 'namespace', header: 'Namespace', render: (r) => String(getMeta(r).namespace || '-') },
              { key: 'desired', header: 'Desired', render: (r) => String((r.spec as Record<string, unknown>)?.replicas || 0) },
              { key: 'ready', header: 'Ready', render: (r) => String(getStatus(r).readyReplicas || 0) },
              { key: 'age', header: 'Age', render: (r) => getMeta(r).creationTimestamp ? formatAge(String(getMeta(r).creationTimestamp)) : '-' },
            ]}
          />
        </TabsContent>

        <TabsContent value="jobs">
          <ResourceTable
            items={jobsData?.items || []}
            columns={[
              { key: 'name', header: 'Name', render: (r) => <span className="text-accent-hover font-medium">{String(getMeta(r).name)}</span> },
              { key: 'namespace', header: 'Namespace', render: (r) => String(getMeta(r).namespace || '-') },
              { key: 'status', header: 'Status', render: (r) => {
                const s = getStatus(r);
                return <StatusBadge status={s.succeeded ? 'Complete' : s.active ? 'Running' : 'Failed'} />;
              }},
              { key: 'completions', header: 'Completions', render: (r) => `${getStatus(r).succeeded || 0}/${(r.spec as Record<string, unknown>)?.completions || 1}` },
              { key: 'age', header: 'Age', render: (r) => getMeta(r).creationTimestamp ? formatAge(String(getMeta(r).creationTimestamp)) : '-' },
            ]}
          />
        </TabsContent>

        <TabsContent value="cronjobs">
          <ResourceTable
            items={cronData?.items || []}
            columns={[
              { key: 'name', header: 'Name', render: (r) => <span className="text-accent-hover font-medium">{String(getMeta(r).name)}</span> },
              { key: 'namespace', header: 'Namespace', render: (r) => String(getMeta(r).namespace || '-') },
              { key: 'schedule', header: 'Schedule', render: (r) => String((r.spec as Record<string, unknown>)?.schedule || '-') },
              { key: 'suspend', header: 'Suspend', render: (r) => <StatusBadge status={(r.spec as Record<string, unknown>)?.suspend ? 'True' : 'False'} /> },
              { key: 'lastSchedule', header: 'Last Schedule', render: (r) => {
                const lt = getStatus(r).lastScheduleTime;
                return lt ? formatAge(String(lt)) : 'Never';
              }},
              { key: 'age', header: 'Age', render: (r) => getMeta(r).creationTimestamp ? formatAge(String(getMeta(r).creationTimestamp)) : '-' },
            ]}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
