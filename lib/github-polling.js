import { randomUUID } from 'crypto';
import { and, eq } from 'drizzle-orm';
import { getWorkflowRuns, fetchJobLog } from './tools/github.js';
import { summarizeJob } from './ai/index.js';
import { createNotification } from './db/notifications.js';
import { getDb } from './db/index.js';
import { settings } from './db/schema.js';

const CURSOR_TYPE = 'github_polling';
const CURSOR_KEY = 'last_run_id';
const DEFAULT_INTERVAL_SECONDS = 60;
const MIN_INTERVAL_SECONDS = 15;

let _pollTimer = null;
let _inFlight = false;

function getCursor() {
  const db = getDb();
  const row = db
    .select()
    .from(settings)
    .where(and(eq(settings.type, CURSOR_TYPE), eq(settings.key, CURSOR_KEY)))
    .get();
  return row ? Number(row.value) : null;
}

function setCursor(runId) {
  const db = getDb();
  const now = Date.now();
  const value = String(runId);
  db.delete(settings)
    .where(and(eq(settings.type, CURSOR_TYPE), eq(settings.key, CURSOR_KEY)))
    .run();
  db.insert(settings).values({
    id: randomUUID(),
    type: CURSOR_TYPE,
    key: CURSOR_KEY,
    value,
    createdAt: now,
    updatedAt: now,
  }).run();
}

function extractJobIdFromBranch(branch) {
  if (!branch || !branch.startsWith('job/')) return null;
  return branch.slice(4);
}

function hasGithubPollingConfig() {
  return Boolean(process.env.GH_TOKEN && process.env.GH_OWNER && process.env.GH_REPO);
}

async function processCompletedRun(run) {
  const jobId = extractJobIdFromBranch(run.head_branch);
  if (!jobId) return;

  const log = await fetchJobLog(jobId, run.head_sha);
  const results = {
    job: run.display_title || `Job ${jobId}`,
    pr_url: '',
    run_url: run.html_url || '',
    status: run.conclusion || run.status || 'completed',
    merge_result: '',
    log,
    changed_files: [],
    commit_message: run.display_title || '',
  };

  const payload = {
    source: 'github-polling',
    job_id: jobId,
    branch: run.head_branch,
    run_id: run.id,
    run_url: run.html_url || '',
    status: run.conclusion || run.status || 'completed',
    commit_sha: run.head_sha || '',
  };

  const message = await summarizeJob(results);
  await createNotification(message, payload);
  console.log(`[github-polling] processed completed run ${run.id} for job/${jobId}`);
}

async function pollGithubCompletedRuns() {
  if (_inFlight) return;
  _inFlight = true;

  try {
    if (!hasGithubPollingConfig()) {
      return;
    }

    const response = await getWorkflowRuns('completed', {
      workflow: 'run-job.yml',
      perPage: 50,
      page: 1,
    });

    const runs = (response.workflow_runs || [])
      .filter(run => run.head_branch?.startsWith('job/'))
      .sort((a, b) => a.id - b.id);

    if (runs.length === 0) return;

    const cursor = getCursor();
    if (cursor === null) {
      setCursor(runs[runs.length - 1].id);
      console.log('[github-polling] initialized cursor from latest completed run');
      return;
    }

    const newRuns = runs.filter(run => run.id > cursor);
    if (newRuns.length === 0) return;

    for (const run of newRuns) {
      await processCompletedRun(run);
    }

    setCursor(newRuns[newRuns.length - 1].id);
  } catch (err) {
    console.error('[github-polling] failed:', err.message);
  } finally {
    _inFlight = false;
  }
}

function startGithubPolling() {
  if (process.env.GITHUB_POLLING_ENABLED !== 'true') return;

  const configured = Number(process.env.GITHUB_POLLING_INTERVAL_SEC || DEFAULT_INTERVAL_SECONDS);
  const intervalSeconds = Number.isFinite(configured) && configured >= MIN_INTERVAL_SECONDS
    ? configured
    : DEFAULT_INTERVAL_SECONDS;

  if (_pollTimer) {
    clearInterval(_pollTimer);
    _pollTimer = null;
  }

  pollGithubCompletedRuns().catch(() => {});
  _pollTimer = setInterval(() => {
    pollGithubCompletedRuns().catch(() => {});
  }, intervalSeconds * 1000);

  console.log(`[github-polling] started (interval: ${intervalSeconds}s)`);
}

export { startGithubPolling };
