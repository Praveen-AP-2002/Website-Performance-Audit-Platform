import axios from 'axios';
import { XMLParser } from 'fast-xml-parser';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import ipaddr from 'ipaddr.js';
import { URL } from 'node:url';

const parser = new XMLParser({ ignoreAttributes: false, trimValues: true });
const timeoutMs = Number(process.env.HTTP_TIMEOUT_MS || 20000);
const maxUrls = Number(process.env.DISCOVERY_MAX_URLS || 50000);
const maxSitemaps = Number(process.env.DISCOVERY_MAX_SITEMAPS || 100);
const USER_AGENT = 'WebsitePerformanceAuditPlatform/1.0';

function normalizeOrigin(input) {
  const u = new URL(input);
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Only HTTP and HTTPS website URLs are supported.');
  if (u.username || u.password) throw new Error('URLs containing credentials are not allowed.');
  u.hash = ''; u.search = ''; u.pathname = '/';
  return u;
}

function isPublicAddress(address) {
  try {
    const parsed = ipaddr.parse(address);
    return parsed.range() === 'unicast';
  } catch { return false; }
}

async function assertPublicHost(hostname) {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower.endsWith('.localhost') || lower.endsWith('.local')) {
    throw new Error('Local/private hostnames are not allowed for URL discovery.');
  }
  if (ipaddr.isValid(lower)) {
    if (!isPublicAddress(lower)) throw new Error('Private or reserved IP addresses are not allowed.');
    return;
  }
  const records = await dns.lookup(lower, { all: true });
  if (!records.length || records.some(r => !isPublicAddress(r.address))) {
    throw new Error('Hostname resolves to a private or reserved IP address; discovery blocked.');
  }
}

function sameHost(candidate, origin) {
  try { return new URL(candidate).hostname.toLowerCase() === origin.hostname.toLowerCase(); }
  catch { return false; }
}

function canonicalPageUrl(raw, origin) {
  try {
    const u = new URL(raw, origin);
    if (!['http:', 'https:'].includes(u.protocol)) return null;
    if (u.hostname.toLowerCase() !== origin.hostname.toLowerCase()) return null;
    u.hash = '';
    return u.toString();
  } catch { return null; }
}

function extractLocs(node) {
  if (!node) return [];
  const arr = Array.isArray(node) ? node : [node];
  return arr.map(item => typeof item === 'string' ? item : item?.loc).filter(v => typeof v === 'string');
}

async function fetchText(url) {
  const response = await axios.get(url, {
    timeout: timeoutMs,
    responseType: 'text',
    maxContentLength: 20 * 1024 * 1024,
    maxBodyLength: 20 * 1024 * 1024,
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/xml,text/xml,text/plain,*/*' },
    validateStatus: status => status >= 200 && status < 400,
    maxRedirects: 5
  });
  return response.data;
}

export async function discoverSiteUrls({ baseUrl, sitemapUrl }) {
  const origin = normalizeOrigin(baseUrl);
  await assertPublicHost(origin.hostname);

  const warnings = [];
  const queue = [];
  const visitedSitemaps = new Set();
  const pages = new Map();

  if (sitemapUrl) {
    const parsed = new URL(sitemapUrl);
    if (parsed.hostname.toLowerCase() !== origin.hostname.toLowerCase()) {
      throw new Error('The sitemap URL must belong to the registered website hostname.');
    }
    queue.push(parsed.toString());
  } else {
    try {
      const robots = await fetchText(new URL('/robots.txt', origin).toString());
      for (const line of robots.split(/\r?\n/)) {
        const match = line.match(/^\s*Sitemap:\s*(\S+)/i);
        if (match && sameHost(match[1], origin)) queue.push(match[1]);
      }
    } catch (e) {
      warnings.push(`Could not read robots.txt: ${e.message}`);
    }
    queue.push(
      new URL('/sitemap_index.xml', origin).toString(),
      new URL('/wp-sitemap.xml', origin).toString(),
      new URL('/sitemap.xml', origin).toString()
    );
  }

  while (queue.length && visitedSitemaps.size < maxSitemaps && pages.size < maxUrls) {
    const sitemap = queue.shift();
    if (visitedSitemaps.has(sitemap)) continue;
    visitedSitemaps.add(sitemap);
    try {
      if (!sameHost(sitemap, origin)) {
        warnings.push(`Skipped external sitemap: ${sitemap}`);
        continue;
      }
      const xml = await fetchText(sitemap);
      const parsed = parser.parse(xml);
      if (parsed.sitemapindex?.sitemap) {
        for (const child of extractLocs(parsed.sitemapindex.sitemap)) {
          if (sameHost(child, origin) && !visitedSitemaps.has(child)) queue.push(child);
        }
      } else if (parsed.urlset?.url) {
        for (const raw of extractLocs(parsed.urlset.url)) {
          const canonical = canonicalPageUrl(raw, origin);
          if (canonical && !pages.has(canonical)) pages.set(canonical, sitemap);
          if (pages.size >= maxUrls) break;
        }
      } else {
        warnings.push(`No sitemapindex/urlset found in: ${sitemap}`);
      }
    } catch (e) {
      warnings.push(`Failed sitemap ${sitemap}: ${e.message}`);
    }
  }

  if (queue.length) warnings.push(`Discovery stopped at configured limit (${maxSitemaps} sitemaps or ${maxUrls} URLs).`);
  const homepage = origin.toString();
  if (!pages.has(homepage)) pages.set(homepage, 'homepage-fallback');
  return {
    sitemapCount: visitedSitemaps.size,
    urls: [...pages.entries()].map(([url, sourceSitemap]) => ({
      url, sourceSitemap, urlHash: crypto.createHash('sha256').update(url).digest('hex')
    })),
    warnings
  };
}
