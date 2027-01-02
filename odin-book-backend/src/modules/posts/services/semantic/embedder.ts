/**
 * Lazy CPU embedding worker manager + bounded query embedding LRU cache (ADR-018).
 * When `SEMANTIC_SEARCH_ENABLED=false`, no worker is spawned and `@huggingface/transformers`
 * is never imported.
 */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { getEnv } from "../../../../config/env.js";
import logger from "../../../../lib/logger.js";
import { normalizeTextForEmbedding } from "./schema.js";

export type EmbedBatchFn = (texts: string[], options?: { timeoutMs?: number }) => Promise<number[][]>;

type PendingRequest = {
  resolve: (vectors: number[][]) => void;
  reject: (error: Error) => void;
  timer?: NodeJS.Timeout;
};

type WorkerResponse = {
  id: number;
  vectors?: number[][];
  error?: string;
};

const QUERY_CACHE_MAX_ENTRIES = 256;
const QUERY_CACHE_TTL_MS = 5 * 60_000;

const queryCache = new Map<string, { vector: number[]; expiresAt: number }>();

const stats = {
  queryEmbedHits: 0,
  queryEmbedMisses: 0,
  queryFallbacks: 0,
  lastFallbackReason: null as string | null,
};

let worker: Worker | undefined;
let workerKey: string | undefined;
let nextRequestId = 1;
const pending = new Map<number, PendingRequest>();
let testEmbedder: EmbedBatchFn | null = null;

/** Test hook: override the embedding implementation (or pass null to restore the worker). */
export const setTestEmbedder = (fn: EmbedBatchFn | null): void => {
  testEmbedder = fn;
  queryCache.clear();
};

export const clearQueryEmbeddingCache = (): void => {
  queryCache.clear();
};

export const recordSemanticFallback = (reason: string): void => {
  stats.queryFallbacks += 1;
  stats.lastFallbackReason = reason;
};

export const getSemanticSearchStats = () => ({
  ...stats,
  cacheSize: queryCache.size,
  workerRunning: Boolean(worker),
});

export const resetSemanticSearchStats = (): void => {
  stats.queryEmbedHits = 0;
  stats.queryEmbedMisses = 0;
  stats.queryFallbacks = 0;
  stats.lastFallbackReason = null;
};

const resolveWorkerSpec = (): { filename: string; execArgv?: string[] } => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const selfExt = path.extname(fileURLToPath(import.meta.url));
  if (selfExt === ".ts") {
    const req = createRequire(import.meta.url);
    const tsxPath = req.resolve("tsx");
    return {
      filename: path.join(here, "embeddingWorker.ts"),
      execArgv: ["--import", tsxPath],
    };
  }
  return { filename: path.join(here, "embeddingWorker.js") };
};

const rejectAllPending = (error: Error): void => {
  for (const [id, entry] of pending) {
    if (entry.timer) clearTimeout(entry.timer);
    entry.reject(error);
    pending.delete(id);
  }
};

const getWorker = (): Worker => {
  const env = getEnv();
  const key = JSON.stringify([
    env.EMBEDDING_MODEL,
    env.EMBEDDING_DIMENSIONS,
    env.EMBEDDING_CACHE_DIR ?? "",
    env.embeddingAllowRemoteDownload,
  ]);
  if (worker && workerKey === key) return worker;

  if (worker) {
    void worker.terminate();
    rejectAllPending(new Error("Embedding worker restarted with updated configuration"));
  }

  const spec = resolveWorkerSpec();
  const next = new Worker(spec.filename, {
    execArgv: spec.execArgv,
    workerData: {
      model: env.EMBEDDING_MODEL,
      dimensions: env.EMBEDDING_DIMENSIONS,
      cacheDir: env.EMBEDDING_CACHE_DIR,
      allowRemoteModels: env.embeddingAllowRemoteDownload,
    },
  });
  // Do not keep the Node process alive solely for an idle embedding worker.
  next.unref();

  next.on("message", (msg: WorkerResponse) => {
    const entry = pending.get(msg.id);
    if (!entry) return;
    pending.delete(msg.id);
    if (entry.timer) clearTimeout(entry.timer);
    if (msg.error) entry.reject(new Error(msg.error));
    else entry.resolve(msg.vectors ?? []);
  });

  next.on("error", (error) => {
    logger.warn({ err: error }, "Embedding worker error");
    if (worker === next) worker = undefined;
    rejectAllPending(error instanceof Error ? error : new Error(String(error)));
  });

  next.on("exit", (code) => {
    if (worker === next) worker = undefined;
    if (code !== 0) {
      rejectAllPending(new Error(`Embedding worker exited with code ${code}`));
    }
  });

  worker = next;
  workerKey = key;
  return next;
};

