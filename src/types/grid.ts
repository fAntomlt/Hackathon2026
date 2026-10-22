export type AssetType =
  | 'SUBSTATION'
  | 'FEEDER'
  | 'TRANSFORMER'
  | 'SMART_METER'
  | 'CRITICAL_FACILITY';

export type AssetState =
  | 'HEALTHY'
  | 'CONFIRMED_OUTAGE'
  | 'PROBABLE_OUTAGE'
  | 'RESTORED'
  | 'AWAITING_CONFIRMATION' // energised again, fault points not all confirmed yet
  | 'UNKNOWN';

export type TelemetryEventType =
  | 'POWER_DOWN'
  | 'POWER_UP'
  | 'VOLTAGE_NORMAL'
  | 'VOLTAGE_MISSING'
  | 'VOLTAGE_LOW'
  | 'COMMUNICATION_LOST'
  | 'COMMUNICATION_RESTORED';

export interface TelemetrySignal {
  id: string;
  meterId: string;
  timestamp: string; // ISO string
  relativeSeconds: number; // For simulation timing
  eventType: TelemetryEventType;
  voltageV: number;
  currentA?: number;
  frequencyHz?: number;
  rssi?: number; // signal strength dBm
  rawPayload?: string;
  isConfirmedOutage?: boolean;
}

export interface CriticalFacility {
  id: string;
  name: string;
  type: 'HOSPITAL' | 'WATER_SUPPLY' | 'FIRE_RESCUE' | 'ELDERLY_CARE' | 'DIALYSIS' | 'EMERGENCY_DISPATCH';
  importanceLevel: 1 | 2 | 3; // 1 = highest life safety
  backupGeneratorHours?: number;
  consumerCategory?: 'I KATEGORIJA' | 'II KATEGORIJA' | 'III KATEGORIJA';
  currentPowerSource?: 'DIESEL_GENERATOR' | 'UPS' | 'DE_ENERGIZED' | 'GRID';
  address?: string;
}

export interface GridNode {
  id: string;
  name: string;
  type: AssetType;
  voltageLevel: string; // e.g. "110kV/10kV", "10kV", "0.4kV", "230V"
  lat: number;
  lng: number;
  region: string; // 110 kV supply area, e.g. 'Jonava'
  parentId?: string; // Topological parent (Substation -> Feeder -> Transformer -> Meter)
  downstreamCustomerCount: number;
  criticalFacility?: CriticalFacility;
  status: AssetState;
  confidence: number; // 0 to 1
  lastTelemetry?: TelemetrySignal;
  inferredFailureAsset?: string;
  recommendedAction?: string;
  meterCount?: number;
}

export interface TopologyLink {
  id: string;
  sourceId: string;
  targetId: string;
  lineType: 'OVERHEAD_110KV' | 'OVERHEAD_10KV' | 'UNDERGROUND_10KV' | 'LOW_VOLTAGE_04KV';
  lengthKm: number;
  status: AssetState;
  capacityKva?: number;
}

export type IncidentStatus =
  | 'Detected'
  | 'Investigating'
  | 'Inspection dispatched'
  | 'Act submitted'
  | 'Crew assigned'
  | 'Assigned to Brigade'
  | 'Assigned to Contractor'
  | 'Repair in progress'
  | 'Restored'
  | 'Closed';

export interface AffectedFacilityDetail {
  name: string;
  type: string;
  category: 'I KATEGORIJA (Gyvybiškai svarbi)' | 'II KATEGORIJA' | 'III KATEGORIJA';
  status: string;
  backupTimeLeft?: string;
}

export interface InspectionAct {
  id: string;
  incidentId: string;
  actNumber: string;
  submittedAt: string;
  inspectedByBrigade: string;
  inspectorName: string;
  siteCondition: string;
  damagedEquipment: string[];
  hazardLevel: 'EXTREME' | 'HIGH' | 'MODERATE';
  safetyMeasuresRequired: string[];
  requiredHeavyMachinery: string[];
  estimatedRepairHours: number;
  recommendedAssignee: 'CONTRACTOR' | 'INTERNAL_BRIGADE';
  recommendationReason: string;
  notes?: string;
}

