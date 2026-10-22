import { Crew, CustomerComplaint } from '../types/grid';
import { INITIAL_CREWS } from '../data/lithuaniaGridData';
import { Dataset, DatasetCriticalFacility, DatasetEvent, eventTypeForName, parseLocal, toLocalIso } from './datasetEngine';
import { TelemetryEventType } from '../types/grid';

type TelemetryEventTypeName = TelemetryEventType;

/**
 * Synthetic additions for demonstrating the map with more activity: crews in every region and
 * extra customer complaints. Everything generated here is marked as synthetic (complaint ids start
 * with "SYN-", crew ids with "CREW-SYN-") and can be switched off in the sidebar.
 */

// Deterministic pseudo-random numbers so the synthetic data is the same on every load
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T,>(r: () => number, list: T[]): T => list[Math.floor(r() * list.length)];

const FIRST_NAMES = ['Tomas', 'Mantas', 'Darius', 'Andrius', 'Paulius', 'Karolis', 'Rokas', 'Justas', 'Lukas', 'Marius', 'Ignas', 'Edvinas', 'Gediminas', 'Aurimas', 'Vilius', 'Šarūnas'];
const LAST_NAMES = ['Jankauskas', 'Petrauskas', 'Kazlauskas', 'Stankevičius', 'Vasiliauskas', 'Žukauskas', 'Butkus', 'Paulauskas', 'Urbonas', 'Navickas', 'Kavaliauskas', 'Ramanauskas', 'Pocius', 'Adomaitis'];
const SOURCES = ['Mobilioji programėlė', 'Telefonu', 'Savitarna', 'www.eso.lt', 'El. paštas'];

const CONTRACTORS = ['UAB „Elektros tinklų statyba“', 'UAB „Tetas“', 'UAB „Vilniaus energetikos montažas“', 'UAB „Kauno elektros linijos“'];

// Short unique call-sign code per region ("Vilnius" VIL, "Vilkaviškis" VIK)
function regionCodes(names: string[]): Map<string, string> {
  const codes = new Map<string, string>();
  const used = new Set<string>();
  for (const name of names) {
    const plain = name.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    let code = plain.slice(0, 3);
    for (let k = 3; used.has(code) && k < plain.length; k++) code = plain.slice(0, 2) + plain[k];
    used.add(code);
    codes.set(name, code);
  }
  return codes;
}

/**
 * Storm-time crews for the whole country: in every region (data regions and the rest of Lithuania)
 * two or three ESO operative crews plus a contractor crew – about 150 crews in all.
 */
export function syntheticCrews(dataset: Dataset): Crew[] {
  const r = rng(7);
  const crews: Crew[] = [];
  const all: { name: string; lat: number; lng: number; substations: number }[] = [
    ...dataset.regions.map(rg => ({ ...rg, substations: dataset.substations.filter(s => s.regionId === rg.id).length })),
    ...OTHER_REGIONS.filter(([name]) => !dataset.regions.some(rg => rg.name === name)).map(([name, lat, lng, subs]) => ({ name, lat, lng, substations: subs * 2 })),
  ];
  const codes = regionCodes(all.map(a => a.name));
  all.forEach((region, i) => {
    const eso = region.substations >= 16 ? 4 : region.substations >= 8 ? 2 : 2;
    const count = eso + 1;
    const code = codes.get(region.name)!;
    for (let k = 0; k < count; k++) {
      const contractor = k === eso;
      const template = INITIAL_CREWS[(i + k) % INITIAL_CREWS.length];
      // Two drivers per crew
      const [a, b] = [0, 1].map(() => `${pick(r, FIRST_NAMES)} ${pick(r, LAST_NAMES)}`);
      const angle = (2 * Math.PI * k) / count + r();
      crews.push({
        ...template,
        id: contractor ? `CREW-SYN-${code}-R` : `CREW-SYN-${code}-${k + 1}`,
        name: contractor ? `${CONTRACTORS[i % CONTRACTORS.length]} (rangovas, ${region.name})` : `${region.name} operatyvinė brigada ${k + 1}`,
        callSign: contractor ? `R-${code}` : `${code}-${k + 1}`,
        leader: a,
        membersCount: 2,
        members: [
          { name: a, role: 'Vairuotojas (brigados vadovas)' },
          { name: b, role: 'Vairuotojas' },
        ],
        currentLocation: `${region.name} bazė`,
        // Bases a few km around the regional station
        lat: region.lat + Math.sin(angle) * 0.03,
        lng: region.lng + Math.cos(angle) * 0.045,
        status: 'AVAILABLE',
        assignedIncidentId: undefined,
        estimatedTravelTimeMinutes: 10 + Math.floor(r() * 30),
        phone: `+370 6${Math.floor(10 + r() * 89)} ${Math.floor(10000 + r() * 89999)}`,
      });
    }
  });
  return crews;
}

