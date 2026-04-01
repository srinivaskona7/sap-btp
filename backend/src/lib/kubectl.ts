import { execSync, spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const PROJECT_ROOT = path.resolve(process.cwd(), '..');
const GEN_DIR = path.join(PROJECT_ROOT, 'generated');
const CLUSTERS_DIR = path.join(os.homedir(), 'Documents', 'clusters');
const TOKEN_KUBECONFIG = path.join(CLUSTERS_DIR, 'trail', 'kubeconfig-token.yaml');
const GEN_TOKEN_KUBECONFIG = path.join(GEN_DIR, 'kubeconfig-token.yaml');
const OIDC_KUBECONFIG = path.join(GEN_DIR, 'kubeconfig.yaml');
const OIDC_KUBECONFIG2 = path.join(GEN_DIR, 'kubeconfig.oidc.yaml');

let _activeKubeconfig: string | null =
  fs.existsSync(TOKEN_KUBECONFIG) ? TOKEN_KUBECONFIG
  : fs.existsSync(GEN_TOKEN_KUBECONFIG) ? GEN_TOKEN_KUBECONFIG
  : null;

// ── Exports ──────────────────────────────────────────────────────────────

export const paths = {
  PROJECT_ROOT, GEN_DIR, CLUSTERS_DIR,
  TOKEN_KUBECONFIG, GEN_TOKEN_KUBECONFIG, OIDC_KUBECONFIG, OIDC_KUBECONFIG2,
} as const;

export function getActiveKubeconfig(): string | null { return _activeKubeconfig; }
export function setActiveKubeconfig(p: string | null): void { _activeKubeconfig = p; }

export function getKubeconfigPath(): string {
  if (_activeKubeconfig && fs.existsSync(_activeKubeconfig)) return _activeKubeconfig;
  if (fs.existsSync(TOKEN_KUBECONFIG)) return TOKEN_KUBECONFIG;
  if (fs.existsSync(GEN_TOKEN_KUBECONFIG)) return GEN_TOKEN_KUBECONFIG;
  if (fs.existsSync(OIDC_KUBECONFIG)) return OIDC_KUBECONFIG;
  if (fs.existsSync(OIDC_KUBECONFIG2)) return OIDC_KUBECONFIG2;
  return process.env.KUBECONFIG || '';
}

export function getKubectlEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  const bypass = 'localhost,127.0.0.1,::1,*.kyma.ondemand.com,*.hana.ondemand.com,*.sap.com,*.btp.cloud.sap,accounts.sap.com';
  for (const k of ['NO_PROXY', 'no_proxy'] as const) {
    const existing = env[k] || '';
    if (!existing.includes(bypass)) {
      env[k] = existing ? `${bypass},${existing}` : bypass;
    }
  }
  const kc = getKubeconfigPath();
  if (kc) env.KUBECONFIG = kc;
  return env;
}

/** Run kubectl with -o json and parse result. Synchronous. */
export function kubectlJson<T = any>(
  args: string[], timeoutMs = 15_000,
): { data: T | null; error: string | null; notFound: boolean } {
  try {
    const cmd = ['kubectl', ...args, '-o', 'json', '--request-timeout=10s'].join(' ');
    const out = execSync(cmd, { env: getKubectlEnv(), timeout: timeoutMs, stdio: ['pipe', 'pipe', 'pipe'] });
    return { data: JSON.parse(out.toString()) as T, error: null, notFound: false };
  } catch (e: any) {
    const stderr: string = e.stderr?.toString() || e.message || '';
    const notFound = /not found|no kind|not recognized|no matches for kind|unable to recognize|does not exist|couldn't find/i.test(stderr);
    return { data: null, error: notFound ? null : stderr.slice(0, 300), notFound };
  }
}

/** Run kubectl and return raw stdout. Synchronous. */
export function kubectlRaw(args: string[], timeoutMs = 30_000): { stdout: string; stderr: string; ok: boolean } {
  try {
    const cmd = ['kubectl', ...args, '--request-timeout=10s'].join(' ');
    const out = execSync(cmd, { env: getKubectlEnv(), timeout: timeoutMs, stdio: ['pipe', 'pipe', 'pipe'] });
    return { stdout: out.toString(), stderr: '', ok: true };
  } catch (e: any) {
    return { stdout: e.stdout?.toString() || '', stderr: e.stderr?.toString() || e.message || '', ok: false };
  }
}

/** Run kubectl with full control: returns { stdout, stderr, returncode }. */
export function kubectlExec(
  args: string[], timeoutMs = 20_000, input?: string,
): { stdout: string; stderr: string; returncode: number } {
  try {
    const out = execSync(['kubectl', ...args].join(' '), {
      env: getKubectlEnv(), timeout: timeoutMs,
      stdio: ['pipe', 'pipe', 'pipe'],
      input: input,
    });
    return { stdout: out.toString(), stderr: '', returncode: 0 };
  } catch (e: any) {
    return { stdout: e.stdout?.toString() || '', stderr: e.stderr?.toString() || e.message || '', returncode: e.status ?? 1 };
  }
}

/** Spawn a streaming child process. */
export function spawnStream(command: string, args: string[], extraEnv?: NodeJS.ProcessEnv, cwd?: string): ChildProcess {
  return spawn(command, args, {
    env: { ...getKubectlEnv(), ...extraEnv },
    cwd: cwd || PROJECT_ROOT,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

/** Convert ISO timestamp to human-readable age string. */
export function calcAge(ts?: string | null): string {
  if (!ts) return '';
  try {
    const secs = Math.floor((Date.now() - new Date(ts).getTime()) / 1000);
    if (secs < 0) return '0s';
    if (secs < 60) return `${secs}s`;
    if (secs < 3600) return `${Math.floor(secs / 60)}m`;
    if (secs < 86400) return `${Math.floor(secs / 3600)}h`;
    return `${Math.floor(secs / 86400)}d`;
  } catch { return ''; }
}

/** Find btp CLI in PATH or known locations. */
export function findBtp(): string {
  const extra = [
    path.join(os.homedir(), 'bin'),
    path.join(os.homedir(), '.local', 'bin'),
    '/usr/local/bin', '/opt/homebrew/bin', '/usr/bin',
  ];
  for (const d of extra) {
    const candidate = path.join(d, 'btp');
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'btp';
}
