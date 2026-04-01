import { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  getKubeconfigPath, setActiveKubeconfig, getActiveKubeconfig, paths,
} from '../lib/kubectl.js';

export async function kubeconfigRoutes(app: FastifyInstance): Promise<void> {

  // GET /api/kubeconfig-info — list available kubeconfig files
  app.get('/api/kubeconfig-info', async () => {
    const files: { path: string; type: string; active: boolean }[] = [];
    const active = getKubeconfigPath();

    const candidates = [
      { p: paths.TOKEN_KUBECONFIG, type: 'token' },
      { p: paths.GEN_TOKEN_KUBECONFIG, type: 'token' },
      { p: paths.OIDC_KUBECONFIG, type: 'oidc' },
      { p: paths.OIDC_KUBECONFIG2, type: 'oidc' },
    ];

    // Also scan ~/Documents/clusters/ for additional kubeconfigs
    const clustersDir = path.join(os.homedir(), 'Documents', 'clusters');
    if (fs.existsSync(clustersDir)) {
      try {
        const entries = fs.readdirSync(clustersDir, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.isDirectory()) {
            const dir = path.join(clustersDir, entry.name);
            for (const f of fs.readdirSync(dir)) {
              if (f.includes('kubeconfig') && f.endsWith('.yaml')) {
                const fullPath = path.join(dir, f);
                candidates.push({ p: fullPath, type: f.includes('token') ? 'token' : 'oidc' });
              }
            }
          }
        }
      } catch { /* ignore */ }
    }

    for (const { p, type } of candidates) {
      if (fs.existsSync(p)) {
        files.push({ path: p, type, active: p === active });
      }
    }

    return { active, files, error: null };
  });

  // GET /api/kubeconfig-content — return active kubeconfig YAML (sanitized)
  app.get('/api/kubeconfig-content', async () => {
    const kc = getKubeconfigPath();
    if (!kc || !fs.existsSync(kc)) {
      return { content: '', error: 'No active kubeconfig' };
    }
    try {
      let content = fs.readFileSync(kc, 'utf-8');
      // Sanitize tokens/passwords
      content = content.replace(/(token:\s*).+/g, '$1<REDACTED>');
      content = content.replace(/(password:\s*).+/g, '$1<REDACTED>');
      content = content.replace(/(client-secret:\s*).+/g, '$1<REDACTED>');
      return { content, path: kc, error: null };
    } catch (e: any) {
      return { content: '', error: e.message };
    }
  });

  // POST /api/set-kubeconfig — set active kubeconfig path
  app.post<{ Body: { path: string } }>('/api/set-kubeconfig', async (req) => {
    const kcPath = req.body.path;
    if (!kcPath) return { error: 'path is required' };
    if (!fs.existsSync(kcPath)) return { error: `File not found: ${kcPath}` };
    setActiveKubeconfig(kcPath);
    return { active: kcPath, error: null };
  });

  // POST /api/save-kubeconfig — save pasted kubeconfig content to file
  app.post<{ Body: { content: string; filename?: string } }>('/api/save-kubeconfig', async (req) => {
    const { content, filename } = req.body;
    if (!content) return { error: 'content is required' };
    const fname = filename || 'kubeconfig-uploaded.yaml';
    const dest = path.join(paths.GEN_DIR, fname);
    try {
      fs.mkdirSync(paths.GEN_DIR, { recursive: true });
      fs.writeFileSync(dest, content, 'utf-8');
      setActiveKubeconfig(dest);
      return { path: dest, error: null };
    } catch (e: any) {
      return { error: e.message };
    }
  });

  // GET /api/download/kubeconfig — download active kubeconfig
  app.get('/api/download/kubeconfig', async (_req, reply) => {
    const kc = getKubeconfigPath();
    if (!kc || !fs.existsSync(kc)) {
      return reply.code(404).send({ error: 'No active kubeconfig' });
    }
    const content = fs.readFileSync(kc);
    return reply
      .header('Content-Type', 'application/x-yaml')
      .header('Content-Disposition', `attachment; filename="${path.basename(kc)}"`)
      .send(content);
  });
}
