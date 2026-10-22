import {
  CustomerComplaint,
  GridNode,
  Incident,
  TelemetryEventType,
  TelemetrySignal,
  TopologyLink,
  AssetState,
  AssetType,
} from '../types/grid';

/**
 * Excel data mode: turns the imported dataset (smart meter events + customer complaints,
 * see scripts/import-data.mjs) into the grid, incidents and telemetry the UI already renders.
 *
 * Topology from the source data: 110 kV area (tp_110kv) -> substation -> 10 kV feeder
 * -> transformer (+ 0.4 kV feeder) -> smart meter.
 */

// ---------- Dataset shape (dataset.json) ----------

export interface DatasetRegion { id: string; name: string; lat: number; lng: number }
export interface DatasetSubstation { id: string; name: string; regionId: string }
export interface DatasetFeeder { id: string; name: string; substationId: string }
export interface DatasetTransformer {
  id: string;
  name: string;
  lvFeederName: string;
  feederId: string;
  meters: number;
  meterTypes: Record<string, number>;
}
// [local ISO timestamp, meterId, transformerId, index into eventNames]
export type DatasetEvent = [string, string, string, number];

export interface Dataset {
  version: number;
  generatedAt: string;
  sources: { events: string; complaints: string };
  regions: DatasetRegion[];
  substations: DatasetSubstation[];
  feeders: DatasetFeeder[];
  transformers: DatasetTransformer[];
  eventNames: string[];
  events: DatasetEvent[];
  complaints: CustomerComplaint[];
}

// ---------- Tunables ----------

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Outage signals on one feeder closer than this belong to the same outage. */
const EVENT_CLUSTER_GAP = 20 * MINUTE;
/** Clusters on all feeders of a substation overlapping within this tolerance escalate to the substation. */
const SUBSTATION_OVERLAP_TOLERANCE = 10 * MINUTE;
/** Restoration signals are searched for this long after the last outage signal. */
const RESTORATION_SEARCH = 12 * HOUR;
/** Complaints on one feeder closer than this belong to the same complaint-only incident. */
const COMPLAINT_CLUSTER_GAP = 3 * HOUR;
/** Complaints this long before / after an outage are attributed to it. */
const COMPLAINT_LEAD = 30 * MINUTE;
const COMPLAINT_TAIL = 60 * MINUTE;

const OUTAGE_SUBTOPICS = new Set([
  'Nėra elektros',
  'Dingo viena fazė',
  'Nutrūkęs laidas',
  'Gedimo registravimas',
  'Elektros tiekimo atstatymas',
]);
const HAZARD_SUBTOPICS = new Set(['Nutrūkęs laidas']);
const CANCELLED_STATUS = 'Atšaukta';

export function eventTypeForName(name: string): TelemetryEventType | null {
  if (/^power down$/i.test(name)) return 'POWER_DOWN';
  if (/^power up$/i.test(name)) return 'POWER_UP';
  if (/missing$/i.test(name)) return 'VOLTAGE_MISSING';
  if (/normal$/i.test(name)) return 'VOLTAGE_NORMAL';
  if (/low$/i.test(name)) return 'VOLTAGE_LOW';
  if (/^communication lost$/i.test(name)) return 'COMMUNICATION_LOST';
  if (/^communication restored$/i.test(name)) return 'COMMUNICATION_RESTORED';
  return null;
}

// ---------- Time helpers (all timestamps are local wall-clock, no zone) ----------

