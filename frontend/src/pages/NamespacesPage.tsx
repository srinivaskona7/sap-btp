import { useNamespaces } from '@/hooks/useClusterData';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Layers, RefreshCw, Search } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { formatAge } from '@/lib/utils';

export function NamespacesPage() {
  const { data, isLoading } = useNamespaces();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState('');

  const namespaces = data?.items || [];
  const filtered = namespaces.filter((ns: Record<string, unknown>) => {
    const name = String((ns.metadata as Record<string, unknown>)?.name || ns.name || '');
    return name.toLowerCase().includes(filter.toLowerCase());
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-kyma-violet/10 border border-kyma-violet/20 flex items-center justify-center">
            <Layers className="h-4 w-4 text-kyma-violet" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-kyma-text">Namespaces</h1>
            <p className="text-xs text-kyma-muted">{filtered.length} namespaces</p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={() => queryClient.invalidateQueries({ queryKey: ['namespaces'] })}>
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </Button>
      </div>

      <Card>
        <CardHeader className="flex-row items-center gap-2 py-3">
          <Search className="h-3.5 w-3.5 text-kyma-muted" />
          <Input placeholder="Filter namespaces..." value={filter} onChange={(e) => setFilter(e.target.value)} className="h-7 text-xs max-w-xs" />
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex items-center justify-center py-12"><RefreshCw className="h-5 w-5 animate-spin text-accent" /></div>
          ) : (
            <div className="overflow-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Age</TableHead>
                    <TableHead>Labels</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((ns: Record<string, unknown>, i: number) => {
                    const meta = (ns.metadata || ns) as Record<string, unknown>;
                    const name = String(meta.name || '');
                    const status = String((ns.status as Record<string, unknown>)?.phase || ns.status || 'Active');
                    const created = String(meta.creationTimestamp || '');
                    const labels = meta.labels as Record<string, string> | undefined;
                    return (
                      <TableRow key={i}>
                        <TableCell className="text-accent-hover font-medium">{name}</TableCell>
                        <TableCell><StatusBadge status={status} /></TableCell>
                        <TableCell className="text-xs">{created ? formatAge(created) : '-'}</TableCell>
                        <TableCell className="text-xs max-w-xs truncate text-kyma-subtle">
                          {labels ? Object.entries(labels).slice(0, 3).map(([k, v]) => `${k}=${v}`).join(', ') : '-'}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {filtered.length === 0 && (
                    <TableRow><TableCell colSpan={4} className="text-center py-8 text-kyma-subtle">No namespaces found</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
