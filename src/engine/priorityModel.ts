import { Crew, Incident } from '../types/grid';
import { calculateCriticalFacilityImpact } from './priorityEngine';

/**
 * Storm AI Commander priority model (Storm_AI_Commander_prioritetu_modelis.xlsx):
 * seven criteria scored 0–100, a weighted sum gives the priority score, the score maps to
 * P1–P4, and a safety score >= 90 adds an urgent safety escalation regardless of class.
 *
 * The workbook only defines weights and thresholds; per the sheet "Instrukcija" the criterion
 * scores have to be computed separately — scoreCriteria() derives them from the incident data.
 */

export type CriterionKey = 'customers' | 'critical' | 'dependency' | 'duration' | 'safety' | 'crews' | 'weather';
export type PriorityClass = 'P1' | 'P2' | 'P3' | 'P4';

export interface PriorityCriterion {
  key: CriterionKey;
  label: string;
  weight: number; // fraction; weights are normalised to sum to 1
  description: string;
}

export interface PriorityModelConfig {
  source: string;
  criteria: PriorityCriterion[];
  thresholds: { P1: number; P2: number; P3: number };
  safetyEscalationAt: number;
}

export interface CriterionScore {
  key: CriterionKey;
  label: string;
  weight: number;
  value: number; // 0–100
  contribution: number; // weight × value
  reason: string;
}

export interface PriorityAssessment {
  score: number;
  priorityClass: PriorityClass;
  safetyEscalation: boolean;
  action: string;
  criteria: CriterionScore[];
}

// Same values as the workbook, used when the file is not available
export const DEFAULT_PRIORITY_MODEL: PriorityModelConfig = {
  source: 'numatytasis (Storm_AI_Commander_prioritetu_modelis.xlsx reikšmės)',
  criteria: [
    { key: 'customers', label: 'Klientų / verslo poveikis', weight: 0.25, description: '0–100: klientų skaičius, suvartojama galia, verslo poveikis' },
    { key: 'critical', label: 'Kritinė infrastruktūra', weight: 0.2, description: '0–100: ligoninės, vandentiekis, ryšiai ir kt.' },
    { key: 'dependency', label: 'Tinklo priklausomybės efektas', weight: 0.2, description: '0–100: kiek klientų atsistatytų pašalinus vieną gedimą' },
    { key: 'duration', label: 'Atjungimo trukmė', weight: 0.1, description: '0–100: kuo ilgiau, tuo aukščiau' },
    { key: 'safety', label: 'Įvykio rimtumas ir sauga', weight: 0.1, description: '0–100: pavojus žmonėms, įrangai ir aplinkai' },
    { key: 'crews', label: 'Brigadų prieinamumas', weight: 0.1, description: '0–100: aukščiau, kai yra tinkama brigada ir greitas reagavimas' },
    { key: 'weather', label: 'Orų rizika', weight: 0.05, description: '0–100: prognozuojamas blogėjimas / papildomų gedimų tikimybė' },
  ],
  thresholds: { P1: 80, P2: 60, P3: 40 },
  safetyEscalationAt: 90,
};

export const PRIORITY_CLASS_LABEL: Record<PriorityClass, string> = {
  P1: 'Nedelsiant',
  P2: 'Aukštas',
  P3: 'Planinis skubus',
  P4: 'Po stabilizavimo',
};

// ---------- Model formulas (columns N–Q of "Gedimu_prioritetai") ----------

export function classForScore(score: number, model: PriorityModelConfig): PriorityClass {
  if (score >= model.thresholds.P1) return 'P1';
  if (score >= model.thresholds.P2) return 'P2';
  if (score >= model.thresholds.P3) return 'P3';
  return 'P4';
}

export function actionFor(priorityClass: PriorityClass, safetyEscalation: boolean): string {
  if (safetyEscalation) return 'Nedelsiant perduoti saugos dispečeriui';
  if (priorityClass === 'P1') return 'Nedelsiant skirti brigadą';
  if (priorityClass === 'P2') return 'Skirti artimiausią tinkamą brigadą';
  if (priorityClass === 'P3') return 'Planuoti skubų šalinimą';
  return 'Vykdyti po stabilizavimo';
}

/** Weighted score from criterion values (0–100), exactly as the workbook computes it. */
export function assess(
  values: Record<CriterionKey, { value: number; reason: string }>,
  model: PriorityModelConfig
): PriorityAssessment {
  const totalWeight = model.criteria.reduce((s, c) => s + c.weight, 0) || 1;
  const criteria = model.criteria.map(c => {
    const weight = c.weight / totalWeight;
    const value = Math.max(0, Math.min(100, values[c.key].value));
    return { key: c.key, label: c.label, weight, value, contribution: weight * value, reason: values[c.key].reason };
  });
  const score = Math.round(criteria.reduce((s, c) => s + c.contribution, 0) * 10) / 10;
  const priorityClass = classForScore(score, model);
  const safetyEscalation = values.safety.value >= model.safetyEscalationAt;
  return { score, priorityClass, safetyEscalation, action: actionFor(priorityClass, safetyEscalation), criteria };
}

// ---------- Criterion scores derived from incident data ----------

