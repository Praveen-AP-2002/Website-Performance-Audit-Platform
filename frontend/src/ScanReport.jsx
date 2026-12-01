import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Download, Image, Monitor, Smartphone, X } from 'lucide-react';
import FieldData from './FieldData.jsx';
import LighthouseAudits, { agenticCount, AuditText, safeImage } from './LighthouseAudits.jsx';
import ScriptTreemap from './ScriptTreemap.jsx';

export const categories = [
  ['performance', 'Performance'],
  ['accessibility', 'Accessibility'],
  ['best-practices', 'Best practices'],
  ['seo', 'SEO']
];

const metrics = [
  ['fcpMs', 'First Contentful Paint'],
  ['lcpMs', 'Largest Contentful Paint'],
  ['tbtMs', 'Total Blocking Time'],
  ['cls', 'Cumulative Layout Shift'],
  ['speedIndexMs', 'Speed Index']
];
const auditMetrics = [
  ['first-contentful-paint', 'FCP'],
  ['largest-contentful-paint', 'LCP'],
  ['total-blocking-time', 'TBT'],
  ['cumulative-layout-shift', 'CLS'],
  ['speed-index', 'SI']
];
const reportCategories = [...categories, ['agentic-browsing', 'Agentic Browsing']];

export function formatMetric(key, value) {
  if (!Number.isFinite(value)) return '—';
  if (key === 'cls') return value.toFixed(3);
  return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`;
}

export function scoreColors(score) {
  if (!Number.isFinite(score)) return { ink: '#475569', wash: '#f1f5f9', ring: '#94a3b8' };
  if (score >= 90) return { ink: '#065f46', wash: '#d1fae5', ring: '#34d399' };
  if (score >= 50) return { ink: '#92400e', wash: '#fef3c7', ring: '#fbbf24' };
  return { ink: '#9f1239', wash: '#ffe4e6', ring: '#fb7185' };
}

function ScoreRing({ score, name, display = score }) {
  const colors = scoreColors(score);
  const progress = Number.isFinite(score) ? Math.min(100, Math.max(0, score)) : 0;
  return (
    <div className="flex min-w-0 flex-col items-center gap-2 text-center">
      <div className="grid h-14 w-14 place-items-center rounded-full p-1 sm:h-16 sm:w-16"
        style={{ backgroundImage: `conic-gradient(${colors.ring} ${progress}%, #334155 ${progress}% 100%)` }}>
        <span className="grid h-full w-full place-items-center rounded-full bg-slate-900 text-lg font-semibold tabular-nums"
          style={{ color: colors.ring }}>
          {display ?? <><span aria-hidden="true">—</span><span className="sr-only">Unavailable</span></>}
        </span>
      </div>
      <span className="text-xs font-medium text-slate-200">{name}</span>
    </div>
  );
}

