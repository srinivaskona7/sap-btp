import { FastifyInstance } from 'fastify';
import { execSync } from 'node:child_process';
import { getHealthData } from '../lib/tfstate.js';
import { kubectlJson, kubectlRaw, getKubectlEnv, getKubeconfigPath, calcAge, findBtp } from '../lib/kubectl.js';

// Background BTP status poller
const _btpAuth: Record<string, any> = { authenticated: false, user: null, global_account: null, subaccount: null, last_check: 0 };
const BTP_CMD = findBtp();

function pollBtpStatus() {
  try {
    const res = execSync(`${BTP_CMD} --format json list accounts/subaccount`, {
      timeout: 15_000, stdio: ['pipe', 'pipe', 'pipe'],
    });
    _btpAuth.authenticated = true;
    _btpAuth.user = 'Active Session';
    _btpAuth.last_check = Date.now() / 1000;
  } catch {
    _btpAuth.authenticated = false;
    _btpAuth.last_check = Date.now() / 1000;
  }
}
setInterval(pollBtpStatus, 30_000);
setTimeout(pollBtpStatus, 2_000);

export async function clusterRoutes(app: FastifyInstance): Promise<void> {

  // GET /health
  app.get('/health', async () => getHealthData());

  // GET /api/btp-status
  app.get('/api/btp-status', async () => ({ ..._btpAuth }));

  // GET /api/k8s-status
  app.get('/api/k8s-status', async () => {
    const kc = getKubeconfigPath();
    if (!kc) return { connected: false };
    const r = kubectlRaw(['version', '--request-timeout=5s']);
    return { connected: r.ok };
  });

  // GET /api/cluster-status
  app.get('/api/cluster-status', async () => {
    const health = getHealthData();
    const env = getKubectlEnv();
    const kc = getKubeconfigPath();
    const clusterState = health.state || 'UNKNOWN';
    const clusterActive = ['OK', 'READY'].includes(clusterState) || clusterState.toUpperCase().includes('PROVISIONED');

    const result: Record<string, any> = {
      cluster_active: clusterActive,
      cluster_state: clusterState,
      cluster_name: health.name || 'N/A',
      api_server: health.api_server,
      dashboard_url: health.dashboard !== 'N/A' ? health.dashboard : null,
      plan: health.plan || 'N/A',
      region: health.region || 'N/A',
      created_date: health.created_date,
      age_days: health.age_days,
      expiry_msg: health.expiry_msg,
      days_left: health.days_left,
      expiry_date: health.expiry_date,
      expiry_datetime: health.expiry_datetime,
      expiry_iso: health.expiry_iso,
      kubeconfig_available: !!kc,
      kubeconfig_type: health.kubeconfig_type,
      connection_alive: false,
      connection_latency_ms: null as number | null,
      kubectl_server_version: null as string | null,
      namespaces: [] as string[],
      node_count: null as number | null,
      node_resources: [] as any[],
      avg_cpu_percent: null as number | null,
      avg_memory_percent: null as number | null,
      last_checked: new Date().toISOString().replace('+00:00', 'Z'),
    };

    if (!kc) return result;

    // Connection check via kubectl version
    try {
      const t0 = Date.now();
      const verResult = kubectlJson(['version'], 15_000);
      const latency = Date.now() - t0;
      if (verResult.data) {
        const srv = (verResult.data as any).serverVersion;
        if (srv) {
          result.connection_alive = true;
          result.connection_latency_ms = latency;
          result.kubectl_server_version = srv.gitVersion || '';
        }
      }
    } catch {}

    // Namespaces
    if (result.connection_alive) {
      try {
        const out = execSync('kubectl get namespaces --no-headers -o custom-columns=NAME:.metadata.name --request-timeout=5s', {
          env, timeout: 15_000, stdio: ['pipe', 'pipe', 'pipe'],
        });
        result.namespaces = out.toString().trim().split('\n').map(l => l.trim()).filter(Boolean);
      } catch {}
    }

    // Node count
    if (result.connection_alive) {
      try {
        const out = execSync('kubectl get nodes --no-headers --request-timeout=5s', {
          env, timeout: 15_000, stdio: ['pipe', 'pipe', 'pipe'],
        });
        result.node_count = out.toString().trim().split('\n').filter(l => l.trim()).length;
      } catch {}
    }

    // CPU / Memory from kubectl top nodes
    if (result.connection_alive) {
      try {
        const out = execSync('kubectl top nodes --no-headers --request-timeout=10s', {
          env, timeout: 20_000, stdio: ['pipe', 'pipe', 'pipe'],
        });
        const nodeResources: any[] = [];
        let totalCpu = 0, totalMem = 0, count = 0;
        for (const line of out.toString().trim().split('\n')) {
          const parts = line.split(/\s+/);
          if (parts.length >= 5) {
            try {
              const cpuPct = parseInt(parts[2].replace('%', ''), 10);
              const memPct = parseInt(parts[4].replace('%', ''), 10);
              nodeResources.push({
                name: parts[0], cpu_cores: parts[1], cpu_percent: cpuPct,
                memory_bytes: parts[3], memory_percent: memPct,
              });
              totalCpu += cpuPct; totalMem += memPct; count++;
            } catch {}
          }
        }
        if (count > 0) {
          result.node_resources = nodeResources;
          result.avg_cpu_percent = Math.round(totalCpu / count);
          result.avg_memory_percent = Math.round(totalMem / count);
        }
      } catch {}
    }

    return result;
  });

  // GET /api/nodes
  app.get('/api/nodes', async () => {
    const r = kubectlJson(['get', 'nodes']);
    const result: Record<string, any> = { nodes: [], error: null };
    if (!r.data) { result.error = r.error; return result; }

    const items = (r.data as any).items || [];
    for (const item of items) {
      const meta = item.metadata || {};
      const status = item.status || {};
      const nodeInfo = status.nodeInfo || {};
      const allocatable = status.allocatable || {};
      const labels = meta.labels || {};

      let nodeStatus = 'Unknown';
      for (const cond of status.conditions || []) {
        if (cond.type === 'Ready') { nodeStatus = cond.status === 'True' ? 'Ready' : 'NotReady'; break; }
      }

      const roles: string[] = [];
      for (const lk of Object.keys(labels)) {
        if (lk.startsWith('node-role.kubernetes.io/')) roles.push(lk.split('/')[1]);
      }

      const conditions = (status.conditions || []).map((c: any) => ({
        type: c.type || '', status: c.status || '', reason: c.reason || '', message: c.message || '',
      }));

      result.nodes.push({
        name: meta.name || '', status: nodeStatus, roles: roles.join(',') || '<none>',
        age: calcAge(meta.creationTimestamp), version: nodeInfo.kubeletVersion || '',
        os: nodeInfo.osImage || '', arch: nodeInfo.architecture || '',
        cpu: allocatable.cpu || '', memory: allocatable.memory || '',
        kernel_version: nodeInfo.kernelVersion || '', container_runtime: nodeInfo.containerRuntimeVersion || '',
        conditions,
      });
    }

    // Add cpu/mem usage from kubectl top nodes
    try {
      const topOut = execSync('kubectl top nodes --no-headers --request-timeout=10s', {
        env: getKubectlEnv(), timeout: 20_000, stdio: ['pipe', 'pipe', 'pipe'],
      });
      const usageMap: Record<string, { cpu_percent: number; memory_percent: number }> = {};
      for (const line of topOut.toString().trim().split('\n')) {
        const parts = line.split(/\s+/);
        if (parts.length >= 5) {
          try {
            usageMap[parts[0]] = {
              cpu_percent: parseInt(parts[2].replace('%', ''), 10),
              memory_percent: parseInt(parts[4].replace('%', ''), 10),
            };
          } catch {}
        }
      }
      for (const node of result.nodes) {
        if (usageMap[node.name]) {
          node.cpu_percent = usageMap[node.name].cpu_percent;
          node.memory_percent = usageMap[node.name].memory_percent;
        }
      }
    } catch {}

    return result;
  });

  // GET /api/events?namespace=<ns>
  app.get<{ Querystring: { namespace?: string } }>('/api/events', async (req) => {
    const ns = req.query.namespace || 'default';
    const args = ns === '-all-' ? ['get', 'events', '--all-namespaces', '--sort-by=.lastTimestamp'] : ['get', 'events', '-n', ns, '--sort-by=.lastTimestamp'];
    const r = kubectlJson(args);
    const result: Record<string, any> = { events: [], error: null };
    if (!r.data) { result.error = r.error; return result; }
    const items = ((r.data as any).items || []).slice(-20).reverse();
    for (const item of items) {
      const meta = item.metadata || {};
      const involved = item.involvedObject || {};
      result.events.push({
        namespace: meta.namespace || ns, name: meta.name || '', reason: item.reason || '',
        message: item.message || '', type: item.type || '', count: item.count || 0,
        last_seen: item.lastTimestamp || '',
        object: `${involved.kind || ''}/${involved.name || ''}`,
      });
    }
    return result;
  });
}
