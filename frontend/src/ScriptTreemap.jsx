import { useState } from 'react';

const number = bytes => Number.isFinite(bytes) ? `${(bytes / 1024).toFixed(1)} KiB` : '—';
const colors = ['bg-teal-800', 'bg-indigo-800', 'bg-sky-800', 'bg-violet-800', 'bg-slate-700'];

function rectangles(nodes, sizeKey, x = 0, y = 0, width = 100, height = 100) {
  if (!nodes.length) return [];
  if (nodes.length === 1) return [{ node: nodes[0], x, y, width, height }];

  const total = nodes.reduce((sum, node) => sum + node[sizeKey], 0);
  let split = 1;
  let used = nodes[0][sizeKey];
  while (split < nodes.length - 1 && used + nodes[split][sizeKey] / 2 < total / 2) {
    used += nodes[split++][sizeKey];
  }
  const ratio = used / total;
  if (width * 1.8 >= height) {
    return [...rectangles(nodes.slice(0, split), sizeKey, x, y, width * ratio, height),
      ...rectangles(nodes.slice(split), sizeKey, x + width * ratio, y, width * (1 - ratio), height)];
  }
  return [...rectangles(nodes.slice(0, split), sizeKey, x, y, width, height * ratio),
    ...rectangles(nodes.slice(split), sizeKey, x, y + height * ratio, width, height * (1 - ratio))];
}

export default function ScriptTreemap({ nodes }) {
  const [parents, setParents] = useState([]);
  const [mode, setMode] = useState('resourceBytes');
  const parent = parents.at(-1);
  const resources = parent?.children ?? nodes;
  const sorted = resources.filter(node => Number.isFinite(node[mode]) && node[mode] > 0)
    .sort((a, b) => b[mode] - a[mode]);
  const items = rectangles(sorted, mode);

  return (
    <details className="rounded-xl border border-slate-200 p-4">
      <summary className="cursor-pointer text-sm font-semibold text-slate-900">JavaScript treemap</summary>
      {nodes.length ? (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <label className="flex items-center gap-2">
              Size by
              <select value={mode} onChange={event => setMode(event.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1">
                <option value="resourceBytes">Total bytes</option>
                <option value="unusedBytes">Unused bytes</option>
              </select>
            </label>
            {parent && <button type="button" onClick={() => setParents(path => path.slice(0, -1))}
              className="text-sm font-semibold text-teal-800 underline">Back one level</button>}
          </div>
          {parent && <p className="break-all text-xs text-slate-700">{parent.name}</p>}
          {items.length ? <div aria-hidden="true" className="relative h-56 overflow-hidden rounded-lg bg-slate-100">
            {items.map(({ node, x, y, width, height }, index) => (
              <div key={index} title={`${node.name}: ${number(node[mode])}`}
                className={`absolute overflow-hidden border border-white text-xs font-medium text-white ${colors[index % colors.length]}`}
                style={{ left: `${x}%`, top: `${y}%`, width: `${width}%`, height: `${height}%` }}>
                {width > 10 && height > 10 && <div className="truncate p-1">{node.name.split('/').filter(Boolean).at(-1) || node.name}</div>}
              </div>
            ))}
          </div> : <p className="text-sm text-slate-600">No byte data is available for this view.</p>}
          <div className="max-h-56 overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50"><tr><th scope="col" className="p-2">Script or module</th><th scope="col" className="p-2">Total</th><th scope="col" className="p-2">Unused</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {sorted.map((node, index) => <tr key={index}>
                  <td className="break-all p-2">{node.children?.length ?
                    <button type="button" onClick={() => setParents(path => [...path, node])} className="text-left font-medium text-teal-800 underline">{node.name}</button> :
                    node.name}</td>
                  <td className="whitespace-nowrap p-2">{number(node.resourceBytes)}</td>
                  <td className="whitespace-nowrap p-2">{number(node.unusedBytes)}</td>
                </tr>)}
              </tbody>
            </table>
          </div>
        </div>
      ) : <p className="mt-2 text-sm text-slate-600">Lighthouse did not return script data for this run.</p>}
    </details>
  );
}
