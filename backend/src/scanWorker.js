import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { DelayedError, Queue, Worker } from 'bullmq';
import pool from './db/pool.js';
import { analyzePage, PageSpeedError } from './services/pageSpeed.js';

if (!process.env.PSI_API_KEY?.trim()) {
  console.error('Set PSI_API_KEY in backend/.env before starting the scan worker.');
  process.exit(1);
}

const queueName = 'pagespeed-scans';
const connection = {
  host: process.env.REDIS_HOST || '127.0.0.1',
  port: Number(process.env.REDIS_PORT || 6380)
};
const queue = new Queue(queueName, { connection });
queue.on('error', error => console.error('Scan queue:', error.message));
const activeRequests = new Map();

const worker = new Worker(queueName, async (job, token) => {
  const { resultId } = job.data;
  const attemptToken = randomUUID();
  const { rows: [result] } = await pool.query(
    `WITH candidate AS (
       SELECT s.control_status
       FROM performance_scans s JOIN performance_scan_results r ON r.scan_id = s.id
       WHERE r.id = $1 AND r.status IN ('pending', 'running')
       FOR SHARE OF s
     ), claimed AS (
       UPDATE performance_scan_results r
       SET status = 'running', started_at = COALESCE(r.started_at, NOW()), error_message = NULL, attempt_token = $2
       FROM candidate c
       WHERE r.id = $1 AND r.status IN ('pending', 'running') AND c.control_status = 'active'
       RETURNING r.url, r.strategy
     )
     SELECT c.control_status, r.url, r.strategy FROM candidate c LEFT JOIN claimed r ON true`, [resultId, attemptToken]
  );
  if (result?.control_status === 'paused') {
    await job.moveToDelayed(Date.now() + 3000, token);
    throw new DelayedError();
  }
  if (!result?.url) return;

  const controller = new AbortController();
  activeRequests.set(attemptToken, { resultId, controller });
  let analysis;
  try {
    analysis = await analyzePage(result.url, result.strategy, controller.signal);
  } catch (error) {
    if (controller.signal.aborted) return;
    if (!(error instanceof PageSpeedError)) throw error;
    const willRetry = error.retryable && job.attemptsMade + 1 < (job.opts.attempts ?? 1);
    const updated = await pool.query(
      `UPDATE performance_scan_results
       SET error_message = $3, status = $4, attempt_token = NULL,
          completed_at = CASE WHEN $4 = 'failed' THEN NOW() ELSE NULL END
       WHERE id = $1 AND attempt_token = $2 AND status = 'running'`,
      [resultId, attemptToken, error.message, willRetry ? 'pending' : 'failed']
    );
    if (willRetry && updated.rowCount) throw error;
    return;
  } finally {
    activeRequests.delete(attemptToken);
  }

  await pool.query(
    `UPDATE performance_scan_results SET status = 'completed', completed_at = NOW(),
     score = $3, metrics = $4, category_scores = $5, report = $6, error_message = NULL, attempt_token = NULL
     WHERE id = $1 AND attempt_token = $2 AND status = 'running'`,
    [resultId, attemptToken, analysis.score, analysis.metrics, analysis.categoryScores, analysis.report]
  );
}, {
  connection,
  concurrency: 2,
  limiter: { max: 2, duration: 1000 }
});
worker.on('error', error => console.error('Scan worker:', error.message));

async function cancelStoppedRequests() {
  const requests = [...activeRequests];
  if (requests.length) {
    const { rows: live } = await pool.query(
      `SELECT attempt_token FROM performance_scan_results
       WHERE id = ANY($1::bigint[]) AND status = 'running' AND attempt_token = ANY($2::uuid[])`,
      [requests.map(([, item]) => item.resultId), requests.map(([token]) => token)]
    );
    const liveTokens = new Set(live.map(row => row.attempt_token));
    for (const [token, { controller }] of requests) {
      if (!liveTokens.has(token)) controller.abort();
    }
  }
}

// PostgreSQL is the source of work. Stable job IDs let the dispatcher retry after
// either service restarts without enqueuing a second active job for the same row.
async function dispatch() {
  const { rows } = await pool.query(
    `SELECT r.id FROM performance_scan_results r JOIN performance_scans s ON s.id = r.scan_id
     WHERE r.status IN ('pending', 'running') AND s.control_status = 'active'
     ORDER BY r.id LIMIT 50`
  );
  if (!rows.length) return;

  const jobs = await queue.addBulk(rows.map(({ id }) => ({
    name: 'analyze-page',
    data: { resultId: id },
    opts: {
      jobId: `result-${id}`,
      attempts: 3,
      backoff: { type: 'exponential', delay: 15000 },
      removeOnComplete: true
    }
  })));
  const states = await Promise.all(jobs.map(job => job.getState()));
  const failedJobs = jobs.filter((_job, index) => states[index] === 'failed');
  if (!failedJobs.length) return;

  await pool.query(
    `UPDATE performance_scan_results
     SET status = 'failed', completed_at = NOW(), started_at = COALESCE(started_at, NOW()), attempt_token = NULL,
         error_message = COALESCE(error_message, 'The scan job could not finish.')
     WHERE id = ANY($1::bigint[]) AND status IN ('pending', 'running')`,
    [failedJobs.map(job => job.data.resultId)]
  );
  // Remove failed jobs only after recording their status in PostgreSQL.
  await Promise.all(failedJobs.map(job => job.remove()));
}

let stopping = false;
let timer;
let dispatching;
let checkingRequests;
const requestTimer = setInterval(() => {
  if (checkingRequests) return;
  checkingRequests = cancelStoppedRequests()
    .catch(error => console.error('Scan cancellation check:', error.message))
    .finally(() => { checkingRequests = null; });
}, 2500);
function tick() {
  dispatching = dispatch()
    .catch(error => console.error('Scan dispatcher:', error.message))
    .finally(() => {
      if (!stopping) timer = setTimeout(tick, 3000);
    });
}
tick();
console.log('PageSpeed Insights scan worker started.');

async function shutdown() {
  if (stopping) return;
  stopping = true;
  clearTimeout(timer);
  clearInterval(requestTimer);
  await Promise.all([dispatching, checkingRequests, worker.close()]);
  await queue.close();
  await pool.end();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
