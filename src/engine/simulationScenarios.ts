import {
  GridNode,
  TopologyLink,
  TelemetrySignal,
  Incident,
  Crew,
  SimulationStage,
  SimulationStageInfo,
} from '../types/grid';
import {
  INITIAL_GRID_NODES,
  INITIAL_TOPOLOGY_LINKS,
  INITIAL_CREWS,
  INITIAL_CRITICAL_FACILITIES,
} from '../data/lithuaniaGridData';
import { rankIncidents } from './priorityEngine';

export const SIMULATION_STAGE_INFOS: Record<SimulationStage, SimulationStageInfo> = {
  1: {
    stage: 1,
    title: 'Stage 1 — Normal Operations',
    subtitle: 'Nominal 110kV/10kV Grid State',
    description: 'All distribution assets operating within nominal voltage (230V ±2%) and frequency (50.00 Hz) limits. No active alerts across Lithuania.',
    keyEvents: [
      'SCADA Telemetry nominal across all 4 regional substations',
      'All 5 emergency repair brigades stationed at local depots',
      'Weather alert: Amber Storm Warning issued for Aukštaitija region',
    ],
  },
  2: {
    stage: 2,
    title: 'Stage 2 — Storm Front Impact',
    subtitle: 'Wind Gusts 32 m/s & Inbound Telemetry Storm',
    description: 'Severe gale force winds sweep through Jonava and Molėtai forest corridors. Telemetry storm begins with burst POWER_DOWN and VOLTAGE_MISSING signals.',
    keyEvents: [
      '22:04:12 - First POWER_DOWN signal from Smart Meter SM-JON-4401 (Jonava Hospital)',
      '22:04:19 - 14 simultaneous meter power loss telegrams received under Jonava Feeder F-12',
      '22:04:45 - Molėtai Water Station smart meter reports zero voltage (0V L1-N)',
      'SCADA annunciator triggers audible feeder fault alarm',
    ],
  },
  3: {
    stage: 3,
    title: 'Stage 3 — AI Outage Reconstruction',
    subtitle: 'Lowest Common Ancestor Inference Active',
    description: 'The deterministic reconstruction engine groups telemetry by sliding time windows and correlates signals with radial topology trees.',
    keyEvents: [
      'Inferred upstream failure on Feeder F-12 (Jonava) with 96% algorithmic confidence',
      'Identified secondary upstream failure on Feeder F-03 (Molėtai) with 92% confidence',
      'Isolated branch trip on Feeder F-07 (Švenčionėliai) with 88% confidence',
      'Uncertainty check: Filtered out 4 false-alarm loss-of-comm telegrams',
    ],
  },
  4: {
    stage: 4,
    title: 'Stage 4 — AI Restoration Prioritization',
    subtitle: 'Multi-Criteria Decision Analysis (MCDA)',
    description: 'AI Restoration Advisor evaluates customer impact (35%), critical infrastructure (30%), duration (15%), effort (10%), and confidence (10%).',
    keyEvents: [
      'Rank #1: Jonava Feeder F-12 (Priority Score 94.2) - Impacts Jonava District Hospital',
      'Rank #2: Molėtai Feeder F-03 (Priority Score 81.8) - Impacts Municipal Water Facility',
      'Rank #3: Rimkai Feeder F-02 (Priority Score 72.4) - Impacts Water Booster Pump',
      'Rank #4: Švenčionėliai Feeder F-07 (Priority Score 68.6) - Impacts Medical Post',
    ],
  },
  5: {
    stage: 5,
    title: 'Stage 5 — Dispatcher Field Crew Deployment',
    subtitle: 'Targeted Crew Dispatch to High-Priority Feeders',
    description: 'Dispatcher accepts AI Advisor recommendation: Dispatches Brigade Alpha to Jonava F-12 and Brigade Bravo to Molėtai F-03.',
    keyEvents: [
      'Brigade Alpha (Live-Line Specialist) en route to Jonava F-12 (ETA 14 mins)',
      'Brigade Bravo dispatched to Molėtai F-03 fallen tree span KM-3.8',
      'Hospital diesel generator runtime monitored (4.5 hrs remaining)',
      'Remote sectionalizer opened to isolate faulty line section',
    ],
  },
  6: {
    stage: 6,
    title: 'Stage 6 — Power Restoration & Verification',
    subtitle: 'Live Power-Up Telemetry & Auto-Resolution',
    description: 'Field repairs completed. Breakers reclosed. Smart meters broadcast POWER_UP telegrams. Grid nominal state re-established for 1,840+ customers.',
    keyEvents: [
      '22:48:10 - Brigade Alpha confirms line clear and recloser S-12 energization',
      '22:48:14 - 18 downstream smart meters report POWER_UP with 231.4V steady state',
      'Jonava District Hospital returns to 100% utility grid supply',
      '1,840 customers restored; active outage closed; SAIDI index updated',
    ],
  },
};

