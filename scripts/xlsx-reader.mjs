// Minimal .xlsx reader for the first worksheet. Written instead of using a library because the
// source files are generated with namespace-prefixed XML (<x:row>, <x:c>) and absolute package
// paths (/xl/workbook.xml), which common readers (ExcelJS, read-excel-file) fail to open.
// Supports shared strings, inline strings, formula string results, numbers and booleans.

import { unzipSync, strFromU8 } from 'fflate';
import fs from 'node:fs';

const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeXml(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
    if (e[0] === '#') {
      return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    }
    return XML_ENTITIES[e] ?? m;
  });
}

// Concatenated text of all <t> elements (handles rich-text runs), with or without a namespace prefix.
function textOf(xml) {
  let out = '';
  for (const m of xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)) out += m[1];
  return decodeXml(out);
}

function columnIndex(ref) {
  const letters = ref.match(/^[A-Z]+/)[0];
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function findEntry(files, suffix) {
  return Object.keys(files).find(name => name.replace(/^\//, '').toLowerCase() === suffix);
}

// Package part path for a worksheet name, via xl/workbook.xml and its relationships.
function sheetPartName(files, sheetName) {
  const wbName = findEntry(files, 'xl/workbook.xml');
  const relsName = findEntry(files, 'xl/_rels/workbook.xml.rels');
  if (!wbName || !relsName) return null;
  const workbook = strFromU8(files[wbName]);
  const rels = strFromU8(files[relsName]);
  for (const m of workbook.matchAll(/<(?:\w+:)?sheet\b([^>]*)\/?>/g)) {
    const name = decodeXml(m[1].match(/\bname="([^"]*)"/)?.[1] ?? '');
    if (name !== sheetName) continue;
    const relId = m[1].match(/\br:id="([^"]*)"/)?.[1];
    const rel = [...rels.matchAll(/<Relationship\b([^>]*)\/?>/g)].find(r => r[1].includes(`Id="${relId}"`));
    const target = rel?.[1].match(/\bTarget="([^"]*)"/)?.[1];
    if (!target) return null;
    // Targets are either absolute ("/xl/worksheets/sheet2.xml") or relative to xl/ ("worksheets/sheet2.xml")
    const part = (target.startsWith('/') ? target.slice(1) : `xl/${target}`).toLowerCase();
    return findEntry(files, part) ?? null;
  }
  return null;
}

/**
 * Returns a worksheet (the first one when no name is given) as rows of cell values,
 * indexed by column (A = 0). Formula cells yield their cached result.
 */
export function readSheetRows(file, sheetName) {
  const files = unzipSync(new Uint8Array(fs.readFileSync(file)));

  const sharedStrings = [];
  const sstName = findEntry(files, 'xl/sharedstrings.xml');
  if (sstName) {
    const sst = strFromU8(files[sstName]);
    for (const m of sst.matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)) sharedStrings.push(textOf(m[1]));
  }

  const part = sheetName
    ? sheetPartName(files, sheetName)
    : findEntry(files, 'xl/worksheets/sheet1.xml') ??
      Object.keys(files).find(name => /xl\/worksheets\/[^/]+\.xml$/i.test(name));
  if (!part) throw new Error(`${file}: worksheet ${sheetName ? `"${sheetName}" ` : ''}not found`);
  const sheet = strFromU8(files[part]);

  const rows = [];
  for (const rowMatch of sheet.matchAll(/<(?:\w+:)?row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
    const cells = [];
    const rowNumber = Number(rowMatch[0].match(/\br="(\d+)"/)?.[1] ?? rows.length + 1);
    for (const c of rowMatch[1].matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const attrs = c[1];
      const body = c[2] ?? '';
      const ref = attrs.match(/\br="([A-Z]+\d+)"/)?.[1];
      const type = attrs.match(/\bt="(\w+)"/)?.[1];
      const raw = body.match(/<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/)?.[1];
      let value = null;
      if (type === 's') value = raw === undefined ? null : sharedStrings[Number(raw)] ?? null;
      else if (type === 'inlineStr') value = textOf(body);
      else if (type === 'str' || type === 'e') value = raw === undefined ? null : decodeXml(raw);
      else if (type === 'b') value = raw === '1';
      else if (raw !== undefined) value = Number(raw);
      cells[ref ? columnIndex(ref) : cells.length] = value;
    }
    rows[rowNumber - 1] = cells;
  }
  return Array.from(rows, r => r ?? []);
}

/** Returns the first worksheet as an array of objects keyed by the header row. */
export function readFirstSheet(file) {
  const [header = [], ...data] = readSheetRows(file);
  const keys = header.map(h => (h === null || h === undefined ? '' : String(h).trim()));
  return data
    .filter(r => r.some(v => v !== null && v !== undefined && v !== ''))
    .map(r => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? null])));
}

/** Converts an Excel serial date number to a local "YYYY-MM-DDTHH:MM:SS" string. */
export function excelSerialToIso(serial) {
  const ms = Math.round((serial - 25569) * 86400 * 1000);
  return new Date(ms).toISOString().slice(0, 19);
}
