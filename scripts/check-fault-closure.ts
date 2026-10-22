// Checks the fault closure rules (src/engine/faultClosure.ts) on synthetic points and on the real data.
// Usage: bun run check:closure
import { buildDataset } from './excel-dataset.mjs';
import { Dataset, buildDatasetIndex, detectDayIncidents, incidentsAtCursor } from '../src/engine/datasetEngine';
import { FaultPoint, FieldReport, applyClosure, evaluatePoint } from '../src/engine/faultClosure';
import { Incident } from '../src/types/grid';

let failures = 0;
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}`);
  if (!ok) failures++;
};

const pt = (id: string, role: FaultPoint['role'], telemetry: FaultPoint['telemetry'], kind: FaultPoint['kind'] = 'TRANSFORMER'): FaultPoint => ({
  id,
  incidentId: 'INC-1',
  assetId: id,
  kind,
  role,
  name: id,
  telemetry,
});
const report = (status: FieldReport['status'], manualClose = false): FieldReport => ({ status, at: 0, by: 'TEST', manualClose });
const incident = (points: FaultPoint[]): Incident =>
  ({ id: 'INC-1', status: 'Repair in progress', restorationEta: '', faultPoints: points } as unknown as Incident);

// Rule 5: automatic closure only with telemetry + field confirmation
check('telemetry alone does not close a point', evaluatePoint(pt('a', 'PRIMARY', 'RESTORED')).state === 'AWAITING_FIELD');
check('field report alone does not close a point', evaluatePoint(pt('a', 'PRIMARY', 'OUTAGE'), report('FIXED')).state === 'AWAITING_TELEMETRY');
check('telemetry + field closes a point', evaluatePoint(pt('a', 'PRIMARY', 'RESTORED'), report('FIXED')).state === 'CLOSED');
check('no telemetry + field waits for the dispatcher', evaluatePoint(pt('a', 'PRIMARY', 'NO_DATA'), report('FIXED')).state === 'AWAITING_DISPATCHER');
check('manual close needs a field confirmation first', evaluatePoint(pt('a', 'PRIMARY', 'NO_DATA'), report('NOT_CHECKED', true)).state !== 'CLOSED');
check('damage found keeps the point open even with telemetry', evaluatePoint(pt('a', 'PRIMARY', 'RESTORED'), report('DAMAGE_FOUND')).state === 'OPEN');

// Rules 1–3: fixing the relay / substation closes only that point, downstream stays open
const relayIncident = incident([
  pt('relay', 'PRIMARY', 'RESTORED', 'RELAY'),
  pt('line', 'DOWNSTREAM', 'RESTORED', 'LINE'),
  pt('tp', 'DOWNSTREAM', 'OUTAGE'),
  pt('client', 'DOWNSTREAM', 'NO_DATA', 'CUSTOMER'),
]);
const afterRelayFix = applyClosure(relayIncident, { relay: report('FIXED') });
const state = (inc: Incident, id: string) => inc.faultPoints!.find(p => p.id === id)!.state;
check('relay repair closes the relay point', state(afterRelayFix, 'relay') === 'CLOSED');
check('relay repair leaves the energised line awaiting field check', state(afterRelayFix, 'line') === 'AWAITING_FIELD');
check('relay repair leaves the TP open', state(afterRelayFix, 'tp') === 'OPEN');
check('relay repair leaves the customer point open', state(afterRelayFix, 'client') === 'OPEN');
check('incident stays open after the relay repair', afterRelayFix.status !== 'Restored');

// Rule 4: each point validated individually; incident closes only when all are
const allConfirmed = applyClosure(relayIncident, {
  relay: report('FIXED'),
  line: report('NO_DAMAGE'),
  tp: report('FIXED'),
  client: report('NO_DAMAGE', true),
});
check('TP fixed but still without telemetry is not closed', state(allConfirmed, 'tp') === 'AWAITING_TELEMETRY');
check('incident not closed while one point lacks evidence', allConfirmed.status !== 'Restored');
const tpEnergised = { ...relayIncident, faultPoints: relayIncident.faultPoints!.map(p => (p.id === 'tp' ? { ...p, telemetry: 'RESTORED' as const } : p)) };
const closedAll = applyClosure(tpEnergised, { relay: report('FIXED'), line: report('NO_DAMAGE'), tp: report('FIXED'), client: report('NO_DAMAGE', true) });
check('incident closes when every point is closed', closedAll.status === 'Restored');

// Real data: meter telemetry never closes an incident on its own
const { dataset } = buildDataset();
const index = buildDatasetIndex(dataset as unknown as Dataset);
const storm = index.days.find(d => d.date === '2026-08-24')!;
const endOfDay = incidentsAtCursor(index, detectDayIncidents(index, storm), storm.startMs + 86_399_000).map(i => applyClosure(i, {}));
const energised = endOfDay.filter(i => i.closure?.primaryTelemetryRestored);
check(`2026-08-24: ${endOfDay.length} incidents, ${energised.length} energised again, none closed without field reports`, endOfDay.every(i => i.status !== 'Restored'));
const sub = endOfDay.find(i => i.assetType === 'SUBSTATION')!;
const kinds = sub.faultPoints!.reduce<Record<string, number>>((m, p) => ((m[p.kind] = (m[p.kind] ?? 0) + 1), m), {});
check(`substation incident has its own points (${JSON.stringify(kinds)})`, kinds.RELAY === 1 && (kinds.LINE ?? 0) > 0 && (kinds.TRANSFORMER ?? 0) > 0);
const subPrimary = sub.faultPoints!.find(p => p.role === 'PRIMARY')!;
const subAfterRelay = applyClosure(sub, { [subPrimary.id]: report('FIXED') });
check(
  `substation relay repair closes ${subAfterRelay.closure!.closed} of ${subAfterRelay.closure!.total} points`,
  subAfterRelay.closure!.closed <= 1 && subAfterRelay.status !== 'Restored'
);

console.log(failures ? `${failures} check(s) failed` : 'All closure rules hold');
if (failures) process.exit(1);
