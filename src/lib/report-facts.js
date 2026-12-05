// Reads the NUMBERS in a validation report and checks them, deterministically.
//
// The section screen (report-screen.js) shows that the work is written up. This check goes one level
// deeper: the report's "Key results" block must state the back-test period, the sample size, the
// performance metric with its acceptance threshold, and the result; the numbers must be in range for the
// model's tier; the stated result must agree with the numbers; and the report must be about THIS work item
// (same model, tier no lower than Jira's, validation date matching the Last Validated field).
//
// Every problem is one plain sentence that names the value it read. No language model is involved, and it
// still does not judge whether the analysis is right: it catches reports that are thin, inconsistent, out of
// range or about something else.

export const KEY_RESULTS_HEADING = /\b(key results|quantitative results|results summary|summary of results|key figures)\b/i;

/** Labels the parser recognises in the Key results block (table rows or "Label: value" lines). */
const LABELS = [
  ['model', /^(model|model name|model id|model under review)$/i],
  ['tier', /^(tier|model tier|risk tier|materiality tier)$/i],
  ['validationDate', /^(validation date|date of validation|report date)$/i],
  ['period', /^(back-?test(ing)? (period|window)|out-of-time (period|window|sample)|test period|observation period)$/i],
  ['sample', /^(sample size|observations|number of observations|test sample size)$/i],
  ['metric', /^(performance metric|primary metric|key metric|metric)$/i],
  ['threshold', /^(threshold|acceptance threshold|acceptance criterion|tolerance)$/i],
  ['result', /^(result|test result|overall result|conclusion)$/i],
];
export const REQUIRED_FACTS = { model: 'model', validationDate: 'validation date', period: 'back-test period', sample: 'sample size', metric: 'performance metric', threshold: 'acceptance threshold', result: 'result' };

/** Shipped minimums per tier: 250 observations is one trading year, the Basel back-testing window. */
export const DEFAULT_RESULT_MINIMUMS = Object.freeze({
  'Tier 1': Object.freeze({ periodMonths: 12, sample: 250 }),
  'Tier 2': Object.freeze({ periodMonths: 12, sample: 250 }),
  'Tier 3': Object.freeze({ periodMonths: 6, sample: 100 }),
});

const DAY = 86400000;
const MONTH_DAYS = 30.4375;
const plain = (html) =>
  String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&ge;/g, '≥')
    .replace(/&le;/g, '≤')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

/** Pure: the raw HTML of the first section whose heading matches, up to the next heading. */
export function sectionHtml(storageHtml, headingPattern = KEY_RESULTS_HEADING) {
  const html = String(storageHtml || '');
  const re = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  const marks = [];
  let m;
  while ((m = re.exec(html))) marks.push({ heading: plain(m[2]), start: m.index, end: m.index + m[0].length });
  const i = marks.findIndex((x) => headingPattern.test(x.heading));
  if (i < 0) return null;
  return html.slice(marks[i].end, i + 1 < marks.length ? marks[i + 1].start : html.length);
}

/** Pure: label/value pairs from table rows (first cell = label, second = value) and "Label: value" lines. */
export function keyValuePairs(html) {
  const pairs = [];
  for (const row of String(html || '').match(/<tr\b[\s\S]*?<\/tr>/gi) || []) {
    const cells = (row.match(/<t[hd]\b[^>]*>[\s\S]*?<\/t[hd]>/gi) || []).map(plain);
    if (cells.length >= 2 && cells[0]) pairs.push([cells[0].replace(/:$/, ''), cells[1]]);
  }
  const lines = String(html || '').replace(/<table\b[\s\S]*?<\/table>/gi, ' ').split(/<\/?(?:p|li|br)\b[^>]*>/i).map(plain).filter(Boolean);
  for (const line of lines) {
    const m = /^([^:]{2,40}):\s*(.+)$/.exec(line);
    if (m) pairs.push([m[1].trim(), m[2].trim()]);
  }
  return pairs;
}

const num = (s) => {
  const m = /(-?\d[\d,]*(?:\.\d+)?)/.exec(String(s || ''));
  return m ? Number(m[1].replace(/,/g, '')) : null;
};
const isoDates = (s) => (String(s || '').match(/\b\d{4}-\d{2}-\d{2}\b/g) || []).map((d) => ({ text: d, t: Date.parse(`${d}T00:00:00Z`) })).filter((d) => Number.isFinite(d.t));

