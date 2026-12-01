import { useEffect, useState } from 'react';
import { Activity, ArrowLeft, ArrowUpRight, ChevronLeft, ChevronRight, Download, Monitor, Pause, Play, Search, Smartphone, Square } from 'lucide-react';
import ScanReport, { categories, formatMetric, scoreColors } from './ScanReport.jsx';
import UrlTreePicker from './UrlTreePicker.jsx';

const panel = 'rounded-2xl border border-slate-200 bg-white shadow-sm';
const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100';
const button = 'rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50';
const isActive = scan => ['pending', 'running', 'paused'].includes(scan?.status);
const stopPolling = () => false;
const pollHistory = data => data.scans.some(isActive);
const pollResults = data => isActive(data.scan);
const pollReport = data => isActive(data.result);
const formatDate = date => new Date(date).toLocaleString();

function useScanQuery(request, path, revision = 0, keepPolling = stopPolling) {
  const [response, setResponse] = useState(null);

  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    let timer;

    async function refresh() {
      try {
        const data = await request(path, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setResponse({ path, data, error: '' });
        if (keepPolling(data)) timer = setTimeout(refresh, 3000);
      } catch (error) {
        if (controller.signal.aborted) return;
        setResponse(previous => ({ path, data: previous?.path === path ? previous.data : null, error: error.message }));
        if (keepPolling !== stopPolling) timer = setTimeout(refresh, 10000);
      }
    }

    refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [request, path, revision, keepPolling]);

  return path && response?.path === path ? response : { data: null, error: '' };
}

function useDebouncedSearch(value) {
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSearch(value.trim()), 250);
    return () => clearTimeout(timer);
  }, [value]);
  return search;
}

