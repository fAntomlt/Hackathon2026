// Builds the app's dataset from the Excel source files in the project root (or data/):
//   events_data*.xlsx               – smart meter events (topology + telemetry)
//   *kreipin*.xlsx / uvis*.xlsx     – customer outage complaints
// server.ts calls buildDataset() at startup and serves the result at GET /api/data/dataset.
//
// Check the files from the command line: node scripts/excel-dataset.mjs [--events <file>] [--complaints <file>]

import { readFirstSheet, excelSerialToIso } from './xlsx-reader.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Approximate WGS84 centres of the 110 kV supply areas (the source data has no coordinates).
const REGION_COORDS = {
  Jonava: [55.074, 24.28],
  Rimkai: [55.0, 24.1],
  Molėtai: [55.229, 25.419],
  Švenčionėliai: [55.165, 26.0],
  Raseiniai: [55.381, 23.116],
  Kaišiadorys: [54.866, 24.453],
  Kėdainiai: [55.288, 23.974],
  Ukmergė: [55.245, 24.76],
  Trakai: [54.637, 24.934],
  Elektrėnai: [54.786, 24.662],
  Širvintos: [55.043, 24.957],
  Utena: [55.497, 25.599],
};

const EVENT_TYPE_BY_NAME = [
  [/^power down$/i, 'POWER_DOWN'],
  [/^power up$/i, 'POWER_UP'],
  [/missing$/i, 'VOLTAGE_MISSING'],
  [/normal$/i, 'VOLTAGE_NORMAL'],
  [/low$/i, 'VOLTAGE_LOW'],
  [/^communication lost$/i, 'COMMUNICATION_LOST'],
  [/^communication restored$/i, 'COMMUNICATION_RESTORED'],
];

function findSource(explicit, label, pattern) {
  if (explicit) return path.resolve(explicit);
  for (const dir of [path.join(ROOT, 'data'), ROOT]) {
    if (!fs.existsSync(dir)) continue;
    const match = fs.readdirSync(dir).filter(f => pattern.test(f)).sort()[0];
    if (match) return path.join(dir, match);
  }
  throw new Error(`${label} file not found (looked for ${pattern} in data/ and the project root)`);
}

// Normalises Excel cells to local "YYYY-MM-DDTHH:MM:SS" strings (no time zone conversion).
function toLocalIso(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return excelSerialToIso(value);
  const s = String(value).trim().replace(' ', 'T');
  return s.length === 16 ? `${s}:00` : s.slice(0, 19);
}

