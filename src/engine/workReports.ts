import { Crew, Incident } from '../types/grid';

/**
 * Crew work reports: one per finished job – who, when (departed, arrived, finished, time spent),
 * what exactly was broken, what was done, materials used and how many customers got supply back.
 * The data has no field reports, so the fault cause, work and materials are a plausible report
 * for the kind of object (substation, 10 kV line, TP), picked deterministically per incident.
 */

export interface MaterialLine {
  name: string;
  qty: number;
  unit: string;
}

export interface WorkReport {
  id: string;
  incidentId: string;
  incidentTitle: string;
  location: string;
  assetType: Incident['assetType'];
  priorityClass?: string;
  crewId: string;
  crewCallSign: string;
  crewName: string;
  members: string[];
  departMs: number;
  arriveMs: number;
  finishMs: number;
  travelMinutes: number; // drive + getting to the site
  workMinutes: number; // on site
  inspectionOnly: boolean; // supply had come back on its own: checked, nothing repaired
  cause: string;
  actions: string[];
  materials: MaterialLine[];
  customersRestored: number;
  pointsChecked: number;
  criticalFacilities: string[];
  telemetry: string;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

interface Template {
  cause: (n: (max: number) => number) => string;
  actions: string[];
  materials: (n: (max: number) => number) => MaterialLine[];
}

// Typical storm damage per kind of object
const TEMPLATES: Record<'SUBSTATION' | 'FEEDER' | 'TRANSFORMER', Template[]> = {
  SUBSTATION: [
    {
      cause: n => `Ant 10 kV įvado linijos užvirto medis; suveikė įvado jungtuvo apsauga, pažeistas ${1 + n(3)} izoliatorių komplektas`,
      actions: ['Pašalintas medis ir šakos nuo įvado linijos', 'Pakeisti pažeisti izoliatoriai', 'Patikrinta relinė apsauga, įjungtas įvado jungtuvas', 'Įjungti visi pastotės fideriai'],
      materials: n => [
        { name: 'Atraminis izoliatorius 10 kV', qty: 3 + n(4), unit: 'vnt.' },
        { name: 'Laidas AS-70', qty: 20 + n(60), unit: 'm' },
        { name: 'Jungiamasis gnybtas', qty: 4 + n(6), unit: 'vnt.' },
      ],
    },
    {
      cause: n => `Perkūnijos viršįtampis: pažeistas 10 kV skirstyklos viršįtampių ribotuvas ir ${1 + n(2)} saugiklis`,
      actions: ['Atjungta ir įžeminta skirstykla', 'Pakeisti viršįtampių ribotuvai ir saugikliai', 'Išmatuota izoliacijos varža', 'Pastotė įjungta, apkrova atstatyta'],
      materials: n => [
        { name: 'Viršįtampių ribotuvas 10 kV', qty: 3, unit: 'vnt.' },
        { name: 'Aukštos įtampos saugiklis', qty: 1 + n(3), unit: 'vnt.' },
        { name: 'Įžeminimo laidininkas', qty: 5 + n(10), unit: 'm' },
      ],
    },
  ],
  FEEDER: [
    {
      cause: n => `Ant 10 kV linijos tarp atramų Nr. ${10 + n(80)}–${91 + n(40)} užvirto ${1 + n(4)} medžiai, nutrūkęs laidas`,
      actions: ['Linija atjungta ir įžeminta, vieta aptverta', 'Supjaustyti ir pašalinti medžiai', 'Sujungtas nutrūkęs laidas, sutvarkytas įlinkis', 'Linija įjungta, patikrinti visi TP'],
      materials: n => [
        { name: 'Laidas AS-50', qty: 40 + n(160), unit: 'm' },
        { name: 'Įtempimo spaustuvas', qty: 2 + n(4), unit: 'vnt.' },
        { name: 'Jungiamoji įvorė', qty: 2 + n(3), unit: 'vnt.' },
      ],
    },
    {
      cause: n => `Vėjo nulaužta 10 kV linijos atrama Nr. ${12 + n(120)}, nutraukti ${2 + n(2)} laidai`,
      actions: ['Linija atjungta ir įžeminta', 'Pastatyta nauja gelžbetoninė atrama', 'Sumontuota traversa ir izoliatoriai, pakabinti laidai', 'Linija įjungta, patikrinti visi TP'],
      materials: n => [
        { name: 'Gelžbetoninė atrama SV-105', qty: 1, unit: 'vnt.' },
        { name: 'Traversa', qty: 1, unit: 'vnt.' },
        { name: 'Kabantis izoliatorius', qty: 3 + n(3), unit: 'vnt.' },
        { name: 'Laidas AS-50', qty: 80 + n(140), unit: 'm' },
      ],
    },
    {
      cause: n => `Ant linijos užkritusios šakos sukėlė trumpąjį jungimą; perdegęs skyriklio kontaktas atramoje Nr. ${20 + n(90)}`,
      actions: ['Pašalintos šakos nuo laidų', 'Pakeistas skyriklio kontaktas', 'Išvalyta trasa (~200 m)', 'Linija įjungta, patikrinti visi TP'],
      materials: n => [
        { name: 'Skyriklio kontaktų komplektas', qty: 1, unit: 'kompl.' },
        { name: 'Jungiamasis gnybtas', qty: 2 + n(4), unit: 'vnt.' },
      ],
    },
  ],
  TRANSFORMER: [
    {
      cause: n => `Perdegę TP 10 kV pusės saugikliai (${1 + n(3)} fazės) po trumpojo jungimo 0,4 kV linijoje`,
      actions: ['TP atjungta, surastas ir pašalintas trumpasis jungimas', 'Pakeisti saugikliai', 'Patikrintos 0,4 kV linijos ir įvadai', 'TP įjungta, vartotojai prijungti'],
      materials: n => [
        { name: 'Aukštos įtampos saugiklis', qty: 1 + n(3), unit: 'vnt.' },
        { name: 'Žemos įtampos saugiklis', qty: 2 + n(6), unit: 'vnt.' },
      ],
    },
    {
      cause: n => `Medis nutraukė 0,4 kV liniją prie TP; pažeisti ${1 + n(3)} vartotojų įvadai`,
      actions: ['Linija atjungta, medis pašalintas', 'Sujungti nutrūkę laidai, atstatyti įvadai', 'TP įjungta, patikrinta įtampa pas vartotojus'],
      materials: n => [
        { name: 'Savlaikantis kabelis AMKA 4×50', qty: 30 + n(120), unit: 'm' },
        { name: 'Pradūrimo gnybtas', qty: 4 + n(8), unit: 'vnt.' },
        { name: 'Įvado kabelis', qty: 10 + n(30), unit: 'm' },
      ],
    },
  ],
};

export function buildWorkReport(
  incident: Incident,
  crew: Crew,
  job: { departMs: number; arriveMs: number; finishMs: number; inspectionOnly: boolean }
): WorkReport {
  const seed = hash(incident.id);
  let k = 0;
  // Deterministic "random" numbers per incident
  const n = (max: number) => (hash(`${seed}:${k++}`) % Math.max(1, max));
  const kind = incident.assetType === 'SUBSTATION' || incident.assetType === 'FEEDER' ? incident.assetType : 'TRANSFORMER';
  const list = TEMPLATES[kind];
  const t = list[seed % list.length];
  const points = incident.faultPoints ?? [];
  const inspection = job.inspectionOnly;
  return {
    id: `RPT-${incident.id}`,
    incidentId: incident.id,
    incidentTitle: incident.title,
    location: incident.location,
    assetType: incident.assetType,
    priorityClass: incident.priority?.priorityClass,
    crewId: crew.id,
    crewCallSign: crew.callSign,
    crewName: crew.name,
    members: crew.members.map(m => m.name),
    departMs: job.departMs,
    arriveMs: job.arriveMs,
    finishMs: job.finishMs,
    travelMinutes: Math.round((job.arriveMs - job.departMs) / 60_000),
    workMinutes: Math.round((job.finishMs - job.arriveMs) / 60_000),
    inspectionOnly: inspection,
    cause: inspection
      ? 'Įtampa atsistatė automatiškai (pakartotinis įjungimas / tinklo perjungimas); apžiūrint pažeidimų nerasta'
      : t.cause(n),
    actions: inspection
      ? ['Apžiūrėta linija ir įranga', `Patikrinti ${points.length} gedimo taškai`, 'Pašalintos ant laidų gulinčios šakos (prevenciškai)']
      : [...t.actions, `Patikrinti ${points.length} gedimo taškai ir pateiktos jų ataskaitos`],
    materials: inspection ? [] : t.materials(n),
    customersRestored: incident.affectedCustomers,
    pointsChecked: points.length,
    criticalFacilities: (incident.criticalFacilities ?? []).map(f => f.name),
    telemetry: incident.restoredAt ? `Skaitikliai patvirtino įtampą ${incident.restoredAt.slice(11, 16)}` : 'Laukiama skaitiklių patvirtinimo',
  };
}

/** Reports as CSV (Excel opens it with ; as the separator). */
export function reportsToCsv(reports: WorkReport[], clock: (ms: number) => string): string {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const head = ['Ataskaita', 'Gedimas', 'Vieta', 'Prioritetas', 'Brigada', 'Nariai', 'Išvyko', 'Atvyko', 'Baigė', 'Kelionė, min', 'Darbas, min', 'Gedimo priežastis', 'Atlikti darbai', 'Medžiagos', 'Atstatyta vartotojų', 'Patikrinta taškų'];
  const rows = reports.map(r => [
    r.id,
    r.incidentTitle,
    r.location,
    r.priorityClass ?? '',
    r.crewCallSign,
    r.members.join(', '),
    clock(r.departMs),
    clock(r.arriveMs),
    clock(r.finishMs),
    r.travelMinutes,
    r.workMinutes,
    r.cause,
    r.actions.join('; '),
    r.materials.map(m => `${m.name} ${m.qty} ${m.unit}`).join('; '),
    r.customersRestored,
    r.pointsChecked,
  ]);
  return '﻿' + [head, ...rows].map(row => row.map(esc).join(';')).join('\n');
}