export default function PerformanceScans({ request, apiBase, websites, websiteId, websiteError, onWebsiteChange }) {
  const website = websiteId ? websites.find(item => item.id === websiteId) : websites[0];

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <a href="#/" className="mb-4 inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-teal-800">
            <ArrowLeft size={16} /> Websites
          </a>
          <h1 className="text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">Performance scans</h1>
          <p className="mt-1 text-sm text-slate-600">Review Lighthouse results for each page on mobile and desktop.</p>
        </div>
        {!!websites.length && <label className="w-full text-sm font-semibold text-slate-700 sm:w-64">
          Website
          <select className={field + ' mt-1'} value={website?.id ?? ''} onChange={event => onWebsiteChange(event.target.value)}>
            {!website && <option value="" disabled>Select a website</option>}
            {websites.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
      </div>
      {websiteError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{websiteError}</p>}
      {website ? <WebsiteScans key={website.id} request={request} apiBase={apiBase} website={website} /> :
        <p className={panel + ' p-6 text-sm text-slate-600'}>Choose a registered website to view scans.</p>}
    </main>
  );
}

function WebsiteScans({ request, apiBase, website }) {
  const endpoint = `/websites/${website.id}/scans`;
  const [scanId, setScanId] = useState('');
  const [device, setDevice] = useState('mobile');
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [revision, setRevision] = useState(0);
  const [reportResult, setReportResult] = useState(null);
  const [control, setControl] = useState(null);
  const [controlError, setControlError] = useState('');
  const [changing, setChanging] = useState(false);
  const search = useDebouncedSearch(query);
  const { data: history, error: historyError } = useScanQuery(request, endpoint, revision, pollHistory);
  const scans = (history?.scans ?? []).map(run => newerScan(run, control));
  const selectedId = scanId || scans[0]?.id;
  const params = new URLSearchParams({ page, strategy: device, search });
  const detailPath = selectedId ? `${endpoint}/${selectedId}?${params}` : null;
  const { data: detail, error: detailError } = useScanQuery(request, detailPath, revision, pollResults);
  const fetchedScan = detail?.scan ?? scans.find(item => item.id === selectedId);
  const scan = newerScan(newerScan(fetchedScan, scans.find(run => run.id === selectedId)), control?.id === selectedId ? control : null);
  const stats = detail?.devices?.[device];
  const active = (isActive(scan) ? scan : scans.find(item => item.id !== scan?.id && isActive(item))) ||
    Boolean(scanId && !scan && !historyError);
  const reportPath = reportResult ? `${endpoint}/${reportResult.scanId}/results/${reportResult.id}` : null;
  const { data: report, error: reportError } = useScanQuery(request, reportPath, 0, pollReport);

  function scanStarted(id) {
    setScanId(id);
    setControlError('');
    setPage(1);
    setQuery('');
    setRevision(value => value + 1);
  }

  function viewScan(id) {
    setScanId(id);
    setPage(1);
    setQuery('');
    setControlError('');
    document.getElementById('page-results-heading')?.focus();
  }

  async function changeScan(run, action) {
    if (changing) return;
    if (action === 'stop' && !window.confirm('Stop this scan? Finished reports will stay available. Unfinished analyses will be cancelled.')) return;
    setChanging(true);
    setControlError('');
    try {
      const result = await request(`${endpoint}/${run.id}/control`, {
        method: 'PATCH', body: JSON.stringify({ action })
      });
      setControl(result.scan);
    } catch (error) {
      setControlError(error.message);
    } finally {
      setRevision(value => value + 1);
      setChanging(false);
    }
  }

  return (
    <>
      <ScanSetup request={request} website={website} endpoint={endpoint} active={active} onStarted={scanStarted} />

      <ScanHistory scans={scans} selectedScan={scan} selectedId={selectedId}
        loading={!history && !historyError} error={controlError || historyError} onSelect={viewScan}
        exportBase={`${apiBase}${endpoint}`} changing={changing} onChange={changeScan} />

      <section className={panel + ' overflow-hidden'} aria-label="Scan results">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 id="page-results-heading" tabIndex={-1} className="scroll-mt-4 text-lg font-bold text-slate-950">Page results</h2>
            {stats && <p className="mt-0.5 text-sm text-slate-600">
              {stats.completed} of {stats.total} completed · {stats.failed} failed
              {!!stats.stopped && ` · ${stats.stopped} stopped`}
              {stats.average_score != null && ` · Average performance ${stats.average_score}/100`}
            </p>}
          </div>
          <div role="group" aria-label="Report device" className="flex gap-1 rounded-xl bg-slate-100 p-1">
            {[['mobile', 'Mobile', Smartphone], ['desktop', 'Desktop', Monitor]].map(([value, text, Icon]) =>
              <button key={value} type="button" aria-pressed={device === value}
                onClick={() => { setDevice(value); setPage(1); }}
                className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold ${device === value ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>
                <Icon size={16} aria-hidden="true" />{text}
              </button>
            )}
          </div>
        </div>
        <div className="px-5 py-4">
          <label className="relative block sm:max-w-sm">
            <span className="sr-only">Search results by URL</span>
            <Search size={16} className="pointer-events-none absolute left-3 top-2.5 text-slate-400" />
            <input className={field + ' pl-9'} placeholder="Search scanned URLs" maxLength={300}
              value={query} onChange={event => { setQuery(event.target.value); setPage(1); }} />
          </label>
        </div>
        {detailError && <p role="alert" className="px-5 pb-4 text-sm text-rose-700">{detailError}</p>}
        {detail?.results.length > 0 ?
          <ResultsTable results={detail.results} scanStatus={scan?.status} onOpen={row => setReportResult({ id: row.id, scanId: selectedId })} /> :
          !detailError && <p className="px-5 pb-6 text-sm text-slate-600">{detail ? 'No pages match this view.' :
            selectedId ? 'Loading scan results…' : 'Start a scan to see page results here.'}</p>}
        {detail?.pages > 1 &&
          <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 text-sm text-slate-600">
            <span>Page {detail.page} of {detail.pages}</span>
            <PageButtons page={page} pages={detail.pages} onChange={setPage} />
          </div>}
      </section>
      {reportResult && <ScanReport result={report?.result} error={reportError}
        lighthouseUrl={`${apiBase}${reportPath}/lighthouse.html`}
        onDeviceChange={id => setReportResult(current => ({ ...current, id }))}
        onClose={() => setReportResult(null)} />}
    </>
  );
}

function newerScan(current, update) {
  if (!current) return update;
  if (current.id !== update?.id) return current;
  const previousTime = Date.parse(current.control_updated_at) || 0;
  return Date.parse(update.control_updated_at) > previousTime ? update : current;
}

function ScanHistory({ scans, selectedScan, selectedId, loading, error, onSelect, exportBase, changing, onChange }) {
  const runs = selectedScan && !scans.some(scan => scan.id === selectedScan.id) ? [selectedScan, ...scans] : scans;

  return (
    <section className={panel + ' overflow-hidden'} aria-labelledby="scan-history-heading">
      <div className="flex items-center justify-between gap-3 px-5 py-4">
        <h2 id="scan-history-heading" className="text-lg font-bold text-slate-950">Scan history</h2>
        {runs.length > 0 && <span className="text-xs font-medium text-slate-600">
          {runs.length} {runs.length === 1 ? 'run' : 'runs'}
        </span>}
      </div>
      {error && <p role="alert" className="px-5 pb-4 text-sm text-rose-700">{error}</p>}
      {runs.length > 0 ? (
        <div className="max-h-80 overflow-auto border-t border-slate-200">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="sticky top-0 bg-slate-50 text-xs text-slate-600 shadow-sm">
              <tr>{['Created', 'Status', 'Completed', 'Failed', 'Stopped', 'Actions'].map(column => (
                <th key={column} scope="col" className="px-4 py-3 first:pl-5">
                  {column}
                </th>
              ))}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {runs.map(item => {
                const selected = item.id === selectedId;
                const run = selected && selectedScan ? selectedScan : item;
                return <tr key={run.id} className={selected ? 'bg-teal-50/70' : 'hover:bg-slate-50'}>
                  <th scope="row" className="whitespace-nowrap py-3 pl-5 pr-4 text-sm font-medium text-slate-900">
                    <time dateTime={run.created_at}>{formatDate(run.created_at)}</time>
                  </th>
                  <td className="px-4 py-3"><PageStatus status={run.status} /></td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums text-slate-700">
                    {run.completed} / {run.total}
                    <progress aria-label="Finished analyses, including failures" value={run.completed + run.failed}
                      max={run.total || 1} className="mt-1 block h-1.5 w-24 accent-teal-700" />
                  </td>
                  <td className="px-4 py-3 tabular-nums text-slate-700">{run.failed}</td>
                  <td className="px-4 py-3 tabular-nums text-slate-700">{run.stopped ?? 0}</td>
                  <td className="px-4 py-3 pr-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button type="button" aria-label={`View results for the scan created ${formatDate(run.created_at)}`}
                        aria-pressed={selected} onClick={() => onSelect(run.id)}
                        className={button + ' inline-flex items-center gap-1 whitespace-nowrap bg-white'}>
                        {selected ? 'Viewing' : 'View results'} <ArrowUpRight size={14} aria-hidden="true" />
                      </button>
                      {isActive(run) && <ScanControls scan={run} changing={changing} onChange={action => onChange(run, action)} />}
                      <a href={`${exportBase}/${run.id}/export.xlsx`} download
                        className={button + ' inline-flex items-center gap-1.5 whitespace-nowrap bg-white'}>
                        <Download size={16} aria-hidden="true" /> Export Excel
                      </a>
                    </div>
                    {run.status === 'paused' && <p className="mt-1 text-xs text-slate-600">Analyses already running can finish.</p>}
                  </td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>
      ) : !error && (
        <p className="px-5 pb-5 text-sm text-slate-600">{loading ? 'Loading scan history…' : 'No scans yet.'}</p>
      )}
    </section>
  );
}

function ScanSetup({ request, website, endpoint, active, onStarted }) {
  const [scope, setScope] = useState('all');
  const [selectedUrls, setSelectedUrls] = useState(() => new Map());
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const { data, error: urlError } = useScanQuery(request, `/websites/${website.id}/urls/tree`, website.url_count);
  const urlCount = data?.urls.length ?? website.url_count ?? 0;
  const selectedCount = scope === 'all' ? urlCount : selectedUrls.size;

  function updateSelection(items, selected) {
    setScope('selected');
    setSelectedUrls(previous => {
      const next = new Map(previous);
      for (const { id, url } of items) {
        if (selected) next.set(id, url);
        else next.delete(id);
      }
      return next;
    });
  }

  async function submit(event) {
    event.preventDefault();
    if (starting || active || !selectedCount) return;
    setStarting(true);
    setError('');
    try {
      const body = scope === 'selected' ? { urlIds: [...selectedUrls.keys()] } : {};
      const result = await request(endpoint, { method: 'POST', body: JSON.stringify(body) });
      onStarted(result.scanId);
    } catch (error) {
      setError(error.message);
    } finally {
      setStarting(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid items-start gap-4 lg:grid-cols-[1fr_1.2fr]">
      <section className={panel + ' min-w-0 space-y-3 p-5'} aria-label="New scan">
        <h2 className="text-sm font-semibold text-slate-800">New scan</h2>
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-0 flex-1 text-sm text-slate-700">
            Pages to scan
            <select className={field + ' mt-1'} value={scope} onChange={event => {
              setScope(event.target.value);
              if (event.target.value === 'all') setSelectedUrls(new Map());
            }}>
              <option value="all">All discovered URLs ({urlCount})</option>
              <option value="selected">Choose specific pages</option>
            </select>
          </label>
          <button disabled={starting || active || !selectedCount}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800">
            <Activity size={16} /> {starting ? 'Starting…' : 'Start scan'}
          </button>
        </div>
        {scope === 'selected' && selectedUrls.size === 0 &&
          <p className="text-xs text-slate-600">Select pages or branches in the URL tree.</p>}
        {scope === 'selected' && selectedUrls.size > 0 &&
          <SelectedUrlReview urls={selectedUrls} onRemove={id => updateSelection([{ id }], false)} />}
        <p className="text-xs text-slate-600">
          {active ? (active.status === 'paused' ? 'Resume or stop the paused scan before starting another.' : 'A scan is already in progress for this website.') :
            `Mobile and desktop · ${selectedCount * 2} analyses before retries`}
        </p>
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      </section>
      <UrlTreePicker urls={data?.urls} error={urlError} selection={selectedUrls} onChange={updateSelection}
        onClear={() => { setScope('selected'); setSelectedUrls(new Map()); }} />
    </form>
  );
}

function SelectedUrlReview({ urls, onRemove }) {
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(50);
  const visible = [];
  if (open) {
    for (const entry of urls) {
      if (visible.length === limit) break;
      visible.push(entry);
    }
  }
  return (
    <details className="text-xs text-slate-700" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer py-1 font-semibold">Review {urls.size} selected URLs</summary>
      {open && <ul className="max-h-40 divide-y divide-slate-100 overflow-y-auto">
        {visible.map(([id, url]) => (
          <li key={id} className="flex items-start justify-between gap-2 py-1.5">
            <span className="min-w-0 break-all">{url}</span>
            <button type="button" aria-label={`Remove ${url}`} className="shrink-0 text-teal-800 underline"
              onClick={() => onRemove(id)}>Remove</button>
          </li>
        ))}
        {urls.size > limit && <li className="py-1.5">
          <button type="button" className="text-teal-800 underline" onClick={() => setLimit(count => count + 50)}>Show more</button>
        </li>}
      </ul>}
    </details>
  );
}

function ScanControls({ scan, changing, onChange }) {
  const paused = scan.status === 'paused';
  const Icon = paused ? Play : Pause;
  return <>
    <button type="button" className={button + ' inline-flex items-center gap-1.5'} disabled={changing}
      onClick={() => onChange(paused ? 'resume' : 'pause')}>
      <Icon size={16} aria-hidden="true" /> {paused ? 'Resume' : 'Pause'}
    </button>
    <button type="button" className={button + ' inline-flex items-center gap-1.5 border-rose-200 text-rose-700'}
      disabled={changing} onClick={() => onChange('stop')}>
      <Square size={15} aria-hidden="true" /> Stop
    </button>
  </>;
}

function PageButtons({ page, pages, onChange, label = 'Result pages' }) {
  return (
    <div role="group" aria-label={label} className="flex gap-1">
      <button type="button" disabled={page <= 1} onClick={() => onChange(page - 1)} className={button} aria-label={`Previous: ${label}`}><ChevronLeft size={16} /></button>
      <button type="button" disabled={page >= pages} onClick={() => onChange(page + 1)} className={button} aria-label={`Next: ${label}`}><ChevronRight size={16} /></button>
    </div>
  );
}

const statusStyle = {
  pending: 'bg-slate-100 text-slate-700',
  running: 'bg-blue-50 text-blue-800',
  paused: 'bg-amber-50 text-amber-900',
  stopped: 'bg-slate-200 text-slate-800',
  completed: 'bg-emerald-50 text-emerald-800',
  failed: 'bg-rose-50 text-rose-800'
};

function PageStatus({ status, scanStatus }) {
  const display = scanStatus === 'stopped' && ['pending', 'running'].includes(status) ? 'stopped' :
    scanStatus === 'paused' && status === 'pending' ? 'paused' : status;
  return <span className={`inline-flex rounded-full px-2 py-1 text-xs font-semibold capitalize ${statusStyle[display] ?? ''}`}>{display}</span>;
}

function ResultsTable({ results, scanStatus, onOpen }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-left text-sm">
        <thead className="border-y border-slate-200 bg-slate-50 text-xs text-slate-600">
          <tr>{['URL', 'Status', ...categories.map(([, name]) => name), 'LCP', 'Report'].map(heading =>
            <th key={heading} scope="col" className="px-4 py-3 first:pl-5">{heading}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {results.map(row => (
            <tr key={row.id} className="hover:bg-slate-50">
              <td className="max-w-sm px-4 py-3 pl-5">
                <button onClick={() => onOpen(row)} className="block break-all text-left font-medium text-slate-900 hover:text-teal-800 hover:underline">{row.url}</button>
              </td>
              <td className="px-4 py-3"><PageStatus status={row.status} scanStatus={scanStatus} /></td>
              {categories.map(([key]) => {
                const score = key === 'performance' ? row.score : row.category_scores?.[key];
                return <td key={key} className="px-4 py-3">
                  <span className="inline-flex min-w-9 justify-center rounded-full px-2 py-1 text-xs font-bold tabular-nums"
                    style={{ color: scoreColors(score).ink, backgroundColor: scoreColors(score).wash }}>{score ?? '—'}</span>
                </td>;
              })}
              <td className="whitespace-nowrap px-4 py-3 tabular-nums text-slate-700">{formatMetric('lcpMs', row.metrics?.lcpMs)}</td>
              <td className="px-4 py-3 pr-5">
                <button onClick={() => onOpen(row)} className={button + ' inline-flex items-center gap-1 whitespace-nowrap'}>
                  View <ArrowUpRight size={14} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
