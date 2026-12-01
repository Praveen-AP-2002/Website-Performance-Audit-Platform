import { ReportGenerator } from 'lighthouse/report/generator/report-generator.js';

export function buildLighthouseHtml(saved, result) {
  if (!saved?.audits || !saved.categories || !Number.isFinite(saved.environment?.benchmarkIndex)) {
    return null;
  }

  // Older PSI responses use finalUrl and may omit optional renderer metadata.
  // Keep the database copy untouched and fill only structural defaults.
  const categoryGroups = { ...saved.categoryGroups };
  for (const category of Object.values(saved.categories)) {
    for (const { group } of category.auditRefs ?? []) {
      if (group && !Object.hasOwn(categoryGroups, group)) {
        const title = group.replace(/[-_]+/g, ' ');
        categoryGroups[group] = { title: title.charAt(0).toUpperCase() + title.slice(1) };
      }
    }
  }
  const report = {
    ...saved,
    fetchTime: saved.fetchTime || result.completed_at?.toISOString(),
    requestedUrl: saved.requestedUrl || result.url,
    finalDisplayedUrl: saved.finalDisplayedUrl || saved.finalUrl || result.url,
    configSettings: { locale: 'en', formFactor: result.strategy, ...saved.configSettings },
    i18n: { ...saved.i18n, rendererFormattedStrings: saved.i18n?.rendererFormattedStrings ?? {} },
    categoryGroups,
    runWarnings: saved.runWarnings ?? []
  };
  return ReportGenerator.generateReportHtml(report);
}

export function lighthouseContentPolicy(frontendOrigin) {
  const ancestors = ["'self'"];
  if (frontendOrigin) {
    try {
      const origin = new URL(frontendOrigin);
      if (['http:', 'https:'].includes(origin.protocol)) ancestors.push(origin.origin);
    } catch {
      // The report is still available through the same-origin dashboard proxy.
    }
  }
  return [
    "default-src 'none'",
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "font-src data:",
    "base-uri 'none'",
    "form-action 'none'",
    `frame-ancestors ${ancestors.join(' ')}`,
    'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals'
  ].join('; ');
}
