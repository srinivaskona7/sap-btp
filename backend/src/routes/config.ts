import { FastifyInstance } from 'fastify';
import { kubectlJson, calcAge } from '../lib/kubectl.js';

export async function configRoutes(app: FastifyInstance): Promise<void> {

  // GET /api/configmaps?namespace=<ns>
  app.get<{ Querystring: { namespace?: string } }>('/api/configmaps', async (req) => {
    const ns = req.query.namespace || 'default';
    const args = ns === '-all-' ? ['get', 'configmaps', '--all-namespaces'] : ['get', 'configmaps', '-n', ns];
    const r = kubectlJson(args);
    const result: Record<string, any> = { namespace: ns, items: [], error: null };
    if (!r.data) { result.error = r.error; return result; }
    for (const item of (r.data as any).items || []) {
      const meta = item.metadata || {};
      result.items.push({
        name: meta.name || '', namespace: meta.namespace || ns,
        dataKeys: Object.keys(item.data || {}), creationTimestamp: meta.creationTimestamp || '',
      });
    }
    return result;
  });

  // GET /api/secrets?namespace=<ns>
  app.get<{ Querystring: { namespace?: string } }>('/api/secrets', async (req) => {
    const ns = req.query.namespace || 'default';
    const args = ns === '-all-' ? ['get', 'secrets', '--all-namespaces'] : ['get', 'secrets', '-n', ns];
    const r = kubectlJson(args);
    const result: Record<string, any> = { namespace: ns, items: [], error: null };
    if (!r.data) { result.error = r.error; return result; }
    for (const item of (r.data as any).items || []) {
      const meta = item.metadata || {};
      result.items.push({
        name: meta.name || '', namespace: meta.namespace || ns,
        type: item.type || '', dataKeys: Object.keys(item.data || {}),
        creationTimestamp: meta.creationTimestamp || '',
      });
    }
    return result;
  });

  // GET /api/serviceaccounts?namespace=<ns>
  app.get<{ Querystring: { namespace?: string } }>('/api/serviceaccounts', async (req) => {
    const ns = req.query.namespace || 'default';
    const args = ns === '-all-' ? ['get', 'serviceaccounts', '--all-namespaces'] : ['get', 'serviceaccounts', '-n', ns];
    const r = kubectlJson(args);
    const result: Record<string, any> = { namespace: ns, items: [], error: null };
    if (!r.data) { result.error = r.error; return result; }
    for (const item of (r.data as any).items || []) {
      const meta = item.metadata || {};
      result.items.push({
        name: meta.name || '', namespace: meta.namespace || ns,
        secrets: (item.secrets || []).map((s: any) => s.name || ''),
        creationTimestamp: meta.creationTimestamp || '',
      });
    }
    return result;
  });

  // GET /api/clusterroles (cluster-scoped)
  app.get('/api/clusterroles', async () => {
    const r = kubectlJson(['get', 'clusterroles']);
    const result: Record<string, any> = { items: [], error: null };
    if (!r.data) { result.error = r.error; return result; }
    for (const item of (r.data as any).items || []) {
      const meta = item.metadata || {};
      result.items.push({
        name: meta.name || '', creationTimestamp: meta.creationTimestamp || '',
        labels: meta.labels || {},
      });
    }
    return result;
  });

  // GET /api/clusterrolebindings (cluster-scoped)
  app.get('/api/clusterrolebindings', async () => {
    const r = kubectlJson(['get', 'clusterrolebindings']);
    const result: Record<string, any> = { items: [], error: null };
    if (!r.data) { result.error = r.error; return result; }
    for (const item of (r.data as any).items || []) {
      const meta = item.metadata || {};
      const roleRef = item.roleRef || {};
      const subjects = item.subjects || [];
      result.items.push({
        name: meta.name || '', roleRefName: roleRef.name || '', roleRefKind: roleRef.kind || '',
        subjects: subjects.map((s: any) => ({ kind: s.kind || '', name: s.name || '', namespace: s.namespace || '' })),
        creationTimestamp: meta.creationTimestamp || '',
      });
    }
    return result;
  });

  // GET /api/roles?namespace=<ns>
  app.get<{ Querystring: { namespace?: string } }>('/api/roles', async (req) => {
    const ns = req.query.namespace || 'default';
    const args = ns === '-all-' ? ['get', 'roles', '--all-namespaces'] : ['get', 'roles', '-n', ns];
    const r = kubectlJson(args);
    const result: Record<string, any> = { items: [], error: null };
    if (!r.data) { result.error = r.error; return result; }
    for (const item of (r.data as any).items || []) {
      const m = item.metadata || {};
      result.items.push({ name: m.name || '', namespace: m.namespace || '', age: calcAge(m.creationTimestamp) });
    }
    return result;
  });

  // GET /api/rolebindings?namespace=<ns>
  app.get<{ Querystring: { namespace?: string } }>('/api/rolebindings', async (req) => {
    const ns = req.query.namespace || 'default';
    const args = ns === '-all-' ? ['get', 'rolebindings', '--all-namespaces'] : ['get', 'rolebindings', '-n', ns];
    const r = kubectlJson(args);
    const result: Record<string, any> = { items: [], error: null };
    if (!r.data) { result.error = r.error; return result; }
    for (const item of (r.data as any).items || []) {
      const m = item.metadata || {};
      result.items.push({
        name: m.name || '', namespace: m.namespace || '',
        role: (item.roleRef || {}).name || '\u2014',
        subjects: (item.subjects || []).map((s: any) => s.name || '\u2014'),
        age: calcAge(m.creationTimestamp),
      });
    }
    return result;
  });

  // GET /api/limitranges?namespace=<ns>
  app.get<{ Querystring: { namespace?: string } }>('/api/limitranges', async (req) => {
    const ns = req.query.namespace || 'default';
    const args = ns === '-all-' ? ['get', 'limitrange', '--all-namespaces'] : ['get', 'limitrange', '-n', ns];
    const r = kubectlJson(args);
    const result: Record<string, any> = { items: [], error: null };
    if (!r.data) { result.error = r.error; return result; }
    for (const item of (r.data as any).items || []) {
      const m = item.metadata || {};
      result.items.push({
        name: m.name || '', namespace: m.namespace || '',
        limits: item.spec?.limits || [], age: calcAge(m.creationTimestamp),
      });
    }
    return result;
  });

  // GET /api/resourcequotas?namespace=<ns>
  app.get<{ Querystring: { namespace?: string } }>('/api/resourcequotas', async (req) => {
    const ns = req.query.namespace || 'default';
    const args = ns === '-all-' ? ['get', 'resourcequota', '--all-namespaces'] : ['get', 'resourcequota', '-n', ns];
    const r = kubectlJson(args);
    const result: Record<string, any> = { items: [], error: null };
    if (!r.data) { result.error = r.error; return result; }
    for (const item of (r.data as any).items || []) {
      const m = item.metadata || {};
      result.items.push({
        name: m.name || '', namespace: m.namespace || '',
        hard: item.status?.hard || {}, used: item.status?.used || {},
        age: calcAge(m.creationTimestamp),
      });
    }
    return result;
  });

  // GET /api/horizontalpodautoscalers?namespace=<ns>
  app.get<{ Querystring: { namespace?: string } }>('/api/horizontalpodautoscalers', async (req) => {
    const ns = req.query.namespace || 'default';
    const args = ns === '-all-' ? ['get', 'hpa', '--all-namespaces'] : ['get', 'hpa', '-n', ns];
    const r = kubectlJson(args);
    const result: Record<string, any> = { items: [], error: null };
    if (r.notFound) return result;
    if (!r.data) { result.error = r.error; return result; }
    for (const item of (r.data as any).items || []) {
      const m = item.metadata || {};
      const spec = item.spec || {};
      const st = item.status || {};
      let targetCpu: number | null = null;
      for (const metric of spec.metrics || []) {
        if (metric.type === 'Resource' && metric.resource?.name === 'cpu') {
          targetCpu = metric.resource?.target?.averageUtilization ?? null;
        }
      }
      result.items.push({
        name: m.name || '', namespace: m.namespace || '', created: m.creationTimestamp,
        minReplicas: spec.minReplicas || 1, maxReplicas: spec.maxReplicas || 1,
        currentReplicas: st.currentReplicas || 0, targetCPU: targetCpu,
        age: calcAge(m.creationTimestamp),
      });
    }
    return result;
  });

  // GET /api/poddisruptionbudgets?namespace=<ns>
  app.get<{ Querystring: { namespace?: string } }>('/api/poddisruptionbudgets', async (req) => {
    const ns = req.query.namespace || 'default';
    const args = ns === '-all-' ? ['get', 'pdb', '--all-namespaces'] : ['get', 'pdb', '-n', ns];
    const r = kubectlJson(args);
    const result: Record<string, any> = { items: [], error: null };
    if (r.notFound) return result;
    if (!r.data) { result.error = r.error; return result; }
    for (const item of (r.data as any).items || []) {
      const m = item.metadata || {};
      const spec = item.spec || {};
      const st = item.status || {};
      result.items.push({
        name: m.name || '', namespace: m.namespace || '', created: m.creationTimestamp,
        minAvailable: spec.minAvailable ?? null, maxUnavailable: spec.maxUnavailable ?? null,
        currentHealthy: st.currentHealthy || 0, desiredHealthy: st.desiredHealthy || 0,
        age: calcAge(m.creationTimestamp),
      });
    }
    return result;
  });

  // GET /api/rbac?namespace=<ns> — combined roles + rolebindings
  app.get<{ Querystring: { namespace?: string } }>('/api/rbac', async (req) => {
    const ns = req.query.namespace || 'default';
    const nsFlag = ns === '-all-' ? ['--all-namespaces'] : ['-n', ns];
    const roles = kubectlJson(['get', 'roles', ...nsFlag]);
    const bindings = kubectlJson(['get', 'rolebindings', ...nsFlag]);
    return {
      roles: ((roles.data as any)?.items || []).length,
      rolebindings: ((bindings.data as any)?.items || []).length,
      error: null,
    };
  });
}
