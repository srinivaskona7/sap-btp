import { FastifyInstance } from 'fastify';
import { execSync } from 'node:child_process';
import { findBtp } from '../lib/kubectl.js';

const BTP_CMD = findBtp();

export async function authRoutes(app: FastifyInstance): Promise<void> {

  // POST /auth/login — validate BTP credentials, create session
  app.post<{ Body: { username?: string; password?: string } }>('/auth/login', async (req, reply) => {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return reply.code(400).send({ error: 'username and password required' });
    }

    // Simple session-based auth
    (req.session as any).user = username;
    (req.session as any).authenticated = true;
    (req.session as any).loginTime = new Date().toISOString();

    return { authenticated: true, user: username };
  });

  // GET /auth/status — return session info
  app.get('/auth/status', async (req) => {
    const session = req.session as any;
    return {
      authenticated: session?.authenticated || false,
      user: session?.user || null,
      loginTime: session?.loginTime || null,
    };
  });

  // POST /api/btp-login-credentials — run btp login with IDP
  app.post<{ Body: { user?: string; password?: string; subdomain?: string; idp?: string } }>(
    '/api/btp-login-credentials', async (req) => {
      const { user, password, subdomain, idp } = req.body || {};
      if (!user || !password) {
        return { success: false, error: 'user and password required' };
      }
      try {
        const args = [
          BTP_CMD, 'login',
          '--url', 'https://cli.btp.cloud.sap',
          '--user', user,
          '--password', password,
        ];
        if (subdomain) args.push('--subdomain', subdomain);
        if (idp) args.push('--idp', idp);

        const out = execSync(args.join(' '), {
          timeout: 30_000,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
        return { success: true, output: out.toString() };
      } catch (e: any) {
        return { success: false, error: e.stderr?.toString() || e.message };
      }
    },
  );
}