/** Embeds a batch of texts in the CPU worker thread (or test embedder). */
export async function embedTexts(texts: string[], options: { timeoutMs?: number } = {}): Promise<number[][]> {
  if (texts.length === 0) return [];
  const normalized = texts.map(normalizeTextForEmbedding);

  if (testEmbedder) {
    const timeoutMs = options.timeoutMs;
    if (!timeoutMs) return testEmbedder(normalized, options);
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        testEmbedder(normalized, options),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Embedding timed out after ${timeoutMs}ms`)), timeoutMs);
          timer.unref();
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  const w = getWorker();
  const id = nextRequestId++;

  return new Promise<number[][]>((resolve, reject) => {
    const entry: PendingRequest = { resolve, reject };
    if (options.timeoutMs) {
      entry.timer = setTimeout(() => {
        if (!pending.has(id)) return;
        pending.delete(id);
        reject(new Error(`Embedding timed out after ${options.timeoutMs}ms`));
      }, options.timeoutMs);
      entry.timer.unref();
    }
    pending.set(id, entry);
    w.postMessage({ id, type: "embed", texts: normalized });
  });
}

/** Warms up the embedding worker (useful before latency benchmarks or right after opt-in boot). */
export async function warmupEmbedder(timeoutMs = 30_000): Promise<void> {
  if (testEmbedder) {
    await testEmbedder(["warmup"], { timeoutMs });
    return;
  }
  const w = getWorker();
  const id = nextRequestId++;
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Embedding warmup timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    timer.unref();
    pending.set(id, {
      resolve: () => resolve(),
      reject,
      timer,
    });
    w.postMessage({ id, type: "warmup" });
  });
}

/** Embeds a search query with LRU caching and a strict timeout for safe fallback. */
export async function embedQuery(query: string, options: { timeoutMs?: number } = {}): Promise<number[]> {
  const env = getEnv();
  const normalized = normalizeTextForEmbedding(query);
  const cacheKey = `${env.EMBEDDING_MODEL}:${normalized.toLowerCase()}`;
  const now = Date.now();
  const cached = queryCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    stats.queryEmbedHits += 1;
    // Refresh LRU order.
    queryCache.delete(cacheKey);
    queryCache.set(cacheKey, cached);
    return cached.vector;
  }

  stats.queryEmbedMisses += 1;
  const timeoutMs = options.timeoutMs ?? env.EMBEDDING_QUERY_TIMEOUT_MS;
  const [vector] = await embedTexts([normalized], { timeoutMs });
  if (!vector || vector.length !== env.EMBEDDING_DIMENSIONS) {
    throw new Error(`Invalid query embedding length: got ${vector?.length ?? 0}, expected ${env.EMBEDDING_DIMENSIONS}`);
  }

  if (queryCache.size >= QUERY_CACHE_MAX_ENTRIES) {
    const oldestKey = queryCache.keys().next().value;
    if (oldestKey !== undefined) queryCache.delete(oldestKey);
  }
  queryCache.set(cacheKey, { vector, expiresAt: now + QUERY_CACHE_TTL_MS });
  return vector;
}

/** Terminates the worker thread cleanly (graceful shutdown, CLI scripts, tests). */
export async function shutdownEmbedder(): Promise<void> {
  const current = worker;
  worker = undefined;
  workerKey = undefined;
  rejectAllPending(new Error("Embedding worker shut down"));
  if (current) {
    await current.terminate();
  }
}
