import ExcelJS from 'exceljs';

const maximumRows = 1048576;
const maximumCellLength = 32000;
const resultColumns = [
  ['Result ID', 19], ['URL', 72], ['Status', 14], ['Performance', 16], ['Accessibility', 16],
  ['Best Practices', 16], ['SEO', 10], ['Agentic Browsing score', 23], ['FCP (ms)', 12], ['LCP (ms)', 12],
  ['TBT (ms)', 12], ['CLS', 12], ['Speed Index (ms)', 18], ['Started at (UTC)', 27],
  ['Finished at (UTC)', 27], ['Lighthouse version', 20], ['Final URL', 60], ['Error', 60]
];

function excelCell(value) {
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'string' ? value.slice(0, maximumCellLength) : value;
}

function displayStatus(row, scan) {
  return row.status === 'pending' && scan.status === 'paused' ? 'paused' : row.status;
}

async function* eachResult(client, scanId, columns, strategy = null) {
  let previousId = '0';
  while (true) {
    const { rows } = await client.query(
      `SELECT id, url, strategy, ${columns}
       FROM performance_scan_results
       WHERE scan_id = $1 AND id > $2 AND ($3::text IS NULL OR strategy = $3)
       ORDER BY id LIMIT 12`, [scanId, previousId, strategy]
    );
    for (const row of rows) yield row;
    if (rows.length < 12) return;
    previousId = rows.at(-1).id;
  }
}

async function writeSheet(workbook, res, name, columns, rows) {
  let sheet;
  let rowsWritten;
  let part = 0;

  function openSheet() {
    const title = ++part === 1 ? name : `${name} ${part}`;
    sheet = workbook.addWorksheet(title, { views: [{ state: 'frozen', ySplit: 1 }] });
    columns.forEach(([, width], index) => { sheet.getColumn(index + 1).width = width; });
    const header = sheet.addRow(columns.map(([heading]) => heading));
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
    header.commit();
    rowsWritten = 1;
  }

  openSheet();
  for await (const row of rows) {
    if (res.destroyed) throw new Error('Excel download closed.');
    if (rowsWritten === maximumRows) {
      sheet.commit();
      openSheet();
    }
    sheet.addRow(row.map(excelCell)).commit();
    rowsWritten++;
  }
  sheet.commit();
}

async function* pageRows(client, scan, strategy) {
  const columns = `status, score, category_scores, metrics, started_at, completed_at, error_message,
    COALESCE(report #>> '{lighthouse,lighthouseVersion}', report ->> 'version') AS lighthouse_version,
    COALESCE(report #>> '{lighthouse,finalDisplayedUrl}', report #>> '{lighthouse,finalUrl}') AS final_url`;
  for await (const row of eachResult(client, scan.id, columns, strategy)) {
    const scores = row.category_scores ?? {};
    const metrics = row.metrics ?? {};
    yield [row.id, row.url, displayStatus(row, scan), row.score, scores.accessibility,
      scores['best-practices'], scores.seo, scores['agentic-browsing'], metrics.fcpMs,
      metrics.lcpMs, metrics.tbtMs, metrics.cls, metrics.speedIndexMs, row.started_at,
      row.completed_at, row.lighthouse_version, row.final_url, row.error_message];
  }
}

async function* auditRows(client, scan) {
  const columns = `report -> 'findings' AS findings,
    report #> '{lighthouse,categories}' AS categories, report #> '{lighthouse,audits}' AS audits`;
  for await (const row of eachResult(client, scan.id, columns)) {
    if (!row.audits) {
      for (const [category, audits] of Object.entries(row.findings ?? {})) {
        for (const audit of audits) {
          yield [row.id, row.strategy, row.url, category, null, audit.id, audit.title, audit.score,
            null, audit.displayValue, audit.description, null];
        }
      }
      continue;
    }
    for (const [category, info] of Object.entries(row.categories ?? {})) {
      for (const ref of info.auditRefs ?? []) {
        const audit = row.audits[ref.id];
        if (!audit) continue;
        yield [row.id, row.strategy, row.url, category, ref.group, ref.id, audit.title,
          Number.isFinite(audit.score) ? Math.round(audit.score * 100) : null,
          audit.scoreDisplayMode, audit.displayValue, audit.description, audit.errorMessage];
      }
    }
  }
}

const fieldUnits = {
  cumulative_layout_shift: 'unitless',
  largest_contentful_paint: 'ms',
  interaction_to_next_paint: 'ms',
  first_contentful_paint: 'ms',
  experimental_time_to_first_byte: 'ms'
};
const fieldDate = date => date ? [date.year, date.month, date.day]
  .map((number, index) => String(number).padStart(index === 0 ? 4 : 2, '0')).join('-') : null;

