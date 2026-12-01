import { Router } from 'express';
import { z } from 'zod';
import pool from '../db/pool.js';
import { discoverSiteUrls } from '../services/urlDiscovery.js';

const router = Router();
const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  baseUrl: z.string().url(),
  sitemapUrl: z.string().url().nullable().optional()
});

router.get('/', async (_req, res, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT w.*,
        (SELECT COUNT(*)::int FROM discovered_urls u WHERE u.website_id = w.id) AS url_count,
        (SELECT status FROM discovery_runs d WHERE d.website_id = w.id ORDER BY started_at DESC LIMIT 1) AS last_discovery_status,
        (SELECT completed_at FROM discovery_runs d WHERE d.website_id = w.id ORDER BY started_at DESC LIMIT 1) AS last_discovery_at
      FROM websites w ORDER BY w.created_at DESC
    `);
    res.json({ websites: rows });
  } catch (e) { next(e); }
});

router.post('/', async (req, res, next) => {
  try {
    const body = createSchema.parse(req.body);
    const u = new URL(body.baseUrl);
    if (!['http:', 'https:'].includes(u.protocol)) return res.status(400).json({ error: 'Only HTTP/HTTPS websites are supported.' });
    if (body.sitemapUrl && new URL(body.sitemapUrl).hostname.toLowerCase() !== u.hostname.toLowerCase()) {
      return res.status(400).json({ error: 'Sitemap must belong to the website hostname.' });
    }
    u.hash = ''; u.search = ''; u.pathname = '/';
    const { rows } = await pool.query(
      `INSERT INTO websites (name, base_url, hostname, sitemap_url)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [body.name, u.toString(), u.hostname.toLowerCase(), body.sitemapUrl || null]
    );
    res.status(201).json({ website: rows[0] });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'This website is already registered.' });
    next(e);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT * FROM websites WHERE id = $1', [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Website not found.' });
    res.json({ website: rows[0] });
  } catch (e) { next(e); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const result = await pool.query('DELETE FROM websites WHERE id = $1', [req.params.id]);
    if (!result.rowCount) return res.status(404).json({ error: 'Website not found.' });
    res.status(204).end();
  } catch (e) { next(e); }
});

router.post('/:id/discover', async (req, res, next) => {
  let runId;
  try {
    const found = await pool.query('SELECT * FROM websites WHERE id = $1', [req.params.id]);
    const website = found.rows[0];
    if (!website) return res.status(404).json({ error: 'Website not found.' });

    const run = await pool.query(
      'INSERT INTO discovery_runs (website_id, status) VALUES ($1, $2) RETURNING id',
      [website.id, 'running']
    );
    runId = run.rows[0].id;

    const discovered = await discoverSiteUrls({
      baseUrl: website.base_url,
      sitemapUrl: website.sitemap_url
    });

    const writeClient = await pool.connect();
    try {
      await writeClient.query('BEGIN');
      let newCount = 0;
      for (const item of discovered.urls) {
        const result = await writeClient.query(
          `INSERT INTO discovered_urls (website_id, url, url_hash, source_sitemap, last_seen_at, discovery_status)
           VALUES ($1, $2, $3, $4, NOW(), 'discovered')
           ON CONFLICT (website_id, url_hash)
           DO UPDATE SET source_sitemap = EXCLUDED.source_sitemap, last_seen_at = NOW(), discovery_status = 'discovered'
           RETURNING (xmax = 0) AS inserted`,
          [website.id, item.url, item.urlHash, item.sourceSitemap]
        );
        if (result.rows[0]?.inserted) newCount++;
      }
      await writeClient.query(
        `UPDATE discovery_runs SET status='completed', completed_at=NOW(), sitemap_count=$2,
         discovered_count=$3, new_count=$4, warning_count=$5, warnings=$6::jsonb WHERE id=$1`,
        [runId, discovered.sitemapCount, discovered.urls.length, newCount, discovered.warnings.length,
         JSON.stringify(discovered.warnings)]
      );
      await writeClient.query('COMMIT');
      res.json({
        runId, status: 'completed', sitemapCount: discovered.sitemapCount,
        discoveredCount: discovered.urls.length, newCount, warningCount: discovered.warnings.length,
        warnings: discovered.warnings
      });
    } catch (e) {
      await writeClient.query('ROLLBACK');
      throw e;
    } finally { writeClient.release(); }
  } catch (e) {
    if (runId) {
      await pool.query(
        "UPDATE discovery_runs SET status='failed', completed_at=NOW(), error_message=$2 WHERE id=$1",
        [runId, e.message]
      ).catch(() => {});
    }
    next(e);
  }
});

router.get('/:id/urls/tree', async (req, res, next) => {
  try {
    const websiteId = z.string().uuid().parse(req.params.id);
    const { rows } = await pool.query(
      'SELECT id, url FROM discovered_urls WHERE website_id = $1 ORDER BY url, id',
      [websiteId]
    );
    res.json({ urls: rows });
  } catch (error) { next(error); }
});

router.get('/:id/urls', async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page || '1', 10));
    const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit || '50', 10)));
    const search = String(req.query.search || '').trim();
    const values = [req.params.id];
    let where = 'website_id = $1';
    if (search) { values.push(`%${search}%`); where += ` AND url ILIKE $${values.length}`; }
    const count = await pool.query(`SELECT COUNT(*)::int AS total FROM discovered_urls WHERE ${where}`, values);
    values.push(limit, (page - 1) * limit);
    const rows = await pool.query(
      `SELECT id, url, source_sitemap, discovery_status, first_discovered_at, last_seen_at
       FROM discovered_urls WHERE ${where} ORDER BY url ASC LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values
    );
    res.json({ urls: rows.rows, pagination: { page, limit, total: count.rows[0].total, pages: Math.ceil(count.rows[0].total / limit) } });
  } catch (e) { next(e); }
});

router.get('/:id/discovery-runs', async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, status, started_at, completed_at, sitemap_count, discovered_count, new_count,
       warning_count, error_message, warnings FROM discovery_runs
       WHERE website_id=$1 ORDER BY started_at DESC LIMIT 20`, [req.params.id]
    );
    res.json({ runs: rows });
  } catch (e) { next(e); }
});

export default router;
