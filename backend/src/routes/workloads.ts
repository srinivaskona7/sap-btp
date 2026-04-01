import { FastifyInstance } from 'fastify';
import { kubectlJson, kubectlRaw, calcAge } from '../lib/kubectl.js';

export async function workloadRoutes(app: FastifyInstance): Promise<void> {

  // GET /api/pods?namespace=<ns>
  app.get<{ Querystring: { namespace?: string } }>('/api/pods', async (req) => {
    const ns = req.query.namespace || 'default';
    const args = ns === '-all-' ? ['get', 'pods', '--all-namespaces'] : ['get', 'pods', '-n', ns];
    const r = kubectlJson(args);
    const result: Record<string, any> = { namespace: ns, pods: [], error: null };
    if (!r.data) { result.error = r.error; return result; }

    for (const item of (r.data as any).items || []) {
      const meta = item.metadata || {};
      const spec = item.spec || {};
      const status = item.status || {};
      const containers = (spec.containers || []).map((c: any) => c.name || '');
      const images = (spec.containers || []).map((c: any) => c.image || '');
      const csList = status.containerStatuses || [];
      const readyCount = csList.filter((c: any) => c.ready).length;
      const totalCount = (spec.containers || []).length;
      const restarts = csList.reduce((s: number, c: any) => s + (c.restartCount || 0), 0);

      let phase = status.phase || 'Unknown';
      for (const cs of csList) {
        const waiting = cs.state?.waiting;
        if (waiting?.reason) { phase = waiting.reason; break; }
      }

      result.pods.push({
        name: meta.name || '', namespace: meta.namespace || ns,
        status: phase, ready: `${readyCount}/${totalCount}`, restarts,
        age: calcAge(status.startTime), node: spec.nodeName || '',
        ip: status.podIP || '', containers, images,
      });
    }
    return result;
  });

  // GET /api/deployments?namespace=<ns>
  app.get<{ Querystring: { namespace?: string } }>('/api/deployments', async (req) => {
    const ns = req.query.namespace || 'default';
    const args = ns === '-all-' ? ['get', 'deployments', '--all-namespaces'] : ['get', 'deployments', '-n', ns];
    const r = kubectlJson(args);
    const result: Record<string, any> = { namespace: ns, items: [], error: null };
    if (!r.data) { result.error = r.error; return result; }
    for (const item of (r.data as any).items || []) {
      const meta = item.metadata || {};
      const spec = item.spec || {};
      const status = item.status || {};
      result.items.push({
        name: meta.name || '', namespace: meta.namespace || ns,
        replicas: spec.replicas || 0, readyReplicas: status.readyReplicas || 0,
        availableReplicas: status.availableReplicas || 0, updatedReplicas: status.updatedReplicas || 0,
        creationTimestamp: meta.creationTimestamp || '',
      });
    }
    return result;
  });

  // GET /api/statefulsets?namespace=<ns>
  app.get<{ Querystring: { namespace?: string } }>('/api/statefulsets', async (req) => {
    const ns = req.query.namespace || 'default';
    const args = ns === '-all-' ? ['get', 'statefulsets', '--all-namespaces'] : ['get', 'statefulsets', '-n', ns];
    const r = kubectlJson(args);
    const result: Record<string, any> = { namespace: ns, items: [], error: null };
    if (!r.data) { result.error = r.error; return result; }
    for (const item of (r.data as any).items || []) {
      const meta = item.metadata || {};
      result.items.push({
        name: meta.name || '', namespace: meta.namespace || ns,
        replicas: item.spec?.replicas || 0, readyReplicas: item.status?.readyReplicas || 0,
        currentReplicas: item.status?.currentReplicas || 0, creationTimestamp: meta.creationTimestamp || '',
      });
    }
    return result;
  });

  // GET /api/daemonsets?namespace=<ns>
  app.get<{ Querystring: { namespace?: string } }>('/api/daemonsets', async (req) => {
    const ns = req.query.namespace || 'default';
    const args = ns === '-all-' ? ['get', 'daemonsets', '--all-namespaces'] : ['get', 'daemonsets', '-n', ns];
    const r = kubectlJson(args);
    const result: Record<string, any> = { namespace: ns, items: [], error: null };
    if (!r.data) { result.error = r.error; return result; }
    for (const item of (r.data as any).items || []) {
      const meta = item.metadata || {};
      const st = item.status || {};
      result.items.push({
        name: meta.name || '', namespace: meta.namespace || ns,
        desiredNumberScheduled: st.desiredNumberScheduled || 0, currentNumberScheduled: st.currentNumberScheduled || 0,
        numberReady: st.numberReady || 0, numberAvailable: st.numberAvailable || 0,
        creationTimestamp: meta.creationTimestamp || '',
      });
    }
    return result;
  });

  // GET /api/replicasets?namespace=<ns>
  app.get<{ Querystring: { namespace?: string } }>('/api/replicasets', async (req) => {
    const ns = req.query.namespace || 'default';
    const args = ns === '-all-' ? ['get', 'replicasets', '--all-namespaces'] : ['get', 'replicasets', '-n', ns];
    const r = kubectlJson(args);
    const result: Record<string, any> = { namespace: ns, items: [], error: null };
    if (!r.data) { result.error = r.error; return result; }
    for (const item of (r.data as any).items || []) {
      const meta = item.metadata || {};
      const ownerRefs = meta.ownerReferences || [];
      result.items.push({
        name: meta.name || '', namespace: meta.namespace || ns,
        replicas: item.spec?.replicas || 0, readyReplicas: item.status?.readyReplicas || 0,
        availableReplicas: item.status?.availableReplicas || 0,
        ownerName: ownerRefs[0]?.name || '', ownerKind: ownerRefs[0]?.kind || '',
        creationTimestamp: meta.creationTimestamp || '',
      });
    }
    return result;
  });

  // GET /api/jobs?namespace=<ns>
  app.get<{ Querystring: { namespace?: string } }>('/api/jobs', async (req) => {
    const ns = req.query.namespace || 'default';
    const args = ns === '-all-' ? ['get', 'jobs', '--all-namespaces'] : ['get', 'jobs', '-n', ns];
    const r = kubectlJson(args);
    const result: Record<string, any> = { items: [], error: null };
    if (!r.data) { result.error = r.error; return result; }
    for (const item of (r.data as any).items || []) {
      const meta = item.metadata || {};
      const st = item.status || {};
      const sp = item.spec || {};
      result.items.push({
        name: meta.name || '', namespace: meta.namespace || '',
        completions: `${st.succeeded || 0}/${sp.completions || 1}`, duration: '\u2014',
        status: st.completionTime ? 'Complete' : (st.active || 0) > 0 ? 'Running' : 'Failed',
        age: calcAge(meta.creationTimestamp),
      });
    }
    return result;
  });

  // GET /api/cronjobs?namespace=<ns>
  app.get<{ Querystring: { namespace?: string } }>('/api/cronjobs', async (req) => {
    const ns = req.query.namespace || 'default';
    const args = ns === '-all-' ? ['get', 'cronjobs', '--all-namespaces'] : ['get', 'cronjobs', '-n', ns];
    const r = kubectlJson(args);
    const result: Record<string, any> = { items: [], error: null };
    if (!r.data) { result.error = r.error; return result; }
    for (const item of (r.data as any).items || []) {
      const meta = item.metadata || {};
      const spec = item.spec || {};
      const st = item.status || {};
      result.items.push({
        name: meta.name || '', namespace: meta.namespace || '', created: meta.creationTimestamp,
        schedule: spec.schedule || '\u2014', lastSchedule: st.lastScheduleTime || '\u2014',
        active: (st.active || []).length, suspended: spec.suspend || false,
        age: calcAge(meta.creationTimestamp),
      });
    }
    return result;
  });

  // GET /api/pod-logs?namespace=<ns>&pod=<name>&container=<c>&lines=<n>
  app.get<{ Querystring: { namespace?: string; pod?: string; container?: string; lines?: string } }>(
    '/api/pod-logs', async (req) => {
      const ns = req.query.namespace || 'default';
      const pod = req.query.pod || '';
      const container = req.query.container || '';
      const lines = Math.min(parseInt(req.query.lines || '100', 10) || 100, 10000).toString();
      if (!pod) return { logs: '', error: 'Missing required parameter: pod' };

      const args = ['logs', '-n', ns, pod, `--tail=${lines}`, '--timestamps=true', '--request-timeout=10s'];
      if (container) args.push('-c', container);
      const r = kubectlRaw(args);
      return { logs: r.ok ? r.stdout : '', error: r.ok ? null : (r.stderr || r.stdout) };
    }
  );
}
