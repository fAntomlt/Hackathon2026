import { FaultPoint, FieldStatus } from './faultClosure';
import {
  CriticalFacility,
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

// Critical customer (hospital, water supply, …) supplied from a transformer
export interface DatasetCriticalFacility {
  id: string;
  name: string;
  type: CriticalFacility['type'];
  importanceLevel: 1 | 2 | 3;
  transformerId: string;
  backupGeneratorHours?: number;
}

export interface Dataset {
  version: number;
  criticalFacilities?: DatasetCriticalFacility[];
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
  eventsByTransformer: Map<string, number[]>; // event indices, chronological
  eventsByMeter: Map<string, number[]>;
  facilitiesByTransformer: Map<string, DatasetCriticalFacility[]>;
  // 110 kV connections between the regional substations (schematic, see buildBackbone)
  backbone: [string, string][];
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

const FEEDER_START = 0.008; // breaker distance from the substation (degrees of latitude)
const FEEDER_STEP = 0.0045; // spacing of transformers along the feeder

// Places a feeder breaker and its transformers along a slightly zig-zagging radial line.
function feederLine(
  origin: { lat: number; lng: number },
  angle: number,
  feederId: string,
  transformerIds: string[],
  out: Map<string, { lat: number; lng: number }>
): void {
  const lngScale = 1 / Math.cos((origin.lat * Math.PI) / 180);
  const at = (dist: number, side: number) => ({
    lat: origin.lat + Math.sin(angle) * dist + Math.cos(angle) * side,
    lng: origin.lng + (Math.cos(angle) * dist - Math.sin(angle) * side) * lngScale,
  });
  out.set(feederId, at(FEEDER_START, 0));
  transformerIds.forEach((id, k) => {
    const wobble = (Math.sin(hashAngle(id)) * 0.6 + (k % 2 ? 0.5 : -0.5)) * 0.0016;
    out.set(id, at(FEEDER_START + (k + 1) * FEEDER_STEP, wobble));
  });
}

/**
 * Schematic 110 kV network between the regional substations: a minimum spanning tree over their
 * positions plus the shortest extra links that close loops (a meshed transmission grid).
 */
function buildBackbone(regions: DatasetRegion[], extraLinks = 4): [string, string][] {
  const dist = (a: DatasetRegion, b: DatasetRegion) =>
    Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180));
  const inTree = new Set<string>(regions.length ? [regions[0].id] : []);
  const edges: [string, string][] = [];
  while (inTree.size < regions.length) {
    let best: [DatasetRegion, DatasetRegion] | null = null;
    for (const a of regions) {
      if (!inTree.has(a.id)) continue;
      for (const b of regions) {
        if (inTree.has(b.id)) continue;
        if (!best || dist(a, b) < dist(best[0], best[1])) best = [a, b];
      }
    }
    if (!best) break;
    inTree.add(best[1].id);
    edges.push([best[0].id, best[1].id]);
  }
  const key = (a: string, b: string) => [a, b].sort().join('|');
  const existing = new Set(edges.map(([a, b]) => key(a, b)));
  const candidates: [DatasetRegion, DatasetRegion][] = [];
  regions.forEach((a, i) => regions.slice(i + 1).forEach(b => existing.has(key(a.id, b.id)) || candidates.push([a, b])));
  candidates
    .sort((x, y) => dist(x[0], x[1]) - dist(y[0], y[1]))
    .slice(0, extraLinks)
    .forEach(([a, b]) => edges.push([a.id, b.id]));
  return edges;
}

/**
 * The data has no line topology, so the order of TPs along a feeder is chosen to match the busiest
 * day: TPs that kept supply sit next to the substation, then those that lost it, in the order their
 * supply came back (never restored last). A fault cuts everything beyond it and restoration moves
 * out from the substation, so the map shows outages and restoration running along the line in order.
 */
