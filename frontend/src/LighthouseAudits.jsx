import { useState } from 'react';

const metricFilters = ['All', 'FCP', 'LCP', 'TBT', 'CLS', 'SI'];
const supplements = new Set(['screenshot-thumbnails', 'final-screenshot', 'script-treemap-data']);
const metricIds = new Set(['first-contentful-paint', 'largest-contentful-paint', 'total-blocking-time',
  'cumulative-layout-shift', 'speed-index']);

export function safeImage(value) {
  return typeof value === 'string' && /^data:image\/(?:jpeg|png|webp|gif);base64,/i.test(value) ? value : undefined;
}

function safeLink(url) {
  try {
    const parsed = new URL(url);
    return ['https:', 'http:'].includes(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}

export function AuditText({ value }) {
  if (!value) return null;
  const parts = String(value).split(/(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|`[^`]+`)/g);
  return parts.map((part, index) => {
    const match = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    const href = match && safeLink(match[2]);
    if (href) return <a key={index} href={href} target="_blank" rel="noreferrer" className="font-medium text-teal-800 underline">{match[1]}</a>;
    if (part.startsWith('`') && part.endsWith('`')) return <code key={index} className="break-all rounded bg-slate-100 px-1">{part.slice(1, -1)}</code>;
    return part;
  });
}

export function categoryEntries(lighthouse, key) {
  const category = lighthouse.categories?.[key];
  return (category?.auditRefs ?? []).flatMap(ref => {
    const audit = lighthouse.audits?.[ref.id];
    return audit && !supplements.has(ref.id) ? [{ ref, audit }] : [];
  });
}

export function agenticCount(lighthouse) {
  if (!lighthouse.categories?.['agentic-browsing']) return null;
  const counted = categoryEntries(lighthouse, 'agentic-browsing')
    .filter(({ ref, audit }) => ref.weight > 0 && (Number.isFinite(audit.score) || audit.scoreDisplayMode === 'error'));
  if (!counted.length) return null;
  return `${counted.filter(({ audit }) => audit.score >= 0.9).length}/${counted.length}`;
}

function groupAudits(entries, groups, categoryId) {
  const sections = new Map();
  function add(group, name, entry, closed = false) {
    if (!sections.has(group)) sections.set(group, { name, entries: [], closed, description: groups[group]?.description });
    sections.get(group).entries.push(entry);
  }

  for (const entry of entries) {
    const { audit, ref } = entry;
    const mode = audit.scoreDisplayMode;
    if (categoryId === 'performance' && (ref.group === 'metrics' || metricIds.has(ref.id))) continue;
    if (mode === 'manual') add('manual-audits', 'Additional items to check manually', entry, true);
    else if (mode === 'notApplicable') add('not-applicable', 'Not applicable', entry, true);
    else if (Number.isFinite(audit.score) && audit.score >= 0.9 && mode !== 'informative' &&
      mode !== 'metricSavings') add('passed-audits', 'Passed audits', entry, true);
    else {
      const group = ref.group || (categoryId === 'performance' ? 'diagnostics' : 'additional-checks');
      const fallback = group === 'insights' ? 'Insights' : group === 'diagnostics' ? 'Diagnostics' : 'Additional checks';
      add(group, groups[group]?.title || fallback, entry);
    }
  }
  return [...sections.values()].sort((a, b) => Number(a.closed) - Number(b.closed));
}

export default function LighthouseAudits({ lighthouse, categories }) {
  const [filter, setFilter] = useState('All');
  const groups = lighthouse.categoryGroups ?? {};
  return (
    <div className="space-y-6">
      {categories.map(([key, title]) => {
        const category = lighthouse.categories?.[key];
        const percentage = Number.isFinite(category?.score) ? Math.round(category.score * 100) : null;
        const score = key === 'agentic-browsing' ? agenticCount(lighthouse) : percentage;
        if (!category && key !== 'agentic-browsing') return null;
        const sections = groupAudits(categoryEntries(lighthouse, key), groups, key);
        return (
          <section key={key} id={`audit-${key}`} className="scroll-mt-28 rounded-xl border border-slate-200 p-4 sm:p-5">
            <div className="flex items-center gap-3">
              <h3 className="font-bold text-slate-950">{key === 'performance' ? 'Performance audits' : title}</h3>
              {score !== null && <span className="rounded-md bg-teal-50 px-2 py-1 text-xs font-bold tabular-nums text-teal-900">
                {score}{key !== 'agentic-browsing' && '/100'}
              </span>}
            </div>
            {!category && <p className="mt-2 text-sm text-slate-600">The PageSpeed Insights API did not return Agentic Browsing for this scan.</p>}
            {category?.description && <p className="mt-2 text-sm text-slate-600"><AuditText value={category.description} /></p>}
            {key === 'performance' && (
              <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Filter performance audits by metric">
                <span className="mr-1 text-xs font-medium text-slate-700">Audits relevant to</span>
                {metricFilters.map(metric => <button key={metric} type="button" aria-pressed={filter === metric}
                  onClick={() => setFilter(metric)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${filter === metric ? 'border-teal-700 bg-teal-50 text-teal-900' : 'border-slate-200 text-slate-600'}`}>{metric}</button>)}
              </div>
            )}
            <div className="mt-3 space-y-3">
              {sections.map(section => {
                const entries = key === 'performance' && filter !== 'All' ?
                  section.entries.filter(({ audit }) => audit.metricSavings?.[filter] != null || audit.relevantMetrics?.includes(filter)) :
                  section.entries;
                return entries.length ? <AuditGroup key={section.name} section={section} entries={entries} /> : null;
              })}
              {key === 'performance' && filter !== 'All' &&
                !sections.some(section => section.entries.some(({ audit }) => audit.metricSavings?.[filter] != null || audit.relevantMetrics?.includes(filter))) &&
                <p className="text-sm text-slate-600">Lighthouse did not tag any audits for this metric.</p>}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function AuditGroup({ section, entries }) {
  const rows = (
    <>
      {section.description && <p className="mb-2 text-xs text-slate-600"><AuditText value={section.description} /></p>}
      <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
        {entries.map(({ audit, ref }) => <AuditRow key={ref.id} audit={audit} />)}
      </div>
    </>
  );
  if (!section.closed) return <div><h4 className="mb-2 text-sm font-semibold text-slate-800">{section.name}</h4>{rows}</div>;
  return <details className="rounded-lg border border-slate-200 p-3">
    <summary className="cursor-pointer text-sm font-semibold text-slate-800">{section.name} ({entries.length})</summary>
    <div className="mt-2">{rows}</div>
  </details>;
}

