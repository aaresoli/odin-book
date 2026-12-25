import logger from "./logger.js";
import { flushPendingViews } from "./views.js";

type Job = { name: string; intervalMs: number; run: () => Promise<unknown> };

/** Views reach `Post.viewCount` within this interval (reads don't merge pending Redis counts). */
export const VIEW_FLUSH_INTERVAL_MS = 5_000;

const JOBS: Job[] = [{ name: "views:flush", intervalMs: VIEW_FLUSH_INTERVAL_MS, run: flushPendingViews }];

const timers = new Set<NodeJS.Timeout>();
const running = new Map<string, Promise<unknown>>();

const runJob = (job: Job): Promise<unknown> => {
  const inFlight = running.get(job.name);
  if (inFlight) return inFlight;
  const promise = job
    .run()
    .catch((error: unknown) => logger.warn({ err: error, job: job.name }, "Background job failed"))
    .finally(() => running.delete(job.name));
  running.set(job.name, promise);
  return promise;
};

/** Starts the periodic background jobs (each guarded by a Redis lock where relevant). */
export const startJobs = (): void => {
  if (timers.size > 0) return;
  for (const job of JOBS) {
    const timer = setInterval(() => void runJob(job), job.intervalMs);
    timer.unref();
    timers.add(timer);
  }
};

/** Stops scheduling and waits for in-flight runs; then runs a final view flush. */
export const stopJobs = async (options: { finalFlush?: boolean } = {}): Promise<void> => {
  timers.forEach((timer) => clearInterval(timer));
  timers.clear();
  await Promise.allSettled(running.values());
  if (options.finalFlush) {
    await runJob(JOBS[0]);
  }
};
