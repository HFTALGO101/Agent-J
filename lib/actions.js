import { exec } from 'child_process';
import { promisify } from 'util';
import { createJob } from './tools/create-job.js';
import { runLocalRepoTask } from './tools/local-repo.js';

const execAsync = promisify(exec);

/**
 * Execute a single action.
 * @param {Object} action - { type, job, command, url, method, headers, vars } (type: agent|command|webhook|local_repo)
 * @param {Object} opts - { cwd, data }
 * @returns {Promise<string>} Result description for logging
 */
async function executeAction(action, opts = {}) {
  const type = action.type || 'agent';

  if (type === 'command') {
    const { stdout, stderr } = await execAsync(action.command, { cwd: opts.cwd });
    return (stdout || stderr || '').trim();
  }

  if (type === 'webhook') {
    const method = (action.method || 'POST').toUpperCase();
    const headers = { 'Content-Type': 'application/json', ...action.headers };
    const fetchOpts = { method, headers };

    if (method !== 'GET') {
      const body = { ...action.vars };
      if (opts.data) body.data = opts.data;
      fetchOpts.body = JSON.stringify(body);
    }

    const res = await fetch(action.url, fetchOpts);
    return `${method} ${action.url} -> ${res.status}`;
  }

  if (type === 'local_repo') {
    return runLocalRepoTask(action);
  }

  // Default: agent
  const options = {};
  if (action.llm_provider) options.llmProvider = action.llm_provider;
  if (action.llm_model) options.llmModel = action.llm_model;
  const result = await createJob(action.job, options);
  return `job ${result.job_id} - ${result.title}`;
}

export { executeAction };
