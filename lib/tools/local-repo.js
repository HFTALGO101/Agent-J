import fs from 'fs';
import path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import { runInDockerSandbox, shouldSandboxTestCommand, shouldSandboxWorkCommand } from './sandbox.js';

const execAsync = promisify(exec);
const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;

const BUILTIN_BLOCKED_PATTERNS = [
  'rm -rf /',
  'rm -rf ~',
  'mkfs',
  'shutdown',
  'reboot',
  'halt',
  ':(){',
  'git reset --hard',
  'git clean -fd',
  'dd if=',
  'format c:',
];

function parseCsvEnv(name) {
  return (process.env[name] || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function sanitizeBranchPart(input) {
  return String(input || '')
    .toLowerCase()
    .replace(/[^a-z0-9/_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'task';
}

function buildBranchName(prefix = 'ai/refactor') {
  const stamp = new Date().toISOString().slice(0, 10);
  return `${sanitizeBranchPart(prefix)}-${stamp}`;
}

function isSafeBranchName(name) {
  return /^[A-Za-z0-9._/-]+$/.test(name || '');
}

async function run(command, cwd) {
  const { stdout, stderr } = await execAsync(command, { cwd, timeout: DEFAULT_TIMEOUT_MS });
  return (stdout || stderr || '').trim();
}

async function runRepoCommand(command, cwd, { sandbox = false } = {}) {
  if (sandbox) {
    return runInDockerSandbox({ repoPath: cwd, command, timeoutMs: DEFAULT_TIMEOUT_MS });
  }
  return run(command, cwd);
}

function isAllowedLocalRepoPath(repoPath) {
  const roots = parseCsvEnv('LOCAL_REPO_ALLOWED_ROOTS');
  if (roots.length === 0) return true;

  const resolved = path.resolve(repoPath);
  return roots.some((root) => {
    const resolvedRoot = path.resolve(root);
    return resolved === resolvedRoot || resolved.startsWith(`${resolvedRoot}${path.sep}`);
  });
}

function getCommandPolicyError(command, label) {
  const cmd = String(command || '').trim();
  if (!cmd) return `${label} is required`;

  const lowered = cmd.toLowerCase();
  const blocked = [...BUILTIN_BLOCKED_PATTERNS, ...parseCsvEnv('LOCAL_REPO_BLOCKED_COMMAND_PATTERNS').map((s) => s.toLowerCase())];
  for (const pattern of blocked) {
    if (pattern && lowered.includes(pattern)) {
      return `${label} contains blocked pattern: ${pattern}`;
    }
  }

  const allowedPrefixes = parseCsvEnv('LOCAL_REPO_ALLOWED_COMMAND_PREFIXES');
  if (allowedPrefixes.length > 0) {
    const ok = allowedPrefixes.some((prefix) => cmd.startsWith(prefix));
    if (!ok) {
      return `${label} must start with one of LOCAL_REPO_ALLOWED_COMMAND_PREFIXES`;
    }
  }

  return null;
}

export function getLocalRepoPolicyError(action) {
  const repoPath = action.repo_path;
  const workCommand = action.work_command;
  const testCommand = action.test_command || '';
  const requireTests = process.env.LOCAL_REPO_REQUIRE_TESTS !== 'false';

  if (!repoPath || !workCommand) {
    return 'local_repo action requires repo_path and work_command';
  }

  const absRepoPath = path.resolve(repoPath);
  if (!fs.existsSync(absRepoPath)) {
    return `Repo path does not exist: ${absRepoPath}`;
  }
  if (!fs.existsSync(path.join(absRepoPath, '.git'))) {
    return `Not a git repository: ${absRepoPath}`;
  }
  if (!isAllowedLocalRepoPath(absRepoPath)) {
    return 'repo_path is outside LOCAL_REPO_ALLOWED_ROOTS';
  }

  const workErr = getCommandPolicyError(workCommand, 'work_command');
  if (workErr) return workErr;

  if (requireTests && !testCommand) {
    return 'test_command is required unless LOCAL_REPO_REQUIRE_TESTS=false';
  }
  if (testCommand) {
    const testErr = getCommandPolicyError(testCommand, 'test_command');
    if (testErr) return testErr;
  }

  if (action.branch_name && !isSafeBranchName(action.branch_name)) {
    return 'branch_name contains invalid characters';
  }
  if (action.base_branch && !isSafeBranchName(action.base_branch)) {
    return 'base_branch contains invalid characters';
  }

  return null;
}

/**
 * Safe local repo automation:
 * 1) create/switch branch
 * 2) run work command
 * 3) run tests
 * 4) commit changes
 * 5) optional push + PR
 */
export async function runLocalRepoTask(action) {
  const policyError = getLocalRepoPolicyError(action);
  if (policyError) {
    throw new Error(policyError);
  }

  const absRepoPath = path.resolve(action.repo_path);
  const workCommand = action.work_command;
  const testCommand = action.test_command || '';
  const branchPrefix = action.branch_prefix || 'ai/refactor';
  const branchName = action.branch_name || buildBranchName(branchPrefix);
  const baseBranch = action.base_branch || '';
  const commitMessage = action.commit_message || `chore: automated update (${new Date().toISOString().slice(0, 10)})`;
  const shouldPush = action.push === true;
  const shouldOpenPr = action.open_pr === true;

  const currentBranch = await run('git rev-parse --abbrev-ref HEAD', absRepoPath);

  try {
    if (baseBranch) {
      await run(`git checkout ${baseBranch}`, absRepoPath);
      await run('git pull --ff-only', absRepoPath);
    }

    await run(`git checkout -B ${branchName}`, absRepoPath);
    await runRepoCommand(workCommand, absRepoPath, { sandbox: shouldSandboxWorkCommand() });

    if (testCommand) {
      await runRepoCommand(testCommand, absRepoPath, { sandbox: shouldSandboxTestCommand() });
    }

    const status = await run('git status --porcelain', absRepoPath);
    if (!status) {
      return `local_repo: no changes to commit on branch ${branchName}`;
    }

    await run('git add -A', absRepoPath);
    await run(`git commit -m "${commitMessage.replace(/"/g, '\\"')}"`, absRepoPath);

    if (shouldPush) {
      await run(`git push -u origin ${branchName}`, absRepoPath);
    }

    if (shouldPush && shouldOpenPr) {
      const prTitle = action.pr_title || commitMessage;
      const prBody = action.pr_body || 'Automated local repo task.';
      await run(
        `gh pr create --title "${prTitle.replace(/"/g, '\\"')}" --body "${prBody.replace(/"/g, '\\"')}" --head ${branchName}`,
        absRepoPath
      );
    }

    return `local_repo: committed on ${branchName}${shouldPush ? ' and pushed' : ''}`;
  } finally {
    // Best-effort restore original branch to avoid leaving the workspace in a surprising state.
    await run(`git checkout ${currentBranch}`, absRepoPath).catch(() => {});
  }
}
