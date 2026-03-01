import { randomUUID } from 'crypto';
import { desc, eq } from 'drizzle-orm';
import { getDb } from './index.js';
import { memoryEntries } from './schema.js';

const DEFAULT_EMBED_BASE_URL = 'http://127.0.0.1:11434';
const DEFAULT_EMBED_MODEL = 'nomic-embed-text';
const DEFAULT_CANDIDATE_WINDOW = 200;
const DEFAULT_MEMORY_LIMIT = 6;
const DEFAULT_MAX_ENTRIES_PER_USER = 2000;

function shouldUseEmbeddings() {
  return process.env.MEMORY_EMBEDDINGS_ENABLED !== 'false';
}

async function embedText(text) {
  if (!shouldUseEmbeddings()) return null;
  if (!text || !text.trim()) return null;

  const baseUrl = process.env.OLLAMA_EMBED_BASE_URL || process.env.OLLAMA_BASE_URL || DEFAULT_EMBED_BASE_URL;
  const normalizedBase = baseUrl.replace(/\/v1\/?$/, '');
  const model = process.env.OLLAMA_EMBED_MODEL || DEFAULT_EMBED_MODEL;

  const res = await fetch(`${normalizedBase}/api/embeddings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, prompt: text }),
  });
  if (!res.ok) {
    throw new Error(`Embedding request failed (${res.status})`);
  }

  const data = await res.json();
  return Array.isArray(data.embedding) ? data.embedding : null;
}

function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) return -1;

  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const av = Number(a[i]) || 0;
    const bv = Number(b[i]) || 0;
    dot += av * bv;
    normA += av * av;
    normB += bv * bv;
  }

  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (!denom) return -1;
  return dot / denom;
}

function keywordScore(query, text) {
  const q = new Set((query || '').toLowerCase().split(/\W+/).filter(Boolean));
  const t = new Set((text || '').toLowerCase().split(/\W+/).filter(Boolean));
  if (q.size === 0 || t.size === 0) return 0;
  let overlap = 0;
  for (const token of q) {
    if (t.has(token)) overlap++;
  }
  return overlap / q.size;
}

function pruneMemoryIfNeeded(userId) {
  const db = getDb();
  const maxEntries = Number(process.env.MEMORY_MAX_ENTRIES_PER_USER || DEFAULT_MAX_ENTRIES_PER_USER);
  if (!Number.isFinite(maxEntries) || maxEntries < 10) return;

  const rows = db
    .select({ id: memoryEntries.id })
    .from(memoryEntries)
    .where(eq(memoryEntries.userId, userId))
    .orderBy(desc(memoryEntries.createdAt))
    .all();

  if (rows.length <= maxEntries) return;
  const toDelete = rows.slice(maxEntries);
  for (const row of toDelete) {
    db.delete(memoryEntries).where(eq(memoryEntries.id, row.id)).run();
  }
}

export async function addMemoryEntry(userId, content, source = 'chat') {
  if (!userId || !content || !content.trim()) return null;

  const db = getDb();
  const now = Date.now();

  let embedding = null;
  try {
    embedding = await embedText(content);
  } catch (err) {
    console.warn('[memory] embedding skipped:', err.message);
  }

  const row = {
    id: randomUUID(),
    userId,
    source,
    content,
    embedding: embedding ? JSON.stringify(embedding) : null,
    createdAt: now,
    updatedAt: now,
  };

  db.insert(memoryEntries).values(row).run();
  pruneMemoryIfNeeded(userId);
  return row;
}

export async function searchMemories(userId, query, limit = DEFAULT_MEMORY_LIMIT) {
  if (!userId || !query || !query.trim()) return [];

  const db = getDb();
  const candidates = db
    .select()
    .from(memoryEntries)
    .where(eq(memoryEntries.userId, userId))
    .orderBy(desc(memoryEntries.createdAt))
    .limit(DEFAULT_CANDIDATE_WINDOW)
    .all();

  if (candidates.length === 0) return [];

  let queryEmbedding = null;
  try {
    queryEmbedding = await embedText(query);
  } catch (err) {
    console.warn('[memory] query embedding skipped:', err.message);
  }

  const scored = candidates.map((row) => {
    let score = 0;

    if (queryEmbedding && row.embedding) {
      try {
        const rowEmbedding = JSON.parse(row.embedding);
        score = cosineSimilarity(queryEmbedding, rowEmbedding);
      } catch {
        score = 0;
      }
    } else {
      score = keywordScore(query, row.content);
    }

    return { ...row, score };
  });

  return scored
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || b.createdAt - a.createdAt)
    .slice(0, limit);
}

export function listRecentMemories(userId, limit = 20) {
  if (!userId) return [];
  const db = getDb();
  return db
    .select()
    .from(memoryEntries)
    .where(eq(memoryEntries.userId, userId))
    .orderBy(desc(memoryEntries.createdAt))
    .limit(limit)
    .all();
}

export function clearMemories(userId) {
  if (!userId) return;
  const db = getDb();
  db.delete(memoryEntries).where(eq(memoryEntries.userId, userId)).run();
}