const MINUTE = 60_000;

// Rest of Lithuania for the network view: [name, lat, lng, substations]
const OTHER_REGIONS: [string, number, number, number][] = [
  ['Vilnius', 54.687, 25.28, 12],
  ['Kaunas', 54.898, 23.903, 10],
  ['Klaipėda', 55.703, 21.144, 9],
  ['Šiauliai', 55.934, 23.315, 8],
  ['Panevėžys', 55.737, 24.357, 8],
  ['Alytus', 54.396, 24.046, 6],
  ['Marijampolė', 54.556, 23.354, 6],
  ['Tauragė', 55.252, 22.289, 5],
  ['Telšiai', 55.982, 22.247, 5],
  ['Mažeikiai', 56.31, 22.34, 5],
  ['Biržai', 56.2, 24.75, 4],
  ['Rokiškis', 55.96, 25.59, 4],
  ['Zarasai', 55.73, 26.25, 3],
  ['Visaginas', 55.6, 26.43, 3],
  ['Ignalina', 55.34, 26.16, 3],
  ['Varėna', 54.22, 24.57, 4],
  ['Druskininkai', 54.015, 23.98, 3],
  ['Šalčininkai', 54.31, 25.38, 4],
  ['Lazdijai', 54.23, 23.52, 3],
  ['Prienai', 54.63, 23.95, 3],
  ['Vilkaviškis', 54.65, 23.03, 4],
  ['Šakiai', 54.95, 23.05, 4],
  ['Jurbarkas', 55.08, 22.77, 4],
  ['Šilutė', 55.35, 21.48, 5],
  ['Kretinga', 55.89, 21.24, 4],
  ['Plungė', 55.91, 21.85, 4],
  ['Skuodas', 56.27, 21.53, 3],
  ['Akmenė', 56.25, 22.75, 3],
  ['Joniškis', 56.24, 23.62, 3],
  ['Pakruojis', 55.97, 23.86, 3],
  ['Radviliškis', 55.81, 23.54, 4],
  ['Kelmė', 55.63, 22.93, 4],
  ['Pasvalys', 56.06, 24.4, 3],
  ['Kupiškis', 55.84, 24.98, 3],
  ['Anykščiai', 55.53, 25.1, 4],
];

/**
 * A synthetic distribution network for the parts of Lithuania the data doesn't cover, so the map
 * shows a country-wide grid. Same structure as the real data (110 kV station → 10 kV substations →
 * feeders → transformers); meter events for it come from withSyntheticStorm().
 */
export function withSyntheticNetwork(dataset: Dataset): Dataset {
  const r = rng(99);
  const known = new Set(dataset.regions.map(rg => rg.name));
  const regions = [...dataset.regions];
  const substations = [...dataset.substations];
  const feeders = [...dataset.feeders];
  const transformers = [...dataset.transformers];
  let serial = 0;
  for (const [name, lat, lng, subCount] of OTHER_REGIONS) {
    if (known.has(name)) continue;
    const code = name.slice(0, 2);
    const regionId = `REG-SYN-${name}`;
    regions.push({ id: regionId, name, lat, lng });
    for (let si = 0; si < subCount * 2; si++) {
      const subName = `${code}-S${400 + si}`;
      const subId = `SUB-SYN-${name}-${si}`;
      substations.push({ id: subId, name: subName, regionId });
      const feederCount = 4 + Math.floor(r() * 2);
      for (let fi = 0; fi < feederCount; fi++) {
        const feederId = `F-SYN-${name}-${si}-${fi}`;
        feeders.push({ id: feederId, name: `L-${(fi + 1) * 100} ${name}`, substationId: subId });
        const trCount = 10 + Math.floor(r() * 9);
        for (let ti = 0; ti < trCount; ti++) {
          // Customers per TP (rural 10/0.4 kV substations serve a few dozen)
          const meters = 20 + Math.floor(r() * 38);
          const threePhase = Math.round(meters * (0.6 + r() * 0.35));
          transformers.push({
            id: `TR-SYN-${++serial}`,
            name: `TR S${serial}`,
            lvFeederName: `L-KS${1000 + Math.floor(r() * 900)}`,
            feederId,
            meters,
            meterTypes: { 'Three-phase': threePhase, 'Single-phase': meters - threePhase },
          });
        }
      }
    }
  }
  return { ...dataset, regions, substations, feeders, transformers };
}

