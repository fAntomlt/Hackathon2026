import { Crew, Incident } from '../types/grid';
import { haversineKm } from './priorityModel';

/**
 * Crew routes: one crew sent to several incidents in order. Estimates travel from straight-line
 * distance (× road factor) at an average speed, plus the incident's repair effort, to give each
 * stop's arrival/finish time and when the whole route is done.
 */

const ROAD_FACTOR = 1.3;
const SPEED_KMH = 50;
const MINUTE = 60_000;
/** On-site check of a point whose supply is already back but not yet confirmed. */
const INSPECTION_MINUTES = 20;

export interface RouteStop {
  incidentId: string;
  assetId: string;
  title: string;
  lat: number;
  lng: number;
  travelMinutes: number;
  repairMinutes: number;
  arriveMs: number;
  finishMs: number;
  restored: boolean; // incident closed – nothing to do
  confirmed: boolean; // the crew confirmed the primary point (repair done)
  inspectionOnly: boolean; // supply already back: the crew only checks and confirms on site
}

export interface CrewPlan {
  // Plan made by the automatic dispatch (current job first) rather than a route sent by hand
  auto?: boolean;
  crewId: string;
  callSign: string;
  origin: { lat: number; lng: number };
  stops: RouteStop[];
  startMs: number;
  finishMs: number;
  isDraft: boolean;
}

export interface CrewDistance {
  crew: Crew;
  km: number; // estimated road distance (straight line × road factor)
  travelMinutes: number;
  // Automatic dispatch: when the crew finishes its current job (e.g. "laisva nuo 14:35")
  freeLabel?: string;
}

/**
 * Crews ordered by distance to a point: available crews first (nearest first), then busy ones.
 * The first entry is the recommendation.
 */
export function nearestCrews(pos: { lat: number; lng: number }, crews: Crew[], limit = 3): CrewDistance[] {
  return rankByDistance(pos, crews)
    .sort((a, b) => Number(b.crew.status === 'AVAILABLE') - Number(a.crew.status === 'AVAILABLE') || a.km - b.km)
    .slice(0, limit);
}

function rankByDistance(pos: { lat: number; lng: number }, crews: Crew[]): CrewDistance[] {
  return crews
    .map(crew => {
      const km = haversineKm(crew, pos) * ROAD_FACTOR;
      return { crew, km: Math.round(km * 10) / 10, travelMinutes: Math.round((km / SPEED_KMH) * 60) };
    });
}

/**
 * Automatic dispatch: every crew is busy, so the recommendation is the crew that can be on site
 * first – when it finishes its current job (`freeAt`, at `from`) plus the drive from there.
 */
export function soonestCrews(
  pos: { lat: number; lng: number },
  crews: Crew[],
  freeAt: (crew: Crew) => { at: number; from: { lat: number; lng: number } },
  nowMs: number,
  limit = 3,
  // Drive time (minutes); defaults to normal road conditions
  travel: (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => number = travelMinutes
): CrewDistance[] {
  return rankByDistance(pos, crews)
    .map(c => {
      const free = freeAt(c.crew);
      const arrive = Math.max(free.at, nowMs) + travel(free.from, pos) * MINUTE;
      return { ...c, travelMinutes: travel(c.crew, pos), arrive, freeLabel: free.at > nowMs ? `laisva nuo ${formatClockMs(free.at)}` : 'laisva' };
    })
    .sort((a, b) => a.arrive - b.arrive)
    .slice(0, limit)
    .map(({ arrive: _arrive, ...c }) => c);
}

export function travelMinutes(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  return Math.round(((haversineKm(a, b) * ROAD_FACTOR) / SPEED_KMH) * 60);
}

export function repairMinutes(incident: Incident, crew: Crew): number {
  return Math.round(incident.restorationEffortHours > 0 ? incident.restorationEffortHours * 60 : crew.estimatedRepairDurationMinutes);
}

/** Times for visiting `incidents` in the given order, starting at `startMs` from the crew's position. */
export function planRoute(
  crew: Crew,
  incidents: Incident[],
  positions: Map<string, { lat: number; lng: number }>,
  startMs: number,
  isDraft: boolean
): CrewPlan {
  const origin = { lat: crew.lat, lng: crew.lng };
  let here = origin;
  let t = startMs;
  const stops: RouteStop[] = [];
  for (const inc of incidents) {
    const pos = positions.get(inc.assetId);
    if (!pos) continue;
    const restored = inc.status === 'Restored' || inc.status === 'Closed';
    const confirmed = restored || Boolean(inc.closure?.primaryFieldConfirmed);
    const inspectionOnly = !confirmed && Boolean(inc.closure?.primaryTelemetryRestored);
    const travel = travelMinutes(here, pos);
    // Confirmed stops take no more time; energised-but-unconfirmed ones still need an on-site check
    const repair = confirmed ? 0 : inspectionOnly ? INSPECTION_MINUTES : repairMinutes(inc, crew);
    const arriveMs = t + travel * MINUTE;
    const finishMs = arriveMs + repair * MINUTE;
    stops.push({
      incidentId: inc.id,
      assetId: inc.assetId,
      title: inc.title,
      ...pos,
      travelMinutes: travel,
      repairMinutes: repair,
      arriveMs,
      finishMs,
      restored,
      confirmed,
      inspectionOnly,
    });
    here = pos;
    t = finishMs;
  }
  return { crewId: crew.id, callSign: crew.callSign, origin, stops, startMs, finishMs: t, isDraft };
}

const CLASS_ORDER: Record<string, number> = { P1: 0, P2: 1, P3: 2, P4: 3 };

/** Visit order: by priority class (P1 first), nearest next stop within the same class. */
export function optimizeOrder(
  crew: Crew,
  incidents: Incident[],
  positions: Map<string, { lat: number; lng: number }>
): Incident[] {
  const remaining = incidents.filter(i => positions.has(i.assetId));
  const ordered: Incident[] = [];
  let here = { lat: crew.lat, lng: crew.lng };
  while (remaining.length) {
    const bestClass = Math.min(...remaining.map(i => CLASS_ORDER[i.priority?.priorityClass ?? 'P4']));
    const candidates = remaining.filter(i => CLASS_ORDER[i.priority?.priorityClass ?? 'P4'] === bestClass);
    const next = candidates.sort((a, b) => travelMinutes(here, positions.get(a.assetId)!) - travelMinutes(here, positions.get(b.assetId)!))[0];
    ordered.push(next);
    remaining.splice(remaining.indexOf(next), 1);
    here = positions.get(next.assetId)!;
  }
  return ordered;
}

export function formatDuration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

export function formatClockMs(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