function cellText(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function requireColumns(rows, columns, file) {
  const missing = columns.filter(c => !(c in (rows[0] ?? {})));
  if (missing.length) throw new Error(`${path.basename(file)}: missing columns ${missing.join(', ')}`);
}

/**
 * Reads both Excel files and returns { dataset, summary }.
 * File paths default to the first match in data/ or the project root.
 */
export function buildDataset({ eventsFile, complaintsFile } = {}) {
  eventsFile = findSource(eventsFile, 'Events', /^events_data.*\.xlsx$/i);
  complaintsFile = findSource(complaintsFile, 'Complaints', /(kreipin|uvis).*\.xlsx$/i);

  const eventRows = readFirstSheet(eventsFile);
  requireColumns(eventRows, ['tp_110kv', 'substation_name_10_04', 'feeder_10kv_ata_id', 'feeder_10kv_oper_name',
    'feeder_04kv_oper_name', 'transformer_id', 'faked_object_number', 'event_name', 'event_timestamp'], eventsFile);

  const regions = new Map();
  const substations = new Map();
  const feeders = new Map();
  const transformers = new Map();
  const meterTransformer = new Map();
  const eventNames = [];
  const events = [];
  const unknownEventNames = new Set();

  for (const r of eventRows) {
    const regionName = cellText(r.tp_110kv);
    const regionId = `REG-${regionName}`;
    const substationId = `SUB-${cellText(r.substation_name_10_04)}`;
    const feederId = `F-${cellText(r.feeder_10kv_ata_id)}`;
    const transformerId = `TR-${cellText(r.transformer_id)}`;
    const meterId = cellText(r.faked_object_number);

    if (!regions.has(regionId)) {
      const coords = REGION_COORDS[regionName];
      if (!coords) console.warn(`  ! No coordinates for region "${regionName}", placing at map centre`);
      const [lat, lng] = coords ?? [55.1, 24.6];
      regions.set(regionId, { id: regionId, name: regionName, lat, lng });
    }
    if (!substations.has(substationId)) {
      substations.set(substationId, { id: substationId, name: cellText(r.substation_name_10_04), regionId });
    }
    if (!feeders.has(feederId)) {
      feeders.set(feederId, { id: feederId, name: cellText(r.feeder_10kv_oper_name), substationId });
    }
    if (!transformers.has(transformerId)) {
      transformers.set(transformerId, {
        id: transformerId,
        name: `TR ${cellText(r.transformer_id)}`,
        lvFeederName: cellText(r.feeder_04kv_oper_name),
        feederId,
        meters: new Set(),
        meterTypes: {},
      });
    }
    const tr = transformers.get(transformerId);
    if (!tr.meters.has(meterId)) {
      tr.meters.add(meterId);
      const meterType = cellText(r.meter_type) || 'Unknown';
      tr.meterTypes[meterType] = (tr.meterTypes[meterType] ?? 0) + 1;
    }
    meterTransformer.set(meterId, transformerId);

    const name = cellText(r.event_name);
    if (!eventNames.includes(name)) eventNames.push(name);
    if (!EVENT_TYPE_BY_NAME.some(([re]) => re.test(name))) unknownEventNames.add(name);
    events.push([toLocalIso(r.event_timestamp), meterId, transformerId, eventNames.indexOf(name)]);
  }

  if (unknownEventNames.size) console.warn(`  ! Unmapped event names: ${[...unknownEventNames].join(', ')}`);
  events.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  const complaintRows = readFirstSheet(complaintsFile);
  requireColumns(complaintRows, ['Kreipinio reg data', 'Kreipinio id', 'faked_object_number', 'Saltinis', 'Busena',
    'SubTema', 'Skyrius', 'Elektrinis adresas'], complaintsFile);

  let unmatched = 0;
  const complaints = complaintRows.map(r => {
    const meterId = cellText(r.faked_object_number);
    const transformerId = meterTransformer.get(meterId) ?? null;
    if (!transformerId) unmatched++;
    return {
      id: cellText(r['Kreipinio id']),
      requestId: cellText(r['Užklausos id']),
      registeredAt: toLocalIso(r['Kreipinio reg data']),
      respondedAt: toLocalIso(r['Reagavimo laikas']),
      completedAt: toLocalIso(r['Įvykdymo laikas']),
      meterId,
      transformerId,
      source: cellText(r.Saltinis),
      status: cellText(r.Busena),
      topic: cellText(r.Tema),
      subTopic: cellText(r.SubTema),
      department: cellText(r.Skyrius),
      address: cellText(r['Elektrinis adresas']),
    };
  });
  complaints.sort((a, b) => (a.registeredAt < b.registeredAt ? -1 : 1));

  const dataset = {
    version: 1,
    generatedAt: new Date().toISOString(),
    sources: { events: path.basename(eventsFile), complaints: path.basename(complaintsFile) },
    regions: [...regions.values()],
    substations: [...substations.values()],
    feeders: [...feeders.values()],
    transformers: [...transformers.values()].map(t => ({ ...t, meters: t.meters.size })),
    eventNames,
    // [localTimestamp, meterId, transformerId, eventNameIndex]
    events,
    complaints,
  };

  const summary =
    `${path.basename(eventsFile)} + ${path.basename(complaintsFile)}: ` +
    `${regions.size} regions, ${substations.size} substations, ${feeders.size} feeders, ` +
    `${transformers.size} transformers, ${meterTransformer.size} meters, ${events.length} events, ` +
    `${complaints.length} complaints (${unmatched} not linked to a known meter)`;

  return { dataset, summary };
}

// CLI: print what the files contain
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = flag => {
    const i = process.argv.indexOf(flag);
    return i > -1 ? process.argv[i + 1] : undefined;
  };
  try {
    console.log(buildDataset({ eventsFile: arg('--events'), complaintsFile: arg('--complaints') }).summary);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
