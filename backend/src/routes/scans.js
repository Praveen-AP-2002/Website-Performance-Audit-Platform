import { Router } from 'express';
import { z } from 'zod';
import pool from '../db/pool.js';
import { streamScanWorkbook } from '../services/scanExport.js';
import { buildLighthouseHtml, lighthouseContentPolicy } from '../services/lighthouseReport.js';

const router = Router({ mergeParams: true });
const uuid = z.string().uuid();
const resultIdSchema = z.string().regex(/^[1-9]\d{0,18}$/)
  .refine(id => id.length < 19 || id <= '9223372036854775807', 'ID is outside the supported range.');
const createScan = z.object({
  urlId: resultIdSchema.optional(),
  urlIds: z.array(resultIdSchema).min(1).max(50000).optional()
}).strict().refine(body => !body.urlId || !body.urlIds, 'Specify either urlId or urlIds.');
const resultPage = z.coerce.number().int().min(1).max(1000000);
const device = z.enum(['mobile', 'desktop']);
const searchQuery = z.string().trim().max(300);
const controlAction = z.enum(['pause', 'resume', 'stop']);

const scanSummary = `
  SELECT s.id, s.created_at, s.control_status, s.control_updated_at, progress.*,
    CASE
      WHEN s.control_status = 'stopped' THEN 'stopped'
      WHEN pending + running = 0 THEN CASE WHEN failed > 0 THEN 'failed' ELSE 'completed' END
      WHEN s.control_status = 'paused' THEN 'paused'
      WHEN started = 0 THEN 'pending'
      ELSE 'running'
    END AS status
  FROM performance_scans s
  CROSS JOIN LATERAL (
    SELECT COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
      COUNT(*) FILTER (WHERE status = 'running')::int AS running,
      COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
      COUNT(*) FILTER (WHERE status = 'failed')::int AS failed,
      COUNT(*) FILTER (WHERE status = 'stopped')::int AS stopped,
      COUNT(started_at)::int AS started,
      MAX(completed_at) AS last_result_at
    FROM performance_scan_results WHERE scan_id = s.id
  ) progress
  WHERE s.website_id = $1`;

router.post('/', async (req, res, next) => {
  let client;
  try {
    const websiteId = uuid.parse(req.params.websiteId);
    const { urlId, urlIds } = createScan.parse(req.body);
    const selectedIds = urlIds ? [...new Set(urlIds)] : urlId ? [urlId] : null;
    if (!process.env.PSI_API_KEY?.trim()) {
      return res.status(503).json({ error: 'Set PSI_API_KEY in backend/.env and restart the API and scan worker.' });
    }

    client = await pool.connect();
    await client.query('BEGIN');
    const website = await client.query('SELECT id FROM websites WHERE id = $1 FOR UPDATE', [websiteId]);
    if (!website.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Website not found.' });
    }

    const active = await client.query(
      `SELECT 1 FROM performance_scans s JOIN performance_scan_results r ON r.scan_id = s.id
       WHERE s.website_id = $1 AND r.status IN ('pending', 'running') LIMIT 1`, [websiteId]
    );
    if (active.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'This website already has an active scan.' });
    }

    const { rows: [scan] } = await client.query(
      'INSERT INTO performance_scans (website_id) VALUES ($1) RETURNING id', [websiteId]
    );
    const inserted = await client.query(
      `INSERT INTO performance_scan_results (scan_id, url, strategy)
       SELECT $1, u.url, devices.strategy FROM discovered_urls u
       CROSS JOIN (VALUES ('mobile'), ('desktop')) AS devices(strategy)
       WHERE u.website_id = $2 AND ($3::bigint[] IS NULL OR u.id = ANY($3::bigint[]))
       ORDER BY u.id, devices.strategy`, [scan.id, websiteId, selectedIds]
    );
    if (selectedIds && inserted.rowCount !== selectedIds.length * 2) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'One or more selected URLs are no longer available for this website. Refresh your selection and try again.' });
    }
    if (!inserted.rowCount) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'No matching discovered URLs. Run URL discovery first.' });
    }
    await client.query('COMMIT');
    res.status(202).json({ scanId: scan.id, total: inserted.rowCount });
  } catch (error) {
    await client?.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    client?.release();
  }
});

router.get('/', async (req, res, next) => {
  try {
    const websiteId = uuid.parse(req.params.websiteId);
    const { rows } = await pool.query(scanSummary + ' ORDER BY s.created_at DESC, s.id DESC', [websiteId]);
    res.json({ scans: rows });
  } catch (error) { next(error); }
});

router.patch('/:scanId/control', async (req, res, next) => {
  let client;
  try {
    const websiteId = uuid.parse(req.params.websiteId);
    const scanId = uuid.parse(req.params.scanId);
    const action = controlAction.parse(req.body?.action);
    const newState = { pause: 'paused', resume: 'active', stop: 'stopped' }[action];

    client = await pool.connect();
    await client.query('BEGIN');
    const values = [websiteId, scanId];
    const { rows: [locked] } = await client.query(
      'SELECT id FROM performance_scans WHERE website_id = $1 AND id = $2 FOR UPDATE', values
    );
    if (!locked) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Scan not found.' });
    }

    const { rows: [scan] } = await client.query(scanSummary + ' AND s.id = $2', values);
    if (scan.control_status === newState && (action === 'stop' || scan.pending + scan.running > 0)) {
      await client.query('COMMIT');
      return res.json({ scan });
    }
    if (!['pending', 'running', 'paused'].includes(scan.status)) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: `Cannot ${action} a scan with status "${scan.status}".` });
    }

    await client.query(
      'UPDATE performance_scans SET control_status = $2, control_updated_at = NOW() WHERE id = $1',
      [scanId, newState]
    );
    if (action === 'stop') {
      await client.query(
        `UPDATE performance_scan_results SET status = 'stopped', attempt_token = NULL, completed_at = NOW(),
          error_message = NULL WHERE scan_id = $1 AND status IN ('pending', 'running')`, [scanId]
      );
    }
    const updated = await client.query(scanSummary + ' AND s.id = $2', values);
    await client.query('COMMIT');
    res.json({ scan: updated.rows[0] });
  } catch (error) {
    await client?.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    client?.release();
  }
});

