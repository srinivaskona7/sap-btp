import { FastifyInstance } from 'fastify';
import { kubectlJson, calcAge } from '../lib/kubectl.js';

export async function namespaceRoutes(app: FastifyInstance): Promise<void> {

  // GET /api/namespaces
  app.get('/api/namespaces', async () => {
    const r = kubectlJson(['get', 'namespaces']);
    const result: Record<string, any> = { items: [], error: null };
    if (!r.data) { result.error = r.error; return result; }
    for (const item of (r.data as any).items || []) {
      const meta = item.metadata || {};
      const status = item.status || {};
      result.items.push({
        name: meta.name || '', status: status.phase || 'Active',
        labels: meta.labels || {}, age: calcAge(meta.creationTimestamp),
        created: meta.creationTimestamp || '',
      });
    }
    return result;
  });

  // GET /api/namespace-overview?namespace=<ns> — counts for all resource types
  app.get<{ Querystring: { namespace?: string } }>('/api/namespace-overview', async (req) => {
    const ns = req.query.namespace || 'default';
    const isAll = ns === '-all-';
    const nsFlag = isAll ? ['--all-namespaces'] : ['-n', ns];

    const resources = [
      'pods', 'deployments', 'services', 'statefulsets', 'daemonsets',
      'replicasets', 'configmaps', 'secrets', 'serviceaccounts',
    ];

    const counts: Record<string, number> = {};
    for (const res of resources) {
      const r = kubectlJson(['get', res, ...nsFlag]);
      counts[res] = r.data ? ((r.data as any).items || []).length : 0;
    }

    // Pod phase breakdown
    const podResult = kubectlJson(['get', 'pods', ...nsFlag]);
    let podsRunning = 0, podsPending = 0, podsFailed = 0;
    if (podResult.data) {
      for (const p of (podResult.data as any).items || []) {
        const phase = p.status?.phase || '';
        if (phase === 'Running') podsRunning++;
        else if (phase === 'Pending') podsPending++;
        else if (phase === 'Failed') podsFailed++;
      }
    }

    // Service LoadBalancer count
    let servicesLb = 0;
    const svcResult = kubectlJson(['get', 'services', ...nsFlag]);
    if (svcResult.data) {
      servicesLb = ((svcResult.data as any).items || []).filter(
        (s: any) => s.spec?.type === 'LoadBalancer'
      ).length;
    }

    // PVs (cluster-scoped, only for -all-)
    let pvCount = 0, pvCapacity = '';
    if (isAll) {
      const pvResult = kubectlJson(['get', 'pv']);
      if (pvResult.data) {
        const pvItems = (pvResult.data as any).items || [];
        pvCount = pvItems.length;
        pvCapacity = pvItems.map((p: any) => p.spec?.capacity?.storage || '').filter(Boolean).join(', ');
      }
    }

    return {
      ...counts,
      pods_running: podsRunning,
      pods_pending: podsPending,
      pods_failed: podsFailed,
      services_lb: servicesLb,
      persistentvolumes: pvCount,
      pv_capacity: pvCapacity,
      error: null,
    };
  });
}
