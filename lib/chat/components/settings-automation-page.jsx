'use client';

import { useMemo, useState } from 'react';
import { WrenchIcon } from './icons.js';
import { runLocalRepoNow } from '../actions.js';

const DEFAULT_FORM = {
  repo_path: './',
  work_command: '',
  test_command: 'npm test',
  branch_prefix: 'ai/refactor',
  base_branch: 'main',
  commit_message: '',
  push: false,
  open_pr: false,
  pr_title: '',
  pr_body: '',
};

export function SettingsAutomationPage() {
  const [form, setForm] = useState(DEFAULT_FORM);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);

  const canSubmit = useMemo(() => {
    return !!form.repo_path.trim() && !!form.work_command.trim();
  }, [form.repo_path, form.work_command]);

  const onChange = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleRun = async (e) => {
    e.preventDefault();
    if (!canSubmit || running) return;

    setRunning(true);
    setResult(null);
    try {
      const res = await runLocalRepoNow(form);
      setResult(res);
    } catch (err) {
      setResult({ success: false, error: err.message || 'Failed to run task' });
    } finally {
      setRunning(false);
    }
  };

  return (
    <div>
      <div className="mb-4">
        <h2 className="text-base font-medium">Run Local Repo Task</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Executes safe local automation: branch, run commands, test, commit, optional push/PR.
        </p>
      </div>

      <form onSubmit={handleRun} className="rounded-lg border bg-card p-4 flex flex-col gap-3">
        <label className="text-sm">
          <span className="block text-xs text-muted-foreground mb-1">Repository path</span>
          <input
            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            value={form.repo_path}
            onChange={(e) => onChange('repo_path', e.target.value)}
            placeholder="./"
          />
        </label>

        <label className="text-sm">
          <span className="block text-xs text-muted-foreground mb-1">Work command</span>
          <input
            className="w-full rounded-md border bg-background px-3 py-2 text-sm font-mono"
            value={form.work_command}
            onChange={(e) => onChange('work_command', e.target.value)}
            placeholder="npm run lint -- --fix"
          />
        </label>

        <label className="text-sm">
          <span className="block text-xs text-muted-foreground mb-1">Test command</span>
          <input
            className="w-full rounded-md border bg-background px-3 py-2 text-sm font-mono"
            value={form.test_command}
            onChange={(e) => onChange('test_command', e.target.value)}
            placeholder="npm test"
          />
        </label>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="text-sm">
            <span className="block text-xs text-muted-foreground mb-1">Branch prefix</span>
            <input
              className="w-full rounded-md border bg-background px-3 py-2 text-sm font-mono"
              value={form.branch_prefix}
              onChange={(e) => onChange('branch_prefix', e.target.value)}
              placeholder="ai/refactor"
            />
          </label>
          <label className="text-sm">
            <span className="block text-xs text-muted-foreground mb-1">Base branch</span>
            <input
              className="w-full rounded-md border bg-background px-3 py-2 text-sm font-mono"
              value={form.base_branch}
              onChange={(e) => onChange('base_branch', e.target.value)}
              placeholder="main"
            />
          </label>
        </div>

        <label className="text-sm">
          <span className="block text-xs text-muted-foreground mb-1">Commit message (optional)</span>
          <input
            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            value={form.commit_message}
            onChange={(e) => onChange('commit_message', e.target.value)}
            placeholder="chore: automated update"
          />
        </label>

        <div className="flex flex-wrap items-center gap-4 text-sm">
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.push}
              onChange={(e) => onChange('push', e.target.checked)}
            />
            Push branch
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.open_pr}
              onChange={(e) => onChange('open_pr', e.target.checked)}
            />
            Open PR
          </label>
        </div>

        <button
          type="submit"
          disabled={!canSubmit || running}
          className="inline-flex w-fit items-center gap-2 rounded-md px-3 py-2 text-sm font-medium bg-foreground text-background hover:bg-foreground/90 disabled:opacity-50 disabled:pointer-events-none"
        >
          <WrenchIcon size={14} />
          {running ? 'Running...' : 'Run task'}
        </button>
      </form>

      {result && (
        <div className={`mt-4 rounded-lg border p-3 ${result.success ? 'border-green-500/30 bg-green-500/5' : 'border-destructive/50 bg-destructive/10'}`}>
          <p className="text-sm font-medium mb-1">{result.success ? 'Success' : 'Failed'}</p>
          <pre className="text-xs whitespace-pre-wrap break-words font-mono">
            {result.success ? result.result : result.error}
          </pre>
        </div>
      )}
    </div>
  );
}
