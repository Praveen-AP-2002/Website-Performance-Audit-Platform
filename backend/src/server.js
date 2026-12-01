import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import pool from './db/pool.js';
import websitesRouter from './routes/websites.js';
import scansRouter from './routes/scans.js';

const app = express();
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 4000);

app.use(helmet());
app.use(cors({ origin: process.env.FRONTEND_ORIGIN || 'http://127.0.0.1:5173' }));
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', async (_req, res, next) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', database: 'connected', service: 'website-performance-audit-api' });
  } catch (e) { next(e); }
});
app.use('/api/websites', websitesRouter);
app.use('/api/websites/:websiteId/scans', scansRouter);

app.use((err, _req, res, _next) => {
  if (err.name === 'ZodError') return res.status(400).json({ error: 'Validation failed', details: err.errors });
  console.error(err);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

const server = app.listen(port, host, () => console.log(`API listening at http://${host}:${port}`));
process.on('SIGINT', async () => { server.close(); await pool.end(); process.exit(0); });