/**
 * Generate synthetic telemetry signals for a given stage
 */
export function getTelemetryForStage(stage: SimulationStage): TelemetrySignal[] {
  const baseTimestamp = new Date('2026-10-22T22:00:00Z').getTime();

  if (stage === 1) {
    return [
      {
        id: 'TEL-001',
        meterId: 'SM-JON-4401',
        timestamp: new Date(baseTimestamp).toISOString(),
        relativeSeconds: 0,
        eventType: 'VOLTAGE_NORMAL',
        voltageV: 230.8,
        currentA: 24.2,
        frequencyHz: 50.01,
        rssi: -65,
      },
      {
        id: 'TEL-002',
        meterId: 'SM-MOL-1201',
        timestamp: new Date(baseTimestamp + 5000).toISOString(),
        relativeSeconds: 5,
        eventType: 'VOLTAGE_NORMAL',
        voltageV: 229.4,
        currentA: 18.6,
        frequencyHz: 50.00,
        rssi: -72,
      },
    ];
  }

  if (stage === 2) {
    return [
      {
        id: 'TEL-010',
        meterId: 'SM-JON-4401',
        timestamp: new Date(baseTimestamp + 252000).toISOString(),
        relativeSeconds: 252,
        eventType: 'POWER_DOWN',
        voltageV: 0.0,
        frequencyHz: 0.0,
        rssi: -78,
        rawPayload: 'LAST_GASP:VOLT_DROP_0V',
        isConfirmedOutage: true,
      },
      {
        id: 'TEL-011',
        meterId: 'SM-JON-4402',
        timestamp: new Date(baseTimestamp + 254000).toISOString(),
        relativeSeconds: 254,
        eventType: 'POWER_DOWN',
        voltageV: 0.0,
        frequencyHz: 0.0,
        rssi: -80,
        rawPayload: 'LAST_GASP:VOLT_DROP_0V',
        isConfirmedOutage: true,
      },
      {
        id: 'TEL-012',
        meterId: 'SM-JON-4501',
        timestamp: new Date(baseTimestamp + 258000).toISOString(),
        relativeSeconds: 258,
        eventType: 'VOLTAGE_MISSING',
        voltageV: 4.2,
        frequencyHz: 0.0,
        rssi: -82,
      },
      {
        id: 'TEL-013',
        meterId: 'SM-JON-4502',
        timestamp: new Date(baseTimestamp + 261000).toISOString(),
        relativeSeconds: 261,
        eventType: 'POWER_DOWN',
        voltageV: 0.0,
        rssi: -79,
        isConfirmedOutage: true,
      },
      {
        id: 'TEL-014',
        meterId: 'SM-MOL-1201',
        timestamp: new Date(baseTimestamp + 285000).toISOString(),
        relativeSeconds: 285,
        eventType: 'POWER_DOWN',
        voltageV: 0.0,
        rssi: -84,
        isConfirmedOutage: true,
      },
      {
        id: 'TEL-015',
        meterId: 'SM-MOL-1202',
        timestamp: new Date(baseTimestamp + 290000).toISOString(),
        relativeSeconds: 290,
        eventType: 'VOLTAGE_MISSING',
        voltageV: 2.1,
      },
      {
        id: 'TEL-016',
        meterId: 'SM-SVE-8101',
        timestamp: new Date(baseTimestamp + 310000).toISOString(),
        relativeSeconds: 310,
        eventType: 'POWER_DOWN',
        voltageV: 0.0,
        isConfirmedOutage: true,
      },
      {
        id: 'TEL-017',
        meterId: 'SM-SVE-8102',
        timestamp: new Date(baseTimestamp + 314000).toISOString(),
        relativeSeconds: 314,
        eventType: 'COMMUNICATION_LOST',
        voltageV: 0.0,
        rssi: -115,
      },
      {
        id: 'TEL-018',
        meterId: 'SM-RIM-2201',
        timestamp: new Date(baseTimestamp + 330000).toISOString(),
        relativeSeconds: 330,
        eventType: 'POWER_DOWN',
        voltageV: 0.0,
        isConfirmedOutage: true,
      },
    ];
  }

  if (stage >= 3 && stage <= 5) {
    // Stage 3-5: Accumulated failure signals
    return [
      {
        id: 'TEL-020',
        meterId: 'SM-JON-4401',
        timestamp: new Date(baseTimestamp + 252000).toISOString(),
        relativeSeconds: 252,
        eventType: 'POWER_DOWN',
        voltageV: 0.0,
        isConfirmedOutage: true,
      },
      {
        id: 'TEL-021',
        meterId: 'SM-JON-4402',
        timestamp: new Date(baseTimestamp + 254000).toISOString(),
        relativeSeconds: 254,
        eventType: 'POWER_DOWN',
        voltageV: 0.0,
        isConfirmedOutage: true,
      },
      {
        id: 'TEL-022',
        meterId: 'SM-JON-4501',
        timestamp: new Date(baseTimestamp + 258000).toISOString(),
        relativeSeconds: 258,
        eventType: 'VOLTAGE_MISSING',
        voltageV: 0.0,
      },
      {
        id: 'TEL-023',
        meterId: 'SM-JON-4601',
        timestamp: new Date(baseTimestamp + 265000).toISOString(),
        relativeSeconds: 265,
        eventType: 'POWER_DOWN',
        voltageV: 0.0,
        isConfirmedOutage: true,
      },
      {
        id: 'TEL-024',
        meterId: 'SM-MOL-1201',
        timestamp: new Date(baseTimestamp + 285000).toISOString(),
        relativeSeconds: 285,
        eventType: 'POWER_DOWN',
        voltageV: 0.0,
        isConfirmedOutage: true,
      },
      {
        id: 'TEL-025',
        meterId: 'SM-MOL-1202',
        timestamp: new Date(baseTimestamp + 290000).toISOString(),
        relativeSeconds: 290,
        eventType: 'POWER_DOWN',
        voltageV: 0.0,
        isConfirmedOutage: true,
      },
      {
        id: 'TEL-026',
        meterId: 'SM-SVE-8101',
        timestamp: new Date(baseTimestamp + 310000).toISOString(),
        relativeSeconds: 310,
        eventType: 'POWER_DOWN',
        voltageV: 0.0,
        isConfirmedOutage: true,
      },
      {
        id: 'TEL-027',
        meterId: 'SM-RIM-2201',
        timestamp: new Date(baseTimestamp + 330000).toISOString(),
        relativeSeconds: 330,
        eventType: 'POWER_DOWN',
        voltageV: 0.0,
        isConfirmedOutage: true,
      },
    ];
  }

  // Stage 6: Power restoration telegrams received!
  return [
    {
      id: 'TEL-050',
      meterId: 'SM-JON-4401',
      timestamp: new Date(baseTimestamp + 2880000).toISOString(),
      relativeSeconds: 2880,
      eventType: 'POWER_UP',
      voltageV: 231.8,
      frequencyHz: 50.01,
      rawPayload: 'POWER_RESTORED_STEADY',
    },
    {
      id: 'TEL-051',
      meterId: 'SM-JON-4402',
      timestamp: new Date(baseTimestamp + 2882000).toISOString(),
      relativeSeconds: 2882,
      eventType: 'POWER_UP',
      voltageV: 230.9,
      frequencyHz: 50.00,
    },
    {
      id: 'TEL-052',
      meterId: 'SM-JON-4501',
      timestamp: new Date(baseTimestamp + 2885000).toISOString(),
      relativeSeconds: 2885,
      eventType: 'VOLTAGE_NORMAL',
      voltageV: 230.2,
      frequencyHz: 49.99,
    },
    {
      id: 'TEL-053',
      meterId: 'SM-JON-4601',
      timestamp: new Date(baseTimestamp + 2888000).toISOString(),
      relativeSeconds: 2888,
      eventType: 'POWER_UP',
      voltageV: 231.2,
    },
  ];
}