export function parseLocal(iso: string): number {
  // "YYYY-MM-DDTHH:MM:SS" without an offset is parsed as local time.
  return new Date(iso).getTime();
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function toLocalIso(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatClock(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function compactStamp(ms: number): string {
  return toLocalIso(ms).replace(/[-:]/g, '').replace('T', '-').slice(0, 13);
}

function lowerBound(sorted: number[], value: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// ---------- Index ----------

export interface DatasetDay {
  date: string; // YYYY-MM-DD
  startMs: number;
  outageSignals: number;
  complaints: number;
}

export interface DatasetIndex {
  dataset: Dataset;
  regions: Map<string, DatasetRegion>;
  substations: Map<string, DatasetSubstation>;
  feeders: Map<string, DatasetFeeder>;
  transformers: Map<string, DatasetTransformer>;
  substationsByRegion: Map<string, DatasetSubstation[]>;
  feedersBySubstation: Map<string, DatasetFeeder[]>;
  transformersByFeeder: Map<string, DatasetTransformer[]>;
  meterCount: Map<string, number>; // meters under any node id
  totalMeters: number;
  positions: Map<string, { lat: number; lng: number }>;
  eventTypes: (TelemetryEventType | null)[]; // by eventNames index
  eventTimes: number[]; // parallel to dataset.events
  complaintTimes: number[]; // parallel to dataset.complaints
  days: DatasetDay[];
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = map.get(k);
    if (list) list.push(item);
    else map.set(k, [item]);
  }
  return map;
}

// Stable pseudo-random angle offset so layouts don't change between loads.
function hashAngle(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 360) * (Math.PI / 180);
}

function ring(
  center: { lat: number; lng: number },
  ids: string[],
  radiusLat: number,
  seed: string,
  out: Map<string, { lat: number; lng: number }>
): void {
  const offset = hashAngle(seed);
  const lngScale = 1 / Math.cos((center.lat * Math.PI) / 180);
  ids.forEach((id, i) => {
    const angle = offset + (2 * Math.PI * i) / Math.max(ids.length, 1);
    out.set(id, {
      lat: center.lat + Math.sin(angle) * radiusLat,
      lng: center.lng + Math.cos(angle) * radiusLat * lngScale,
    });
  });
}

export function buildDatasetIndex(dataset: Dataset): DatasetIndex {
  const regions = new Map(dataset.regions.map(r => [r.id, r]));
  const substations = new Map(dataset.substations.map(s => [s.id, s]));
  const feeders = new Map(dataset.feeders.map(f => [f.id, f]));
  const transformers = new Map(dataset.transformers.map(t => [t.id, t]));
  const substationsByRegion = groupBy(dataset.substations, s => s.regionId);
  const feedersBySubstation = groupBy(dataset.feeders, f => f.substationId);
  const transformersByFeeder = groupBy(dataset.transformers, t => t.feederId);

  const meterCount = new Map<string, number>();
  const add = (id: string, n: number) => meterCount.set(id, (meterCount.get(id) ?? 0) + n);
  let totalMeters = 0;
  for (const t of dataset.transformers) {
    const feeder = feeders.get(t.feederId);
    const substation = feeder && substations.get(feeder.substationId);
    add(t.id, t.meters);
    if (feeder) add(feeder.id, t.meters);
    if (substation) {
      add(substation.id, t.meters);
      add(substation.regionId, t.meters);
    }
    totalMeters += t.meters;
  }

  // Schematic positions: substations ringed around the region centre, feeders around their
  // substation, transformers around their feeder (the source data has no coordinates).
  const positions = new Map<string, { lat: number; lng: number }>();
  for (const region of dataset.regions) {
    positions.set(region.id, { lat: region.lat, lng: region.lng });
    const subs = substationsByRegion.get(region.id) ?? [];
    ring(region, subs.map(s => s.id), 0.07, region.id, positions);
    for (const sub of subs) {
      const subPos = positions.get(sub.id)!;
      const subFeeders = feedersBySubstation.get(sub.id) ?? [];
      ring(subPos, subFeeders.map(f => f.id), 0.022, sub.id, positions);
      for (const feeder of subFeeders) {
        const trs = transformersByFeeder.get(feeder.id) ?? [];
        ring(positions.get(feeder.id)!, trs.map(t => t.id), 0.008, feeder.id, positions);
      }
    }
  }

  const eventTypes = dataset.eventNames.map(eventTypeForName);
  const eventTimes = dataset.events.map(e => parseLocal(e[0]));
  const complaintTimes = dataset.complaints.map(c => parseLocal(c.registeredAt));

  const dayMap = new Map<string, DatasetDay>();
  const dayOf = (iso: string): DatasetDay => {
    const date = iso.slice(0, 10);
    let day = dayMap.get(date);
    if (!day) {
      day = { date, startMs: parseLocal(`${date}T00:00:00`), outageSignals: 0, complaints: 0 };
      dayMap.set(date, day);
    }
    return day;
  };
  dataset.events.forEach(e => {
    const type = eventTypes[e[3]];
    const day = dayOf(e[0]);
    if (type === 'POWER_DOWN' || type === 'VOLTAGE_MISSING') day.outageSignals++;
  });
  dataset.complaints.forEach(c => {
    dayOf(c.registeredAt).complaints++;
  });
  const days = [...dayMap.values()].sort((a, b) => a.startMs - b.startMs);

  return {
    dataset,
    regions,
    substations,
    feeders,
    transformers,
    substationsByRegion,
    feedersBySubstation,
    transformersByFeeder,
    meterCount,
    totalMeters,
    positions,
    eventTypes,
    eventTimes,
    complaintTimes,
    days,
  };
}

// ---------- Incident detection ----------

interface Cluster {
  feederId: string;
  start: number;
  end: number;
  eventIdx: number[];
}

interface DetectedIncident {
  assetId: string;
  assetType: AssetType;
  kind: 'TELEMETRY' | 'COMPLAINTS';
  start: number;
  lastSignal: number;
  restoredAt: number | null;
  restoreSignals: { powerUp: number; voltageNormal: number };
  eventIdx: number[];
  complaintIdx: number[];
}

/** A day's incidents with full-day knowledge; use incidentsAtCursor() to view them at a point in time. */
export interface DayIncidents {
  day: DatasetDay;
  detected: DetectedIncident[];
}

function isOutageType(t: TelemetryEventType | null): boolean {
  return t === 'POWER_DOWN' || t === 'VOLTAGE_MISSING';
}

function isRestoreType(t: TelemetryEventType | null): boolean {
  return t === 'POWER_UP' || t === 'VOLTAGE_NORMAL';
}

function feederOfTransformer(index: DatasetIndex, trId: string | null): string | null {
  return (trId && index.transformers.get(trId)?.feederId) || null;
}

/** All transformer ids under an asset (feeder, substation or transformer). */
function transformersUnder(index: DatasetIndex, assetId: string): Set<string> {
  if (index.transformers.has(assetId)) return new Set([assetId]);
  const feederIds = index.feeders.has(assetId)
    ? [assetId]
    : (index.feedersBySubstation.get(assetId) ?? []).map(f => f.id);
  const result = new Set<string>();
  for (const fid of feederIds) {
    for (const t of index.transformersByFeeder.get(fid) ?? []) result.add(t.id);
  }
  return result;
}

function clusterOutageSignals(index: DatasetIndex, from: number, to: number): Cluster[] {
  const { events } = index.dataset;
  const byFeeder = new Map<string, number[]>();
  for (let i = lowerBound(index.eventTimes, from); i < events.length && index.eventTimes[i] < to; i++) {
    if (!isOutageType(index.eventTypes[events[i][3]])) continue;
    const feederId = feederOfTransformer(index, events[i][2]);
    if (!feederId) continue;
    const list = byFeeder.get(feederId);
    if (list) list.push(i);
    else byFeeder.set(feederId, [i]);
  }

  const clusters: Cluster[] = [];
  for (const [feederId, idxs] of byFeeder) {
    let current: Cluster | null = null;
    for (const i of idxs) {
      const t = index.eventTimes[i];
      if (current && t - current.end <= EVENT_CLUSTER_GAP) {
        current.end = t;
        current.eventIdx.push(i);
      } else {
        current = { feederId, start: t, end: t, eventIdx: [i] };
        clusters.push(current);
      }
    }
  }
  return clusters;
}

function findRestoration(
  index: DatasetIndex,
  assetId: string,
  after: number
): { at: number | null; powerUp: number; voltageNormal: number } {
  const trs = transformersUnder(index, assetId);
  const { events } = index.dataset;
  let first: number | null = null;
  let last: number | null = null;
  let powerUp = 0;
  let voltageNormal = 0;
  for (let i = lowerBound(index.eventTimes, after + 1); i < events.length; i++) {
    const t = index.eventTimes[i];
    if (t > after + RESTORATION_SEARCH) break;
    if (first !== null && t > first + 30 * MINUTE) break;
    if (!trs.has(events[i][2])) continue;
    const type = index.eventTypes[events[i][3]];
    if (isOutageType(type)) {
      // Power dropped again before it came back: keep looking past this signal.
      first = null;
      last = null;
      powerUp = 0;
      voltageNormal = 0;
      continue;
    }
    if (isRestoreType(type)) {
      if (first === null) first = t;
      last = t;
      if (type === 'POWER_UP') powerUp++;
      else voltageNormal++;
    }
  }
  return { at: last, powerUp, voltageNormal };
}

function telemetryIncidents(index: DatasetIndex, from: number, to: number): DetectedIncident[] {
  const { events } = index.dataset;
  const clusters = clusterOutageSignals(index, from, to);

  // Escalate to the substation when every feeder of it lost power at the same time.
  const consumed = new Set<Cluster>();
  const result: DetectedIncident[] = [];
  const bySubstation = groupBy(clusters, c => index.feeders.get(c.feederId)?.substationId ?? '');
  for (const [substationId, subClusters] of bySubstation) {
    const feederCount = index.feedersBySubstation.get(substationId)?.length ?? 0;
    if (feederCount < 2) continue;
    const sorted = [...subClusters].sort((a, b) => a.start - b.start);
    for (const seed of sorted) {
      if (consumed.has(seed)) continue;
      const group = sorted.filter(
        c =>
          !consumed.has(c) &&
          c.start <= seed.end + SUBSTATION_OVERLAP_TOLERANCE &&
          c.end >= seed.start - SUBSTATION_OVERLAP_TOLERANCE
      );
      const feederIds = new Set(group.map(c => c.feederId));
      if (feederIds.size === feederCount) {
        group.forEach(c => consumed.add(c));
        result.push(makeTelemetryIncident(index, substationId, 'SUBSTATION', group));
      }
    }
  }

  for (const c of clusters) {
    if (consumed.has(c)) continue;
    const trs = new Set(c.eventIdx.map(i => events[i][2]));
    const meters = new Set(c.eventIdx.map(i => events[i][1]));
    if (trs.size >= 2) {
      result.push(makeTelemetryIncident(index, c.feederId, 'FEEDER', [c]));
    } else if (meters.size >= 2) {
      result.push(makeTelemetryIncident(index, [...trs][0], 'TRANSFORMER', [c]));
    }
    // A single meter reporting alone is treated as a customer-side fault, not a grid outage.
  }
  return result;
}

function makeTelemetryIncident(
  index: DatasetIndex,
  assetId: string,
  assetType: AssetType,
  clusters: Cluster[]
): DetectedIncident {
  const start = Math.min(...clusters.map(c => c.start));
  const lastSignal = Math.max(...clusters.map(c => c.end));
  const restoration = findRestoration(index, assetId, lastSignal);
  return {
    assetId,
    assetType,
    kind: 'TELEMETRY',
    start,
    lastSignal,
    restoredAt: restoration.at,
    restoreSignals: { powerUp: restoration.powerUp, voltageNormal: restoration.voltageNormal },
    eventIdx: clusters.flatMap(c => c.eventIdx),
    complaintIdx: [],
  };
}

function attachComplaints(index: DatasetIndex, incidents: DetectedIncident[], from: number, to: number): Set<number> {
  const used = new Set<number>();
  const { complaints } = index.dataset;
  const trSets = incidents.map(inc => transformersUnder(index, inc.assetId));
  const first = lowerBound(index.complaintTimes, from - COMPLAINT_LEAD);
  for (let ci = first; ci < complaints.length && index.complaintTimes[ci] < to + COMPLAINT_TAIL; ci++) {
    const c = complaints[ci];
    if (!c.transformerId || c.status === CANCELLED_STATUS) continue;
    const t = index.complaintTimes[ci];
    incidents.forEach((inc, k) => {
      const end = (inc.restoredAt ?? inc.lastSignal + RESTORATION_SEARCH) + COMPLAINT_TAIL;
      if (t >= inc.start - COMPLAINT_LEAD && t <= end && trSets[k].has(c.transformerId!)) {
        inc.complaintIdx.push(ci);
        used.add(ci);
      }
    });
  }
  return used;
}

function complaintIncidents(index: DatasetIndex, from: number, to: number, used: Set<number>): DetectedIncident[] {
  const { complaints } = index.dataset;
  const byFeeder = new Map<string, number[]>();
  for (let ci = lowerBound(index.complaintTimes, from); ci < complaints.length && index.complaintTimes[ci] < to; ci++) {
    const c = complaints[ci];
    if (used.has(ci) || c.status === CANCELLED_STATUS || !OUTAGE_SUBTOPICS.has(c.subTopic)) continue;
    const feederId = feederOfTransformer(index, c.transformerId);
    if (!feederId) continue;
    const list = byFeeder.get(feederId);
    if (list) list.push(ci);
    else byFeeder.set(feederId, [ci]);
  }

  const result: DetectedIncident[] = [];
  for (const [feederId, idxs] of byFeeder) {
    const groups: number[][] = [];
    for (const ci of idxs) {
      const g = groups[groups.length - 1];
      if (g && index.complaintTimes[ci] - index.complaintTimes[g[g.length - 1]] <= COMPLAINT_CLUSTER_GAP) g.push(ci);
      else groups.push([ci]);
    }
    for (const g of groups) {
      const hazard = g.some(ci => HAZARD_SUBTOPICS.has(complaints[ci].subTopic));
      if (g.length < 2 && !hazard) continue;
      const trs = new Set(g.map(ci => complaints[ci].transformerId!));
      const assetId = trs.size >= 2 ? feederId : [...trs][0];
      const completed = g.map(ci => complaints[ci].completedAt);
      const restoredAt = completed.every(Boolean) ? Math.max(...completed.map(c => parseLocal(c!))) : null;
      result.push({
        assetId,
        assetType: trs.size >= 2 ? 'FEEDER' : 'TRANSFORMER',
        kind: 'COMPLAINTS',
        start: index.complaintTimes[g[0]],
        lastSignal: index.complaintTimes[g[g.length - 1]],
        restoredAt,
        restoreSignals: { powerUp: 0, voltageNormal: 0 },
        eventIdx: [],
        complaintIdx: g,
      });
    }
  }
  return result;
}

export function detectDayIncidents(index: DatasetIndex, day: DatasetDay): DayIncidents {
  const from = day.startMs;
  const to = day.startMs + DAY;
  const telemetry = telemetryIncidents(index, from, to);
  const used = attachComplaints(index, telemetry, from, to);
  const fromComplaints = complaintIncidents(index, from, to, used);
  const detected = [...telemetry, ...fromComplaints].sort((a, b) => a.start - b.start);
  return { day, detected };
}

// ---------- Views at a cursor time ----------

function assetName(index: DatasetIndex, assetId: string): string {
  return (
    index.transformers.get(assetId)?.name ??
    index.feeders.get(assetId)?.name ??
    index.substations.get(assetId)?.name ??
    index.regions.get(assetId)?.name ??
    assetId
  );
}

function assetContext(index: DatasetIndex, assetId: string) {
  const tr = index.transformers.get(assetId);
  const feeder = index.feeders.get(tr ? tr.feederId : assetId);
  const substation = index.substations.get(feeder ? feeder.substationId : assetId);
  const region = substation ? index.regions.get(substation.regionId) : undefined;
  return { tr, feeder, substation, region };
}

const VOLTAGE_BY_TYPE: Record<string, string> = {
  SUBSTATION: '10kV',
  FEEDER: '10kV',
  TRANSFORMER: '10/0.4kV',
};
const EFFORT_HOURS_BY_TYPE: Record<string, number> = { SUBSTATION: 4, FEEDER: 2.5, TRANSFORMER: 1.5 };

function toIncident(index: DatasetIndex, d: DetectedIncident, cursor: number): Incident {
  const { events, complaints: allComplaints } = index.dataset;
  const { tr, feeder, substation, region } = assetContext(index, d.assetId);
  const restored = d.restoredAt !== null && d.restoredAt <= cursor;
  const visibleEvents = d.eventIdx.filter(i => index.eventTimes[i] <= cursor);
  const complaints = d.complaintIdx.filter(ci => index.complaintTimes[ci] <= cursor).map(ci => allComplaints[ci]);
  const meters = new Set(visibleEvents.map(i => events[i][1]));
  const transformers = new Set(visibleEvents.map(i => events[i][2]));
  const counts: Partial<Record<TelemetryEventType, number>> = {};
  visibleEvents.forEach(i => {
    const t = index.eventTypes[events[i][3]];
    if (t) counts[t] = (counts[t] ?? 0) + 1;
  });

  const customers = index.meterCount.get(d.assetId) ?? meters.size;
  const durationMinutes = Math.max(1, Math.round(((restored ? d.restoredAt! : cursor) - d.start) / MINUTE));
  const hazard = complaints.some(c => HAZARD_SUBTOPICS.has(c.subTopic));

  let confidence: number;
  if (d.kind === 'TELEMETRY') {
    confidence = 0.6;
    if (transformers.size >= 2) confidence += 0.1;
    if (meters.size >= 5) confidence += 0.1;
    if ((counts.POWER_DOWN ?? 0) > 0 && (counts.VOLTAGE_MISSING ?? 0) > 0) confidence += 0.08;
    confidence += Math.min(0.15, complaints.length * 0.05);
  } else {
    confidence = 0.45 + Math.min(0.4, complaints.length * 0.1);
  }
  confidence = Math.round(Math.min(0.99, confidence) * 100) / 100;

  const severity: Incident['severity'] =
    hazard || customers >= 150 ? 'CRITICAL' : customers >= 60 ? 'HIGH' : customers >= 15 ? 'MEDIUM' : 'LOW';

  const name = assetName(index, d.assetId);
  const title =
    d.assetType === 'SUBSTATION'
      ? `Pastotė ${name}`
      : d.assetType === 'FEEDER'
      ? `${name} (${substation?.name ?? ''})`
      : `${name} / ${tr?.lvFeederName ?? ''} (${feeder?.name ?? ''})`;
  const location = [region?.name, substation?.name, d.assetType !== 'SUBSTATION' ? feeder?.name : undefined]
    .filter(Boolean)
    .join(', ');

  const complaintSummary = complaints.length
    ? `${complaints.length} klientų kreipiniai (${[...new Set(complaints.map(c => c.subTopic))].join(', ')})`
    : 'klientų kreipinių nėra';
  const telemetryEvidence =
    d.kind === 'TELEMETRY'
      ? `${meters.size} skaitikliai po ${transformers.size} transformatoriais ${formatClock(d.start)}–${formatClock(d.lastSignal)} ` +
        `perdavė ${counts.POWER_DOWN ?? 0} „Power Down“ ir ${counts.VOLTAGE_MISSING ?? 0} „Voltage missing“ signalus; ${complaintSummary}.`
      : `Skaitiklių signalų nėra; gedimas nustatytas iš klientų pranešimų: ${complaintSummary}.`;
  const restorationEvidence = !restored
    ? ''
    : d.kind === 'TELEMETRY'
    ? ` Tiekimas atstatytas ${formatClock(d.restoredAt!)} (${d.restoreSignals.powerUp} „Power Up“, ${d.restoreSignals.voltageNormal} „Voltage normal“).`
    : ` Visi kreipiniai įvykdyti iki ${formatClock(d.restoredAt!)}.`;

  const recommendedAction = hazard
    ? 'Pavojinga situacija (nutrūkęs laidas): skubiai siųsti brigadą, atjungti ir įžeminti liniją, aptverti vietą.'
    : d.assetType === 'SUBSTATION'
    ? `Patikrinti pastotės ${name} 10 kV skirstyklą ir įvadą; perjungti apkrovą per rezervinius ryšius.`
    : d.assetType === 'FEEDER'
    ? `Apžiūrėti 10 kV liniją ${name}: lokalizuoti pažeistą ruožą skyrikliais ir atstatyti nepažeistas atkarpas.`
    : `Patikrinti transformatorinę ${name} ir 0,4 kV liniją ${tr?.lvFeederName ?? ''} (saugikliai, įvadai).`;

  const effort = EFFORT_HOURS_BY_TYPE[d.assetType] ?? 2;
  const etaMinutes = Math.round(effort * 60 - (cursor - d.start) / MINUTE);

  return {
    id: `INC-${d.assetId.replace(/^\w+-/, '')}-${compactStamp(d.start)}`,
    title,
    location,
    region: region?.name ?? '',
    assetId: d.assetId,
    assetType: d.assetType,
    voltageLevel: VOLTAGE_BY_TYPE[d.assetType] ?? '10kV',
    severity,
    status: restored ? 'Restored' : 'Detected',
    detectionSource: d.kind,
    affectedCustomers: customers,
    criticalCustomersCount: 0,
    criticalFacilities: [],
    firstDetectedTime: `${toLocalIso(d.start).slice(0, 10)} ${formatClock(d.start)}`,
    durationMinutes,
    confidence,
    priorityScore: 0,
    rank: 0,
    restorationEta: restored ? 'ATSTATYTA' : etaMinutes > 0 ? `~${etaMinutes} min.` : 'Terminas viršytas',
    restoredAt: restored ? toLocalIso(d.restoredAt!) : undefined,
    inferredFailureAsset: name,
    recommendedAction,
    supportingSignalsCount: visibleEvents.length + complaints.length,
    telemetryEvidence: telemetryEvidence + restorationEvidence,
    explanation:
      `${d.kind === 'TELEMETRY' ? 'Skaitiklių duomenimis' : 'Klientų kreipiniais'} nustatytas gedimas: ${title}. ` +
      `Paveikta ${customers} skaitiklių, trukmė ${durationMinutes} min.` +
      (hazard ? ' Gautas pranešimas apie nutrūkusį laidą.' : ''),
    restorationEffortHours: effort,
    customerComplaints: complaints,
  };
}

/** Incidents as they would have looked at `cursor` (only what had been reported by then). */
export function incidentsAtCursor(index: DatasetIndex, day: DayIncidents, cursor: number): Incident[] {
  return day.detected.filter(d => d.start <= cursor).map(d => toIncident(index, d, cursor));
}

/** Time of the day with the most simultaneously active incidents (default replay position). */
export function peakTime(day: DayIncidents): number {
  const end = day.day.startMs + DAY - MINUTE;
  if (day.detected.length === 0) return end;
  let best = end;
  let bestCount = -1;
  for (let t = day.day.startMs; t <= end; t += 15 * MINUTE) {
    const active = day.detected.filter(d => d.start <= t && (d.restoredAt === null || d.restoredAt > t)).length;
    if (active > bestCount) {
      bestCount = active;
      best = t;
    }
  }
  return best;
}

// ---------- Map + telemetry ----------

const STATUS_RANK: Record<AssetState, number> = {
  HEALTHY: 0,
  UNKNOWN: 0,
  RESTORED: 1,
  PROBABLE_OUTAGE: 2,
  CONFIRMED_OUTAGE: 3,
};

/**
 * Map nodes: all regions, substations and feeders, plus transformers that are themselves the
 * incident asset (rendering all ~3,300 transformers would swamp the SVG map).
 */
export function buildGrid(
  index: DatasetIndex,
  incidents: Incident[],
  focusAssetId?: string
): { nodes: GridNode[]; links: TopologyLink[] } {
  const state = new Map<string, AssetState>();
  const raise = (id: string, s: AssetState) => {
    if (STATUS_RANK[s] > STATUS_RANK[state.get(id) ?? 'HEALTHY']) state.set(id, s);
  };
  const shownTransformers = new Set<string>();

  for (const inc of incidents) {
    const s: AssetState =
      inc.status === 'Restored' || inc.status === 'Closed'
        ? 'RESTORED'
        : inc.detectionSource === 'COMPLAINTS'
        ? 'PROBABLE_OUTAGE'
        : 'CONFIRMED_OUTAGE';
    raise(inc.assetId, s);
    if (index.transformers.has(inc.assetId)) {
      shownTransformers.add(inc.assetId);
    } else if (index.substations.has(inc.assetId)) {
      (index.feedersBySubstation.get(inc.assetId) ?? []).forEach(f => raise(f.id, s));
    }
  }

  // The focused (selected) feeder/substation also shows its transformers, so zooming in reveals the affected area
  if (focusAssetId && !index.transformers.has(focusAssetId)) {
    transformersUnder(index, focusAssetId).forEach(trId => {
      shownTransformers.add(trId);
      const feederId = index.transformers.get(trId)!.feederId;
      raise(trId, state.get(feederId) ?? state.get(focusAssetId) ?? 'HEALTHY');
    });
  }

  const pos = (id: string) => index.positions.get(id) ?? { lat: 55, lng: 24.5 };
  const nodes: GridNode[] = [];
  const links: TopologyLink[] = [];
  const node = (
    id: string,
    name: string,
    type: AssetType,
    voltageLevel: string,
    region: string,
    parentId?: string
  ): GridNode => ({
    id,
    name,
    type,
    voltageLevel,
    ...pos(id),
    region,
    parentId,
    downstreamCustomerCount: index.meterCount.get(id) ?? 0,
    meterCount: index.meterCount.get(id) ?? 0,
    status: state.get(id) ?? 'HEALTHY',
    confidence: 1,
  });
  const link = (sourceId: string, targetId: string, lineType: TopologyLink['lineType']) =>
    links.push({
      id: `L-${sourceId}-${targetId}`,
      sourceId,
      targetId,
      lineType,
      lengthKm: 0,
      status: state.get(targetId) ?? 'HEALTHY',
    });

  for (const region of index.dataset.regions) {
    nodes.push(node(region.id, `${region.name} TP 110 kV`, 'SUBSTATION', '110kV/10kV', region.name));
    for (const sub of index.substationsByRegion.get(region.id) ?? []) {
      nodes.push(node(sub.id, `Pastotė ${sub.name}`, 'SUBSTATION', '10kV', region.name, region.id));
      link(region.id, sub.id, 'OVERHEAD_10KV');
      for (const feeder of index.feedersBySubstation.get(sub.id) ?? []) {
        nodes.push(node(feeder.id, feeder.name, 'FEEDER', '10kV', region.name, sub.id));
        link(sub.id, feeder.id, 'OVERHEAD_10KV');
        for (const t of index.transformersByFeeder.get(feeder.id) ?? []) {
          if (!shownTransformers.has(t.id)) continue;
          nodes.push(node(t.id, `${t.name} (${t.lvFeederName})`, 'TRANSFORMER', '10/0.4kV', region.name, feeder.id));
          link(feeder.id, t.id, 'LOW_VOLTAGE_04KV');
        }
      }
    }
  }
  return { nodes, links };
}

const VOLTAGE_V: Partial<Record<TelemetryEventType, number>> = {
  POWER_DOWN: 0,
  VOLTAGE_MISSING: 0,
  VOLTAGE_LOW: 195,
  POWER_UP: 230,
  VOLTAGE_NORMAL: 230,
};

/** Meter events of the day up to the cursor (latest `limit`), for the telemetry log. */
export function telemetryUntil(index: DatasetIndex, day: DatasetDay, cursor: number, limit = 500): TelemetrySignal[] {
  const { events, eventNames } = index.dataset;
  const from = lowerBound(index.eventTimes, day.startMs);
  const to = lowerBound(index.eventTimes, cursor + 1);
  const signals: TelemetrySignal[] = [];
  for (let i = Math.max(from, to - limit); i < to; i++) {
    const [ts, meterId, trId, nameIdx] = events[i];
    const type = index.eventTypes[nameIdx] ?? 'COMMUNICATION_LOST';
    const { feeder, substation } = assetContext(index, trId);
    signals.push({
      id: `EV-${i}`,
      meterId,
      timestamp: ts,
      relativeSeconds: Math.round((index.eventTimes[i] - day.startMs) / 1000),
      eventType: type,
      voltageV: VOLTAGE_V[type] ?? 230,
      rawPayload: `${eventNames[nameIdx]} | ${trId} | ${feeder?.name ?? ''} | ${substation?.name ?? ''}`,
      isConfirmedOutage: isOutageType(type),
    });
  }
  return signals.reverse();
}