/**
 * Extra complaints from customers whose meters reported losing power: roughly one in four outage
 * signals turns into a call 3–45 minutes later; it is completed some time after the meters show the
 * power back, otherwise left in progress.
 */
export function withSyntheticComplaints(dataset: Dataset, share = 0.25): Dataset {
  const r = rng(42);
  const extra: CustomerComplaint[] = [];
  const types = dataset.eventNames.map(eventTypeForName);
  const restoreByMeter = new Map<string, number[]>();
  dataset.events.forEach(([ts, meter, , n]) => {
    const t = types[n];
    if (t === 'POWER_UP' || t === 'VOLTAGE_NORMAL') {
      (restoreByMeter.get(meter) ?? restoreByMeter.set(meter, []).get(meter)!).push(parseLocal(ts));
    }
  });
  const transformerFeeder = new Map(dataset.transformers.map(t => [t.id, t]));
  const feederById = new Map(dataset.feeders.map(f => [f.id, f]));
  const substationById = new Map(dataset.substations.map(s => [s.id, s]));
  const regionById = new Map(dataset.regions.map(rg => [rg.id, rg]));
  const called = new Set<string>();

  dataset.events.forEach(([ts, meter, trId, n], i) => {
    const t = types[n];
    if (t !== 'POWER_DOWN' && t !== 'VOLTAGE_MISSING') return;
    if (called.has(meter) || r() > share) return;
    called.add(meter);
    const at = parseLocal(ts) + (3 + Math.floor(r() * 42)) * MINUTE;
    const tr = transformerFeeder.get(trId);
    const feeder = tr && feederById.get(tr.feederId);
    const sub = feeder && substationById.get(feeder.substationId);
    const region = sub && regionById.get(sub.regionId);
    const restore = (restoreByMeter.get(meter) ?? []).find(x => x > at);
    const done = restore !== undefined && r() < 0.8;
    extra.push({
      id: `SYN-${i}`,
      requestId: `SYN-${i}`,
      registeredAt: toLocalIso(at),
      respondedAt: toLocalIso(at + (5 + Math.floor(r() * 60)) * MINUTE),
      completedAt: done ? toLocalIso(restore! + (20 + Math.floor(r() * 120)) * MINUTE) : null,
      meterId: meter,
      transformerId: trId,
      source: pick(r, SOURCES),
      status: done ? 'Įvykdyta' : 'Vykdoma',
      topic: 'Gedimai',
      subTopic: t === 'VOLTAGE_MISSING' ? 'Dingo viena fazė' : r() < 0.02 ? 'Nutrūkęs laidas' : 'Nėra elektros',
      department: region?.name ?? '',
      address: [region?.name, feeder?.name, tr?.name, tr?.lvFeederName].filter(Boolean).join(', '),
    });
  });

  const complaints = [...dataset.complaints, ...extra].sort((a, b) => (a.registeredAt < b.registeredAt ? -1 : a.registeredAt > b.registeredAt ? 1 : 0));
  return { ...dataset, complaints };
}

export const isSyntheticComplaint = (c: CustomerComplaint) => c.id.startsWith('SYN-');

// Genitive forms for facility names ("Jonavos ligoninė")
const GENITIVE: Record<string, string> = {
  Jonava: 'Jonavos', Rimkai: 'Rimkų', Molėtai: 'Molėtų', Švenčionėliai: 'Švenčionėlių', Raseiniai: 'Raseinių',
  Kaišiadorys: 'Kaišiadorių', Kėdainiai: 'Kėdainių', Ukmergė: 'Ukmergės', Trakai: 'Trakų', Elektrėnai: 'Elektrėnų',
  Širvintos: 'Širvintų', Utena: 'Utenos',
};