/** Pure: ">= 0.55", "≥ 55%", "at least 0.55", "<= 4 exceptions", "at most 4" -> { op, value }. */
export function parseThreshold(s) {
  const t = String(s || '').toLowerCase();
  const value = num(t);
  if (value === null) return null;
  const op = /(>=|≥|at least|minimum|not less than|no less than)/.test(t) ? '>=' : /(<=|≤|at most|maximum|no more than|not more than)/.test(t) ? '<=' : /(>|above|greater than|more than)/.test(t) ? '>' : /(<|below|less than|fewer than|under)/.test(t) ? '<' : null;
  return op ? { op, value } : null;
}
const meets = (v, th) => (th.op === '>=' ? v >= th.value : th.op === '<=' ? v <= th.value : th.op === '>' ? v > th.value : v < th.value);
// How a value that misses its threshold is described.
const missWords = { '>=': 'is below', '<=': 'is above', '>': 'is not above', '<': 'is not below' };
const fmt = (n) => (Number.isInteger(n) ? n.toLocaleString('en-US') : String(n));

/** Pure: "Gini 0.61 (threshold >= 0.55)" -> { name: 'Gini', value: 0.61, threshold }. */
export function parseMetric(s) {
  const text = String(s || '');
  const inline = /\((?:threshold|acceptance(?: threshold)?|target|limit)[:\s]*([^)]*)\)/i.exec(text);
  const head = inline ? text.slice(0, inline.index) : text;
  // The value is the LAST number before the threshold, so a name like "VaR exceptions at 99%" keeps its 99.
  const all = [...head.trim().matchAll(/(-?\d[\d,]*(?:\.\d+)?)\s*(%|bps?\b)?/gi)];
  if (!all.length) return null;
  const m = all[all.length - 1];
  return { name: head.trim().slice(0, m.index).replace(/[:=\s]+$/, '').trim() || 'The metric', value: Number(m[1].replace(/,/g, '')), unit: m[2] || '', threshold: inline ? parseThreshold(inline[1]) : null };
}

/** Pure: the facts the Key results block states, or { found: false } when there is no such block. */
export function extractFacts(storageHtml) {
  const html = sectionHtml(storageHtml);
  if (html === null) return { found: false };
  const facts = { found: true };
  for (const [label, value] of keyValuePairs(html)) {
    const hit = LABELS.find(([, re]) => re.test(label.trim()));
    if (hit && facts[hit[0]] === undefined && value) facts[hit[0]] = value;
  }
  return facts;
}

const tierNo = (t) => {
  const m = /tier\s*([1-3])/i.exec(String(t || ''));
  return m ? Number(m[1]) : null;
};
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Pure: checks the Key results of a report against the tier minimums and the Jira work item.
 * model = { key, name, tier, lastValidated }. Returns { checked, found, ok, problems: [sentence], facts }.
 */