export default function ScanReport({ result, error, onClose, onDeviceChange, lighthouseUrl }) {
  const dialog = useRef(null);
  const [lastResult, setLastResult] = useState(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element.open) element.showModal();
  }, []);
  useEffect(() => { if (result) setLastResult(result); }, [result]);
  const headerResult = result ?? lastResult;

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="report-title"
      className="m-auto max-h-[94vh] w-[min(96vw,78rem)] max-w-none overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl backdrop:bg-slate-950/60">
      <header className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-200 bg-white px-5 py-4 sm:px-7">
        <div className="min-w-0">
          <h2 id="report-title" className="text-lg font-bold text-slate-950">Lighthouse report</h2>
          {headerResult && <p className="mt-0.5 break-all text-sm text-slate-600">{headerResult.url}</p>}
        </div>
        <button autoFocus type="button" aria-label="Close report" onClick={() => dialog.current.close()}
          className="shrink-0 rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-100"><X size={18} /></button>
      </header>
      {headerResult?.device_results && <div role="group" aria-label="Report device"
        className="flex gap-1 border-b border-slate-200 px-5 py-2 sm:px-7">
        {[['mobile', 'Mobile', Smartphone], ['desktop', 'Desktop', Monitor]].map(([id, name, Icon]) => (
          <button key={id} type="button" disabled={!result || !headerResult.device_results[id]} aria-pressed={headerResult.strategy === id}
            onClick={() => { if (result.strategy !== id) onDeviceChange(result.device_results[id]); }}
            className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold ${headerResult.strategy === id ? 'bg-teal-50 text-teal-900' : 'text-slate-600 hover:bg-slate-50'}`}>
            <Icon size={16} aria-hidden="true" />{name}
          </button>
        ))}
      </div>}
      {error && <p role="alert" className="p-6 text-sm text-rose-700">{error}</p>}
      {!result && !error && <p role="status" className="p-6 text-sm text-slate-600">Loading report…</p>}
      {result && (result.report?.lighthouse ?
        <FullReport key={result.id} result={result} lighthouseUrl={lighthouseUrl} /> : <ReportDetails key={result.id} result={result} />)}
    </dialog>
  );
}

function FullReport({ result, lighthouseUrl }) {
  const { lighthouse, fieldData, analysisTime } = result.report;
  const captured = lighthouse.fetchTime || analysisTime || result.completed_at;
  const officialAvailable = Boolean(lighthouse.audits && lighthouse.categories &&
    Number.isFinite(lighthouse.environment?.benchmarkIndex));
  const [view, setView] = useState(officialAvailable ? 'full' : 'summary');

  return (
    <div className="space-y-6 p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          {captured && <>Captured <time dateTime={captured}>{new Date(captured).toLocaleString()}</time></>}
        </p>
        <button type="button" onClick={() => downloadLighthouse(lighthouse, result.strategy)}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
          <Download size={15} aria-hidden="true" /> Download Lighthouse JSON
        </button>
      </div>
      <FieldData field={fieldData} device={result.strategy} />
      <section aria-labelledby="lab-view-title" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="lab-view-title" className="text-lg font-bold text-slate-950">Lab diagnostics</h3>
          {officialAvailable && <div role="group" aria-label="Lab report view" className="flex gap-1 rounded-lg bg-slate-100 p-1">
            {[['full', 'Full Lighthouse report'], ['summary', 'Audit dashboard summary']].map(([id, label]) => (
              <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold ${view === id ? 'bg-white text-teal-900 shadow-sm' : 'text-slate-600'}`}>
                {label}
              </button>
            ))}
          </div>}
        </div>
        {!lighthouse.categories?.['agentic-browsing'] &&
          <p className="text-sm text-slate-600">Google’s public API did not return Agentic Browsing for this scan.</p>}
        {!officialAvailable && <p className="text-sm text-slate-600">
          This saved response is missing information required by the Lighthouse renderer. The summary shows the available data.
        </p>}
        {view === 'full' ? (
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs">
              <span className="text-slate-600">Rendered by Google’s open-source Lighthouse viewer</span>
              <a href={lighthouseUrl} target="_blank" rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-teal-800 hover:underline">
                Open in new tab <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            </div>
            <iframe src={lighthouseUrl} title={`Full Lighthouse report for ${result.strategy}`}
              sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals"
              referrerPolicy="no-referrer" className="block h-[72vh] w-full bg-white" />
          </div>
        ) : <LabSummary result={result} captured={captured} />}
      </section>
    </div>
  );
}

