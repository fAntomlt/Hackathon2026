// Replays the storm day with automatic dispatch, prints the situation every hour and checks the
// storm scale and dispatch rules. Usage: bun run check:dispatch
import { buildDataset } from './excel-dataset.mjs';
import { Dataset, buildDatasetIndex, detectDayIncidents, incidentsAtCursor, parseLocal } from '../src/engine/datasetEngine';
import { STORM_COUNTIES, countyOf, syntheticCrews, withSyntheticComplaints, withSyntheticCriticalFacilities, withSyntheticNetwork, withSyntheticStorm } from '../src/engine/syntheticData';
import { applyClosure, isIncidentClosed } from '../src/engine/faultClosure';
import { DEFAULT_PRIORITY_MODEL, prioritizeIncidents } from '../src/engine/priorityModel';
import { Assignment, applyDispatch, simulateDispatch, taskFromIncident } from '../src/engine/dispatchSimulation';
import { INITIAL_CREWS } from '../src/data/lithuaniaGridData';

const raw = buildDataset().dataset as unknown as Dataset;
const ds = withSyntheticStorm(withSyntheticCriticalFacilities(withSyntheticNetwork(withSyntheticComplaints(raw))));
const index = buildDatasetIndex(ds);
const crews = [...INITIAL_CREWS, ...syntheticCrews(raw)];
console.log('crews', crews.length);
const day = detectDayIncidents(index, [...index.days].sort((a, b) => b.outageSignals - a.outageSignals)[0]);
const startMs = day.day.startMs;
const customerReference = Math.max(...[...index.feeders.keys(), ...index.substations.keys()].map(id => index.meterCount.get(id) ?? 0));
let committed: Assignment[] = [];
let peakPoints = 0;
let peakCustomers = 0;
let busyAtPeak = 0;
let peakAt = 0;
let lastPoints = 0;
let lastAt = 0;
let p1WaitingLong = 0;
const p1Since = new Map<string, number>();
const callSigns = new Map(crews.map(c => [c.id, c.callSign]));
for (let cursor = startMs + 4 * 3600_000; cursor < startMs + 24 * 3600_000; cursor += 15 * 60_000) {
  const t0 = performance.now();
  const rawInc = incidentsAtCursor(index, day, cursor);
  const pre = rawInc.map(i => applyClosure(i, {}));
  const activeByRegion = new Map<string, number>();
  pre.filter(i => !isIncidentClosed(i)).forEach(i => activeByRegion.set(i.region, (activeByRegion.get(i.region) ?? 0) + 1));
  const scored = prioritizeIncidents(pre, { crews, positions: index.positions, activeByRegion, customerReference }, DEFAULT_PRIORITY_MODEL);
  const t1 = performance.now();
  const known = new Set(committed.map(a => a.taskId));
  const tasks = scored
    .filter(i => (!isIncidentClosed(i) || known.has(i.id)) && index.positions.has(i.assetId))
    .map(i => taskFromIncident(i, index.positions.get(i.assetId)!, parseLocal(i.firstDetectedTime.replace(' ', 'T') + ':00')));
  const sim = simulateDispatch({ tasks, crews, committed, overrides: {}, startMs, untilMs: cursor, horizonMs: 12 * 3600_000, futurePerCrew: 3 });
  committed = sim.filter(a => a.decidedAt <= cursor);
  const t2 = performance.now();
  const applied = applyDispatch(rawInc, sim, callSigns, cursor);
  const final = applied.incidents.map(i => applyClosure(i, applied.reports));
  const t3 = performance.now();
  const open = final.filter(i => !isIncidentClosed(i));
  const prio = new Map(scored.map(i => [i.id, i.priority!.priorityClass]));
  const openPts = open.reduce((s, i) => s + (i.faultPoints ?? []).filter(p => p.state !== 'CLOSED').length, 0);
  const noPower = open.filter(i => !i.restoredAt).reduce((s, i) => s + i.affectedCustomers, 0);
  const busy = new Set(sim.filter(a => a.decidedAt <= cursor && a.finishMs > cursor).map(a => a.crewId)).size;
  const cls = (c: string) => open.filter(i => prio.get(i.id) === c).length;
  const unassignedP1 = open.filter(i => prio.get(i.id) === 'P1' && !sim.some(a => a.taskId === i.id && a.decidedAt <= cursor)).length;
  if (openPts > peakPoints) {
    busyAtPeak = busy;
    peakAt = cursor;
  }
  lastPoints = openPts;
  lastAt = cursor;
  peakPoints = Math.max(peakPoints, openPts);
  peakCustomers = Math.max(peakCustomers, noPower);
  // A P1 (since it became P1) without a crew on the way for over 3 hours (the soonest crew may be busy that long)
  for (const i of open) {
    if (prio.get(i.id) !== 'P1' || sim.some(a => a.taskId === i.id && a.decidedAt <= cursor)) {
      p1Since.delete(i.id);
      continue;
    }
    const since = p1Since.get(i.id) ?? cursor;
    p1Since.set(i.id, since);
    if (cursor - since > 3 * 3600_000) p1WaitingLong++;
  }
  if (new Date(cursor).getMinutes() === 0)
    console.log(
      new Date(cursor).toTimeString().slice(0, 5),
      `open ${open.length} pts ${openPts} noPower ${noPower} P1 ${cls('P1')} (neprisk. ${unassignedP1}) P2 ${cls('P2')} P3 ${cls('P3')} P4 ${cls('P4')} busy ${busy}/${crews.length} closed ${final.length - open.length}`,
      `| ms inc+prio ${Math.round(t1 - t0)} sim ${Math.round(t2 - t1)} apply ${Math.round(t3 - t2)}`
    );
}

let failures = 0;
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}`);
  if (!ok) failures++;
};
check(`peak open fault points ~30k (${peakPoints})`, peakPoints >= 25000 && peakPoints <= 35000);
check(`peak customers without power up to 500k (${peakCustomers})`, peakCustomers > 350000 && peakCustomers <= 500000);
const outside = [...new Set(day.detected.map(d => index.regions.get(index.substations.get(index.feeders.get(index.transformers.get(d.assetId)?.feederId ?? d.assetId)?.substationId ?? d.assetId)?.regionId ?? '')?.name ?? '').filter(n => !STORM_COUNTIES.includes(countyOf(n) ?? '')))];
check(`storm only in ${STORM_COUNTIES.join(', ')} counties (outside: ${outside.join(', ') || 'none'})`, outside.length === 0);
// Points cleared per day after the peak (new damage has stopped by then) → days to clear the storm
const perDay = ((peakPoints - lastPoints) / Math.max(1, lastAt - peakAt)) * 24 * 3600_000;
const days = peakPoints / Math.max(1, perDay);
check(`clearing the storm takes about a week (${Math.round(perDay)} points/day → ~${days.toFixed(1)} days)`, days >= 5 && days <= 9);
check(`~150 crews (${crews.length})`, crews.length >= 140 && crews.length <= 170);
check(`all crews busy at the peak (${busyAtPeak})`, busyAtPeak === crews.length);
check(`no P1 waits over 3 hours for a crew (${p1WaitingLong})`, p1WaitingLong === 0);
if (failures) process.exit(1);
