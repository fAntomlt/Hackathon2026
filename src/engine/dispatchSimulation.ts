import { Incident } from '../types/grid';
import { FieldReport } from './faultClosure';
import { toLocalIso } from './datasetEngine';
import { haversineKm } from './priorityModel';

/**
 * Automatic dispatch: crews work through the open incidents continuously, P1 first, then P2, P3
 * and P4. Whenever a crew finishes a job it takes the next one:
 *
 *  - the dispatcher's plan for that crew comes first (manual queue, see CrewOverride);
 *  - otherwise strictly by priority class (P1, P2, P3, P4), nearest incident first within the
 *    class. A P1 is left to another crew that can get there clearly sooner (so a far-away crew
 *    doesn't cross the country for it); the crew then takes the next job in the same order.
 *
 * Decisions already made (committed, up to the replay time) never change; the simulation continues
 * from them, and its decisions after the replay time are a projection used for routes and ETAs.
 */

export interface DispatchTask {
  id: string;
  assetId: string;
  title: string;
  lat: number;
  lng: number;
  detectedAt: number;
  classRank: number; // 0 = P1 … 3 = P4
  score: number;
  workMinutes: number; // repair and check of the incident's points
  inspectMinutes: number; // supply already back: on-site check only
  accessMinutes: number; // getting to the site past fallen trees (clearing the road, walking the line)
  telemetryRestoredAt: number | null;
  closed?: boolean; // closed without a crew (e.g. by the dispatcher): never dispatched
}

export interface DispatchCrew {
  id: string;
  callSign: string;
  lat: number;
  lng: number;
}

export interface Assignment {
  crewId: string;
  taskId: string;
  decidedAt: number; // = departure
  arriveMs: number;
  finishMs: number;
  from: { lat: number; lng: number };
  to: { lat: number; lng: number };
  inspectionOnly: boolean;
  manual: boolean; // from the dispatcher's plan
}

/** Dispatcher's plan for a crew from `at` on: jobs to do first, and jobs this crew must not take. */
export interface CrewOverride {
  at: number;
  queue: string[];
  excluded: string[];
}

// Mass storm conditions: roads blocked by fallen trees, so driving is slow and every site takes
// extra time to reach; repairs mean clearing trees off the lines first. Tuned so that a storm of
// ~30,000 fault points takes about a week to clear with ~150 crews.
const ROAD_FACTOR = 1.3;
const SPEED_KMH = 30;
/** Repair work in storm conditions vs. a normal day (tree clearing, damaged poles). */
const STORM_WORK_FACTOR = 2.6;
const MINUTE = 60_000;
/** Another crew arriving this much sooner gets the job instead. */
const HANDOVER_MINUTES = 45;
/** P1 jobs checked for a sooner crew before taking the next job in order. */
const HANDOVER_TRIES = 12;
/** A P1 waiting longer than this is taken by the next free crew, wherever it is. */
const P1_MAX_WAIT_MS = 2 * 60 * MINUTE;
/**
 * Crews work in their own area: a P2–P4 job is taken only within this drive, which grows the longer
 * the job waits (half its waiting time, up to MAX_REACH), so idle areas help overloaded ones.
 */
const BASE_REACH_MIN = 90;
const MAX_REACH_MIN = 360;
/** A crew with nothing in reach checks again after this long. */
const RECHECK_MS = 15 * MINUTE;

/** Drive in storm conditions (minutes), for showing crews' travel times consistently with the dispatch. */
export const stormTravelMinutes = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
  Math.round(((haversineKm(a, b) * ROAD_FACTOR) / SPEED_KMH) * 60);

const travelMs = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
  Math.round(((haversineKm(a, b) * ROAD_FACTOR) / SPEED_KMH) * 60) * MINUTE;

// Cheap squared distance for ranking candidates (equirectangular, Lithuania's latitude)
const LNG_SCALE = Math.cos((55.2 * Math.PI) / 180);
const dist2 = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const dy = a.lat - b.lat;
  const dx = (a.lng - b.lng) * LNG_SCALE;
  return dx * dx + dy * dy;
};
// Approximate drive in minutes from dist2 (111.2 km per degree, road factor, average speed)
const driveMinutes = (d2: number) => Math.sqrt(d2) * 111.2 * ROAD_FACTOR * (60 / SPEED_KMH);

export interface SimulationInput {
  tasks: DispatchTask[];
  crews: DispatchCrew[];
  committed: Assignment[];
  overrides: Record<string, CrewOverride>;
  startMs: number; // crews start at their bases
  untilMs: number; // replay time: decisions up to here are final
  horizonMs: number; // how far to project
  futurePerCrew: number; // projected jobs per crew after untilMs
}