function LabSummary({ result, captured }) {
  const { lighthouse } = result.report;
  const auditResults = lighthouse.audits ?? {};
  const [expanded, setExpanded] = useState(false);
  const metricRefs = lighthouse.categories?.performance?.auditRefs ?? [];
  const metricWeights = new Map(metricRefs.map(ref => [ref.id, ref.weight]));
  const scoreByMetric = auditMetrics.map(([id, short]) => ({
    id, short, score: auditResults[id]?.score, weight: metricWeights.get(id) ?? 0
  }));
  const totalWeight = scoreByMetric.reduce((sum, metric) => sum + (Number.isFinite(metric.score) ? metric.weight : 0), 0);
  const scriptNodes = auditResults['script-treemap-data']?.details?.nodes ?? [];
  const thumbnails = auditResults['screenshot-thumbnails']?.details?.items ?? [];
  const captures = {
    finalScreenshot: safeImage(auditResults['final-screenshot']?.details?.data),
    frames: thumbnails.flatMap(frame => safeImage(frame.data) ? [{ image: frame.data, timeMs: frame.timing }] : [])
  };
  const calculator = new URL('https://googlechrome.github.io/lighthouse/scorecalc/');
  const calculatorParams = new URLSearchParams({
    device: lighthouse.configSettings?.formFactor || result.strategy,
    version: lighthouse.lighthouseVersion || ''
  });
  for (const [id, short] of auditMetrics) {
    const value = auditResults[id]?.numericValue;
    if (Number.isFinite(value)) calculatorParams.set(short, String(id === 'cumulative-layout-shift' ? value.toFixed(3) : Math.round(value)));
  }
  calculator.hash = calculatorParams.toString();

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <div className="rounded-xl bg-slate-900 p-5">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
            {reportCategories.map(([key, name]) => <ScoreRing key={key} name={name}
              score={key === 'performance' ? result.score : result.category_scores?.[key]}
              display={key === 'agentic-browsing' ? agenticCount(lighthouse) : undefined} />)}
          </div>
          <div className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-slate-300">
            {[['0–49', 0], ['50–89', 50], ['90–100', 90]].map(([range, value]) => (
              <span key={range} className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ background: scoreColors(value).ring }} />{range}
              </span>
            ))}
          </div>
        </div>
        <p className="text-sm text-slate-600">Lab measurements can vary between runs. <a href={calculator.href}
          target="_blank" rel="noreferrer" className="font-semibold text-teal-800 underline">Open the scoring calculator</a></p>
        <div className="flex flex-wrap gap-2" aria-label="Performance score contributions">
          {scoreByMetric.filter(metric => totalWeight > 0 && metric.weight > 0 && Number.isFinite(metric.score)).map(metric =>
            <span key={metric.id} className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700">
              {metric.short} <strong>+{Math.round(metric.score * metric.weight / totalWeight * 100)}</strong>
            </span>)}
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <section aria-labelledby="full-metrics-title">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h4 id="full-metrics-title" className="font-bold text-slate-950">Performance metrics</h4>
              <button type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}
                className="text-xs font-semibold text-teal-800 underline">{expanded ? 'Collapse metrics' : 'Expand metrics'}</button>
            </div>
            <dl className="divide-y divide-slate-200 rounded-xl border border-slate-200">
              {metrics.map(([key, name], index) => {
                const audit = auditResults[auditMetrics[index][0]];
                const colors = scoreColors(Number.isFinite(audit?.score) ? audit.score * 100 : null);
                return <div key={key} className="px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-sm text-slate-700">{name}</dt>
                    <dd className="shrink-0 font-semibold tabular-nums" style={{ color: colors.ink }}>
                      {audit?.displayValue || formatMetric(key, result.metrics?.[key])}
                    </dd>
                  </div>
                  {expanded && (audit?.description || audit?.errorMessage) && <dd className="mt-1 text-xs text-slate-600">
                    <AuditText value={audit.errorMessage || audit.description} />
                  </dd>}
                </div>;
              })}
            </dl>
          </section>
          <ScreenshotTimeline report={captures} />
        </div>
        <LabEnvironment lighthouse={lighthouse} strategy={result.strategy} captured={captured} />
        <ScriptTreemap nodes={scriptNodes} />
      </div>
      <LighthouseAudits lighthouse={lighthouse} categories={reportCategories} />
    </div>
  );
}

