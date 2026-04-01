import { FastifyInstance } from 'fastify';
import { execSync } from 'node:child_process';
import { getKubectlEnv } from '../lib/kubectl.js';

export async function helmRoutes(app: FastifyInstance): Promise<void> {

  // GET /api/helm-charts — static catalog (matches Python)
  app.get('/api/helm-charts', async () => {
    return [
      { id: 'nginx-ingress', name: 'NGINX Ingress Controller', namespace: 'ingress-nginx', description: 'Kubernetes ingress controller using NGINX', script: 'helm repo add ingress-nginx https://kubernetes.github.io/ingress-nginx && helm repo update && helm install ingress-nginx ingress-nginx/ingress-nginx -n ingress-nginx --create-namespace' },
      { id: 'cert-manager', name: 'Cert Manager', namespace: 'cert-manager', description: 'X.509 certificate management for Kubernetes', script: 'helm repo add jetstack https://charts.jetstack.io && helm repo update && helm install cert-manager jetstack/cert-manager -n cert-manager --create-namespace --set installCRDs=true' },
      { id: 'prometheus', name: 'Prometheus Stack', namespace: 'monitoring', description: 'Full monitoring stack with Grafana', script: 'helm repo add prometheus-community https://prometheus-community.github.io/helm-charts && helm repo update && helm install prometheus prometheus-community/kube-prometheus-stack -n monitoring --create-namespace' },
      { id: 'redis', name: 'Redis (Bitnami)', namespace: 'default', description: 'In-memory data structure store', script: 'helm repo add bitnami https://charts.bitnami.com/bitnami && helm repo update && helm install redis bitnami/redis -n default --set auth.enabled=false' },
      { id: 'grafana', name: 'Grafana', namespace: 'monitoring', description: 'Analytics and monitoring dashboards', script: 'helm repo add grafana https://grafana.github.io/helm-charts && helm repo update && helm install grafana grafana/grafana -n monitoring --create-namespace' },
    ];
  });

  // GET /api/sa-scripts — service account scripts catalog
  app.get('/api/sa-scripts', async () => {
    return [
      { id: 'admin-sa', name: 'Admin Service Account', description: 'Full cluster-admin service account', script: 'kubectl create serviceaccount kyma-admin -n kube-system --dry-run=client -o yaml | kubectl apply -f -\nkubectl create clusterrolebinding kyma-admin-binding --clusterrole=cluster-admin --serviceaccount=kube-system:kyma-admin --dry-run=client -o yaml | kubectl apply -f -' },
      { id: 'readonly-sa', name: 'Read-Only Service Account', description: 'View-only access across all namespaces', script: 'kubectl create serviceaccount kyma-readonly -n default --dry-run=client -o yaml | kubectl apply -f -\nkubectl create clusterrolebinding kyma-readonly-binding --clusterrole=view --serviceaccount=default:kyma-readonly --dry-run=client -o yaml | kubectl apply -f -' },
      { id: 'ci-sa', name: 'CI/CD Service Account', description: 'Service account for CI/CD pipelines', script: 'kubectl create serviceaccount kyma-ci -n default --dry-run=client -o yaml | kubectl apply -f -\nkubectl create clusterrolebinding kyma-ci-binding --clusterrole=edit --serviceaccount=default:kyma-ci --dry-run=client -o yaml | kubectl apply -f -' },
      { id: 'dev-sa', name: 'Developer Service Account', description: 'Namespace-scoped developer access', script: 'kubectl create namespace dev 2>/dev/null || true\nkubectl create serviceaccount kyma-dev -n dev --dry-run=client -o yaml | kubectl apply -f -\nkubectl create rolebinding kyma-dev-binding --clusterrole=edit --serviceaccount=dev:kyma-dev -n dev --dry-run=client -o yaml | kubectl apply -f -' },
    ];
  });

  // GET /api/helm-releases?namespace=<ns>
  app.get<{ Querystring: { namespace?: string } }>('/api/helm-releases', async (req) => {
    const ns = req.query.namespace;
    const nsFlag = ns && ns !== '-all-' ? `-n ${ns}` : '--all-namespaces';
    try {
      const out = execSync(`helm list ${nsFlag} -o json`, {
        env: getKubectlEnv(), timeout: 15_000, stdio: ['pipe', 'pipe', 'pipe'],
      });
      return { items: JSON.parse(out.toString()), error: null };
    } catch (e: any) {
      return { items: [], error: e.stderr?.toString() || e.message };
    }
  });

  // POST /api/helm-install
  app.post<{ Body: { name: string; chart: string; namespace: string; values?: string; createNamespace?: boolean } }>(
    '/api/helm-install', async (req) => {
      const { name, chart, namespace, values, createNamespace } = req.body;
      let cmd = `helm install ${name} ${chart} -n ${namespace}`;
      if (createNamespace) cmd += ' --create-namespace';
      try {
        const out = execSync(cmd, {
          env: getKubectlEnv(), timeout: 120_000,
          stdio: ['pipe', 'pipe', 'pipe'], input: values,
        });
        return { success: true, output: out.toString(), error: null };
      } catch (e: any) {
        return { success: false, output: '', error: e.stderr?.toString() || e.message };
      }
    }
  );

  // POST /api/helm-upgrade
  app.post<{ Body: { name: string; chart: string; namespace: string; values?: string } }>(
    '/api/helm-upgrade', async (req) => {
      const { name, chart, namespace, values } = req.body;
      let cmd = `helm upgrade ${name} ${chart} -n ${namespace}`;
      try {
        const out = execSync(cmd, {
          env: getKubectlEnv(), timeout: 120_000,
          stdio: ['pipe', 'pipe', 'pipe'], input: values,
        });
        return { success: true, output: out.toString(), error: null };
      } catch (e: any) {
        return { success: false, output: '', error: e.stderr?.toString() || e.message };
      }
    }
  );

  // POST /api/helm-rollback
  app.post<{ Body: { name: string; namespace: string; revision?: number } }>(
    '/api/helm-rollback', async (req) => {
      const { name, namespace, revision } = req.body;
      const rev = revision ? ` ${revision}` : '';
      try {
        const out = execSync(`helm rollback ${name}${rev} -n ${namespace}`, {
          env: getKubectlEnv(), timeout: 60_000, stdio: ['pipe', 'pipe', 'pipe'],
        });
        return { success: true, output: out.toString(), error: null };
      } catch (e: any) {
        return { success: false, output: '', error: e.stderr?.toString() || e.message };
      }
    }
  );

  // POST /api/helm-uninstall
  app.post<{ Body: { name: string; namespace: string } }>(
    '/api/helm-uninstall', async (req) => {
      const { name, namespace } = req.body;
      try {
        const out = execSync(`helm uninstall ${name} -n ${namespace}`, {
          env: getKubectlEnv(), timeout: 60_000, stdio: ['pipe', 'pipe', 'pipe'],
        });
        return { success: true, output: out.toString(), error: null };
      } catch (e: any) {
        return { success: false, output: '', error: e.stderr?.toString() || e.message };
      }
    }
  );
}
