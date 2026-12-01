import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, FileText, Folder, Globe2, Search } from 'lucide-react';

const emptyUrls = [];
const pageSize = 30;
const fullExpansionLimit = 1000;
const checkboxStyle = 'h-4 w-4 shrink-0 accent-teal-700';

function makeBranch(label, depth, key) {
  return { label, depth, key, children: new Map(), pages: [], urls: [] };
}

function decodeSegment(segment) {
  try { return decodeURIComponent(segment); }
  catch { return segment; }
}

function buildTree(urls, filter) {
  const origins = new Map();
  for (const item of urls) {
    if (filter && !item.url.toLowerCase().includes(filter)) continue;
    const url = new URL(item.url);
    if (!origins.has(url.origin)) origins.set(url.origin, makeBranch(url.host, 0, url.origin));
    let branch = origins.get(url.origin);
    branch.urls.push(item);

    for (const segment of url.pathname.split('/').filter(Boolean)) {
      if (!branch.children.has(segment)) {
        branch.children.set(segment, makeBranch(decodeSegment(segment), branch.depth + 1, `${branch.key}/${segment}`));
      }
      branch = branch.children.get(segment);
      branch.urls.push(item);
    }

    branch.pages.push({
      ...item,
      path: url.pathname + url.search + url.hash,
      suffix: url.search + url.hash
    });
  }
  return origins;
}

function BranchCheckbox({ branch, selection, onChange }) {
  const checkbox = useRef(null);
  const count = branch.urls.reduce((total, { id }) => total + (selection.has(id) ? 1 : 0), 0);
  const checked = count === branch.urls.length;
  const partial = count > 0 && !checked;

  useEffect(() => { checkbox.current.indeterminate = partial; }, [partial]);

  return <input ref={checkbox} type="checkbox" className={checkboxStyle} checked={checked}
    aria-label={`Select pages under ${branch.label}`}
    onChange={event => onChange(branch.urls, event.target.checked)} />;
}

function UrlPage({ page, label, selection, onChange }) {
  return (
    <li>
      <label className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-sm text-slate-800 hover:bg-slate-50" title={page.url}>
        <input type="checkbox" className={checkboxStyle + ' mt-0.5'} checked={selection.has(page.id)}
          onChange={event => onChange([page], event.target.checked)} />
        <FileText size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-slate-400" />
        <span className="min-w-0 break-all">{label}</span>
      </label>
    </li>
  );
}

