import { Incident, PriorityWeights, CriticalFacility, Crew } from '../types/grid';

export const DEFAULT_PRIORITY_WEIGHTS: PriorityWeights = {
  customerWeight: 35,
  criticalWeight: 30,
  durationWeight: 15,
  effortWeight: 10,
  confidenceWeight: 10,
};

/**
 * Normalizes a value between 0 and 1 with a defined maximum ceiling
 */
function normalize(val: number, max: number): number {
  if (max <= 0) return 0;
  return Math.min(1.0, Math.max(0, val / max));
}

/**
 * Evaluates the cumulative criticality score for impacted facilities
 * Level 1 (Hospital, Water Treatment, Fire) = 1.0 weight
 * Level 2 (Emergency Dispatch, Booster) = 0.65 weight
 * Level 3 (General public facility) = 0.35 weight
 */
export function calculateCriticalFacilityImpact(facilities: CriticalFacility[]): number {
  if (!facilities || facilities.length === 0) return 0;
  let score = 0;
  for (const f of facilities) {
    if (f.importanceLevel === 1) score += 1.0;
    else if (f.importanceLevel === 2) score += 0.65;
    else score += 0.35;
  }
  // Max scale to 2.5
  return Math.min(1.0, score / 2.0);
}

/**
 * Computes transparent Multi-Criteria Decision Analysis (MCDA) priority score (0 - 100)
 */
export function calculateIncidentPriorityScore(
  incident: Incident,
  weights: PriorityWeights = DEFAULT_PRIORITY_WEIGHTS,
  maxReferenceCustomers: number = 2500,
  maxReferenceDurationMinutes: number = 180,
  maxReferenceEffortHours: number = 4
): {
  totalScore: number;
  components: {
    customerComponent: number;
    criticalComponent: number;
    durationComponent: number;
    effortComponent: number;
    confidenceComponent: number;
  };
} {
  // Normalize each metric into [0, 1]
  const normCustomers = normalize(incident.affectedCustomers, maxReferenceCustomers);
  const normCritical = calculateCriticalFacilityImpact(incident.criticalFacilities);
  const normDuration = normalize(incident.durationMinutes, maxReferenceDurationMinutes);

  // Effort: Lower effort is preferred for rapid early wins, or inverted.
  // Standard operational heuristic: Higher priority for jobs with achievable effort/customer ratio
  const normEffort = 1.0 - normalize(incident.restorationEffortHours, maxReferenceEffortHours) * 0.5;
  const normConfidence = Math.min(1.0, Math.max(0, incident.confidence));

  // Compute weighted sum
  const totalWeight =
    weights.customerWeight +
    weights.criticalWeight +
    weights.durationWeight +
    weights.effortWeight +
    weights.confidenceWeight;

  const wCust = weights.customerWeight / totalWeight;
  const wCrit = weights.criticalWeight / totalWeight;
  const wDur = weights.durationWeight / totalWeight;
  const wEffort = weights.effortWeight / totalWeight;
  const wConf = weights.confidenceWeight / totalWeight;

  const customerComponent = normCustomers * wCust * 100;
  const criticalComponent = normCritical * wCrit * 100;
  const durationComponent = normDuration * wDur * 100;
  const effortComponent = normEffort * wEffort * 100;
  const confidenceComponent = normConfidence * wConf * 100;

  const rawScore =
    customerComponent +
    criticalComponent +
    durationComponent +
    effortComponent +
    confidenceComponent;

  return {
    totalScore: Math.round(rawScore * 10) / 10,
    components: {
      customerComponent: Math.round(customerComponent * 10) / 10,
      criticalComponent: Math.round(criticalComponent * 10) / 10,
      durationComponent: Math.round(durationComponent * 10) / 10,
      effortComponent: Math.round(effortComponent * 10) / 10,
      confidenceComponent: Math.round(confidenceComponent * 10) / 10,
    },
  };
}

/**
 * Re-ranks all incidents based on their computed priority scores
 */
export function rankIncidents(
  incidents: Incident[],
  weights: PriorityWeights = DEFAULT_PRIORITY_WEIGHTS,
  minReferenceCustomers: number = 2000
): Incident[] {
  // Find max customers in dataset for relative scaling
  const maxCust = Math.max(...incidents.map(i => i.affectedCustomers), minReferenceCustomers);

  const scored = incidents.map(inc => {
    const { totalScore } = calculateIncidentPriorityScore(inc, weights, maxCust);
    return {
      ...inc,
      priorityScore: totalScore,
    };
  });

  // Sort descending by priority score
  scored.sort((a, b) => b.priorityScore - a.priorityScore);

  // Assign ranks
  return scored.map((inc, idx) => ({
    ...inc,
    rank: idx + 1,
  }));
}

/**
 * Matches available crews to an incident based on qualifications and travel time
 */
export function recommendBestCrew(
  incident: Incident,
  crews: Crew[]
): { bestCrew: Crew | null; reason: string } {
  const availableCrews = crews.filter(c => c.status === 'AVAILABLE');
  if (availableCrews.length === 0) {
    return { bestCrew: null, reason: 'All field brigades are currently dispatched or en route.' };
  }

  // Determine required skill based on voltage and equipment
  let requiredKeyword = '10kV';
  if (incident.voltageLevel.includes('110kV')) {
    requiredKeyword = '110kV';
  } else if (incident.assetType === 'TRANSFORMER') {
    requiredKeyword = 'Transformer';
  }

  // Score crews: qualified bonus + travel time penalty
  const scoredCrews = availableCrews.map(crew => {
    const hasQualification = crew.qualifications.some(q =>
      q.toLowerCase().includes(requiredKeyword.toLowerCase())
    );
    // Lower travel time = higher score
    const travelScore = Math.max(0, 100 - crew.estimatedTravelTimeMinutes * 1.5);
    const qualificationScore = hasQualification ? 50 : 0;
    const matchScore = travelScore + qualificationScore;

    return { crew, matchScore, hasQualification };
  });

  scoredCrews.sort((a, b) => b.matchScore - a.matchScore);
  const top = scoredCrews[0];

  const reason = top.hasQualification
    ? `Highest qualification match (${requiredKeyword}) with shortest ETA (${top.crew.estimatedTravelTimeMinutes} mins from ${top.crew.currentLocation}).`
    : `Nearest available crew (${top.crew.estimatedTravelTimeMinutes} mins from ${top.crew.currentLocation}), qualified for emergency line inspection.`;

  return { bestCrew: top.crew, reason };
}

/**
 * Generates transparent comparison explaining why #1 is prioritized over #2
 */
export function generateRankComparison(top: Incident, runnerUp: Incident, weights: PriorityWeights): string {
  if (!top || !runnerUp) return '';

  const custDiff = top.affectedCustomers - runnerUp.affectedCustomers;
  const critDiff = top.criticalCustomersCount - runnerUp.criticalCustomersCount;

  let justification = `${top.title} is prioritized over ${runnerUp.title} (Score ${top.priorityScore} vs ${runnerUp.priorityScore}). `;

  if (critDiff > 0) {
    const facilities = top.criticalFacilities.map(f => f.name).join(', ');
    justification += `Key driver: Critical facility exposure (${facilities}) carrying ${weights.criticalWeight}% weighting. `;
  }

  if (custDiff > 0) {
    justification += `Additionally impacts ${custDiff.toLocaleString()} more customers (${weights.customerWeight}% weighting). `;
  } else if (custDiff < 0) {
    justification += `Even though ${runnerUp.title} affects more total customers (${runnerUp.affectedCustomers}), life-safety critical facilities take precedence under emergency dispatch protocols. `;
  }

  return justification;
}
