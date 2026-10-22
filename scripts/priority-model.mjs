// Reads the priority model settings from Storm_AI_Commander_prioritetu_modelis.xlsx
// (sheet "Svoriai_ir_ribos": criterion weights and P1–P4 score thresholds).
// server.ts serves the result at GET /api/data/priority-model; the app falls back to
// built-in defaults with the same values when the file is missing.
//
// Check the file from the command line: node scripts/priority-model.mjs [file]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSheetRows } from './xlsx-reader.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Criterion keys used by src/engine/priorityModel.ts, matched by the row label in the sheet.
const CRITERIA = [
  ['customers', /klient|versl/i],
  ['critical', /kritin/i],
  ['dependency', /priklausom/i],
  ['duration', /trukm/i],
  ['safety', /saug|rimtum/i],
  ['crews', /brigad/i],
  ['weather', /or[ųu]/i],
];

function findModelFile(explicit) {
  if (explicit) return path.resolve(explicit);
  for (const dir of [path.join(ROOT, 'data'), ROOT]) {
    if (!fs.existsSync(dir)) continue;
    const match = fs.readdirSync(dir).find(f => /prioritet.*\.xlsx$/i.test(f));
    if (match) return path.join(dir, match);
  }
  throw new Error('Priority model file not found (looked for *prioritet*.xlsx in data/ and the project root)');
}

const text = v => (v === null || v === undefined ? '' : String(v).trim());

/** Returns { model, examples } where examples are the sheet's sample incidents with their Excel results. */
export function loadPriorityModel(file) {
  file = findModelFile(file);
  const rows = readSheetRows(file, 'Svoriai_ir_ribos');

  const criteria = [];
  const thresholds = {};
  for (const row of rows) {
    const label = text(row[0]);
    const value = row[1];
    if (!label || typeof value !== 'number') continue;
    const cls = label.match(/^P([1-4])\b/);
    if (cls) {
      thresholds[`P${cls[1]}`] = value;
      continue;
    }
    const key = CRITERIA.find(([, re]) => re.test(label))?.[0];
    if (key && !criteria.some(c => c.key === key)) {
      criteria.push({ key, label, weight: value, description: text(row[2]) });
    }
  }

  const missing = CRITERIA.map(([k]) => k).filter(k => !criteria.some(c => c.key === k));
  if (missing.length) throw new Error(`${path.basename(file)}: criteria not found: ${missing.join(', ')}`);
  for (const p of ['P1', 'P2', 'P3']) {
    if (typeof thresholds[p] !== 'number') throw new Error(`${path.basename(file)}: threshold ${p} not found`);
  }

  // Sample incidents (sheet "Gedimu_prioritetai"): inputs G–M and Excel's cached results N–Q
  const examples = [];
  try {
    for (const row of readSheetRows(file, 'Gedimu_prioritetai')) {
      if (!/^INC-/.test(text(row[0]))) continue;
      examples.push({
        id: text(row[0]),
        criteria: Object.fromEntries(CRITERIA.map(([key], i) => [key, Number(row[6 + i])])),
        score: row[13],
        priorityClass: text(row[14]),
        safetyEscalation: /skubus/i.test(text(row[15])),
        action: text(row[16]),
      });
    }
  } catch {
    // The sample sheet is optional
  }

  return {
    model: {
      source: path.basename(file),
      criteria,
      thresholds: { P1: thresholds.P1, P2: thresholds.P2, P3: thresholds.P3 },
      // "Jei saugos įvertis >=90, papildomai rodoma skubi saugos eskalacija" (sheet "Instrukcija")
      safetyEscalationAt: 90,
    },
    examples,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { model, examples } = loadPriorityModel(process.argv[2]);
    console.log(JSON.stringify(model, null, 2));
    console.log(`${examples.length} sample incidents`);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