export interface Contractor {
  id: string;
  name: string;
  specialization: string;
  status: 'AVAILABLE' | 'ON_JOB' | 'OFF_HOURS';
  availableTeamsCount: number;
  slaResponseMinutes: number;
  heavyEquipment: string[];
  contactPerson: string;
  phone: string;
  activeContract: string;
}

export interface Incident {
  id: string;
  title: string;
  location: string;
  region: string; // 110 kV supply area, e.g. 'Jonava'
  assetId: string;
  assetType: AssetType;
  voltageLevel: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  status: IncidentStatus;
  affectedCustomers: number;
  criticalCustomersCount: number;
  criticalFacilities: CriticalFacility[];
  affectedFacilitiesDetail?: AffectedFacilityDetail[];
  firstDetectedTime: string;
  durationMinutes: number;
  confidence: number; // 0.0 - 1.0
  priorityScore: number; // 0 - 100
  rank: number;
  inspectingCrewId?: string;
  inspectionAct?: InspectionAct;
  assignedCrewId?: string;
  assignedContractorId?: string;
  assignedContractorName?: string;
  restorationEta: string;
  targetRestorationTime?: string;
  inferredFailureAsset: string;
  recommendedAction: string;
  supportingSignalsCount: number;
  telemetryEvidence: string;
  explanation?: string;
  restorationEffortHours: number;
  consumerCategory?: 'I KATEGORIJA' | 'II KATEGORIJA' | 'III KATEGORIJA';
  // Priority model result (src/engine/priorityModel.ts)
  priority?: import('../engine/priorityModel').PriorityAssessment;
  // Fault points and their closure state (src/engine/faultClosure.ts)
  faultPoints?: import('../engine/faultClosure').FaultPoint[];
  closure?: import('../engine/faultClosure').ClosureSummary;
  // Excel data mode only
  threePhaseShare?: number; // share of three-phase (business) meters under the asset
  detectionSource?: 'TELEMETRY' | 'COMPLAINTS';
  restoredAt?: string;
  customerComplaints?: CustomerComplaint[];
}

// Customer outage complaint (klientų kreipinys) from the Excel dataset.
export interface CustomerComplaint {
  id: string;
  requestId: string;
  registeredAt: string; // local ISO "YYYY-MM-DDTHH:MM:SS"
  respondedAt: string | null;
  completedAt: string | null;
  meterId: string;
  transformerId: string | null;
  source: string;
  status: string;
  topic: string;
  subTopic: string;
  department: string;
  address: string;
}

export interface Crew {
  id: string;
  name: string;
  callSign: string;
  leader: string;
  membersCount: number;
  // Every crew is two drivers (both drive and work on site)
  members: { name: string; role: string }[];
  currentLocation: string;
  lat: number;
  lng: number;
  status: 'AVAILABLE' | 'EN_ROUTE' | 'ON_SITE' | 'OFF_DUTY';
  vehicle: string;
  qualifications: string[]; // e.g. ["10kV darbas ant įtampos", "Aukštalipiai"]
  equipment: string[]; // e.g. ["18m hidraulinis keltuvas", "100kVA generatorius"]
  certifications: string[]; // e.g. ["VK pažymėjimas iki 10kV", "AK aukštalipys"]
  assignedIncidentId?: string;
  estimatedTravelTimeMinutes: number;
  estimatedRepairDurationMinutes: number;
  contactFreq: string;
  phone: string;
}

export interface PriorityWeights {
  customerWeight: number; // Default 35
  criticalWeight: number; // Default 30
  durationWeight: number; // Default 15
  effortWeight: number; // Default 10
  confidenceWeight: number; // Default 10
}

export interface OperationalKPIs {
  activeOutages: number;
  customersWithoutPower: number;
  criticalFacilitiesAffected: number;
  estimatedCustomersRestored: number;
  availableCrews: number;
  totalCrews: number;
  averageRestorationTimeHours: number;
  aiRecommendationsPending: number;
  systemReliabilitySaidi: number; // SAIDI minutes
}

export type SimulationStage = 1 | 2 | 3 | 4 | 5 | 6;

export interface SimulationStageInfo {
  stage: SimulationStage;
  title: string;
  subtitle: string;
  description: string;
  keyEvents: string[];
}