type FacilityTemplate = [DatasetCriticalFacility['type'], string, 1 | 2 | 3, number | undefined];
// Pairs of life-safety (I category) customers, and single II-level ones
const LEVEL1_PAIRS: [FacilityTemplate, FacilityTemplate][] = [
  [['HOSPITAL', 'ligoninė', 1, 6], ['WATER_SUPPLY', 'vandens gerinimo stotis', 1, undefined]],
  [['DIALYSIS', 'dializės centras', 1, 4], ['FIRE_RESCUE', 'priešgaisrinė gelbėjimo tarnyba', 1, 12]],
  [['HOSPITAL', 'ligoninė', 1, 8], ['EMERGENCY_DISPATCH', 'GMP stotis', 1, 10]],
  [['WATER_SUPPLY', 'vandenvietė', 1, undefined], ['HOSPITAL', 'pirminės sveikatos priežiūros centras', 1, 5]],
];
const LEVEL2: FacilityTemplate[] = [
  ['ELDERLY_CARE', 'slaugos namai', 2, 3],
  ['EMERGENCY_DISPATCH', 'policijos komisariatas', 2, 8],
  ['WATER_SUPPLY', 'nuotekų siurblinė', 2, undefined],
  ['ELDERLY_CARE', 'socialinės globos namai', 2, 2],
];

/**
 * Critical customers placed where the storm hit hardest, so the priority model has life-safety
 * load to weigh: two I-category facilities on each of the four feeders with the most outage signals
 * in the hour before the storm's busiest hour – the longest-running outages at the peak – in
 * different regions (enough for P1), and single II-level ones on the next feeders.
 */
export function withSyntheticCriticalFacilities(dataset: Dataset): Dataset {
  const types = dataset.eventNames.map(eventTypeForName);
  const isOutage = (n: number) => types[n] === 'POWER_DOWN' || types[n] === 'VOLTAGE_MISSING';
  // Busiest hour of outage signals across the whole data set ("YYYY-MM-DDTHH")
  const perHour = new Map<string, number>();
  dataset.events.forEach(([ts, , , n]) => isOutage(n) && perHour.set(ts.slice(0, 13), (perHour.get(ts.slice(0, 13)) ?? 0) + 1));
  const peakHour = [...perHour.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!peakHour) return dataset;
  const before = toLocalIso(parseLocal(`${peakHour}:00:00`) - 60 * MINUTE).slice(0, 13);
  const window = perHour.has(before) ? before : peakHour;

  const feederOf = new Map(dataset.transformers.map(t => [t.id, t.feederId]));
  const substationOf = new Map(dataset.feeders.map(f => [f.id, f.substationId]));
  const regionOf = new Map(dataset.substations.map(sub => [sub.id, sub.regionId]));
  const regionName = new Map(dataset.regions.map(r => [r.id, r.name]));
  const perTransformer = new Map<string, number>();
  dataset.events.forEach(([ts, , trId, n]) => {
    if (ts.startsWith(window) && isOutage(n)) perTransformer.set(trId, (perTransformer.get(trId) ?? 0) + 1);
  });
  const perFeeder = new Map<string, string[]>();
  [...perTransformer.entries()]
    .sort((a, b) => b[1] - a[1])
    .forEach(([trId]) => {
      const feeder = feederOf.get(trId);
      if (feeder) (perFeeder.get(feeder) ?? perFeeder.set(feeder, []).get(feeder)!).push(trId);
    });
  const rankedFeeders = [...perFeeder.entries()].sort((a, b) => b[1].length - a[1].length);

  const facilities: DatasetCriticalFacility[] = [];
  const usedRegions = new Set<string>();
  const add = ([type, label, level, backup]: FacilityTemplate, trId: string, region: string) =>
    facilities.push({
      id: `CF-SYN-${facilities.length + 1}`,
      name: `${GENITIVE[region] ?? region} ${label}`,
      type,
      importanceLevel: level,
      transformerId: trId,
      backupGeneratorHours: backup,
    });

  for (const [feederId, trs] of rankedFeeders) {
    const region = regionName.get(regionOf.get(substationOf.get(feederId) ?? '') ?? '') ?? '';
    if (usedRegions.has(region) || trs.length < 2) continue;
    if (usedRegions.size < LEVEL1_PAIRS.length) {
      const [a, b] = LEVEL1_PAIRS[usedRegions.size];
      add(a, trs[0], region);
      add(b, trs[1], region);
    } else if (usedRegions.size < LEVEL1_PAIRS.length + LEVEL2.length) {
      add(LEVEL2[usedRegions.size - LEVEL1_PAIRS.length], trs[0], region);
    } else break;
    usedRegions.add(region);
  }
  return { ...dataset, criticalFacilities: [...(dataset.criticalFacilities ?? []), ...facilities] };
}