/**
 * Creates the simulated incidents for each stage
 */
export function getIncidentsForStage(stage: SimulationStage): Incident[] {
  if (stage === 1) return [];

  const jonavaIncident: Incident = {
    id: 'INC-2026-088',
    title: 'Jonava: F-12 Magistralės medžio virtimas ir fazės nutraukimas',
    location: 'Jonava, Žeimių g. / Ligoninės koridorius',
    region: 'Jonava',
    assetId: 'FDR-JON-12',
    assetType: 'FEEDER',
    voltageLevel: '10kV Skirstomasis tinklas',
    severity: 'CRITICAL',
    status: stage === 5 ? 'Repair in progress' : stage === 6 ? 'Restored' : 'Detected',
    affectedCustomers: 1840,
    criticalCustomersCount: 2,
    consumerCategory: 'I KATEGORIJA',
    criticalFacilities: [
      INITIAL_CRITICAL_FACILITIES[0], // Hospital
      INITIAL_CRITICAL_FACILITIES[4], // Fire & Rescue
    ],
    affectedFacilitiesDetail: [
      {
        name: 'VšĮ Jonavos ligoninė (Reanimacija, Operacinės)',
        type: 'Ligoninė / Gyvybės palaikymas',
        category: 'I KATEGORIJA (Gyvybiškai svarbi)',
        status: 'Veikia iš atsarginio dyzelinio generatoriaus',
        backupTimeLeft: 'Liko 4.5 val. kuro rezervo',
      },
      {
        name: 'Kauno PGV Jonavos priešgaisrinė gelbėjimo tarnyba (PGT)',
        type: 'Gaisrinė ir gelbėjimo tarnyba',
        category: 'I KATEGORIJA (Gyvybiškai svarbi)',
        status: 'UPS maitinimas dispečerinei',
        backupTimeLeft: 'Liko 11.5 val.',
      },
      {
        name: 'Žeimių mikrorajono daugiabučių kvartalas (A ir B korpusai)',
        type: 'Gyvenamasis sektorius',
        category: 'III KATEGORIJA',
        status: 'Be elektros energijos',
        backupTimeLeft: 'Atsarginio maitinimo nėra',
      },
    ],
    firstDetectedTime: '22:04:12',
    durationMinutes: stage === 2 ? 12 : stage === 3 ? 24 : stage === 4 ? 38 : stage === 5 ? 54 : 68,
    confidence: 0.96,
    priorityScore: 94.2,
    rank: 1,
    assignedCrewId: stage >= 5 ? 'CREW-ALPHA' : undefined,
    restorationEta: stage === 6 ? 'ATSTATYTA' : '22 min.',
    targetRestorationTime: stage === 6 ? 'Atstatyta 22:48 EET' : '22:50 EET (Liko 22 min.)',
    inferredFailureAsset: 'F-12 Oro linijos atkarpa ties Žeimių g. KM-4.2',
    recommendedAction: 'Išsiųsti 1-ąją operatyvinę brigadą (Alpha) atidaryti skyriklį S-12, pašalinti nuvirtusį beržą nuo 10kV laidų ir atstatyti ligoninės liniją.',
    supportingSignalsCount: 28,
    telemetryEvidence: '28 išmanieji skaitikliai ties TP-44, TP-45 ir TP-46 perdavė sinchroninius POWER_DOWN signalus per 42 sekundes.',
    explanation: 'Aukščiausias #1 prioritetas: I kategorijos elektros vartotojas (Jonavos ligoninė) veikia autonominiu režimu + 1,840 buitinių vartotojų be įtampos.',
    restorationEffortHours: 1.5,
  };

  const moletaiIncident: Incident = {
    id: 'INC-2026-089',
    title: 'Molėtai: F-03 Izoliatorių perkirtimas ir laido trūkis',
    location: 'Molėtų ežerų pakrantė & Vilniaus g.',
    region: 'Molėtai',
    assetId: 'FDR-MOL-03',
    assetType: 'FEEDER',
    voltageLevel: '10kV Skirstomasis tinklas',
    severity: 'HIGH',
    status: stage === 5 ? 'Crew assigned' : stage === 6 ? 'Repair in progress' : 'Detected',
    affectedCustomers: 620,
    criticalCustomersCount: 1,
    consumerCategory: 'I KATEGORIJA',
    criticalFacilities: [
      INITIAL_CRITICAL_FACILITIES[1], // Molėtai Water Station
    ],
    affectedFacilitiesDetail: [
      {
        name: 'UAB „Molėtų vanduo“ pagrindinė vandentiekio siurblinė',
        type: 'Geriamojo vandens tiekimas',
        category: 'I KATEGORIJA (Gyvybiškai svarbi)',
        status: 'Slėgio palaikymas iš hidroforo',
        backupTimeLeft: 'Slėgio kritimas po 2.5 val.',
      },
      {
        name: 'Vilniaus g. pietinis gyvenamasis rajonas',
        type: 'Gyvenamasis sektorius',
        category: 'III KATEGORIJA',
        status: 'Be elektros energijos',
        backupTimeLeft: 'Nėra',
      },
    ],
    firstDetectedTime: '22:07:45',
    durationMinutes: stage === 2 ? 8 : stage === 3 ? 20 : stage === 4 ? 34 : stage === 5 ? 50 : 64,
    confidence: 0.92,
    priorityScore: 81.8,
    rank: 2,
    assignedCrewId: stage >= 5 ? 'CREW-BRAVO' : undefined,
    restorationEta: stage === 6 ? '35 min.' : '55 min.',
    targetRestorationTime: '23:25 EET (Liko 55 min.)',
    inferredFailureAsset: 'F-03 Atšaka link TP-12 (Vandenvietė)',
    recommendedAction: 'Išsiųsti 2-ąją miško ir linijų brigadą (Bravo) su Unimog gerve pakeisti pažeistus 10kV kaištinius izoliatorius.',
    supportingSignalsCount: 14,
    telemetryEvidence: '14 skaitiklių, įskaitant vandenvietės 400V įvadą, užfiksavo 0V įtampą.',
    explanation: '#2 Prioritetas: Pavojus miesto geriamojo vandens tiekimui (slėgis nukris per 2.5 val.).',
    restorationEffortHours: 2.0,
  };

  const rimkaiIncident: Incident = {
    id: 'INC-2026-090',
    title: 'Rimkai: F-02 Transformatorinės galios jungtuvo atjungimas',
    location: 'Rimkų vakarinis sektorius',
    region: 'Rimkai',
    assetId: 'FDR-RIM-02',
    assetType: 'FEEDER',
    voltageLevel: '10kV Skirstomasis tinklas',
    severity: 'MEDIUM',
    status: 'Detected',
    affectedCustomers: 410,
    criticalCustomersCount: 1,
    consumerCategory: 'II KATEGORIJA',
    criticalFacilities: [
      INITIAL_CRITICAL_FACILITIES[3], // Rimkai Water Booster
    ],
    affectedFacilitiesDetail: [
      {
        name: 'Rimkų vandens kėlimo stotelė',
        type: 'Antrojo kėlimo siurblinė',
        category: 'II KATEGORIJA',
        status: 'Rezervuarų atsarga 6 val.',
        backupTimeLeft: 'Liko 5.5 val.',
      },
    ],
    firstDetectedTime: '22:11:30',
    durationMinutes: stage === 2 ? 4 : stage === 3 ? 16 : stage === 4 ? 30 : stage === 5 ? 46 : 60,
    confidence: 0.88,
    priorityScore: 72.4,
    rank: 3,
    restorationEta: '70 min.',
    targetRestorationTime: '23:40 EET (Liko 70 min.)',
    inferredFailureAsset: 'Transformatorinė TP-22 (Vidutinės įtampos skyriklis)',
    recommendedAction: 'Nuotoliniu būdu bandyti recloser įjungimą po vėjo gūsio nurimimo; jei nesėkminga – vizualinė apžiūra.',
    supportingSignalsCount: 8,
    telemetryEvidence: '8 skaitikliai pranešė VOLTAGE_MISSING telegramas.',
    explanation: '#3 Prioritetas: Siurblinės rezervuarai užtikrina 6 val. tiekimą, skubus gyvybės pavojus nekyla.',
    restorationEffortHours: 1.0,
  };

  const svencioneliaiIncident: Incident = {
    id: 'INC-2026-091',
    title: 'Švenčionėliai: F-07 Miško proskynos šakos kontaktas su laidais',
    location: 'Švenčionėliai, Vilties g. koridorius',
    region: 'Švenčionėliai',
    assetId: 'FDR-SVE-07',
    assetType: 'FEEDER',
    voltageLevel: '10kV Skirstomasis tinklas',
    severity: 'MEDIUM',
    status: 'Detected',
    affectedCustomers: 380,
    criticalCustomersCount: 1,
    consumerCategory: 'II KATEGORIJA',
    criticalFacilities: [
      INITIAL_CRITICAL_FACILITIES[2], // Medical Post
    ],
    affectedFacilitiesDetail: [
      {
        name: 'Švenčionėlių greitosios medicinos pagalbos (GMP) postas',
        type: 'Medicinos postas',
        category: 'II KATEGORIJA',
        status: 'Autonominis automobilių parkas veikia',
        backupTimeLeft: 'Generatorius 8 val.',
      },
    ],
    firstDetectedTime: '22:15:00',
    durationMinutes: stage === 2 ? 1 : stage === 3 ? 12 : stage === 4 ? 26 : stage === 5 ? 42 : 56,
    confidence: 0.85,
    priorityScore: 68.6,
    rank: 4,
    restorationEta: '85 min.',
    targetRestorationTime: '23:55 EET (Liko 85 min.)',
    inferredFailureAsset: 'Oro linijos atkarpa ties Vilties g. TP-81',
    recommendedAction: 'Paskirti 3-ąją kabelių ir laboratorijos brigadą (Charlie) po dabartinių RPA bandymų.',
    supportingSignalsCount: 6,
    telemetryEvidence: '6 skaitikliai pranešė POWER_DOWN kartu su silpnu GSM ryšio lygiu.',
    explanation: '#4 Prioritetas: GMP automobiliai budi išvykose, pastatas turi 8 val. generatorių.',
    restorationEffortHours: 2.2,
  };

  return [jonavaIncident, moletaiIncident, rimkaiIncident, svencioneliaiIncident];
}