function AuditRow({ audit }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="px-3 py-2.5" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-sm">
        <span className="font-medium text-slate-900">{audit.title || audit.id}</span>
        {audit.displayValue && <span className="ml-2 text-xs font-semibold text-teal-800">{audit.displayValue}</span>}
      </summary>
      {open && <div className="mt-2 space-y-2">
        {audit.description && <p className="text-xs leading-relaxed text-slate-600"><AuditText value={audit.description} /></p>}
        {audit.errorMessage && <p className="text-xs text-rose-700">{audit.errorMessage}</p>}
        {audit.warnings?.map((warning, index) => <p key={index} className="text-xs text-amber-800">{warning}</p>)}
        <DetailValue value={audit.details} />
      </div>}
    </details>
  );
}

function formatValue(value, type) {
  if (typeof value !== 'number') return String(value);
  if (type === 'bytes') return `${(value / 1024).toFixed(1)} KiB`;
  if (type === 'ms' || type === 'timespanMs') return `${Math.round(value).toLocaleString()} ms`;
  return value.toLocaleString(undefined, { maximumFractionDigits: 3 });
}

const humanKey = key => key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' ');

function DetailValue({ value, type, depth = 0 }) {
  if (value == null || depth > 16) return null;
  if (typeof value !== 'object') {
    const image = safeImage(value);
    return image ? <img src={image} loading="lazy" className="max-h-28 max-w-32" alt="Audit thumbnail" /> :
      <span className="break-all">{formatValue(value, type)}</span>;
  }

  if (Array.isArray(value)) return value.length ? (
    <ul className="space-y-2 border-l border-slate-200 pl-3">
      {value.map((item, index) => <li key={index}><DetailValue value={item} depth={depth + 1} /></li>)}
    </ul>
  ) : null;

  if (value.type === 'node') return (
    <div className="space-y-1">
      {value.nodeLabel && <div>{value.nodeLabel}</div>}
      {value.snippet && <code className="block break-all text-teal-900">{value.snippet}</code>}
      {value.selector && <div className="break-all text-slate-500">{value.selector}</div>}
    </div>
  );

  if (value.type === 'link') {
    const href = safeLink(value.url);
    return href ? <a href={href} target="_blank" rel="noreferrer" className="break-all text-teal-800 underline">{value.text || value.url}</a> :
      <span className="break-all">{value.text || value.url}</span>;
  }

  if (Array.isArray(value.items) && value.headings?.length) return <AuditTable detail={value} depth={depth} />;

  const entries = Object.entries(value).filter(([key, item]) => key !== 'type' && item != null);
  return entries.length ? (
    <dl className="space-y-1 border-l border-slate-200 pl-3 text-xs text-slate-700">
      {entries.map(([key, item]) => (
        <div key={key} className="grid gap-1 sm:grid-cols-[minmax(6rem,0.5fr)_1fr]">
          <dt className="break-words font-medium capitalize text-slate-600">{humanKey(key)}</dt>
          <dd className="min-w-0"><DetailValue value={item} depth={depth + 1} /></dd>
        </div>
      ))}
    </dl>
  ) : null;
}

function AuditTable({ detail, depth }) {
  const headingKeys = new Set(detail.headings.map(heading => heading.key));
  return (
    <div className="overflow-x-auto rounded-lg bg-slate-50">
      <table className="w-full min-w-80 text-left text-xs text-slate-700">
        <thead className="border-b border-slate-200">
          <tr>{detail.headings.map((heading, index) => <th key={index} className="p-2" scope="col">{heading.label || humanKey(heading.key ?? 'Details')}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {detail.items.map((row, index) => {
            const values = row && typeof row === 'object' ? Object.entries(row)
              .filter(([key, item]) => !headingKeys.has(key) && key !== 'type' && item != null) : [];
            return (
              <tr key={index} className="align-top">
                {detail.headings.map((heading, column) => (
                  <td key={column} className="max-w-sm p-2">
                    <DetailValue value={row?.[heading.key]} type={heading.valueType ?? heading.itemType} depth={depth + 1} />
                    {column === 0 && values.length > 0 && <div className="mt-1"><DetailValue value={Object.fromEntries(values)} depth={depth + 1} /></div>}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