const GENITIVE_OTHER: Record<string, string> = {
  Vilnius: 'Vilniaus', Kaunas: 'Kauno', Klaipėda: 'Klaipėdos', Šiauliai: 'Šiaulių', Panevėžys: 'Panevėžio', Alytus: 'Alytaus',
  Marijampolė: 'Marijampolės', Tauragė: 'Tauragės', Telšiai: 'Telšių', Mažeikiai: 'Mažeikių', Biržai: 'Biržų', Rokiškis: 'Rokiškio',
  Zarasai: 'Zarasų', Visaginas: 'Visagino', Ignalina: 'Ignalinos', Varėna: 'Varėnos', Druskininkai: 'Druskininkų',
  Šalčininkai: 'Šalčininkų', Lazdijai: 'Lazdijų', Prienai: 'Prienų', Vilkaviškis: 'Vilkaviškio', Šakiai: 'Šakių',
  Jurbarkas: 'Jurbarko', Šilutė: 'Šilutės', Kretinga: 'Kretingos', Plungė: 'Plungės', Skuodas: 'Skuodo', Akmenė: 'Akmenės',
  Joniškis: 'Joniškio', Pakruojis: 'Pakruojo', Radviliškis: 'Radviliškio', Kelmė: 'Kelmės', Pasvalys: 'Pasvalio',
  Kupiškis: 'Kupiškio', Anykščiai: 'Anykščių',
};

// County (apskritis) of each region, for limiting the storm to the counties that were hit
const COUNTY: Record<string, string> = {
  Vilnius: 'Vilniaus', Šalčininkai: 'Vilniaus', Trakai: 'Vilniaus', Elektrėnai: 'Vilniaus', Ukmergė: 'Vilniaus',
  Širvintos: 'Vilniaus', Švenčionėliai: 'Vilniaus',
  Kaunas: 'Kauno', Prienai: 'Kauno', Jonava: 'Kauno', Rimkai: 'Kauno', Kaišiadorys: 'Kauno', Kėdainiai: 'Kauno', Raseiniai: 'Kauno',
  Klaipėda: 'Klaipėdos', Kretinga: 'Klaipėdos', Šilutė: 'Klaipėdos', Skuodas: 'Klaipėdos',
  Šiauliai: 'Šiaulių', Akmenė: 'Šiaulių', Joniškis: 'Šiaulių', Pakruojis: 'Šiaulių', Radviliškis: 'Šiaulių', Kelmė: 'Šiaulių',
  Panevėžys: 'Panevėžio', Biržai: 'Panevėžio', Rokiškis: 'Panevėžio', Pasvalys: 'Panevėžio', Kupiškis: 'Panevėžio',
  Utena: 'Utenos', Molėtai: 'Utenos', Zarasai: 'Utenos', Visaginas: 'Utenos', Ignalina: 'Utenos', Anykščiai: 'Utenos',
  Alytus: 'Alytaus', Varėna: 'Alytaus', Druskininkai: 'Alytaus', Lazdijai: 'Alytaus',
  Tauragė: 'Tauragės', Jurbarkas: 'Tauragės',
  Telšiai: 'Telšių', Mažeikiai: 'Telšių', Plungė: 'Telšių',
  Marijampolė: 'Marijampolės', Vilkaviškis: 'Marijampolės', Šakiai: 'Marijampolės',
};
/** Counties the storm hit (per the actual event); the others keep their supply. */
export const STORM_COUNTIES = ['Utenos', 'Kauno', 'Panevėžio', 'Vilniaus', 'Alytaus', 'Šiaulių', 'Klaipėdos'];
export const countyOf = (regionName: string) => COUNTY[regionName];

const STORM_FACILITIES: FacilityTemplate[] = [
  ['HOSPITAL', 'ligoninė', 1, 6],
  ['WATER_SUPPLY', 'vandenvietė', 1, undefined],
  ['DIALYSIS', 'dializės centras', 1, 4],
  ['FIRE_RESCUE', 'priešgaisrinė gelbėjimo tarnyba', 1, 12],
  ['EMERGENCY_DISPATCH', 'GMP stotis', 1, 10],
  ['ELDERLY_CARE', 'slaugos namai', 2, 3],
  ['WATER_SUPPLY', 'nuotekų siurblinė', 2, undefined],
  ['EMERGENCY_DISPATCH', 'policijos komisariatas', 2, 8],
  ['ELDERLY_CARE', 'socialinės globos namai', 2, 2],
];