router.get('/:scanId/export.xlsx', async (req, res, next) => {
  let client;
  try {
    const websiteId = uuid.parse(req.params.websiteId);
    const scanId = uuid.parse(req.params.scanId);
    client = await pool.connect();
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const { rows: [scan] } = await client.query(scanSummary + ' AND s.id = $2', [websiteId, scanId]);
    if (!scan) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Scan not found.' });
    }
    const { rows: [website] } = await client.query('SELECT name, base_url FROM websites WHERE id = $1', [websiteId]);
    await streamScanWorkbook({ client, res, website, scan });
    await client.query('COMMIT');
  } catch (error) {
    await client?.query('ROLLBACK').catch(() => {});
    if (res.destroyed) return;
    if (res.headersSent) res.destroy(error);
    else {
      res.removeHeader('Content-Disposition');
      res.removeHeader('Content-Type');
      next(error);
    }
  } finally {
    client?.release();
  }
});

router.get('/:scanId', async (req, res, next) => {
  try {
    const websiteId = uuid.parse(req.params.websiteId);
    const scanId = uuid.parse(req.params.scanId);
    const page = resultPage.parse(req.query.page ?? 1);
    const strategy = device.optional().parse(req.query.strategy) ?? null;
    const search = searchQuery.parse(req.query.search ?? '');
    const { rows: [scan] } = await pool.query(scanSummary + ' AND s.id = $2', [websiteId, scanId]);
    if (!scan) return res.status(404).json({ error: 'Scan not found.' });

    const limit = 50;
    const [{ rows: summaries }, { rows: results }] = await Promise.all([
      pool.query(
        `SELECT strategy, COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
          COUNT(*) FILTER (WHERE status = 'failed')::int AS failed,
          COUNT(*) FILTER (WHERE status = 'stopped')::int AS stopped,
          ROUND(AVG(score))::int AS average_score,
          COUNT(*) FILTER (WHERE strpos(lower(url), lower($2)) > 0)::int AS matching
         FROM performance_scan_results WHERE scan_id = $1 GROUP BY strategy`, [scanId, search]
      ),
      pool.query(
        `SELECT id, url, strategy, status, score, category_scores, metrics, error_message, completed_at
         FROM performance_scan_results
         WHERE scan_id = $1 AND ($2::text IS NULL OR strategy = $2)
           AND strpos(lower(url), lower($3)) > 0
         ORDER BY id LIMIT $4 OFFSET $5`, [scanId, strategy, search, limit, (page - 1) * limit]
      )
    ]);
    const devices = Object.fromEntries(summaries.map(summary => [summary.strategy, summary]));
    const total = strategy ? (devices[strategy]?.matching ?? 0) :
      summaries.reduce((sum, summary) => sum + summary.matching, 0);
    res.json({ scan, devices, results, total, page, pages: Math.ceil(total / limit) });
  } catch (error) { next(error); }
});

router.get('/:scanId/results/:resultId', async (req, res, next) => {
  try {
    const websiteId = uuid.parse(req.params.websiteId);
    const scanId = uuid.parse(req.params.scanId);
    const resultId = resultIdSchema.parse(req.params.resultId);
    const { rows: [result] } = await pool.query(
      `SELECT r.id, r.url, r.strategy, r.status, r.score, r.category_scores,
        r.metrics, r.report, r.error_message, r.completed_at, s.control_status,
        (SELECT jsonb_object_agg(other.strategy, other.id::text)
         FROM performance_scan_results other
         WHERE other.scan_id = r.scan_id AND md5(other.url) = md5(r.url) AND other.url = r.url) AS device_results
       FROM performance_scan_results r JOIN performance_scans s ON s.id = r.scan_id
       WHERE s.website_id = $1 AND s.id = $2 AND r.id = $3`, [websiteId, scanId, resultId]
    );
    if (!result) return res.status(404).json({ error: 'Scan result not found.' });
    res.json({ result });
  } catch (error) { next(error); }
});

router.get('/:scanId/results/:resultId/lighthouse.html', async (req, res, next) => {
  try {
    const websiteId = uuid.parse(req.params.websiteId);
    const scanId = uuid.parse(req.params.scanId);
    const resultId = resultIdSchema.parse(req.params.resultId);
    const { rows: [result] } = await pool.query(
      `SELECT r.url, r.strategy, r.completed_at, r.report -> 'lighthouse' AS lighthouse
       FROM performance_scan_results r JOIN performance_scans s ON s.id = r.scan_id
       WHERE s.website_id = $1 AND s.id = $2 AND r.id = $3`, [websiteId, scanId, resultId]
    );
    if (!result) return res.status(404).type('text').send('Scan result not found.');

    const html = buildLighthouseHtml(result.lighthouse, result);
    if (!html) {
      return res.status(422).type('text').send('This result does not contain a complete Lighthouse payload. Open the report summary to view the data saved for this scan.');
    }

    // Use an explicit frame allowlist for the development UI on a separate port.
    // The report remains sandboxed even when opened as a top-level document.
    res.removeHeader('X-Frame-Options');
    res.set({
      'Content-Security-Policy': lighthouseContentPolicy(process.env.FRONTEND_ORIGIN || 'http://127.0.0.1:5173'),
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer'
    });
    res.type('html').send(html);
  } catch (error) { next(error); }
});

export default router;