export function simulateDispatch(input: SimulationInput): Assignment[] {
  const { tasks, crews, committed, overrides, startMs, untilMs, horizonMs, futurePerCrew } = input;
  const taskById = new Map(tasks.map(t => [t.id, t]));
  const taken = new Set(committed.map(a => a.taskId));
  const lastByCrew = new Map<string, Assignment>();
  for (const a of committed) {
    const prev = lastByCrew.get(a.crewId);
    if (!prev || a.finishMs > prev.finishMs) lastByCrew.set(a.crewId, a);
  }
  const state = crews.map(c => {
    const last = lastByCrew.get(c.id);
    return {
      crew: c,
      freeAt: last ? Math.max(last.finishMs, startMs) : startMs,
      pos: last ? last.to : { lat: c.lat, lng: c.lng },
      future: 0,
      done: false,
    };
  });
  let open = tasks.filter(t => !taken.has(t.id) && !t.closed);
  const result = [...committed];

  // Jobs reserved by a crew's manual plan (from its `at` on)
  const reservedBy = (taskId: string, t: number): string | undefined => {
    for (const [crewId, o] of Object.entries(overrides)) if (o.at <= t && o.queue.includes(taskId)) return crewId;
    return undefined;
  };

  const assign = (s: (typeof state)[number], task: DispatchTask, t: number, manual: boolean) => {
    const arriveMs = t + travelMs(s.pos, task) + task.accessMinutes * MINUTE;
    const inspectionOnly = task.telemetryRestoredAt !== null && task.telemetryRestoredAt <= arriveMs;
    const finishMs = arriveMs + (inspectionOnly ? task.inspectMinutes : task.workMinutes) * MINUTE;
    result.push({ crewId: s.crew.id, taskId: task.id, decidedAt: t, arriveMs, finishMs, from: s.pos, to: { lat: task.lat, lng: task.lng }, inspectionOnly, manual });
    taken.add(task.id);
    open = open.filter(x => x !== task);
    s.freeAt = finishMs;
    s.pos = { lat: task.lat, lng: task.lng };
    if (t > untilMs) s.future++;
  };

  for (let guard = 0; guard < 200_000; guard++) {
    // Next crew to become free
    let s: (typeof state)[number] | undefined;
    for (const x of state) if (!x.done && (!s || x.freeAt < s.freeAt)) s = x;
    if (!s) break;
    const t = s.freeAt;
    // A crew with a dispatcher's plan is projected through its whole queue
    const limit = Math.max(futurePerCrew, overrides[s.crew.id]?.queue.length ?? 0);
    if (t > untilMs && (s.future >= limit || t > untilMs + horizonMs)) {
      s.done = true;
      continue;
    }

    const o = overrides[s.crew.id];
    const plan = o && o.at <= t ? o : undefined;
    // 1. The dispatcher's queue for this crew
    const queued = plan?.queue.map(id => taskById.get(id)).find(task => task && !taken.has(task.id) && !task.closed && task.detectedAt <= t);
    if (queued) {
      assign(s, queued, t, true);
      continue;
    }

    // 2. Automatic choice
    const pos = s.pos;
    const candidates = open.filter(
      task =>
        task.detectedAt <= t &&
        !plan?.excluded.includes(task.id) &&
        (reservedBy(task.id, t) ?? s!.crew.id) === s!.crew.id &&
        (task.classRank === 0 || driveMinutes(dist2(pos, task)) <= Math.min(MAX_REACH_MIN, BASE_REACH_MIN + (t - task.detectedAt) / MINUTE / 2))
    );
    if (candidates.length === 0) {
      // Nothing in reach: wait for new incidents (or for waiting ones to come within reach)
      const next = Math.min(...open.filter(task => task.detectedAt > t).map(task => task.detectedAt));
      const anyWaiting = open.some(task => task.detectedAt <= t);
      const recheck = Math.min(next, anyWaiting && t < untilMs ? t + RECHECK_MS : Infinity);
      if (Number.isFinite(recheck)) s.freeAt = recheck;
      else s.done = true;
      continue;
    }
    const byClass: DispatchTask[][] = [[], [], [], []];
    for (const task of candidates) byClass[Math.min(3, task.classRank)].push(task);
    const nearest = (list: DispatchTask[]) =>
      list.reduce((a, b) => {
        const da = dist2(pos, a);
        const db = dist2(pos, b);
        return db < da || (db === da && b.score > a.score) ? b : a;
      });
    // A P1 already waiting too long goes to the first crew that is free (longest-waiting first)
    let pick: DispatchTask | undefined = byClass[0]
      .filter(task => t - task.detectedAt > P1_MAX_WAIT_MS)
      .reduce<DispatchTask | undefined>((a, b) => (!a || b.detectedAt < a.detectedAt ? b : a), undefined);
    // Otherwise a P1 goes to whichever crew gets there soonest
    const p1 = byClass[0].map(task => ({ task, d: dist2(pos, task) })).sort((a, b) => a.d - b.d);
    for (const { task } of pick ? [] : p1.slice(0, HANDOVER_TRIES)) {
      const mine = t + travelMs(pos, task);
      let best = Infinity;
      for (const other of state) {
        if (other === s || other.done) continue;
        best = Math.min(best, Math.max(other.freeAt, t) + travelMs(other.pos, task));
      }
      if (mine <= best + HANDOVER_MINUTES * MINUTE) {
        pick = task;
        break;
      }
    }
    // Other classes strictly in order, nearest first
    for (let cls = 1; !pick && cls < 4; cls++) if (byClass[cls].length) pick = nearest(byClass[cls]);
    pick ??= nearest(candidates);
    assign(s, pick, t, false);
  }
  return result;
}

