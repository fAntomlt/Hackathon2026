import { Crew, CustomerComplaint } from '../types/grid';
import { INITIAL_CREWS } from '../data/lithuaniaGridData';
import { Dataset, DatasetCriticalFacility, eventTypeForName, parseLocal, toLocalIso } from './datasetEngine';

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

/** Crews per dataset region: two for regions with many substations, one elsewhere. */
export function syntheticCrews(dataset: Dataset): Crew[] {
  const r = rng(7);
  const crews: Crew[] = [];
  dataset.regions.forEach((region, i) => {
    const substations = dataset.substations.filter(s => s.regionId === region.id).length;
    const count = substations >= 8 ? 2 : 1;
    for (let k = 0; k < count; k++) {
      const template = INITIAL_CREWS[(i + k) % INITIAL_CREWS.length];
      const code = region.name.slice(0, 3).toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      crews.push({
        ...template,
        id: `CREW-SYN-${code}-${k + 1}`,
        name: `${region.name} operatyvinė brigada ${k + 1}`,
        callSign: `${code}-${k + 1}`,
        ...(() => {
          // Two drivers per crew
          const [a, b] = [0, 1].map(() => `${pick(r, FIRST_NAMES)} ${pick(r, LAST_NAMES)}`);
          return {
            leader: a,
            membersCount: 2,
            members: [
              { name: a, role: 'Vairuotojas (brigados vadovas)' },
              { name: b, role: 'Vairuotojas' },
            ],
          };
        })(),
        currentLocation: `${region.name} bazė`,
        // Bases a few km from the regional station, on alternating sides
        lat: region.lat + (k ? -0.025 : 0.02) + (r() - 0.5) * 0.01,
        lng: region.lng + (k ? 0.035 : -0.03) + (r() - 0.5) * 0.01,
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
 * A synthetic, fault-free distribution network for the parts of Lithuania the data doesn't cover,
 * so the map shows a country-wide grid. Same structure as the real data (110 kV station →
 * 10 kV substations → feeders → transformers); no meter events, so no incidents.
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
    for (let si = 0; si < subCount; si++) {
      const subName = `${code}-S${400 + si}`;
      const subId = `SUB-SYN-${name}-${si}`;
      substations.push({ id: subId, name: subName, regionId });
      for (let fi = 0; fi < 3; fi++) {
        const feederId = `F-SYN-${name}-${si}-${fi}`;
        feeders.push({ id: feederId, name: `L-${(fi + 1) * 100} ${name}`, substationId: subId });
        const trCount = 6 + Math.floor(r() * 7);
        for (let ti = 0; ti < trCount; ti++) {
          const meters = 2 + Math.floor(r() * 4);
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
