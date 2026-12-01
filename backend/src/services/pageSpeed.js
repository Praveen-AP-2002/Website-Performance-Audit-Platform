import axios from 'axios';
import { readFieldData } from './crux.js';

const categories = ['performance', 'accessibility', 'best-practices', 'seo'];
const agentic = 'agentic-browsing';
let agenticSupported = true;
const metricAudits = {
  fcpMs: 'first-contentful-paint',
  lcpMs: 'largest-contentful-paint',
  tbtMs: 'total-blocking-time',
  cls: 'cumulative-layout-shift',
  speedIndexMs: 'speed-index'
};

const toScore = score => Number.isFinite(score) ? Math.round(score * 100) : null;

async function requestPageSpeed(url, strategy, includeAgentic, signal) {
  const params = new URLSearchParams({ url, strategy, key: process.env.PSI_API_KEY.trim() });
  for (const category of categories) params.append('category', category);
  if (includeAgentic) params.append('category', agentic);
  try {
    const { data } = await axios.get('https://www.googleapis.com/pagespeedonline/v5/runPagespeed', {
      params, timeout: 120000, maxRedirects: 0, signal
    });
    return data;
  } catch (error) {
    const apiError = error.response?.data?.error;
    const rejectedCategory = /agentic[_ -]browsing|\bcategory\b/i.test(apiError?.message ?? '');
    if (includeAgentic && error.response?.status === 400 && rejectedCategory) {
      agenticSupported = false;
      return requestPageSpeed(url, strategy, false, signal);
    }
    throw error;
  }
}

export class PageSpeedError extends Error {
  constructor(message, retryable = false) {
    super(message);
    this.retryable = retryable;
  }
}

export async function analyzePage(url, strategy, signal) {
  let report;
  try {
    report = await requestPageSpeed(url, strategy, agenticSupported, signal);
  } catch (error) {
    const status = error.response?.status;
    if (!status) throw new PageSpeedError('Could not reach PageSpeed Insights or the request timed out.', true);
    const reasons = error.response?.data?.error?.errors;
    const rateLimited = status === 403 && Array.isArray(reasons) &&
      reasons.some(item => ['rateLimitExceeded', 'userRateLimitExceeded'].includes(item.reason));
    const retryable = rateLimited || status === 408 || status === 429 || status >= 500;
    const guidance = [400, 401, 403].includes(status) ? ' Check the API key, API access, and page URL.' : '';
    throw new PageSpeedError(`PageSpeed Insights returned HTTP ${status}.${guidance}`, retryable);
  }

  const lighthouse = report?.lighthouseResult;
  if (lighthouse?.runtimeError) {
    const code = lighthouse.runtimeError.code;
    const retryable = ['PROTOCOL_TIMEOUT', 'PAGE_HUNG'].includes(code);
    throw new PageSpeedError(`Lighthouse could not analyze the page (${code || 'runtime error'}).`, retryable);
  }
  const score = lighthouse?.categories?.performance?.score;
  if (!Number.isFinite(score)) throw new PageSpeedError('PageSpeed Insights did not return a performance score.', true);

  const audits = lighthouse.audits ?? {};
  signal?.throwIfAborted();
  const fieldData = await readFieldData(url, strategy, signal);
  return {
    score: toScore(score),
    metrics: Object.fromEntries(Object.entries(metricAudits)
      .map(([name, audit]) => [name, audits[audit]?.numericValue ?? null])),
    categoryScores: Object.fromEntries([...categories, agentic].map(category =>
      [category, toScore(lighthouse.categories?.[category]?.score)])),
    report: { lighthouse, fieldData, analysisTime: report.analysisUTCTimestamp ?? null }
  };
}