/**
 * Returns updated grid nodes reflecting the stage conditions
 */
export function getGridNodesForStage(stage: SimulationStage): GridNode[] {
  const baseNodes = JSON.parse(JSON.stringify(INITIAL_GRID_NODES)) as GridNode[];

  if (stage === 1) {
    return baseNodes.map(n => ({ ...n, status: 'HEALTHY' }));
  }

  return baseNodes.map(node => {
    // Jonava F-12 Subtree
    if (
      node.id === 'FDR-JON-12' ||
      node.id === 'TR-JON-44' ||
      node.id === 'TR-JON-45' ||
      node.id === 'TR-JON-46' ||
      node.id.startsWith('SM-JON-44') ||
      node.id.startsWith('SM-JON-45') ||
      node.id.startsWith('SM-JON-46')
    ) {
      if (stage === 6) {
        return {
          ...node,
          status: 'RESTORED',
          confidence: 0.99,
          recommendedAction: 'Grid power verified restored. Monitor line balance.',
        };
      }
      return {
        ...node,
        status: node.id === 'FDR-JON-12' ? 'CONFIRMED_OUTAGE' : 'PROBABLE_OUTAGE',
        confidence: 0.96,
        inferredFailureAsset: 'Feeder F-12 Trunk Span KM-4.2',
        recommendedAction: 'Isolate sectionalizer S-12 and dispatch repair crew.',
      };
    }

    // Molėtai F-03 Subtree
    if (
      node.id === 'FDR-MOL-03' ||
      node.id === 'TR-MOL-12' ||
      node.id === 'TR-MOL-14' ||
      node.id.startsWith('SM-MOL-12')
    ) {
      return {
        ...node,
        status: 'CONFIRMED_OUTAGE',
        confidence: 0.92,
        inferredFailureAsset: 'Feeder F-03 Tap-off',
      };
    }

    // Švenčionėliai F-07 Subtree
    if (
      node.id === 'FDR-SVE-07' ||
      node.id === 'TR-SVE-81' ||
      node.id.startsWith('SM-SVE-81')
    ) {
      return {
        ...node,
        status: 'PROBABLE_OUTAGE',
        confidence: 0.85,
      };
    }

    // Rimkai F-02 Subtree
    if (
      node.id === 'FDR-RIM-02' ||
      node.id === 'TR-RIM-22' ||
      node.id.startsWith('SM-RIM-22')
    ) {
      return {
        ...node,
        status: 'CONFIRMED_OUTAGE',
        confidence: 0.88,
      };
    }

    return node;
  });
}