/**
 * A storm on the data's storm day over the synthetic network of the counties it hit (Utenos, Kauno,
 * Panevėžio, Vilniaus, Alytaus, Šiaulių and Klaipėdos; STORM_COUNTIES): a front moving from the
 * coast (≈05:30) to the east (≈10:30) knocks out whole 10 kV substations, feeder sections (every TP
 * downstream of the damaged span) and single TPs, with more trees falling for a few hours after the
 * front. Meters of the affected TPs report Power Down / Voltage missing; some feeders come back on
 * their own (reclosers, remote switching), the rest only after a crew repairs them (see the dispatch
 * simulation). Customers call about part of the outages. At the peak this is ~30,000 fault points
 * and up to ~500,000 customers without power. Ids start with "SYN" / "CF-STORM-".
 */
export function withSyntheticStorm(dataset: Dataset): Dataset {
  const r = rng(2026);
  const types = dataset.eventNames.map(eventTypeForName);
  const nameIdx = (want: string, fallback: TelemetryEventTypeName) => {
    const i = dataset.eventNames.findIndex(n => n === want);
    return i >= 0 ? i : types.findIndex(t => t === fallback);
  };
  const POWER_DOWN = nameIdx('Power Down', 'POWER_DOWN');
  const POWER_UP = nameIdx('Power Up', 'POWER_UP');
  const PHASE_MISSING = nameIdx('Voltage L1 missing', 'VOLTAGE_MISSING');
  if (POWER_DOWN < 0 || POWER_UP < 0) return dataset;

  // The storm day: the data's day with the most outage signals
  const perDay = new Map<string, number>();
  dataset.events.forEach(([ts, , , n]) => {
    if (types[n] === 'POWER_DOWN' || types[n] === 'VOLTAGE_MISSING') perDay.set(ts.slice(0, 10), (perDay.get(ts.slice(0, 10)) ?? 0) + 1);
  });
  const stormDay = [...perDay.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!stormDay) return dataset;
  const dayStart = parseLocal(`${stormDay}T00:00:00`);

  const regionById = new Map(dataset.regions.map(rg => [rg.id, rg]));
  const subsByRegion = new Map<string, string[]>();
  dataset.substations.forEach(sub => sub.id.startsWith('SUB-SYN-') && (subsByRegion.get(sub.regionId) ?? subsByRegion.set(sub.regionId, []).get(sub.regionId)!).push(sub.id));
  const feedersBySub = new Map<string, string[]>();
  dataset.feeders.forEach(f => (feedersBySub.get(f.substationId) ?? feedersBySub.set(f.substationId, []).get(f.substationId)!).push(f.id));
  const trsByFeeder = new Map<string, typeof dataset.transformers>();
  dataset.transformers.forEach(t => (trsByFeeder.get(t.feederId) ?? trsByFeeder.set(t.feederId, []).get(t.feederId)!).push(t));
  const feederById = new Map(dataset.feeders.map(f => [f.id, f]));

  const events: DatasetEvent[] = [];
  const complaints: CustomerComplaint[] = [];
  const meterIds = (tr: { id: string; meters: number }, n: number) => {
    const start = Math.floor(r() * tr.meters);
    return Array.from({ length: Math.min(n, tr.meters) }, (_, k) => `${tr.id.replace('TR-SYN-', 'SM')}-${(start + k) % tr.meters}`);
  };
  const regionName = (regionId: string) => regionById.get(regionId)?.name ?? '';

  // One outage of a set of TPs at time `at`: meter signals, maybe an automatic restoration, complaints
  const outage = (trs: typeof dataset.transformers, at: number, metersPerTr: () => number, autoRestoreShare: number, region: string) => {
    const restoreAt = r() < autoRestoreShare ? at + (8 + Math.floor(r() * 70)) * MINUTE : null;
    for (const tr of trs) {
      const meters = meterIds(tr, metersPerTr());
      meters.forEach((m, k) => {
        const t = at + Math.floor(r() * 6 * MINUTE);
        events.push([toLocalIso(t), m, tr.id, k % 4 === 3 && PHASE_MISSING >= 0 ? PHASE_MISSING : POWER_DOWN]);
        if (restoreAt) events.push([toLocalIso(restoreAt + Math.floor(r() * 3 * MINUTE)), m, tr.id, POWER_UP]);
      });
      if (r() < 0.3) {
        const m = meters[0];
        const registered = at + (4 + Math.floor(r() * 40)) * MINUTE;
        const feeder = feederById.get(tr.feederId);
        const roll = r();
        complaints.push({
          id: `SYN-ST-${complaints.length + 1}`,
          requestId: `SYN-ST-${complaints.length + 1}`,
          registeredAt: toLocalIso(registered),
          respondedAt: toLocalIso(registered + (5 + Math.floor(r() * 60)) * MINUTE),
          completedAt: null,
          meterId: m,
          transformerId: tr.id,
          source: pick(r, SOURCES),
          status: 'Vykdoma',
          topic: 'Gedimai',
          subTopic: roll < 0.03 ? 'Nutrūkęs laidas' : roll < 0.13 ? 'Dingo viena fazė' : 'Nėra elektros',
          department: region,
          address: [region, feeder?.name, tr.name, tr.lvFeederName].filter(Boolean).join(', '),
        });
      }
    }
  };

  for (const [regionId, subs] of subsByRegion) {
    const region = regionById.get(regionId)!;
    if (!STORM_COUNTIES.includes(COUNTY[region.name] ?? '')) continue;
    // Front from the coast (lng ≈ 21) at 05:30 to the east (lng ≈ 26.5) at 10:30
    const front = dayStart + 5.5 * 60 * MINUTE + ((region.lng - 21) / 5.5) * 5 * 60 * MINUTE;
    const intensity = 0.6 + r() * 0.4;
    // Most damage when the front passes, more trees falling for up to 4 hours after it
    const hit = () => front + (r() < 0.65 ? r() * 50 : 50 + r() * 190) * MINUTE;
    for (const subId of subs) {
      const feeders = feedersBySub.get(subId) ?? [];
      if (r() < 0.05 * intensity) {
        // Whole 10 kV substation out: all its feeders at once
        outage(feeders.flatMap(f => trsByFeeder.get(f) ?? []), hit(), () => 2, 0.25, region.name);
        continue;
      }
      for (const feederId of feeders) {
        const trs = trsByFeeder.get(feederId) ?? [];
        if (r() < 0.72 * intensity) {
          // Damaged span: every TP downstream of it loses supply
          const from = Math.floor(r() * trs.length * 0.5);
          outage(trs.slice(from), hit(), () => 2 + Math.floor(r() * 2), 0.3, region.name);
          // and single TPs upstream of it can fail too
          trs.slice(0, from).forEach(tr => r() < 0.24 * intensity && outage([tr], hit() + 30 * MINUTE, () => 10 + Math.floor(r() * 17), 0.1, region.name));
        } else {
          trs.forEach(tr => r() < 0.42 * intensity && outage([tr], hit(), () => 10 + Math.floor(r() * 17), 0.1, region.name));
        }
      }
    }
  }

  // Critical customers on the synthetic network (hospitals, water supply, …), roughly one per 120 TPs
  const facilities: DatasetCriticalFacility[] = [];
  dataset.transformers.forEach(tr => {
    if (!tr.id.startsWith('TR-SYN-') || r() > 1 / 120) return;
    const feeder = feederById.get(tr.feederId);
    const sub = feeder && dataset.substations.find(s => s.id === feeder.substationId);
    const name = sub ? regionName(sub.regionId) : '';
    const [type, label, level, backup] = pick(r, STORM_FACILITIES);
    facilities.push({
      id: `CF-STORM-${facilities.length + 1}`,
      name: `${GENITIVE_OTHER[name] ?? name} ${label}`,
      type,
      importanceLevel: level,
      transformerId: tr.id,
      backupGeneratorHours: backup,
    });
  });

  const byTime = <T,>(list: T[], key: (x: T) => string) => list.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return {
    ...dataset,
    events: byTime([...dataset.events, ...events], e => e[0]),
    complaints: byTime([...dataset.complaints, ...complaints], c => c.registeredAt),
    criticalFacilities: [...(dataset.criticalFacilities ?? []), ...facilities],
  };
}
