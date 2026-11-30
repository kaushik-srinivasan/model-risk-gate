// Runs the app's documentation screen, gate and revalidation-sweep planner on PUBLIC model documentation.
//   node scripts/public-docs.mjs <folder with the saved documents> [--md]
// The Forge app has no egress, so this runs outside Forge: fetch the documents yourself (the URLs are
// in SOURCES), save them under the given folder with the listed file names, and run this script. It
// uses the same modules the app deploys (gate.js, sweep.js, docgaps.js); nothing here calls a language model.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assess, evaluateGate, explainGate } from '../src/lib/gate.js';
import { planSweep } from '../src/lib/sweep.js';
import { describeGaps, inventoryRecordFrom, screenDocument } from '../src/lib/docgaps.js';

export const SOURCES = [
  { key: 'PUB-1', name: 'FRB/US (Federal Reserve Board macroeconomic model)', publisher: 'Board of Governors of the Federal Reserve System', file: 'frbus_about.txt', url: 'https://www.federalreserve.gov/econres/us-models-about.htm', modelType: 'Macroeconomic', from: 'FRB/US is a large-scale', to: 'Last Update' },
  { key: 'PUB-2', name: 'FinBERT (ProsusAI/finbert, financial sentiment)', publisher: 'Prosus AI', file: 'ProsusAI__finbert.md', url: 'https://huggingface.co/ProsusAI/finbert', modelType: 'AI / ML' },
  { key: 'PUB-3', name: 'FinBERT-tone (yiyanghkust/finbert-tone)', publisher: 'yiyanghkust', file: 'yiyanghkust__finbert-tone.md', url: 'https://huggingface.co/yiyanghkust/finbert-tone', modelType: 'AI / ML' },
  { key: 'PUB-4', name: 'Fraud detection classifier (adaptive-classifier/fraud-detection)', publisher: 'adaptive-classifier', file: 'adaptive-classifier__fraud-detection.md', url: 'https://huggingface.co/adaptive-classifier/fraud-detection', modelType: 'AI / ML' },
];

export function runPublicDocs(folder, today = new Date().toISOString().slice(0, 10)) {
  const docs = SOURCES.map((src) => {
    const raw = readFileSync(join(folder, src.file), 'utf8');
    let text = raw;
    if (src.from && raw.includes(src.from)) text = raw.slice(raw.indexOf(src.from));
    if (src.to && text.includes(src.to)) text = text.slice(0, text.indexOf(src.to));
    const screen = screenDocument(text);
    const model = assess(inventoryRecordFrom(src, screen), today);
    const gate = evaluateGate(model);
    return { ...src, sha256: createHash('sha256').update(raw).digest('hex'), characters: text.length, screen, gaps: describeGaps(screen), model, gate, why: explainGate(model, gate).plainEnglish };
  });
  const plan = planSweep(docs.map((d) => d.model), { today, max: docs.length });
  return { today, docs, plan };
}

const md = ({ today, docs, plan }) => {
  const lines = [`# Public model documentation, screened ${today}`, '', 'Keyword screen plus the app\'s own gate and sweep planner. A gap means the document does not say; it is not a statement about the publisher\'s internal controls.', ''];
  for (const d of docs) {
    lines.push(`## ${d.key} ${d.name}`, '', `Source: ${d.url} (sha256 of the saved copy ${d.sha256.slice(0, 16)}..., ${d.characters} characters screened)`, '', '| SR 11-7 element | In the document? | Passage |', '|---|---|---|');
    for (const s of d.screen) lines.push(`| ${s.label} (${s.sr117}) | ${s.found ? 'yes' : '**not found**'} | ${s.found ? s.passage.replace(/\|/g, '/') : ''} |`);
    const sel = plan.selected.find((c) => c.key === d.key);
    lines.push('', `Gate: ${d.gate.ok ? 'would pass' : `refuses approval - ${d.gate.blockers.map((b) => b.message).join('; ')}`}.`, `Sweep: ${sel ? `selected, ${sel.findingSeverity} finding - ${sel.reasons.join('; ')}` : 'not selected'}.`, '');
  }
  return lines.join('\n');
};

if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('scripts/public-docs.mjs')) {
  const out = runPublicDocs(process.argv[2]);
  console.log(process.argv.includes('--md') ? md(out) : JSON.stringify(out, null, 1));
}