/**
 * Returns updated topology links reflecting stage conditions
 */
export function getTopologyLinksForStage(stage: SimulationStage): TopologyLink[] {
  const baseLinks = JSON.parse(JSON.stringify(INITIAL_TOPOLOGY_LINKS)) as TopologyLink[];

  if (stage === 1) {
    return baseLinks.map(l => ({ ...l, status: 'HEALTHY' }));
  }

  return baseLinks.map(link => {
    if (link.id.startsWith('LNK-JON-SUB-F12') || link.id.startsWith('LNK-JON-F12')) {
      return {
        ...link,
        status: stage === 6 ? 'RESTORED' : 'CONFIRMED_OUTAGE',
      };
    }
    if (link.id.startsWith('LNK-MOL-SUB-F03') || link.id.startsWith('LNK-MOL-F03')) {
      return {
        ...link,
        status: 'CONFIRMED_OUTAGE',
      };
    }
    if (link.id.startsWith('LNK-SVE-SUB-F07') || link.id.startsWith('LNK-SVE-F07')) {
      return {
        ...link,
        status: 'PROBABLE_OUTAGE',
      };
    }
    if (link.id.startsWith('LNK-RIM-SUB-F02') || link.id.startsWith('LNK-RIM-F02')) {
      return {
        ...link,
        status: 'CONFIRMED_OUTAGE',
      };
    }
    return link;
  });
}

