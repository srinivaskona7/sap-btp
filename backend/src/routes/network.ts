import { FastifyInstance } from 'fastify';
import { kubectlJson, calcAge } from '../lib/kubectl.js';

export async function networkRoutes(app: FastifyInstance): Promise<void> {

  // GET /api/services?namespace=<ns>
  app.get<{ Querystring: { namespace?: string } }>('/api/services', async (req) => {
    const ns = req.query.namespace || 'default';
    const args = ns === '-all-' ? ['get', 'svc', '--all-namespaces'] : ['get', 'svc', '-n', ns];
    const r = kubectlJson(args);
    const result: Record<string, any> = { namespace: ns, items: [], error: null };
    if (!r.data) { result.error = r.error; return result; }
    for (const item of (r.data as any).items || []) {
      const meta = item.metadata || {};
      const spec = item.spec || {};
      result.items.push({
        name: meta.name || '', namespace: meta.namespace || ns,
        type: spec.type || '', clusterIP: spec.clusterIP || '',
        ports: (spec.ports || []).map((p: any) => ({
          port: p.port, targetPort: p.targetPort, protocol: p.protocol || 'TCP',
        })),
        selector: spec.selector || {},
      });
    }
    return result;
  });

  // GET /api/ingresses?namespace=<ns>
  app.get<{ Querystring: { namespace?: string } }>('/api/ingresses', async (req) => {
    const ns = req.query.namespace || 'default';
    const args = ns === '-all-' ? ['get', 'ingress', '--all-namespaces'] : ['get', 'ingress', '-n', ns];
    const r = kubectlJson(args);
    const result: Record<string, any> = { items: [], error: null };
    if (r.notFound) return result;
    if (!r.data) { result.error = r.error; return result; }
    for (const item of (r.data as any).items || []) {
      const m = item.metadata || {};
      const spec = item.spec || {};
      const hosts = (spec.rules || []).map((rule: any) => rule.host || '*');
      result.items.push({
        name: m.name || '', namespace: m.namespace || '',
        class: (m.annotations || {})['kubernetes.io/ingress.class'] || spec.ingressClassName || '\u2014',
        hosts, age: calcAge(m.creationTimestamp),
      });
    }
    return result;
  });

  // GET /api/networkpolicies?namespace=<ns>
  app.get<{ Querystring: { namespace?: string } }>('/api/networkpolicies', async (req) => {
    const ns = req.query.namespace || 'default';
    const args = ns === '-all-' ? ['get', 'networkpolicies', '--all-namespaces'] : ['get', 'networkpolicies', '-n', ns];
    const r = kubectlJson(args);
    const result: Record<string, any> = { items: [], error: null };
    if (r.notFound) return result;
    if (!r.data) { result.error = r.error; return result; }
    for (const item of (r.data as any).items || []) {
      const m = item.metadata || {};
      const spec = item.spec || {};
      result.items.push({
        name: m.name || '', namespace: m.namespace || '', created: m.creationTimestamp,
        podSelector: JSON.stringify(spec.podSelector || {}),
        age: calcAge(m.creationTimestamp),
      });
    }
    return result;
  });
}
