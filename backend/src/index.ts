import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import cookie from '@fastify/cookie';
import session from '@fastify/session';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { initTelemetry } from './lib/telemetry.js';
import { clusterRoutes } from './routes/cluster.js';
import { workloadRoutes } from './routes/workloads.js';
import { networkRoutes } from './routes/network.js';
import { storageRoutes } from './routes/storage.js';
import { configRoutes } from './routes/config.js';
import { istioRoutes } from './routes/istio.js';
import { kymaRoutes } from './routes/kyma.js';
import { namespaceRoutes } from './routes/namespaces.js';
import { helmRoutes } from './routes/helm.js';
import { kubeconfigRoutes } from './routes/kubeconfig.js';
import { terminalRoutes } from './routes/terminal.js';
import { authRoutes } from './routes/auth.js';
import { moduleRoutes } from './routes/modules.js';
import { paths } from './lib/kubectl.js';

const PORT = parseInt(process.env.PORT || '8001', 10);
const UI_DIR = path.join(paths.PROJECT_ROOT, 'ui');
const FRONTEND_DIST = path.join(paths.PROJECT_ROOT, 'frontend', 'dist');

async function main() {
  // Initialize OpenTelemetry (non-blocking)
  initTelemetry();

  const app = Fastify({
    logger: {
      transport: {
        target: 'pino-pretty',
        options: { colorize: true },
      },
    },
  });

  // Plugins
  await app.register(cors, { origin: true, credentials: true });
  await app.register(cookie);
  await app.register(session, {
    secret: process.env.SESSION_SECRET || 'kyma-manager-secret-change-in-prod-32chars!!',
    cookie: { secure: false, maxAge: 86_400_000 },
  });

  // Serve React build in production (frontend/dist)
  if (fs.existsSync(FRONTEND_DIST)) {
    await app.register(fastifyStatic, { root: FRONTEND_DIST, prefix: '/', decorateReply: false });
  }

  // Serve static files from ui/ for the legacy SPA
  if (fs.existsSync(UI_DIR)) {
    await app.register(fastifyStatic, {
      root: UI_DIR, prefix: '/ui/', decorateReply: false,
    });
  }

  // Register all API route plugins
  await app.register(clusterRoutes);
  await app.register(workloadRoutes);
  await app.register(networkRoutes);
  await app.register(storageRoutes);
  await app.register(configRoutes);
  await app.register(istioRoutes);
  await app.register(kymaRoutes);
  await app.register(namespaceRoutes);
  await app.register(helmRoutes);
  await app.register(kubeconfigRoutes);
  await app.register(terminalRoutes);
  await app.register(authRoutes);
  await app.register(moduleRoutes);

  // ── Page routes ──────────────────────────────────────────────────────

  // Root: serve ui/index.html or login
  app.get('/', async (_req, reply) => {
    const indexPath = path.join(UI_DIR, 'index.html');
    if (fs.existsSync(indexPath)) {
      reply.header('Content-Type', 'text/html; charset=utf-8');
      reply.header('Cache-Control', 'no-cache');
      return reply.send(fs.readFileSync(indexPath));
    }
    // Fallback to login
    const loginPath = path.join(UI_DIR, 'login.html');
    if (fs.existsSync(loginPath)) {
      reply.header('Content-Type', 'text/html; charset=utf-8');
      return reply.send(fs.readFileSync(loginPath));
    }
    return reply.code(404).send('No index.html found');
  });

  // Dashboard: gated main interface — always read fresh from disk
  app.get('/dashboard', async (req, reply) => {
    const dashboardPath = path.join(UI_DIR, 'dashboard.html');
    if (!fs.existsSync(dashboardPath)) {
      return reply.code(404).send('dashboard.html not found');
    }
    // Auth check: allow if session or BTP authenticated
    const session = req.session as any;
    const sessionAuth = session?.authenticated === true;
    // For dev convenience, allow access if any kubeconfig exists
    if (!sessionAuth) {
      // Redirect to login
      return reply.redirect('/');
    }
    reply.header('Content-Type', 'text/html; charset=utf-8');
    reply.header('Cache-Control', 'no-cache');
    // Read fresh every time (like Python)
    return reply.send(fs.readFileSync(dashboardPath));
  });

  // Static CSS/JS from ui/
  app.get('/css/*', async (req, reply) => {
    const filePath = path.join(UI_DIR, 'css', (req.params as any)['*']);
    if (fs.existsSync(filePath)) {
      reply.header('Content-Type', 'text/css; charset=utf-8');
      reply.header('Cache-Control', 'no-cache');
      return reply.send(fs.readFileSync(filePath));
    }
    return reply.code(404).send('File not found');
  });

  app.get('/js/*', async (req, reply) => {
    const filePath = path.join(UI_DIR, 'js', (req.params as any)['*']);
    if (fs.existsSync(filePath)) {
      reply.header('Content-Type', 'application/javascript; charset=utf-8');
      reply.header('Cache-Control', 'no-cache');
      return reply.send(fs.readFileSync(filePath));
    }
    return reply.code(404).send('File not found');
  });

  // /kubeconfig — direct download
  app.get('/kubeconfig', async (_req, reply) => {
    const candidates = [paths.TOKEN_KUBECONFIG, paths.OIDC_KUBECONFIG, paths.OIDC_KUBECONFIG2];
    const kcFile = candidates.find(f => fs.existsSync(f));
    if (!kcFile) {
      reply.code(404);
      return "No kubeconfig found. Run 'D/L Kubeconfig' or 'download-config' first.";
    }
    reply.header('Content-Type', 'application/x-yaml; charset=utf-8');
    reply.header('Content-Disposition', 'attachment; filename="kubeconfig.yaml"');
    reply.header('Cache-Control', 'no-cache');
    return reply.send(fs.readFileSync(kcFile));
  });

  // Start
  await app.listen({ port: PORT, host: '0.0.0.0' });
  console.log(`\n  BTP Kyma Manager API running on http://0.0.0.0:${PORT}`);
  console.log(`  Dashboard: http://localhost:${PORT}/dashboard\n`);
}

main().catch((e) => {
  console.error('Fatal startup error:', e);
  process.exit(1);
});