export function checkResults(storageHtml, model, minimums = DEFAULT_RESULT_MINIMUMS, now = Date.now()) {
  const facts = extractFacts(storageHtml);
  const tier = model.tier && minimums[model.tier] ? model.tier : 'Tier 1';
  const min = minimums[tier] || DEFAULT_RESULT_MINIMUMS['Tier 1'];
  const problems = [];
  if (!facts.found) {
    return { checked: true, found: false, ok: false, facts, problems: ['it has no Key results section stating the back-test period, sample size, performance metric, threshold and result'] };
  }

  // 1. Is the report about this work item?
  if (facts.model) {
    const keys = String(facts.model).match(/\b[A-Z][A-Z0-9]+-\d+\b/g) || [];
    const named = norm(facts.model);
    if (named === norm(model.key) || named === norm(model.name) || keys.includes(model.key)) {
      /* about this work item */
    } else if (keys.length) problems.push(`it is the report for ${keys[0]}, not ${model.key}`);
    else problems.push(`it is the report for "${facts.model}", not "${model.name}"`);
  }
  if (facts.tier) {
    const r = tierNo(facts.tier);
    const j = tierNo(model.tier);
    if (r && j && r > j) problems.push(`it validated the model as Tier ${r}, but Jira rates it ${model.tier}, so it was held to a lower standard`);
  }
  // 2. Dates: the validation date must match Jira and not be in the future.
  let validated = null;
  if (facts.validationDate) {
    const d = isoDates(facts.validationDate)[0];
    if (!d) problems.push(`the validation date "${facts.validationDate}" is not a date (YYYY-MM-DD)`);
    else {
      validated = d;
      if (d.t > now + DAY) problems.push(`the validation date ${d.text} is in the future`);
      const jira = model.lastValidated ? Date.parse(`${String(model.lastValidated).slice(0, 10)}T00:00:00Z`) : NaN;
      if (Number.isFinite(jira) && Math.abs(jira - d.t) > 31 * DAY) problems.push(`the validation date ${d.text} does not match the Last Validated field in Jira (${String(model.lastValidated).slice(0, 10)})`);
    }
  }
  // 3. The back-test period: two dates, in order, long enough for the tier, finished by the validation date.
  if (facts.period) {
    const [a, b] = isoDates(facts.period);
    if (!a || !b) problems.push(`the back-test period "${facts.period}" does not give a start and end date (YYYY-MM-DD to YYYY-MM-DD)`);
    else if (b.t <= a.t) problems.push(`the back-test period ends (${b.text}) before it starts (${a.text})`);
    else {
      const months = (b.t - a.t + DAY) / DAY / MONTH_DAYS;
      if (months < min.periodMonths - 0.05) problems.push(`the back-test period ${a.text} to ${b.text} covers ${Math.round(months * 10) / 10} months; ${tier} needs at least ${min.periodMonths}`);
      if (validated && b.t > validated.t) problems.push(`the back-test period ends on ${b.text}, after the validation date ${validated.text}`);
    }
  }
  // 4. Sample size.
  if (facts.sample) {
    const n = num(facts.sample);
    if (n === null) problems.push(`the sample size "${facts.sample}" is not a number`);
    else if (n < min.sample) problems.push(`the sample size is ${fmt(n)}; ${tier} needs at least ${fmt(min.sample)}`);
  }
  // 5. The metric against its own threshold, and the stated result against both.
  const metric = facts.metric ? parseMetric(facts.metric) : null;
  const threshold = (metric && metric.threshold) || (facts.threshold ? parseThreshold(facts.threshold) : null);
  if (facts.metric && !metric) problems.push(`the performance metric "${facts.metric}" has no value`);
  const missing = Object.entries(REQUIRED_FACTS).filter(([k]) => !facts[k] && !(k === 'threshold' && metric && metric.threshold)).map(([, label]) => label);
  if (metric && !threshold && facts.threshold) problems.push(`the threshold "${facts.threshold || facts.metric}" has no comparison (for example ">= 0.55")`);
  const resultText = String(facts.result || '').toLowerCase();
  const said = /\b(fail|failed|breach|not met|reject|red)\b/.test(resultText) ? 'fail' : /\b(pass|passed|met|satisfactory|accept|accepted|green)\b/.test(resultText) ? 'pass' : null;
  if (facts.result && !said) problems.push(`the result "${facts.result}" is neither Pass nor Fail`);
  if (said === 'fail') problems.push(`the report's own result is "${facts.result}"`);
  if (metric && threshold) {
    const ok = meets(metric.value, threshold);
    const unit = !metric.unit ? '' : metric.unit === '%' ? '%' : ` ${metric.unit}`;
    if (!ok && said === 'pass') problems.push(`the report says "${facts.result}", but ${metric.name} ${fmt(metric.value)}${unit} ${missWords[threshold.op]} its own threshold of ${fmt(threshold.value)}${unit}`);
    else if (!ok && said !== 'fail') problems.push(`${metric.name} ${fmt(metric.value)}${unit} ${missWords[threshold.op]} the threshold of ${fmt(threshold.value)}${unit}`);
  }
  if (missing.length) problems.unshift(`its Key results do not state the ${missing.join(', ')}`);
  return { checked: true, found: true, ok: !problems.length, facts: { ...facts, metricValue: metric ? metric.value : null, thresholdParsed: threshold }, problems };
}

/** Pure: the refusal sentence for a results check, or null when it passed (or was not run). */
export function describeResultProblems(check) {
  if (!check || !check.checked || check.ok) return null;
  return `the validation report's key results do not hold up: ${check.problems.join('; ')}`;
}

/** Pure: the Key results block the demo data writes into a report (a two-column table). */
export function keyResultsHtml(r) {
  const row = (k, v) => `<tr><th>${k}</th><td>${String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</td></tr>`;
  return `<h2>Key results</h2><table><tbody>${[
    row('Model', r.model),
    row('Tier', r.tier),
    row('Validation date', r.validationDate),
    row('Back-test period', `${r.from} to ${r.to}`),
    row('Sample size', r.sample),
    row('Performance metric', r.metric),
    row('Threshold', r.threshold),
    row('Result', r.result),
  ].join('')}</tbody></table>`;
}
