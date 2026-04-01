import { FastifyInstance } from 'fastify';
import { spawn, execSync } from 'node:child_process';
import path from 'node:path';
import { getKubectlEnv, spawnStream, paths } from '../lib/kubectl.js';

const MANAGE_SH = path.join(paths.PROJECT_ROOT, 'manage.sh');

export async function terminalRoutes(app: FastifyInstance): Promise<void> {

  // GET /run?action=<action>&arg=<arg> — SSE streaming of manage.sh output
  app.get<{ Querystring: { action?: string; arg?: string } }>('/run', async (req, reply) => {
    const { action, arg } = req.query;
    if (!action) {
      return reply.code(400).send({ error: 'action parameter required' });
    }

    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const args = [MANAGE_SH, action];
    if (arg) args.push(arg);

    const child = spawn('bash', args, {
      env: getKubectlEnv(),
      cwd: paths.PROJECT_ROOT,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    child.stdout.on('data', (buf: Buffer) => {
      const lines = buf.toString().split('\n');
      for (const line of lines) {
        if (line) reply.raw.write(`data: ${JSON.stringify({ line })}\n\n`);
      }
    });

    child.stderr.on('data', (buf: Buffer) => {
      const lines = buf.toString().split('\n');
      for (const line of lines) {
        if (line) reply.raw.write(`data: ${JSON.stringify({ line, stderr: true })}\n\n`);
      }
    });

    child.on('close', (code) => {
      reply.raw.write(`data: ${JSON.stringify({ done: true, exitCode: code })}\n\n`);
      reply.raw.end();
    });

    child.on('error', (e) => {
      reply.raw.write(`data: ${JSON.stringify({ error: e.message, done: true })}\n\n`);
      reply.raw.end();
    });

    // Clean up if client disconnects
    req.raw.on('close', () => {
      child.kill('SIGTERM');
    });
  });

  // POST /api/execute — sync command execution via manage.sh
  app.post<{ Body: { command: string; arg?: string } }>('/api/execute', async (req) => {
    const { command, arg } = req.body;
    if (!command) return { output: '', error: 'command is required' };

    try {
      const args = [MANAGE_SH, command];
      if (arg) args.push(arg);
      const out = execSync(`bash ${args.join(' ')}`, {
        env: getKubectlEnv(),
        cwd: paths.PROJECT_ROOT,
        timeout: 60_000,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      return { output: out.toString(), error: null };
    } catch (e: any) {
      return { output: e.stdout?.toString() || '', error: e.stderr?.toString() || e.message };
    }
  });

  // POST /api/exec-pod — kubectl exec in pod
  app.post<{ Body: { namespace: string; pod: string; container?: string; command: string } }>(
    '/api/exec-pod', async (req) => {
      const { namespace, pod, container, command } = req.body;
      if (!namespace || !pod || !command) {
        return { output: '', error: 'namespace, pod, and command are required' };
      }
      try {
        const args = ['exec', pod, '-n', namespace];
        if (container) args.push('-c', container);
        args.push('--', ...command.split(/\s+/));
        const out = execSync(`kubectl ${args.join(' ')}`, {
          env: getKubectlEnv(),
          timeout: 30_000,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
        return { output: out.toString(), error: null };
      } catch (e: any) {
        return { output: e.stdout?.toString() || '', error: e.stderr?.toString() || e.message };
      }
    },
  );

  // POST /api/create-pod — create pod from YAML
  app.post<{ Body: { yaml: string; namespace?: string } }>('/api/create-pod', async (req) => {
    const { yaml, namespace } = req.body;
    if (!yaml) return { output: '', error: 'yaml is required' };
    try {
      const args = ['apply', '-f', '-'];
      if (namespace) args.push('-n', namespace);
      const out = execSync(`kubectl ${args.join(' ')}`, {
        env: getKubectlEnv(),
        timeout: 15_000,
        input: yaml,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      return { output: out.toString(), error: null };
    } catch (e: any) {
      return { output: '', error: e.stderr?.toString() || e.message };
    }
  });
}
