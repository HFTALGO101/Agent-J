'use client';

import { useEffect, useState } from 'react';
import { TrashIcon, MemoryIcon } from './icons.js';
import { getRecentMemories, clearMyMemories } from '../actions.js';

function formatTime(ts) {
  if (!ts) return '-';
  return new Date(ts).toLocaleString();
}

export function SettingsMemoryPage() {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [clearing, setClearing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const data = await getRecentMemories(100);
      setEntries(data || []);
    } catch {
      setEntries([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleClear = async () => {
    if (!confirmClear) {
      setConfirmClear(true);
      setTimeout(() => setConfirmClear(false), 3000);
      return;
    }

    setClearing(true);
    try {
      await clearMyMemories();
      setEntries([]);
    } finally {
      setClearing(false);
      setConfirmClear(false);
    }
  };

  return (
    <div>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-medium">Long-Term Memory</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Stored conversation memory used to provide long-term context.
          </p>
        </div>
        <button
          onClick={handleClear}
          disabled={clearing || entries.length === 0}
          className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium border ${
            confirmClear
              ? 'border-destructive text-destructive hover:bg-destructive/10'
              : 'border-border text-muted-foreground hover:text-destructive hover:border-destructive/50'
          } disabled:opacity-50 disabled:pointer-events-none`}
        >
          <TrashIcon size={12} />
          {clearing ? 'Clearing...' : confirmClear ? 'Confirm clear' : 'Clear memory'}
        </button>
      </div>

      {loading ? (
        <div className="flex flex-col gap-2">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-14 animate-pulse rounded-md bg-border/50" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <div className="rounded-full bg-muted p-4 mb-4">
            <MemoryIcon size={24} />
          </div>
          <p className="text-sm font-medium mb-1">No memory entries yet</p>
          <p className="text-xs text-muted-foreground max-w-sm">
            Entries are created automatically as you chat.
          </p>
        </div>
      ) : (
        <div className="rounded-lg border bg-card divide-y">
          {entries.map((entry) => (
            <div key={entry.id} className="p-3">
              <div className="flex items-center gap-2 mb-1">
                <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium bg-muted text-muted-foreground">
                  {entry.source || 'chat'}
                </span>
                <span className="text-[11px] text-muted-foreground">{formatTime(entry.createdAt)}</span>
              </div>
              <pre className="text-xs whitespace-pre-wrap break-words font-mono overflow-auto max-h-40">
                {entry.content}
              </pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
