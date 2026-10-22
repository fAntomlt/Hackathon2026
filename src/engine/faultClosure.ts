import { Incident } from '../types/grid';

/**
 * Fault closure rules.
 *
 * An incident consists of fault points: the PRIMARY point (the substation relay, the feeder's relay /
 * breaker, or the transformer substation the fault is attributed to) and DOWNSTREAM points (lines,
 * transformers, customer points that reported the outage). Each point is validated on its own:
 *
 *  - Repairing the primary point closes only the primary point – downstream points stay open.
 *  - A point closes automatically only with both pieces of evidence: telemetry shows the point is
 *    energised again AND the field (crew report or completed work order) confirms it.
 *  - Telemetry alone, or a field report alone, leaves the point waiting for the missing evidence.
 *  - Points without any telemetry can only be closed by an explicit dispatcher action after a
 *    field confirmation.
 *  - The incident is closed only when every one of its points is closed.
 */

export type FaultPointKind = 'RELAY' | 'SUBSTATION' | 'LINE' | 'TRANSFORMER' | 'CUSTOMER';
export type TelemetryState = 'OUTAGE' | 'RESTORED' | 'NO_DATA';
export type FieldStatus = 'NOT_CHECKED' | 'FIXED' | 'NO_DAMAGE' | 'DAMAGE_FOUND';
export type PointState = 'OPEN' | 'AWAITING_FIELD' | 'AWAITING_TELEMETRY' | 'AWAITING_DISPATCHER' | 'CLOSED';

export interface FaultPoint {
  id: string; // `${incidentId}|${assetId}`
  incidentId: string;
  assetId: string;
  kind: FaultPointKind;
  role: 'PRIMARY' | 'DOWNSTREAM';
  name: string;
  telemetry: TelemetryState;
  telemetryAt?: string; // when the point was seen energised again
  // Field evidence already present in the data (e.g. a completed complaint work order)
  dataField?: { status: FieldStatus; at: string; source: string };
  // Evaluated by applyClosure()
  field?: FieldStatus;
  fieldSource?: string;
  state?: PointState;
  reason?: string;
}

export interface FieldReport {
  status: FieldStatus;
  at: number;
  by: string; // crew call sign or "Dispečeris"
  manualClose?: boolean; // explicit dispatcher closure (only allowed after a field confirmation)
}

export interface ClosureSummary {
  total: number;
  closed: number;
  awaiting: number; // waiting for field / telemetry / dispatcher
  open: number;
  primaryTelemetryRestored: boolean;
  primaryFieldConfirmed: boolean;
}

export const POINT_KIND_LABEL: Record<FaultPointKind, string> = {
  RELAY: 'Relė / jungtuvas',
  SUBSTATION: 'Pastotė',
  LINE: '10 kV linija',
  TRANSFORMER: 'TP',
  CUSTOMER: 'Kliento taškas',
};

export const FIELD_STATUS_LABEL: Record<FieldStatus, string> = {
  NOT_CHECKED: 'Netikrinta',
  FIXED: 'Sutaisyta',
  NO_DAMAGE: 'Pažeidimų nėra',
  DAMAGE_FOUND: 'Rasta pažeidimų',
};

export const POINT_STATE_LABEL: Record<PointState, string> = {
  OPEN: 'Atviras',
  AWAITING_FIELD: 'Laukia brigados patvirtinimo',
  AWAITING_TELEMETRY: 'Laukia telemetrijos',
  AWAITING_DISPATCHER: 'Laukia dispečerio',
  CLOSED: 'Uždarytas',
};

const isFieldOk = (s: FieldStatus) => s === 'FIXED' || s === 'NO_DAMAGE';

/** Applies the closure rules to one point. */
export function evaluatePoint(point: FaultPoint, report?: FieldReport): FaultPoint {
  const field = report?.status ?? point.dataField?.status ?? 'NOT_CHECKED';
  const fieldSource = report ? report.by : point.dataField?.source;
  const evaluated = (state: PointState, reason: string): FaultPoint => ({ ...point, field, fieldSource, state, reason });

  if (report?.manualClose && isFieldOk(field)) return evaluated('CLOSED', `Uždarė dispečeris (${FIELD_STATUS_LABEL[field].toLowerCase()})`);
  if (field === 'DAMAGE_FOUND') return evaluated('OPEN', 'Brigada rado pažeidimų');
  if (point.telemetry === 'RESTORED' && isFieldOk(field)) return evaluated('CLOSED', 'Telemetrija + lauko patvirtinimas');
  if (point.telemetry === 'RESTORED') return evaluated('AWAITING_FIELD', 'Įtampa grįžo, bet brigada dar nepatvirtino');
  if (isFieldOk(field) && point.telemetry === 'OUTAGE') return evaluated('AWAITING_TELEMETRY', 'Sutaisyta, bet skaitikliai dar nerodo įtampos');
  if (isFieldOk(field)) return evaluated('AWAITING_DISPATCHER', 'Telemetrijos nėra – reikia dispečerio patvirtinimo');
  return evaluated('OPEN', point.telemetry === 'NO_DATA' ? 'Telemetrijos nėra, lauke netikrinta' : 'Nėra įtampos');
}

/** Points for incidents that don't come with any (demo scenario): just the primary asset. */
export function ensureFaultPoints(incident: Incident): FaultPoint[] {
  if (incident.faultPoints?.length) return incident.faultPoints;
  const restored = incident.status === 'Restored' || incident.status === 'Closed';
  return [
    {
      id: `${incident.id}|${incident.assetId}`,
      incidentId: incident.id,
      assetId: incident.assetId,
      kind: incident.assetType === 'TRANSFORMER' ? 'TRANSFORMER' : incident.assetType === 'SUBSTATION' ? 'SUBSTATION' : 'RELAY',
      role: 'PRIMARY',
      name: incident.inferredFailureAsset || incident.title,
      telemetry: restored ? 'RESTORED' : 'OUTAGE',
      // The scripted demo only marks an incident restored after its crew finished the repair
      dataField: restored ? { status: 'FIXED', at: '', source: 'Scenarijus: brigada' } : undefined,
    },
  ];
}

/**
 * Evaluates every point of the incident and derives the incident status: closed ('Restored') only
 * when all points are closed; an incident that was marked restored without that is reopened.
 */
export function applyClosure(incident: Incident, reports: Record<string, FieldReport>): Incident {
  const points = ensureFaultPoints(incident).map(p => evaluatePoint(p, reports[p.id]));
  const primary = points.find(p => p.role === 'PRIMARY') ?? points[0];
  const closed = points.filter(p => p.state === 'CLOSED').length;
  const open = points.filter(p => p.state === 'OPEN').length;
  const closure: ClosureSummary = {
    total: points.length,
    closed,
    open,
    awaiting: points.length - closed - open,
    primaryTelemetryRestored: primary?.telemetry === 'RESTORED',
    primaryFieldConfirmed: Boolean(primary && primary.field && isFieldOk(primary.field)),
  };

  const allClosed = points.length > 0 && closed === points.length;
  let status = incident.status;
  if (allClosed) status = 'Restored';
  else if (status === 'Restored' || status === 'Closed') status = 'Repair in progress';

  return {
    ...incident,
    faultPoints: points,
    closure,
    status,
    restorationEta: allClosed ? 'ATSTATYTA' : incident.restorationEta === 'ATSTATYTA' ? 'Laukia patvirtinimo' : incident.restorationEta,
  };
}

export const isIncidentClosed = (i: Incident) => i.status === 'Restored' || i.status === 'Closed';
