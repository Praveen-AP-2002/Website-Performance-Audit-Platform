import { useEffect, useMemo, useState } from 'react';
import PerformanceScans from './PerformanceScans.jsx';
import {
  Activity, Globe2, Plus, RefreshCw, Search, Trash2, ExternalLink,
  ListChecks, AlertTriangle, CheckCircle2, Clock3, Layers3, X
} from 'lucide-react';

const API = import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:4000/api';

async function request(path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

const scansHash = websiteId => `#/scans${websiteId ? `/${websiteId}` : ''}`;

function formatDate(value) {
  if (!value) return 'Never';
  return new Date(value).toLocaleString();
}

function App() {
  const [websites, setWebsites] = useState([]);
  const [selected, setSelected] = useState(null);
  const [urls, setUrls] = useState([]);
  const [route, setRoute] = useState(() => window.location.hash);
  const scanRoute = /^#\/scans(?:\/([a-f\d-]+))?$/i.exec(route);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0, limit: 50 });
  const [runs, setRuns] = useState([]);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState({ name: '', baseUrl: '', sitemapUrl: '' });
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [page, setPage] = useState(1);

  async function loadWebsites() {
    const data = await request('/websites');
    setWebsites(data.websites);
    if (selected) {
      const refreshed = data.websites.find(w => w.id === selected.id);
      if (refreshed) setSelected(refreshed);
    }
  }

  async function loadUrls(websiteId, currentPage = page, query = search) {
    const params = new URLSearchParams({ page: String(currentPage), limit: '50' });
    if (query.trim()) params.set('search', query.trim());
    const data = await request(`/websites/${websiteId}/urls?${params}`);
    setUrls(data.urls);
    setPagination(data.pagination);
  }

  async function loadRuns(websiteId) {
    const data = await request(`/websites/${websiteId}/discovery-runs`);
    setRuns(data.runs);
  }

  async function refreshAll() {
    setLoading(true); setError('');
    try {
      await loadWebsites();
      if (selected) {
        await Promise.all([loadUrls(selected.id), loadRuns(selected.id)]);
      }
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }

  useEffect(() => {
    loadWebsites().catch(e => setError(e.message));
  }, []);

  useEffect(() => {
    function navigate() {
      setRoute(window.location.hash);
      window.scrollTo(0, 0);
    }
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);

  useEffect(() => {
    if (!selected) return;
    setPage(1);
    Promise.all([loadUrls(selected.id, 1, ''), loadRuns(selected.id)])
      .catch(e => setError(e.message));
  }, [selected?.id]);

  useEffect(() => {
    if (!selected) return;
    const timer = setTimeout(() => loadUrls(selected.id, page, search).catch(e => setError(e.message)), 250);
    return () => clearTimeout(timer);
  }, [search, page]);

  const totalUrls = useMemo(() => websites.reduce((sum, w) => sum + Number(w.url_count || 0), 0), [websites]);

  async function addWebsite(e) {
    e.preventDefault(); setError(''); setNotice('');
    try {
      const body = { ...form, sitemapUrl: form.sitemapUrl.trim() || null };
      const data = await request('/websites', { method: 'POST', body: JSON.stringify(body) });
      setForm({ name: '', baseUrl: '', sitemapUrl: '' });
      setShowForm(false);
      await loadWebsites();
      setSelected(data.website);
      setNotice('Website added. Run URL discovery to populate its page list.');
    } catch (e) { setError(e.message); }
  }

  async function discover() {
    if (!selected) return;
    setDiscovering(true); setError(''); setNotice('');
    try {
      const result = await request(`/websites/${selected.id}/discover`, { method: 'POST' });
      setNotice(`Discovery completed: ${result.discoveredCount} URLs found, ${result.newCount} new URLs saved, ${result.warningCount} warnings.`);
      await Promise.all([loadWebsites(), loadUrls(selected.id, 1, search), loadRuns(selected.id)]);
      setPage(1);
    } catch (e) { setError(e.message); await loadRuns(selected.id).catch(() => {}); }
    finally { setDiscovering(false); }
  }

  async function removeWebsite(website) {
    if (!window.confirm(`Delete ${website.name}, its discovered URLs, and its scan history?`)) return;
    try {
      await request(`/websites/${website.id}`, { method: 'DELETE' });
      if (selected?.id === website.id) { setSelected(null); setUrls([]); setRuns([]); }
      await loadWebsites();
      setNotice(`${website.name} deleted.`);
    } catch (e) { setError(e.message); }
  }

  return (
    <div className="min-h-screen">
      <header className="bg-slate-950 text-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-5">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-blue-500/20 p-2 text-blue-300"><Activity size={24}/></div>
            <div><h1 className="text-lg font-semibold">Website Performance Audit</h1></div>
          </div>
          <nav aria-label="Main navigation" className="flex items-center gap-1 text-sm">
            <a href="#/" aria-current={!scanRoute ? 'page' : undefined}
              className={`rounded-lg px-3 py-2 ${scanRoute ? 'text-slate-300 hover:bg-slate-800' : 'bg-slate-800 text-white'}`}>Websites</a>
            <a href={scansHash(scanRoute?.[1] || selected?.id)} aria-current={scanRoute ? 'page' : undefined}
              className={`rounded-lg px-3 py-2 ${scanRoute ? 'bg-slate-800 text-white' : 'text-slate-300 hover:bg-slate-800'}`}>Scans</a>
          </nav>
        </div>
      </header>

      {scanRoute ? (
        <PerformanceScans request={request} apiBase={API} websites={websites} websiteId={scanRoute[1]} websiteError={error}
          onWebsiteChange={id => { window.location.hash = scansHash(id); }} />
      ) : <main className="mx-auto max-w-7xl px-5 py-8">
        <div className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div><p className="text-sm font-medium text-blue-700">WORKSPACE OVERVIEW</p><h2 className="mt-1 text-2xl font-bold text-slate-900">Websites & URL discovery</h2><p className="mt-1 text-sm text-slate-500">Register websites and discover every URL exposed through their XML sitemaps.</p></div>
          <button onClick={() => setShowForm(true)} className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"><Plus size={17}/> Add website</button>
        </div>

        {error && <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"><AlertTriangle size={18} className="mt-0.5 shrink-0"/><span>{error}</span><button className="ml-auto" onClick={() => setError('')}><X size={16}/></button></div>}
        {notice && <div className="mb-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 size={18} className="mt-0.5 shrink-0"/><span>{notice}</span><button className="ml-auto" onClick={() => setNotice('')}><X size={16}/></button></div>}

        <div className="mb-7 grid gap-4 sm:grid-cols-3">
          <Stat icon={<Globe2 size={19}/>} label="Registered websites" value={websites.length}/>
          <Stat icon={<Layers3 size={19}/>} label="Discovered URLs" value={totalUrls}/>
          <Stat icon={<ListChecks size={19}/>} label="Latest discovery runs" value={websites.filter(w => w.last_discovery_at).length}/>
        </div>

        <div className="grid gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between"><h3 className="font-semibold text-slate-900">Your websites</h3><button onClick={refreshAll} disabled={loading} className="rounded-md p-2 text-slate-500 hover:bg-slate-100" title="Refresh"><RefreshCw size={16} className={loading ? 'animate-spin' : ''}/></button></div>
            {websites.length === 0 ? <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center"><Globe2 className="mx-auto mb-2 text-slate-400" size={25}/><p className="text-sm font-medium text-slate-700">No websites added</p><p className="mt-1 text-xs text-slate-500">Add your first website to begin URL discovery.</p></div> :
              <div className="space-y-2">{websites.map(w => <button key={w.id} onClick={() => setSelected(w)} className={`w-full rounded-lg border p-3 text-left transition ${selected?.id === w.id ? 'border-blue-300 bg-blue-50' : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'}`}>
                <div className="flex items-start justify-between gap-2"><span className="truncate text-sm font-semibold text-slate-900">{w.name}</span><span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{w.url_count} URLs</span></div>
                <p className="mt-1 truncate text-xs text-slate-500">{w.base_url}</p>
                <p className="mt-2 text-[11px] text-slate-400">Last discovery: {formatDate(w.last_discovery_at)}</p>
              </button>)}</div>}
          </section>

          <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            {!selected ? <div className="flex min-h-72 flex-col items-center justify-center text-center"><Globe2 size={36} className="text-slate-300"/><h3 className="mt-3 font-semibold text-slate-800">Select a website</h3><p className="mt-1 max-w-sm text-sm text-slate-500">Choose a website from the left to discover and review its URLs.</p></div> :
              <>
                <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-start">
                  <div className="min-w-0"><h3 className="truncate text-lg font-semibold text-slate-900">{selected.name}</h3><a href={selected.base_url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 truncate text-sm text-blue-700 hover:underline">{selected.base_url}<ExternalLink size={13}/></a><p className="mt-1 text-xs text-slate-500">Sitemap: {selected.sitemap_url || 'Automatic discovery'}</p></div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <a href={scansHash(selected.id)} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"><Activity size={15}/> Scans</a>
                    <button onClick={discover} disabled={discovering} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"><RefreshCw size={15} className={discovering ? 'animate-spin' : ''}/>{discovering ? 'Discovering…' : 'Discover URLs'}</button>
                    <button onClick={() => removeWebsite(selected)} className="rounded-lg border border-red-200 p-2 text-red-600 hover:bg-red-50" title="Delete website"><Trash2 size={16}/></button>
                  </div>
                </div>
                <div className="my-4 grid gap-3 sm:grid-cols-3">
                  <MiniStat label="URLs stored" value={selected.url_count || 0}/>
                  <MiniStat label="Latest run" value={runs[0]?.status || 'Not run'}/>
                  <MiniStat label="Warnings" value={runs[0]?.warning_count ?? '—'}/>
                </div>
                <div className="mb-3 flex flex-col justify-between gap-2 sm:flex-row sm:items-center"><h4 className="font-semibold text-slate-800">Discovered pages <span className="ml-1 text-xs font-normal text-slate-500">({pagination.total})</span></h4><div className="relative"><Search size={15} className="absolute left-3 top-2.5 text-slate-400"/><input value={search} onChange={e => {setSearch(e.target.value); setPage(1);}} placeholder="Search URLs…" className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-400 sm:w-64"/></div></div>
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full min-w-[650px] text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-3">URL</th><th className="px-3 py-3">Source sitemap</th><th className="px-3 py-3">First discovered</th></tr></thead>
                    <tbody className="divide-y divide-slate-100">{urls.length ? urls.map(u => <tr key={u.id} className="hover:bg-slate-50"><td className="max-w-[340px] px-3 py-3"><a href={u.url} target="_blank" rel="noreferrer" className="break-all text-blue-700 hover:underline">{u.url}</a></td><td className="max-w-[180px] truncate px-3 py-3 text-xs text-slate-500" title={u.source_sitemap}>{u.source_sitemap}</td><td className="whitespace-nowrap px-3 py-3 text-xs text-slate-500">{formatDate(u.first_discovered_at)}</td></tr>) : <tr><td colSpan="3" className="px-3 py-10 text-center text-sm text-slate-500">{search ? 'No matching URLs.' : 'No URLs discovered yet. Run discovery to populate this list.'}</td></tr>}</tbody>
                  </table>
                </div>
                <div className="mt-3 flex items-center justify-between text-xs text-slate-500"><span>Page {pagination.page} of {Math.max(1, pagination.pages)}</span><div className="flex gap-2"><button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="rounded border border-slate-200 px-3 py-1.5 hover:bg-slate-50">Previous</button><button disabled={page >= pagination.pages} onClick={() => setPage(p => p + 1)} className="rounded border border-slate-200 px-3 py-1.5 hover:bg-slate-50">Next</button></div></div>
                {runs.length > 0 && <div className="mt-6"><h4 className="mb-2 font-semibold text-slate-800">Discovery history</h4><div className="space-y-2">{runs.slice(0, 5).map(r => <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs"><span className="flex items-center gap-2 text-slate-700"><Clock3 size={14}/>{formatDate(r.started_at)}</span><span className="text-slate-500">{r.discovered_count} URLs · {r.new_count} new · {r.warning_count} warnings</span><span className={`rounded-full px-2 py-1 ${r.status === 'completed' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>{r.status}</span></div>)}</div></div>}
              </>}
          </section>
        </div>
      </main>}

      {showForm && <div className="fixed inset-0 z-20 flex items-center justify-center bg-slate-950/50 p-4">
        <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl">
          <div className="mb-5 flex items-center justify-between"><div><h3 className="text-lg font-semibold text-slate-900">Add website</h3><p className="text-sm text-slate-500">Register a website for URL discovery.</p></div><button onClick={() => setShowForm(false)} className="rounded-md p-2 text-slate-500 hover:bg-slate-100"><X size={18}/></button></div>
          <form onSubmit={addWebsite} className="space-y-4">
            <Field label="Website name" placeholder="e.g. embedUR" value={form.name} onChange={v => setForm(f => ({...f, name:v}))} required/>
            <Field label="Website origin" placeholder="https://embedur.ai" value={form.baseUrl} onChange={v => setForm(f => ({...f, baseUrl:v}))} required/>
            <Field label="Sitemap URL (optional)" placeholder="Auto-detect from robots.txt if blank" value={form.sitemapUrl} onChange={v => setForm(f => ({...f, sitemapUrl:v}))}/>
            <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setShowForm(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm">Cancel</button><button className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">Add website</button></div>
          </form>
        </div>
      </div>}
    </div>
  );
}

function Stat({icon,label,value}) { return <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-center gap-2 text-sm text-slate-500">{icon}{label}</div><div className="mt-2 text-2xl font-bold text-slate-900">{value}</div></div>; }
function MiniStat({label,value}) { return <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-lg font-semibold text-slate-900">{value}</p></div>; }
function Field({label,value,onChange,placeholder,required}) { return <label className="block"><span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span><input required={required} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"/></label>; }

export default App;
