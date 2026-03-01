import { promisify } from 'util';
import { exec } from 'child_process';

const execAsync = promisify(exec);
const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;

function quote(value) {
  const s = String(value ?? '');
  if (!s) return '""';
  if (/^[A-Za-z0-9_./:\\-]+$/.test(s)) return s;
  return `"${s.replace(/"/g, '\\"')}"`;
}

function getSandboxMode() {
  return (process.env.LOCAL_REPO_SANDBOX_MODE || 'tests').toLowerCase();
}

export function isSandboxEnabled() {
  return process.env.LOCAL_REPO_SANDBOX_ENABLED === 'true';
}

export function shouldSandboxWorkCommand() {
  if (!isSandboxEnabled()) return false;
  return getSandboxMode() === 'all';
}

export function shouldSandboxTestCommand() {
  if (!isSandboxEnabled()) return false;
  return ['tests', 'all'].includes(getSandboxMode());
}

/**
 * Run a command inside a disposable Docker container with the repo mounted.
 */
export async function runInDockerSandbox({ repoPath, command, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const image = process.env.LOCAL_REPO_SANDBOX_IMAGE || 'node:20-bookworm-slim';
  const containerWorkdir = process.env.LOCAL_REPO_SANDBOX_WORKDIR || '/workspace';
  const user = process.env.LOCAL_REPO_SANDBOX_USER || '';
  const extraArgs = process.env.LOCAL_REPO_SANDBOX_EXTRA_ARGS || '';

  const userArg = user ? `--user ${quote(user)}` : '';
  const dockerCmd = [
    'docker run --rm',
    `-v ${quote(repoPath)}:${quote(containerWorkdir)}`,
    `-w ${quote(containerWorkdir)}`,
    userArg,
    extraArgs,
    quote(image),
    `sh -lc ${quote(command)}`,
  ]
    .filter(Boolean)
    .join(' ');

  const { stdout, stderr } = await execAsync(dockerCmd, { timeout: timeoutMs });
  return (stdout || stderr || '').trim();
}