async function* fieldRows(client, scan) {
  for await (const row of eachResult(client, scan.id, "report -> 'fieldData' AS field")) {
    if (!row.field) continue;
    for (const scope of ['page', 'origin']) {
      const record = row.field[scope];
      if (!record) {
        const status = scope === 'origin' ? row.field.originStatus || row.field.status : row.field.status;
        yield [row.id, row.strategy, row.url, scope, status === 'available' ? 'no-data' : status];
        continue;
      }
      for (const [metricName, metric] of Object.entries(record.metrics ?? {})) {
        const percentile = metric.percentiles?.p75;
        const bins = metric.histogram ?? [];
        yield [row.id, row.strategy, row.url, scope, 'available', record.key?.[scope === 'page' ? 'url' : 'origin'],
          metricName, percentile == null ? null : Number(percentile), fieldUnits[metricName],
          ...[0, 1, 2].map(index => bins[index]?.density == null ? null : bins[index].density * 100),
          fieldDate(record.collectionPeriod?.firstDate), fieldDate(record.collectionPeriod?.lastDate)];
      }
    }
  }
}

function jsonParts(json) {
  const parts = [];
  for (let offset = 0; offset < json.length;) {
    let end = Math.min(offset + maximumCellLength, json.length);
    const tail = json.charCodeAt(end - 1);
    if (end < json.length && tail >= 0xd800 && tail <= 0xdbff) end--;
    parts.push(json.slice(offset, end));
    offset = end;
  }
  return parts;
}

async function* reportRows(client, scan) {
  for await (const row of eachResult(client, scan.id, 'report')) {
    if (!row.report) continue;
    const parts = jsonParts(JSON.stringify(row.report));
    for (let index = 0; index < parts.length; index++) {
      yield [row.id, row.strategy, row.url, index + 1, parts.length, parts[index]];
    }
  }
}

export async function streamScanWorkbook({ client, res, website, scan }) {
  if (res.destroyed) return;
  res.attachment(`scan-${scan.id}.xlsx`);
  res.set('Cache-Control', 'no-store');
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: res, useStyles: true, useSharedStrings: false });
  try {
    await writeSheet(workbook, res, 'Scan', [['Field', 28], ['Value', 90]], [
      ['Website', website.name], ['Website URL', website.base_url], ['Scan ID', scan.id],
      ['Status', scan.status], ['Created at (UTC)', scan.created_at], ['Last status change (UTC)', scan.control_updated_at],
      ['Exported at (UTC)', new Date()], ['Total analyses', scan.total],
      ['Pending', scan.status === 'paused' ? 0 : scan.pending], ['Paused', scan.status === 'paused' ? scan.pending : 0],
      ['Running', scan.running], ['Completed', scan.completed], ['Failed', scan.failed], ['Stopped', scan.stopped],
      ['Report data', 'The Report JSON sheets contain full saved reports. For each Result ID, concatenate JSON parts in numerical order.']
    ]);
    await writeSheet(workbook, res, 'Mobile', resultColumns, pageRows(client, scan, 'mobile'));
    await writeSheet(workbook, res, 'Desktop', resultColumns, pageRows(client, scan, 'desktop'));
    await writeSheet(workbook, res, 'Audits', [
      ['Result ID', 19], ['Device', 12], ['URL', 65], ['Category', 18], ['Group', 20], ['Audit ID', 30],
      ['Audit', 48], ['Score', 10], ['Score display mode', 20], ['Value', 24], ['Description', 72], ['Error', 45]
    ], auditRows(client, scan));
    await writeSheet(workbook, res, 'Field Data', [
      ['Result ID', 19], ['Device', 12], ['URL', 60], ['Scope', 12], ['Status', 15], ['Reported URL or origin', 50],
      ['Metric', 30], ['75th percentile', 18], ['Unit', 12], ['Good (%)', 14], ['Needs improvement (%)', 24],
      ['Poor (%)', 14], ['Period start', 15], ['Period end', 15]
    ], fieldRows(client, scan));
    await writeSheet(workbook, res, 'Report JSON', [
      ['Result ID', 19], ['Device', 12], ['URL', 60], ['Part', 10], ['Total parts', 13], ['JSON', 92]
    ], reportRows(client, scan));

    let onClose;
    try {
      const closed = new Promise((_, reject) => {
        onClose = () => { if (!res.writableFinished) reject(new Error('Excel download closed.')); };
        res.once('close', onClose);
      });
      if (res.destroyed) throw new Error('Excel download closed.');
      await Promise.race([workbook.commit(), closed]);
    } finally {
      res.off('close', onClose);
    }
  } catch (error) {
    workbook.zip.abort();
    throw error;
  }
}