// ---------- Incidents ↔ tasks ----------

const CLASS_RANK: Record<string, number> = { P1: 0, P2: 1, P3: 2, P4: 3 };

/** 30–190 min to reach the site (stable per asset); lines and substations have more to clear. */
function accessMinutes(inc: Incident): number {
  let h = 2166136261;
  for (let i = 0; i < inc.assetId.length; i++) h = Math.imul(h ^ inc.assetId.charCodeAt(i), 16777619);
  const spread = ((h >>> 0) % 1000) / 1000;
  return Math.round(30 + spread * 130 + (inc.assetType === 'TRANSFORMER' ? 0 : 30));
}

/** The job of fixing an incident: repair of its primary point plus a check of each other point. */
export function taskFromIncident(inc: Incident, pos: { lat: number; lng: number }, detectedAt: number, closed = false): DispatchTask {
  const points = inc.faultPoints ?? [];
  const grid = points.filter(p => p.role === 'DOWNSTREAM' && p.kind !== 'CUSTOMER').length;
  const customers = points.filter(p => p.kind === 'CUSTOMER').length;
  const repair = Math.round((inc.restorationEffortHours || 1.5) * 60);
  return {
    id: inc.id,
    assetId: inc.assetId,
    title: inc.title,
    ...pos,
    detectedAt,
    classRank: CLASS_RANK[inc.priority?.priorityClass ?? 'P4'],
    score: inc.priorityScore,
    workMinutes: Math.round(repair * STORM_WORK_FACTOR) + Math.min(240, grid * 15) + Math.min(60, customers * 3),
    // Supply already back: the crew still walks the line and checks every point
    inspectMinutes: 60 + Math.min(180, grid * 8) + Math.min(30, customers),
    accessMinutes: accessMinutes(inc),
    telemetryRestoredAt: inc.restoredAt ? new Date(inc.restoredAt).getTime() : null,
    closed,
  };
}

/**
 * What the crews' work means for the incidents at `cursor`: a finished job brings the supply back
 * (the meters report it, simulated) and the crew reports every point it checked – the primary point
 * repaired, the others checked – so each point closes on its own telemetry + field evidence.
 * Jobs under way set the incident's status and crew.
 */
export function applyDispatch(
  incidents: Incident[],
  assignments: Assignment[],
  callSigns: Map<string, string>,
  cursor: number
): { incidents: Incident[]; reports: Record<string, FieldReport> } {
  const byTask = new Map(assignments.map(a => [a.taskId, a]));
  const reports: Record<string, FieldReport> = {};
  const result = incidents.map(inc => {
    const a = byTask.get(inc.id);
    if (!a || a.decidedAt > cursor) return inc;
    const by = callSigns.get(a.crewId) ?? a.crewId;
    if (a.finishMs > cursor) {
      return {
        ...inc,
        status: a.arriveMs <= cursor ? ('Repair in progress' as const) : ('Assigned to Brigade' as const),
        assignedCrewId: a.crewId,
      };
    }
    const at = toLocalIso(a.finishMs);
    const faultPoints = (inc.faultPoints ?? []).map(p => {
      reports[p.id] = { status: p.role === 'PRIMARY' && !a.inspectionOnly ? 'FIXED' : 'NO_DAMAGE', at: a.finishMs, by };
      return p.telemetry === 'RESTORED' ? p : { ...p, telemetry: 'RESTORED' as const, telemetryAt: at };
    });
    return { ...inc, faultPoints, assignedCrewId: a.crewId, restoredAt: inc.restoredAt ?? at };
  });
  return { incidents: result, reports };
}