function downloadLighthouse(lighthouse, strategy) {
  const file = new Blob([JSON.stringify(lighthouse, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = `lighthouse-${strategy}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function LabEnvironment({ lighthouse, strategy, captured }) {
  const config = lighthouse.configSettings ?? {};
  const throttling = config.throttling ?? {};
  const browser = lighthouse.environment?.hostUserAgent || lighthouse.userAgent;
  const displayedUrl = lighthouse.finalDisplayedUrl || lighthouse.finalUrl;
  const environment = [
    ['Captured at', captured ? new Date(captured).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'long' }) : null],
    ['Final URL', displayedUrl],
    ['Device', config.formFactor || strategy],
    ['Lighthouse version', lighthouse.lighthouseVersion],
    ['Session', !lighthouse.gatherMode || lighthouse.gatherMode === 'navigation' ? 'Single page · initial page load' : lighthouse.gatherMode],
    ['Throttling', config.throttlingMethod],
    ['Browser', browser]
  ];
  const conditions = [
    ['Round trip time', throttling.rttMs, 'ms'], ['Throughput', throttling.throughputKbps, 'Kbps'],
    ['Request latency', throttling.requestLatencyMs, 'ms'], ['Download', throttling.downloadThroughputKbps, 'Kbps'],
    ['Upload', throttling.uploadThroughputKbps, 'Kbps'], ['CPU slowdown', throttling.cpuSlowdownMultiplier, '×']
  ].filter(([, value]) => Number.isFinite(value));
  return (
    <section className="rounded-xl bg-slate-50 p-4" aria-labelledby="environment-title">
      <h4 id="environment-title" className="font-semibold text-slate-900">Test environment</h4>
      <dl className="mt-2 grid gap-x-4 gap-y-2 text-xs sm:grid-cols-2">
        {environment.filter(([, value]) => value).map(([label, value]) => <div key={label}>
          <dt className="font-semibold text-slate-700">{label}</dt><dd className="break-all text-slate-600">{value}</dd>
        </div>)}
      </dl>
      {!!conditions.length && <p className="mt-3 text-xs text-slate-600">
        {conditions.map(([label, value, unit]) => `${label} ${value} ${unit}`).join(' · ')}
      </p>}
      {!!lighthouse.runWarnings?.length && <ul className="mt-3 list-disc space-y-1 pl-4 text-xs text-amber-800">
        {lighthouse.runWarnings.map((warning, index) => <li key={index}>{warning}</li>)}
      </ul>}
    </section>
  );
}

function ReportDetails({ result }) {
  const report = result.report;
  const Device = result.strategy === 'mobile' ? Smartphone : Monitor;
  const status = result.status === 'pending' && result.control_status === 'paused' ? 'paused' : result.status;
  const categoriesWithFindings = categories.filter(([key]) => report?.findings?.[key]?.length);

  return (
    <div className="space-y-6 p-5 sm:p-7">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
        <span className="inline-flex items-center gap-2 font-semibold capitalize text-teal-800"><Device size={16} />{result.strategy}</span>
        <span className="capitalize">{status}</span>
        {result.completed_at && <time dateTime={result.completed_at}>{new Date(result.completed_at).toLocaleString()}</time>}
        {report?.version && <span>Lighthouse {report.version}</span>}
      </div>
      {result.status !== 'completed' ? (
        <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-700">
          {status === 'stopped' ? 'This analysis was stopped before a report was saved.' :
            status === 'paused' ? 'Resume the scan to run this analysis.' :
              result.error_message || 'The report will be available when this analysis finishes.'}
        </p>
      ) : (
        <>
          <section aria-label="Lighthouse scores" className="rounded-xl bg-slate-900 p-5">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {categories.map(([key, name]) => <ScoreRing key={key} name={name}
                score={key === 'performance' ? result.score : result.category_scores?.[key]} />)}
            </div>
            <div className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-slate-300">
              {[['0–49', 0], ['50–89', 50], ['90–100', 90]].map(([range, value]) => (
                <span key={range} className="inline-flex items-center gap-1.5">
                  <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: scoreColors(value).ring }} />{range}
                </span>
              ))}
            </div>
          </section>
          {!report && <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
            This scan saved performance metrics only. Run a new scan to collect the other categories and screenshots.
          </p>}
          <div className="grid gap-5 sm:grid-cols-2">
            <section aria-labelledby="metrics-title">
              <h3 id="metrics-title" className="mb-3 font-bold text-slate-950">Performance metrics</h3>
              <dl className="divide-y divide-slate-200 rounded-xl border border-slate-200">
                {metrics.map(([key, name]) => {
                  const value = result.metrics?.[key];
                  const colors = scoreColors(report?.metricScores?.[key]);
                  return <div key={key} className="flex items-center justify-between gap-3 px-4 py-3">
                    <dt className="text-sm text-slate-700">{name}</dt>
                    <dd className="shrink-0 font-semibold tabular-nums" style={{ color: colors.ink }}>{formatMetric(key, value)}</dd>
                  </div>;
                })}
              </dl>
            </section>
            {report && <ScreenshotTimeline report={report} />}
          </div>
          {!!categoriesWithFindings.length && (
            <section aria-labelledby="findings-title" className="space-y-2">
              <h3 id="findings-title" className="font-bold text-slate-950">Audit findings</h3>
              {categoriesWithFindings.map(([key, name]) => (
                <details key={key} className="rounded-xl border border-slate-200 px-4 py-3" open={key === 'performance'}>
                  <summary className="cursor-pointer text-sm font-semibold text-slate-800">{name} · {report.findings[key].length} findings</summary>
                  <ul className="mt-2 divide-y divide-slate-100">
                    {report.findings[key].map(audit => (
                      <li key={audit.id} className="py-2 text-sm">
                        <p className="font-medium text-slate-800">{audit.title}</p>
                        {audit.displayValue && <p className="text-xs font-medium text-teal-800">{audit.displayValue}</p>}
                        {audit.description && <p className="mt-0.5 text-xs text-slate-600">
                          {audit.description.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')}
                        </p>}
                      </li>
                    ))}
                  </ul>
                </details>
              ))}
            </section>
          )}
        </>
      )}
    </div>
  );
}

function ScreenshotTimeline({ report }) {
  const [selected, setSelected] = useState(null);
  const frames = report.frames ?? [];
  const preview = selected == null ? (report.finalScreenshot || frames[frames.length - 1]?.image) : frames[selected]?.image;

  return (
    <section aria-labelledby="screenshots-title">
      <h3 id="screenshots-title" className="mb-3 font-bold text-slate-950">Page capture</h3>
      <div className="flex min-h-40 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-2">
        {preview ? <img className="max-h-64 max-w-full object-contain" src={preview} alt={selected == null ? 'Final page capture' : `Page at ${formatMetric('time', frames[selected]?.timeMs)}`} /> :
          <p className="flex items-center gap-2 text-sm text-slate-600"><Image size={16} /> Lighthouse did not return a screenshot.</p>}
      </div>
      {!!frames.length && (
        <div className="mt-3 flex gap-2 overflow-x-auto pb-2" aria-label="Screenshot timeline">
          {frames.map((frame, index) => (
            <button type="button" key={index} onClick={() => setSelected(current => current === index ? null : index)}
              aria-label={`Frame ${index + 1} at ${formatMetric('time', frame.timeMs)}`} aria-pressed={selected === index}
              className={`w-20 shrink-0 rounded-lg border p-1 text-center text-xs text-slate-700 ${selected === index ? 'border-teal-700 bg-teal-50' : 'border-slate-200 hover:bg-slate-50'}`}>
              <img src={frame.image} alt="" loading="lazy" className="mb-1 h-11 w-full rounded-sm object-contain" />
              {formatMetric('time', frame.timeMs)}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