function TreeBranch({ branch, selection, onChange, expansion }) {
  const open = expansion.overrides.get(branch.key) ?? (expansion.mode === 'auto' ?
    branch.depth === 0 || (expansion.searching && branch.urls.length <= 20) : expansion.mode === 'expanded');
  const Icon = branch.depth === 0 ? Globe2 : Folder;
  const Chevron = open ? ChevronDown : ChevronRight;
  if (branch.depth > 0 && branch.children.size === 0 && branch.pages.length === 1) {
    const [page] = branch.pages;
    return <UrlPage page={page} label={branch.label + page.suffix} selection={selection} onChange={onChange} />;
  }

  return (
    <li className="min-w-0">
      <div className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-slate-50">
        <BranchCheckbox branch={branch} selection={selection} onChange={onChange} />
        <button type="button" aria-expanded={open} onClick={() => expansion.onToggle(branch.key, !open)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left text-slate-800">
          <Chevron size={15} aria-hidden="true" className="shrink-0 text-slate-500" />
          <Icon size={15} aria-hidden="true" className="shrink-0 text-teal-700" />
          <span className="min-w-0 flex-1 break-all font-medium">{branch.label}</span>
          <span className="shrink-0 text-xs text-slate-500">{branch.urls.length}</span>
        </button>
      </div>
      {open && <BranchContents branch={branch} selection={selection} onChange={onChange} expansion={expansion} />}
    </li>
  );
}

function BranchContents({ branch, selection, onChange, expansion }) {
  const [visible, setVisible] = useState(pageSize);
  const total = branch.pages.length + branch.children.size;
  const limit = expansion.showAll ? total : visible;
  const pages = branch.pages.slice(0, limit);
  const children = [];
  for (const entry of branch.children) {
    if (children.length + pages.length >= limit) break;
    children.push(entry);
  }
  const remaining = total - limit;

  return (
    <ul className="ml-3 space-y-0.5 border-l border-slate-200 pl-2">
      {pages.map(page => <UrlPage key={page.id} page={page} label={page.path === '/' ? 'Homepage /' : page.path}
        selection={selection} onChange={onChange} />)}
      {children.map(([segment, child]) =>
        <TreeBranch key={segment} branch={child} selection={selection} onChange={onChange} expansion={expansion} />)}
      {remaining > 0 && <li className="px-2 py-1">
        <button type="button" className="text-xs font-medium text-teal-800 underline" onClick={() => setVisible(count => count + pageSize)}>
          Show {Math.min(remaining, pageSize)} more
        </button>
      </li>}
    </ul>
  );
}

export default function UrlTreePicker({ urls, error, selection, onChange, onClear }) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [{ mode, overrides }, setExpansion] = useState(() => ({ mode: 'auto', overrides: new Map() }));
  useEffect(() => {
    const timer = setTimeout(() => setFilter(search.trim().toLowerCase()), 200);
    return () => clearTimeout(timer);
  }, [search]);
  const tree = useMemo(() => buildTree(urls ?? emptyUrls, filter), [urls, filter]);
  const matched = [...tree.values()].reduce((count, branch) => count + branch.urls.length, 0);
  const expansion = {
    mode, overrides, searching: Boolean(filter),
    showAll: mode === 'expanded' && matched <= fullExpansionLimit,
    onToggle(key, open) {
      setExpansion(current => {
        const next = new Map(current.overrides);
        next.set(key, open);
        return { ...current, overrides: next };
      });
    }
  };

  return (
    <section className="min-w-0 space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" aria-labelledby="url-tree-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="url-tree-heading" className="text-sm font-semibold text-slate-800">URL tree</h2>
        <div className="flex items-center gap-3 text-xs">
          <span role="status" className="font-semibold text-slate-700">{selection.size} selected</span>
          {selection.size > 0 && <button type="button" onClick={onClear} className="text-teal-800 underline">Clear selection</button>}
        </div>
      </div>
      <label className="relative block">
        <span className="sr-only">Search URL tree</span>
        <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-2.5 text-slate-400" />
        <input type="search" value={search} onChange={event => setSearch(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }}
          placeholder="Search discovered URLs" maxLength={300}
          className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-800 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100" />
      </label>
      {error ? <p role="alert" className="text-sm text-rose-700">{error}</p> : !urls ?
        <p className="text-sm text-slate-600">Loading discovered URLs…</p> : matched ? (
          <>
            <div role="group" aria-label="URL tree expansion" className="flex flex-wrap gap-2">
              {[['expanded', 'Expand all'], ['collapsed', 'Collapse all']].map(([value, label]) => (
                <button key={value} type="button" onClick={() => setExpansion({ mode: value, overrides: new Map() })}
                  className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50">
                  {label}
                </button>
              ))}
            </div>
            {filter && <p className="text-xs text-slate-600">{matched} matching URLs. Branch checkboxes select matching pages.</p>}
            <div className="max-h-64 overflow-auto rounded-lg border border-slate-200 p-1">
              <ul key={filter} className="space-y-0.5">
                {[...tree].map(([origin, branch]) => (
                  <TreeBranch key={origin} branch={branch} selection={selection} onChange={onChange} expansion={expansion} />
                ))}
              </ul>
            </div>
          </>
        ) : <p className="text-sm text-slate-600">{filter ? 'No URLs match your search.' : 'Run discovery to populate the URL tree.'}</p>}
    </section>
  );
}
