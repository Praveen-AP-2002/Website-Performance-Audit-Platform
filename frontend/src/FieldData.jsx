import { useState } from 'react';

const fieldMetrics = [
  ['largest_contentful_paint', 'Largest Contentful Paint (LCP)', 2500, 4000, true],
  ['interaction_to_next_paint', 'Interaction to Next Paint (INP)', 200, 500, true],
  ['cumulative_layout_shift', 'Cumulative Layout Shift (CLS)', 0.10, 0.25, true],
  ['first_contentful_paint', 'First Contentful Paint (FCP)', 1800, 3000, false],
  ['experimental_time_to_first_byte', 'Time to First Byte (TTFB)', 800, 1800, false]
];
const ratings = [
  { label: 'Good', dot: 'bg-emerald-500', text: 'text-emerald-800' },
  { label: 'Needs improvement', dot: 'bg-amber-500', text: 'text-amber-800' },
  { label: 'Poor', dot: 'bg-rose-500', text: 'text-rose-800' }
];

function percentile(metric) {
  const value = metric?.percentiles?.p75;
  if (value == null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function collectDate(date) {
  if (!date) return '';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' })
    .format(new Date(Date.UTC(date.year, date.month - 1, date.day)));
}

function assessment(metrics) {
  const [lcp, inp, cls] = fieldMetrics.map(([id]) => percentile(metrics[id]));
  if (lcp === null || cls === null) return 'Insufficient data';
  return lcp <= 2500 && cls <= 0.1 && (inp === null || inp <= 200) ? 'Passed' : 'Failed';
}

export default function FieldData({ field, device }) {
  const [scope, setScope] = useState(field?.page ? 'page' : 'origin');
  const record = field?.[scope];
  const values = record?.metrics ?? {};
  const start = collectDate(record?.collectionPeriod?.firstDate);
  const end = collectDate(record?.collectionPeriod?.lastDate);

  return (
    <section className="rounded-xl border border-slate-200 p-4 sm:p-5" aria-labelledby="field-data-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 id="field-data-title" className="font-bold text-slate-950">Real-user experience</h3>
          <p className="mt-1 text-xs text-slate-600">Chrome UX Report · <span className="capitalize">{device}</span></p>
        </div>
        {(field?.page || field?.origin) && <div role="group" aria-label="Field data scope" className="flex rounded-lg bg-slate-100 p-1 text-sm">
          {[['page', 'This URL'], ['origin', 'Origin']].map(([id, label]) => (
            <button key={id} type="button" aria-pressed={scope === id}
              onClick={() => setScope(id)} className={`rounded-md px-3 py-1.5 ${scope === id ? 'bg-white font-semibold text-teal-800 shadow-sm' : 'text-slate-600'}`}>
              {label}
            </button>
          ))}
        </div>}
      </div>
      {record ? (
        <>
          <p className="mt-4 text-sm text-slate-800">Core Web Vitals assessment <strong>{assessment(values)}</strong></p>
          <p className="mt-1 break-all text-xs text-slate-600">
            {start && end ? `${start} to ${end} · ` : ''}75th percentile
            {record.key?.url || record.key?.origin ? ` · ${record.key.url || record.key.origin}` : ''}
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {fieldMetrics.map(([id, label, good, moderate, core]) => (
              <FieldMetric key={id} id={id} label={label} good={good} moderate={moderate} core={core} metric={values[id]} />
            ))}
          </div>
        </>
      ) : <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
        {!field ? 'This run did not collect Chrome UX Report data.' :
          field.status === 'unavailable' || (scope === 'origin' && field.originStatus === 'unavailable') ?
            'Chrome UX Report data was unavailable. Check that the Chrome UX Report API is enabled and its key can access it.' :
            'No Data. Chrome UX Report has no eligible measurements for this selection.'}
      </p>}
    </section>
  );
}

function FieldMetric({ id, label, good, moderate, core, metric }) {
  const value = percentile(metric);
  const rating = value === null ? null : ratings[value <= good ? 0 : value <= moderate ? 1 : 2];
  const formatted = value === null ? 'No data' : id === 'cumulative_layout_shift' ? value.toFixed(2) :
    value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`;
  const bins = metric?.histogram ?? [];

  return (
    <article className="rounded-lg border border-slate-200 p-3">
      <h4 className="text-xs font-semibold text-slate-800">{label}</h4>
      <p className={`mt-1 font-semibold tabular-nums ${rating?.text ?? 'text-slate-500'}`}>{formatted}</p>
      {rating && <p className="mt-0.5 text-xs text-slate-600">{rating.label}{core ? ' · Core Web Vital' : ''}</p>}
      {bins.length === 3 && <>
        <div aria-hidden="true" className="mt-2 flex h-2 overflow-hidden rounded-full bg-slate-200">
          {bins.map((bin, index) => <span key={index} className={ratings[index].dot}
            style={{ flexGrow: Math.max(0, bin.density), flexBasis: 0 }} />)}
        </div>
        <details className="mt-2 text-xs text-slate-600">
          <summary className="cursor-pointer">Experience distribution</summary>
          <ul className="mt-1 space-y-1">{bins.map((bin, index) => (
            <li key={index}>{ratings[index].label} · {(bin.density * 100).toFixed(1)}%</li>
          ))}</ul>
        </details>
      </>}
    </article>
  );
}
