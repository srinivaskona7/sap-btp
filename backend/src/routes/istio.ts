import { FastifyInstance } from 'fastify';
import { kubectlJson } from '../lib/kubectl.js';

export async function istioRoutes(app: FastifyInstance): Promise<void> {

  function istioResource(
    path: string, crd: string,
    mapper: (item: any) => Record<string, any>,
  ) {
    app.get<{ Querystring: { namespace?: string } }>(path, async (req) => {
      const ns = req.query.namespace || 'default';
      const args = ns === '-all-' ? ['get', crd, '--all-namespaces'] : ['get', crd, '-n', ns];
      const r = kubectlJson(args);
      const result: Record<string, any> = { items: [], error: null };
      if (r.notFound) { result.not_found = true; return result; }
      if (!r.data) { result.error = r.error; return result; }
      for (const item of (r.data as any).items || []) {
        result.items.push(mapper(item));
      }
      return result;
    });
  }

  istioResource('/api/istio-virtualservices', 'virtualservices.networking.istio.io', (item) => {
    const m = item.metadata || {};
    const spec = item.spec || {};
    return {
      name: m.name || '', namespace: m.namespace || '', created: m.creationTimestamp,
      hosts: spec.hosts || [], gateways: spec.gateways || [],
    };
  });

  istioResource('/api/istio-destinationrules', 'destinationrules.networking.istio.io', (item) => {
    const m = item.metadata || {};
    return {
      name: m.name || '', namespace: m.namespace || '', created: m.creationTimestamp,
      host: item.spec?.host || '\u2014',
    };
  });

  istioResource('/api/istio-peerauthentications', 'peerauthentications.security.istio.io', (item) => {
    const m = item.metadata || {};
    return {
      name: m.name || '', namespace: m.namespace || '', created: m.creationTimestamp,
      mtlsMode: item.spec?.mtls?.mode || 'STRICT',
    };
  });

  istioResource('/api/istio-authorizationpolicies', 'authorizationpolicies.security.istio.io', (item) => {
    const m = item.metadata || {};
    return {
      name: m.name || '', namespace: m.namespace || '', created: m.creationTimestamp,
      action: item.spec?.action || 'ALLOW',
    };
  });

  istioResource('/api/istio-serviceentries', 'serviceentries.networking.istio.io', (item) => {
    const m = item.metadata || {};
    const spec = item.spec || {};
    return {
      name: m.name || '', namespace: m.namespace || '', created: m.creationTimestamp,
      hosts: spec.hosts || [], ports: spec.ports || [],
    };
  });
}