/**
 * Returns updated crews reflecting stage conditions
 */
export function getCrewsForStage(stage: SimulationStage): Crew[] {
  const baseCrews = JSON.parse(JSON.stringify(INITIAL_CREWS)) as Crew[];

  if (stage <= 4) {
    return baseCrews.map(c => ({ ...c, status: 'AVAILABLE', assignedIncidentId: undefined }));
  }

  if (stage === 5) {
    return baseCrews.map(c => {
      if (c.id === 'CREW-ALPHA') {
        return {
          ...c,
          status: 'EN_ROUTE',
          assignedIncidentId: 'INC-2026-088',
          currentLocation: 'Transit: Jonava A6 Highway toward Žeimių St',
          estimatedTravelTimeMinutes: 8,
        };
      }
      if (c.id === 'CREW-BRAVO') {
        return {
          ...c,
          status: 'EN_ROUTE',
          assignedIncidentId: 'INC-2026-089',
          currentLocation: 'Transit: Molėtai Lake bypass',
          estimatedTravelTimeMinutes: 16,
        };
      }
      return c;
    });
  }

  // Stage 6: Brigade Alpha completed work
  return baseCrews.map(c => {
    if (c.id === 'CREW-ALPHA') {
      return {
        ...c,
        status: 'AVAILABLE',
        currentLocation: 'Jonava Feeder F-12 Switchgear Site (Standby)',
        assignedIncidentId: undefined,
      };
    }
    if (c.id === 'CREW-BRAVO') {
      return {
        ...c,
        status: 'ON_SITE',
        assignedIncidentId: 'INC-2026-089',
        currentLocation: 'Molėtai Feeder F-03 Span KM-3.8',
        estimatedTravelTimeMinutes: 0,
        estimatedRepairDurationMinutes: 30,
      };
    }
    return c;
  });
}