export interface PriorityContext {
  crews: Crew[];
  // Asset positions (map nodes) for crew travel distance
  positions: Map<string, { lat: number; lng: number }>;
  // Active incidents per region, a proxy for storm intensity (the data has no weather feed)
  activeByRegion: Map<string, number>;
  // Customers at which the customer criterion reaches 100 (log scale): the largest feeder or
  // 10 kV substation of the network, so the scale fits both the demo grid and the Excel data
  customerReference: number;
}
/** Outage length at which the duration criterion reaches 100. */
const DURATION_REFERENCE_MIN = 360;
const CREW_SPEED_KMH = 50;
const HAZARD_RE = /nutrūk|nutrauk|nukrit|pavoj|virtim|kibirkš|gaisr/i;
const EQUIPMENT_RE = /dingo viena fazė|įtampos svyravim|mirksi/i;

const round = (n: number) => Math.round(n);

function customerScore(customers: number, reference: number): number {
  return Math.min(100, (100 * Math.log10(1 + Math.max(0, customers))) / Math.log10(1 + Math.max(2, reference)));
}

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export function scoreCriteria(incident: Incident, ctx: PriorityContext): Record<CriterionKey, { value: number; reason: string }> {
  // 1. Customers / business: log-scaled customers; three-phase meters count as business load
  const cust = customerScore(incident.affectedCustomers, ctx.customerReference);
  const business = incident.threePhaseShare;
  const customers =
    business === undefined
      ? { value: round(cust), reason: `${incident.affectedCustomers} vartotojų` }
      : {
          value: round(0.8 * cust + 0.2 * business * 100),
          reason: `${incident.affectedCustomers} vartotojų, ${Math.round(business * 100)} % trifazių (verslo)`,
        };

  // 2. Critical infrastructure
  const critical = {
    value: round(calculateCriticalFacilityImpact(incident.criticalFacilities) * 100),
    reason: incident.criticalFacilities.length
      ? incident.criticalFacilities.map(f => f.name).join(', ')
      : 'kritinių objektų nėra',
  };

  // 3. Network dependency: how much of the network one repair brings back
  const level =
    incident.voltageLevel.includes('110')
      ? 100
      : incident.assetType === 'SUBSTATION'
      ? 85
      : incident.assetType === 'FEEDER'
      ? 70
      : incident.assetType === 'TRANSFORMER'
      ? 35
      : 15;
  const levelName =
    incident.assetType === 'SUBSTATION' ? 'pastotė' : incident.assetType === 'FEEDER' ? '10 kV linija' : incident.assetType === 'TRANSFORMER' ? 'transformatorius' : 'objektas';
  const dependency = { value: round(0.6 * level + 0.4 * cust), reason: `${levelName}: vienas remontas atstato ${incident.affectedCustomers} vart.` };

  // 4. Outage duration
  const duration = {
    value: round((100 * incident.durationMinutes) / DURATION_REFERENCE_MIN),
    reason: `${incident.durationMinutes} min.`,
  };

  // 5. Severity / safety: hazards from complaint topics or the incident description
  const complaintTopics = (incident.customerComplaints ?? []).map(c => c.subTopic).join(' ');
  const text = `${incident.title} ${incident.recommendedAction} ${complaintTopics}`;
  const safety = HAZARD_RE.test(text)
    ? { value: 95, reason: 'pavojus žmonėms (nutrūkęs laidas / pavojinga situacija)' }
    : EQUIPMENT_RE.test(complaintTopics)
    ? { value: 55, reason: 'įrangos pažeidimo rizika (fazės / įtampos sutrikimai)' }
    : {
        value: incident.assetType === 'SUBSTATION' ? 50 : incident.assetType === 'FEEDER' ? 40 : 25,
        reason: 'pavojaus požymių nėra',
      };

  // 6. Crew availability: nearest available crew's travel time
  let crews: { value: number; reason: string };
  const assigned = ctx.crews.find(c => c.assignedIncidentId === incident.id || c.id === incident.assignedCrewId);
  const pos = ctx.positions.get(incident.assetId);
  const available = ctx.crews.filter(c => c.status === 'AVAILABLE');
  if (assigned) {
    crews = { value: 100, reason: `priskirta ${assigned.callSign}` };
  } else if (!available.length) {
    crews = { value: 10, reason: 'laisvų brigadų nėra' };
  } else if (!pos) {
    const best = Math.min(...available.map(c => c.estimatedTravelTimeMinutes));
    crews = { value: round(100 - best * 1.2), reason: `artimiausia ~${best} min.` };
  } else {
    const nearest = available
      .map(c => ({ crew: c, km: haversineKm(pos, c) }))
      .sort((a, b) => a.km - b.km)[0];
    const minutes = Math.round((nearest.km / CREW_SPEED_KMH) * 60 + 5);
    crews = { value: round(Math.max(10, 100 - minutes * 1.2)), reason: `${nearest.crew.callSign} ~${minutes} min. (${Math.round(nearest.km)} km)` };
  }

  // 7. Weather risk: storm intensity proxied by simultaneous active incidents in the region
  const inRegion = ctx.activeByRegion.get(incident.region) ?? 1;
  const weather = {
    value: round(Math.min(100, 15 + 12 * (inRegion - 1))),
    reason: `${inRegion} aktyvūs gedimai regione`,
  };

  return { customers, critical, dependency, duration, safety, crews, weather };
}

/** Scores every incident and sorts by priority score (highest first), assigning ranks. */
export function prioritizeIncidents(incidents: Incident[], ctx: PriorityContext, model: PriorityModelConfig): Incident[] {
  return incidents
    .map(inc => {
      const priority = assess(scoreCriteria(inc, ctx), model);
      return { ...inc, priority, priorityScore: priority.score };
    })
    .sort((a, b) => b.priorityScore - a.priorityScore || b.affectedCustomers - a.affectedCustomers)
    .map((inc, i) => ({ ...inc, rank: i + 1 }));
}