function orderFeedersByOutage(
  dataset: Dataset,
  eventTypes: (TelemetryEventType | null)[],
  eventTimes: number[],
  transformersByFeeder: Map<string, DatasetTransformer[]>
): void {
  const perDay = new Map<string, number>();
  dataset.events.forEach(([ts, , , n]) => isOutageType(eventTypes[n]) && perDay.set(ts.slice(0, 10), (perDay.get(ts.slice(0, 10)) ?? 0) + 1));
  const day = [...perDay.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!day) return;
  const firstOutage = new Map<string, number>();
  const restore = new Map<string, number>();
  dataset.events.forEach(([ts, , trId, n], i) => {
    if (!ts.startsWith(day)) return;
    const t = eventTimes[i];
    if (isOutageType(eventTypes[n])) {
      if (!firstOutage.has(trId)) firstOutage.set(trId, t);
    } else if (isRestoreType(eventTypes[n]) && firstOutage.has(trId) && !restore.has(trId)) {
      restore.set(trId, t);
    }
  });
  const key = (id: string) => (firstOutage.has(id) ? restore.get(id) ?? Infinity : -Infinity);
  // Stable sort: TPs with the same key keep the data's order
  for (const list of transformersByFeeder.values()) list.sort((a, b) => key(a.id) - key(b.id) || 0);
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

  const eventTypes = dataset.eventNames.map(eventTypeForName);
  const eventTimes = dataset.events.map(e => parseLocal(e[0]));
  orderFeedersByOutage(dataset, eventTypes, eventTimes, transformersByFeeder);

  // Schematic positions (the source data has no coordinates): substations ringed around the region
  // centre; each 10 kV feeder leaves its substation as a radial line pointing away from the region
  // centre, with its transformers placed along it in order.
  const positions = new Map<string, { lat: number; lng: number }>();
  for (const region of dataset.regions) {
    positions.set(region.id, { lat: region.lat, lng: region.lng });
    const subs = substationsByRegion.get(region.id) ?? [];
    // Larger areas get a wider ring so their feeders don't pile up
    ring(region, subs.map(s => s.id), 0.07 * Math.sqrt(Math.max(1, subs.length / 12)), region.id, positions);
    for (const sub of subs) {
      const subPos = positions.get(sub.id)!;
      const outward = Math.atan2(subPos.lat - region.lat, (subPos.lng - region.lng) * Math.cos((region.lat * Math.PI) / 180));
      const subFeeders = feedersBySubstation.get(sub.id) ?? [];
      subFeeders.forEach((feeder, fi) => {
        const spread = subFeeders.length > 1 ? ((fi / (subFeeders.length - 1)) - 0.5) * (Math.PI * 0.8) : 0;
        const trs = transformersByFeeder.get(feeder.id) ?? [];
        feederLine(subPos, outward + spread, feeder.id, trs.map(t => t.id), positions);
      });
    }
  }

  const complaintTimes = dataset.complaints.map(c => parseLocal(c.registeredAt));
  const eventsByTransformer = new Map<string, number[]>();
  const eventsByMeter = new Map<string, number[]>();
  dataset.events.forEach(([, meterId, trId], i) => {
    (eventsByTransformer.get(trId) ?? eventsByTransformer.set(trId, []).get(trId)!).push(i);
    (eventsByMeter.get(meterId) ?? eventsByMeter.set(meterId, []).get(meterId)!).push(i);
  });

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
    eventsByTransformer,
    eventsByMeter,
    backbone: buildBackbone(dataset.regions),
    facilitiesByTransformer: groupBy(dataset.criticalFacilities ?? [], f => f.transformerId),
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
  const { events } = index.dataset;
  // Events of the asset's own transformers in the search window, in time order (event index order)
  const window: number[] = [];
  for (const trId of transformersUnder(index, assetId)) {
    for (const i of index.eventsByTransformer.get(trId) ?? []) {
      const t = index.eventTimes[i];
      if (t > after && t <= after + RESTORATION_SEARCH) window.push(i);
    }
  }
  window.sort((a, b) => a - b);
  let first: number | null = null;
  let last: number | null = null;
  let powerUp = 0;
  let voltageNormal = 0;
  for (const i of window) {
    const t = index.eventTimes[i];
    if (first !== null && t > first + 30 * MINUTE) break;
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
  // Incidents by each transformer they cover
  const byTransformer = new Map<string, DetectedIncident[]>();
  for (const inc of incidents) {
    for (const trId of transformersUnder(index, inc.assetId)) {
      (byTransformer.get(trId) ?? byTransformer.set(trId, []).get(trId)!).push(inc);
    }
  }
  const first = lowerBound(index.complaintTimes, from - COMPLAINT_LEAD);
  for (let ci = first; ci < complaints.length && index.complaintTimes[ci] < to + COMPLAINT_TAIL; ci++) {
    const c = complaints[ci];
    if (!c.transformerId || c.status === CANCELLED_STATUS) continue;
    const t = index.complaintTimes[ci];
    for (const inc of byTransformer.get(c.transformerId) ?? []) {
      const end = (inc.restoredAt ?? inc.lastSignal + RESTORATION_SEARCH) + COMPLAINT_TAIL;
      if (t >= inc.start - COMPLAINT_LEAD && t <= end) {
        inc.complaintIdx.push(ci);
        used.add(ci);
      }
    }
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

const FACILITY_TYPE_LABEL: Record<CriticalFacility['type'], string> = {
  HOSPITAL: 'Ligoninė',
  WATER_SUPPLY: 'Vandens tiekimas',
  FIRE_RESCUE: 'Priešgaisrinė gelbėjimo tarnyba',
  ELDERLY_CARE: 'Slaugos įstaiga',
  DIALYSIS: 'Dializės centras',
  EMERGENCY_DISPATCH: 'Greitoji medicinos pagalba',
};

const VOLTAGE_BY_TYPE: Record<string, string> = {
  SUBSTATION: '10kV',
  FEEDER: '10kV',
  TRANSFORMER: '10/0.4kV',
};
const EFFORT_HOURS_BY_TYPE: Record<string, number> = { SUBSTATION: 4, FEEDER: 2.5, TRANSFORMER: 1.5 };

// ---------- Fault points ----------

/** First restoration signal (Power Up / Voltage normal) among `eventLists` after `after`, up to the cursor. */
function firstRestore(index: DatasetIndex, eventLists: (number[] | undefined)[], after: number, cursor: number): number | null {
  let best: number | null = null;
  for (const list of eventLists) {
    for (const i of list ?? []) {
      const t = index.eventTimes[i];
      if (t <= after) continue;
      if (t > Math.min(cursor, after + RESTORATION_SEARCH) || (best !== null && t >= best)) break;
      if (isRestoreType(index.eventTypes[index.dataset.events[i][3]])) {
        best = t;
        break;
      }
    }
  }
  return best;
}

/**
 * The points an incident is made of, each with its own telemetry evidence:
 *  - substation fault: the substation relay (primary), each 10 kV line and each TP that reported the outage
 *  - feeder fault: the line's relay/breaker (primary) and each TP that reported the outage
 *  - TP fault: the TP (primary) and each customer meter that reported the outage
 *  - complaint-only fault: the asset (primary) and one customer point per complaint
 * Telemetry of a point only counts signals from that point's own meters.
 */
function faultPointsFor(
  index: DatasetIndex,
  d: DetectedIncident,
  incidentId: string,
  complaintIdx: number[],
  cursor: number
): FaultPoint[] {
  const complaints = complaintIdx.map(ci => index.dataset.complaints[ci]);
  const { events } = index.dataset;
  const visible = d.eventIdx.filter(i => index.eventTimes[i] <= cursor);
  const lastOutage = (filter: (i: number) => boolean) => Math.max(...visible.filter(filter).map(i => index.eventTimes[i]));
  const trEvents = (trIds: Iterable<string>) => [...trIds].map(id => index.eventsByTransformer.get(id));
  const telemetry = (restoredAt: number | null, hasOutage: boolean) =>
    restoredAt !== null
      ? { telemetry: 'RESTORED' as const, telemetryAt: toLocalIso(restoredAt) }
      : { telemetry: hasOutage ? ('OUTAGE' as const) : ('NO_DATA' as const) };
  const point = (assetId: string, kind: FaultPoint['kind'], role: FaultPoint['role'], name: string, rest: Partial<FaultPoint>): FaultPoint => ({
    id: `${incidentId}|${assetId}`,
    incidentId,
    assetId,
    kind,
    role,
    name,
    telemetry: 'NO_DATA',
    ...rest,
  });

  if (d.kind === 'COMPLAINTS') {
    const done = complaints.filter(c => c.completedAt && parseLocal(c.completedAt) <= cursor);
    const fieldDone = (c: CustomerComplaint): FaultPoint['dataField'] =>
      c.completedAt && parseLocal(c.completedAt) <= cursor
        ? { status: 'FIXED' as FieldStatus, at: c.completedAt, source: `Kreipinys ${c.id} įvykdytas` }
        : undefined;
    const points: FaultPoint[] = [
      point(d.assetId, index.transformers.has(d.assetId) ? 'TRANSFORMER' : 'RELAY', 'PRIMARY', assetName(index, d.assetId), {
        // The work orders being done is field evidence for the asset only once all of them are done
        dataField:
          complaints.length && done.length === complaints.length
            ? { status: 'FIXED', at: done[done.length - 1].completedAt!, source: 'Visi kreipiniai įvykdyti' }
            : undefined,
      }),
    ];
    complaints.forEach((c, k) => {
      if (points.some(p => p.assetId === `M-${c.meterId}`)) return;
      const restoredAt = firstRestore(index, [index.eventsByMeter.get(c.meterId)], index.complaintTimes[complaintIdx[k]], cursor);
      points.push(
        point(`M-${c.meterId}`, 'CUSTOMER', 'DOWNSTREAM', `Klientas ${c.meterId} (${c.subTopic})`, {
          ...telemetry(restoredAt, false),
          dataField: fieldDone(c),
        })
      );
    });
    return points;
  }

  const outageTrs = [...new Set(visible.map(i => events[i][2]))];
  const points: FaultPoint[] = [];

  if (d.assetType === 'SUBSTATION') {
    const after = lastOutage(() => true);
    points.push(
      point(d.assetId, 'RELAY', 'PRIMARY', `${assetName(index, d.assetId)} relė`, telemetry(firstRestore(index, trEvents(transformersUnder(index, d.assetId)), after, cursor), true))
    );
    const feederIds = [...new Set(outageTrs.map(t => index.transformers.get(t)!.feederId))];
    for (const fid of feederIds) {
      const fAfter = lastOutage(i => index.transformers.get(events[i][2])?.feederId === fid);
      points.push(point(fid, 'LINE', 'DOWNSTREAM', assetName(index, fid), telemetry(firstRestore(index, trEvents(transformersUnder(index, fid)), fAfter, cursor), true)));
    }
  } else if (d.assetType === 'FEEDER') {
    const after = lastOutage(() => true);
    points.push(
      point(d.assetId, 'RELAY', 'PRIMARY', `${assetName(index, d.assetId)} relė / jungtuvas`, telemetry(firstRestore(index, trEvents(transformersUnder(index, d.assetId)), after, cursor), true))
    );
  }

  if (d.assetType === 'TRANSFORMER') {
    const after = lastOutage(() => true);
    points.push(point(d.assetId, 'TRANSFORMER', 'PRIMARY', assetName(index, d.assetId), telemetry(firstRestore(index, trEvents([d.assetId]), after, cursor), true)));
    const meters = [...new Set(visible.map(i => events[i][1]))];
    for (const m of meters) {
      const mAfter = lastOutage(i => events[i][1] === m);
      points.push(point(`M-${m}`, 'CUSTOMER', 'DOWNSTREAM', `Klientas ${m}`, telemetry(firstRestore(index, [index.eventsByMeter.get(m)], mAfter, cursor), true)));
    }
  } else {
    for (const trId of outageTrs) {
      const tAfter = lastOutage(i => events[i][2] === trId);
      const t = index.transformers.get(trId);
      points.push(point(trId, 'TRANSFORMER', 'DOWNSTREAM', `${t?.name ?? trId} (${t?.lvFeederName ?? ''})`, telemetry(firstRestore(index, trEvents([trId]), tAfter, cursor), true)));
    }
  }

  // Complaints about this outage become customer points of their own
  complaints.forEach((c, k) => {
    if (points.some(p => p.assetId === `M-${c.meterId}`)) return;
    const ci = complaintIdx[k];
    points.push(
      point(`M-${c.meterId}`, 'CUSTOMER', 'DOWNSTREAM', `Klientas ${c.meterId} (${c.subTopic})`, {
        ...telemetry(firstRestore(index, [index.eventsByMeter.get(c.meterId)], index.complaintTimes[ci], cursor), false),
        dataField:
          c.completedAt && parseLocal(c.completedAt) <= cursor
            ? { status: 'FIXED', at: c.completedAt, source: `Kreipinys ${c.id} įvykdytas` }
            : undefined,
      })
    );
  });
  return points;
}

function toIncident(index: DatasetIndex, d: DetectedIncident, cursor: number): Incident {
  const { events, complaints: allComplaints } = index.dataset;
  const { tr, feeder, substation, region } = assetContext(index, d.assetId);
  // Telemetry restoration (meters) and completed work orders (complaints) end the outage, but neither
  // closes the incident: closure needs per-point evidence (see faultClosure.ts)
  const powerBack = d.restoredAt !== null && d.restoredAt <= cursor;
  const visibleEvents = d.eventIdx.filter(i => index.eventTimes[i] <= cursor);
  const complaintIdx = d.complaintIdx.filter(ci => index.complaintTimes[ci] <= cursor);
  const complaints = complaintIdx.map(ci => allComplaints[ci]);
  const meters = new Set(visibleEvents.map(i => events[i][1]));
  const transformers = new Set(visibleEvents.map(i => events[i][2]));
  const counts: Partial<Record<TelemetryEventType, number>> = {};
  visibleEvents.forEach(i => {
    const t = index.eventTypes[events[i][3]];
    if (t) counts[t] = (counts[t] ?? 0) + 1;
  });

  const customers = index.meterCount.get(d.assetId) ?? meters.size;
  let threePhase = 0;
  let meterTotal = 0;
  transformersUnder(index, d.assetId).forEach(trId => {
    const t = index.transformers.get(trId)!;
    threePhase += t.meterTypes['Three-phase'] ?? 0;
    meterTotal += t.meters;
  });
  const durationMinutes = Math.max(1, Math.round(((powerBack ? d.restoredAt! : cursor) - d.start) / MINUTE));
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

  const telemetryEvidence =
    d.kind === 'TELEMETRY'
      ? `${meters.size} skaitikl. / ${transformers.size} TR, ${formatClock(d.start)}–${formatClock(d.lastSignal)}: ` +
        `${counts.POWER_DOWN ?? 0} Power Down, ${counts.VOLTAGE_MISSING ?? 0} Voltage missing.`
      : `Skaitiklių signalų nėra.`;
  const restorationEvidence = !powerBack
    ? ''
    : d.kind === 'TELEMETRY'
    ? ` Įtampa grįžo ${formatClock(d.restoredAt!)} (${d.restoreSignals.powerUp + d.restoreSignals.voltageNormal} sign.).`
    : ` Kreipiniai įvykdyti iki ${formatClock(d.restoredAt!)}.`;

  const recommendedAction = hazard
    ? 'Pavojinga situacija (nutrūkęs laidas): skubiai siųsti brigadą, atjungti ir įžeminti liniją, aptverti vietą.'
    : d.assetType === 'SUBSTATION'
    ? `Patikrinti pastotės ${name} 10 kV skirstyklą ir įvadą; perjungti apkrovą per rezervinius ryšius.`
    : d.assetType === 'FEEDER'
    ? `Apžiūrėti 10 kV liniją ${name}: lokalizuoti pažeistą ruožą skyrikliais ir atstatyti nepažeistas atkarpas.`
    : `Patikrinti transformatorinę ${name} ir 0,4 kV liniją ${tr?.lvFeederName ?? ''} (saugikliai, įvadai).`;

  const effort = EFFORT_HOURS_BY_TYPE[d.assetType] ?? 2;
  const etaMinutes = Math.round(effort * 60 - (cursor - d.start) / MINUTE);

  const id = `INC-${d.assetId.replace(/^\w+-/, '')}-${compactStamp(d.start)}`;
  // Critical customers fed from any transformer under the faulted asset
  const facilities: CriticalFacility[] = [...transformersUnder(index, d.assetId)].flatMap(trId =>
    (index.facilitiesByTransformer.get(trId) ?? []).map(f => ({
      id: f.id,
      name: f.name,
      type: f.type,
      importanceLevel: f.importanceLevel,
      backupGeneratorHours: f.backupGeneratorHours,
      consumerCategory: f.importanceLevel === 1 ? ('I KATEGORIJA' as const) : ('II KATEGORIJA' as const),
      currentPowerSource: f.backupGeneratorHours ? ('DIESEL_GENERATOR' as const) : ('DE_ENERGIZED' as const),
    }))
  );
  return {
    id,
    title,
    location,
    region: region?.name ?? '',
    assetId: d.assetId,
    assetType: d.assetType,
    voltageLevel: VOLTAGE_BY_TYPE[d.assetType] ?? '10kV',
    severity,
    status: 'Detected',
    detectionSource: d.kind,
    affectedCustomers: customers,
    criticalCustomersCount: facilities.length,
    criticalFacilities: facilities,
    affectedFacilitiesDetail: facilities.map(f => ({
      name: f.name,
      type: FACILITY_TYPE_LABEL[f.type],
      category: f.importanceLevel === 1 ? 'I KATEGORIJA (Gyvybiškai svarbi)' : f.importanceLevel === 2 ? 'II KATEGORIJA' : 'III KATEGORIJA',
      status: powerBack ? 'Maitinimas grįžo' : f.currentPowerSource === 'DIESEL_GENERATOR' ? 'Dyzelinis generatorius' : 'Be įtampos',
      backupTimeLeft: !powerBack && f.backupGeneratorHours
        ? `Liko ${Math.max(0, f.backupGeneratorHours - durationMinutes / 60).toFixed(1)} val. kuro`
        : undefined,
    })),
    firstDetectedTime: `${toLocalIso(d.start).slice(0, 10)} ${formatClock(d.start)}`,
    durationMinutes,
    confidence,
    priorityScore: 0,
    rank: 0,
    restorationEta: powerBack
      ? d.kind === 'TELEMETRY'
        ? 'Įtampa grįžo'
        : 'Darbai atlikti'
      : etaMinutes > 0
      ? `~${etaMinutes} min.`
      : 'Terminas viršytas',
    restoredAt: powerBack ? toLocalIso(d.restoredAt!) : undefined,
    faultPoints: faultPointsFor(index, d, id, complaintIdx, cursor),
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
    threePhaseShare: meterTotal ? threePhase / meterTotal : undefined,
  };
}

/** Incidents as they would have looked at `cursor` (only what had been reported by then). */
export function incidentsAtCursor(index: DatasetIndex, day: DayIncidents, cursor: number): Incident[] {
  return day.detected.filter(d => d.start <= cursor).map(d => toIncident(index, d, cursor));
}

/** Repair time assumed for outages the meters never see restored (they wait for a crew). */
const ASSUMED_REPAIR = 6 * HOUR;

/** Time of the day with the most simultaneously active incidents (default replay position). */
export function peakTime(day: DayIncidents): number {
  const end = day.day.startMs + DAY - MINUTE;
  if (day.detected.length === 0) return end;
  let best = end;
  let bestCount = -1;
  for (let t = day.day.startMs; t <= end; t += 15 * MINUTE) {
    const active = day.detected.filter(d => d.start <= t && (d.restoredAt ?? d.start + ASSUMED_REPAIR) > t).length;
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
  AWAITING_CONFIRMATION: 2,
  PROBABLE_OUTAGE: 3,
  CONFIRMED_OUTAGE: 4,
};

/**
 * The whole network for the map: 110 kV backbone, regional stations, 10 kV substations, feeders
 * and every transformer, with states from the incidents (the map decides what to draw per zoom).
 */
export function buildGrid(index: DatasetIndex, incidents: Incident[]): { nodes: GridNode[]; links: TopologyLink[] } {
  // Line state (substation / feeder faults: what the 10 kV line carries) and local TP faults (a TP's
  // own fault – fuses, its transformer – which doesn't cut the line past it)
  const line = new Map<string, AssetState>();
  const local = new Map<string, AssetState>();
  const raise = (m: Map<string, AssetState>, id: string, s: AssetState) => {
    if (STATUS_RANK[s] > STATUS_RANK[m.get(id) ?? 'HEALTHY']) m.set(id, s);
  };
  const pointState = (p: FaultPoint): AssetState =>
    p.state === 'CLOSED' ? 'RESTORED' : p.state === 'OPEN' ? (p.telemetry === 'OUTAGE' ? 'CONFIRMED_OUTAGE' : 'PROBABLE_OUTAGE') : 'AWAITING_CONFIRMATION';

  for (const inc of incidents) {
    const s: AssetState =
      inc.status === 'Restored' || inc.status === 'Closed'
        ? 'RESTORED'
        : inc.closure?.primaryTelemetryRestored || inc.restoredAt
        ? 'AWAITING_CONFIRMATION'
        : inc.detectionSource === 'COMPLAINTS'
        ? 'PROBABLE_OUTAGE'
        : 'CONFIRMED_OUTAGE';
    if (index.transformers.has(inc.assetId)) {
      raise(local, inc.assetId, s);
      continue;
    }
    raise(line, inc.assetId, s);
    if (index.substations.has(inc.assetId)) (index.feedersBySubstation.get(inc.assetId) ?? []).forEach(f => raise(line, f.id, s));
    // The TPs that reported the outage are affected; without TP reports (complaints only) the whole line
    const tpPoints = (inc.faultPoints ?? []).filter(p => p.kind === 'TRANSFORMER' && p.role === 'DOWNSTREAM');
    if (tpPoints.length) tpPoints.forEach(p => raise(line, p.assetId, s));
    else transformersUnder(index, inc.assetId).forEach(id => raise(line, id, s));
  }

  // Lines and TPs that are fault points of an open incident show their own point state
  for (const inc of incidents) {
    if (inc.status === 'Restored' || inc.status === 'Closed' || index.transformers.has(inc.assetId)) continue;
    for (const p of inc.faultPoints ?? []) {
      if (p.role === 'PRIMARY' || p.kind === 'CUSTOMER' || !p.state) continue;
      line.set(p.assetId, pointState(p));
    }
  }

  // Along each feeder (breaker → TPs in order) nothing past a dead line section has supply
  const isOut = (s: AssetState | undefined) => s === 'CONFIRMED_OUTAGE' || s === 'PROBABLE_OUTAGE';
  for (const [feederId, trs] of index.transformersByFeeder) {
    let carry: AssetState | undefined = isOut(line.get(feederId)) ? line.get(feederId) : undefined;
    for (const t of trs) {
      const own = line.get(t.id);
      if (carry && STATUS_RANK[carry] > STATUS_RANK[own ?? 'HEALTHY']) line.set(t.id, carry);
      else if (isOut(own)) carry = own;
    }
  }

  const state = new Map<string, AssetState>();
  for (const m of [line, local]) for (const [id, s] of m) if (STATUS_RANK[s] > STATUS_RANK[state.get(id) ?? 'HEALTHY']) state.set(id, s);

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
    criticalFacility: facilityOf(id),
  });
  // A transformer feeding a critical customer is drawn as that facility on the map
  function facilityOf(id: string): CriticalFacility | undefined {
    const f = index.facilitiesByTransformer.get(id)?.[0];
    return f && { id: f.id, name: f.name, type: f.type, importanceLevel: f.importanceLevel, backupGeneratorHours: f.backupGeneratorHours };
  }
  const link = (sourceId: string, targetId: string, lineType: TopologyLink['lineType']) =>
    links.push({
      id: `L-${sourceId}-${targetId}`,
      sourceId,
      targetId,
      lineType,
      lengthKm: 0,
      // A span shows the line's state: a TP's own fault doesn't paint the line leading to it
      status: line.get(targetId) ?? 'HEALTHY',
    });

  // 110 kV backbone between regional substations
  for (const [a, b] of index.backbone) link(a, b, 'OVERHEAD_110KV');

  // All network objects (the map hides healthy small ones until zoomed in). Line types:
  // 110/10 kV station → 10 kV substation = 10 kV trunk (UNDERGROUND_10KV), feeder = chain of
  // overhead 10 kV spans from the breaker through its transformers (OVERHEAD_10KV)
  for (const region of index.dataset.regions) {
    nodes.push(node(region.id, `${region.name} TP 110 kV`, 'SUBSTATION', '110kV/10kV', region.name));
    for (const sub of index.substationsByRegion.get(region.id) ?? []) {
      nodes.push(node(sub.id, `Pastotė ${sub.name}`, 'SUBSTATION', '10kV', region.name, region.id));
      link(region.id, sub.id, 'UNDERGROUND_10KV');
      for (const feeder of index.feedersBySubstation.get(sub.id) ?? []) {
        nodes.push(node(feeder.id, feeder.name, 'FEEDER', '10kV', region.name, sub.id));
        link(sub.id, feeder.id, 'OVERHEAD_10KV');
        let previous = feeder.id;
        for (const t of index.transformersByFeeder.get(feeder.id) ?? []) {
          const facility = index.facilitiesByTransformer.get(t.id)?.[0];
          nodes.push(
            node(t.id, facility ? `${facility.name} · ${t.name}` : `${t.name} (${t.lvFeederName})`, 'TRANSFORMER', '10/0.4kV', region.name, feeder.id)
          );
          link(previous, t.id, 'OVERHEAD_10KV');
          previous = t.id;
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
