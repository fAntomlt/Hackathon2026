import React from 'react';

/** Which map layers are drawn (owned by App, applied by LithuaniaMap). */
export interface MapLayers {
  grid: boolean; // healthy network objects and lines (faults are always drawn)
  faultZones: boolean; // municipalities shaded by active incidents
  crews: boolean; // crews and their routes
  complaints: boolean; // customer complaints of the day
  storm: boolean; // storm cells over the busiest regions
  labels: boolean;
  basemap: boolean; // online street basemap
}

export const DEFAULT_MAP_LAYERS: MapLayers = {
  grid: true,
  faultZones: true,
  crews: true,
  complaints: true,
  storm: true,
  labels: true,
  basemap: true,
};

const LAYER_LABELS: { key: keyof MapLayers; label: string; hint?: string }[] = [
  { key: 'grid', label: 'Elektros tinklas' },
  { key: 'faultZones', label: 'Gedimų zonos' },
  { key: 'crews', label: 'Brigados ir maršrutai' },
  { key: 'complaints', label: 'Klientų kreipiniai' },
  { key: 'storm', label: 'Audros židiniai' },
  { key: 'labels', label: 'Pavadinimai' },
  { key: 'basemap', label: 'Gatvių žemėlapis', hint: 'reikia interneto' },
];

const SectionTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500 mb-2">{children}</div>
);

const Row: React.FC<{ swatch: React.ReactNode; label: string }> = ({ swatch, label }) => (
  <div className="flex items-center gap-2.5 text-[11.5px] text-slate-300 py-[3px]">
    <span className="w-6 flex items-center justify-center shrink-0">{swatch}</span>
    {label}
  </div>
);

export const MapSidebar: React.FC<{
  layers: MapLayers;
  onChange: (layers: MapLayers) => void;
  schematicNote?: string;
  // Data mode: synthetic crews/complaints for demonstration
  synthetic?: { enabled: boolean; onChange: (enabled: boolean) => void };
}> = ({ layers, onChange, schematicNote, synthetic }) => (
  <aside className="w-52 shrink-0 h-full overflow-y-auto bg-[#0b1322] border-r border-[#1a2740] px-3.5 py-3.5 space-y-5 select-none">
    <section>
      <SectionTitle>Žemėlapio sluoksniai</SectionTitle>
      <div className="space-y-0.5">
        {LAYER_LABELS.map(({ key, label, hint }) => (
          <label key={key} className="flex items-center gap-2.5 py-1 text-[12px] text-slate-300 cursor-pointer hover:text-slate-100" title={hint}>
            <input
              type="checkbox"
              checked={layers[key]}
              onChange={e => onChange({ ...layers, [key]: e.target.checked })}
              className="storm-checkbox"
            />
            {label}
          </label>
        ))}
      </div>
    </section>

    <section>
      <SectionTitle>Tinklo elementai</SectionTitle>
      <Row swatch={<span className="w-3.5 h-3.5 rounded-full border-[2.5px] border-sky-400 bg-[#0f172a]" />} label="Pastotė 110 kV" />
      <Row swatch={<span className="w-3 h-3 rounded-full border-2 border-sky-400 bg-[#0f172a]" />} label="Pastotė 10 kV" />
      <Row swatch={<span className="w-2.5 h-2.5 rounded-full bg-sky-400" />} label="Linijos jungtuvas" />
      <Row swatch={<span className="w-2 h-2 rounded-full bg-sky-400" />} label="Transformatorius (TP)" />
      <Row swatch={<span className="w-3 h-3 rounded-full border-2 border-rose-500 bg-sky-400" />} label="Kritinis objektas (ligoninė, vanduo…)" />
      <Row swatch={<span className="w-6 h-[3px] rounded bg-blue-400" />} label="110 kV magistralė" />
      <Row swatch={<span className="w-6 h-[2px] rounded bg-sky-400/70" />} label="10 kV magistralė" />
      <Row swatch={<span className="w-6 h-px bg-sky-500/60" />} label="10 kV linija per TP" />
      <Row swatch={<span className="w-6 h-[2px] rounded bg-red-500" />} label="Pažeista atkarpa" />
    </section>

    <section>
      <SectionTitle>Klientų kreipiniai</SectionTitle>
      <Row swatch={<span className="w-2 h-2 rounded-full bg-amber-400" />} label="Atviras kreipinys" />
      <Row swatch={<span className="w-2 h-2 rounded-full bg-slate-500" />} label="Įvykdytas" />
    </section>

    <section>
      <SectionTitle>Būsena</SectionTitle>
      <Row swatch={<span className="w-2.5 h-2.5 rounded-full bg-red-500" />} label="Gedimas (skaitikliai)" />
      <Row swatch={<span className="w-2.5 h-2.5 rounded-full bg-amber-500" />} label="Tikėtinas (kreipiniai)" />
      <Row swatch={<span className="w-2.5 h-2.5 rounded-full bg-teal-400" />} label="Įtampa grįžo, laukia patvirt." />
      <Row swatch={<span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />} label="Uždaryta (patvirtinta)" />
      <Row swatch={<span className="w-3.5 h-3.5 rounded-full border-2 border-orange-400" />} label="P2 prioritetas" />
      <Row swatch={<span className="w-3.5 h-3.5 rounded-full border-2 border-white" />} label="P1 prioritetas" />
    </section>

    <section>
      <SectionTitle>Gedimų zonos</SectionTitle>
      <div className="h-2 rounded bg-gradient-to-r from-red-500/15 via-red-500/35 to-red-500/60 border border-red-900/60" />
      <div className="flex justify-between text-[10px] text-slate-500 mt-1">
        <span>1 gedimas</span>
        <span>12+</span>
      </div>
      <div className="text-[10px] text-slate-500 mt-1">Savivaldybės pagal aktyvių gedimų skaičių</div>
    </section>

    <section>
      <SectionTitle>Brigados</SectionTitle>
      <Row swatch={<span className="storm-crew-pin legend free">🚚</span>} label="Laisva brigada" />
      <Row swatch={<span className="storm-crew-pin legend busy enroute">🚚</span>} label="Važiuoja į objektą" />
      <Row swatch={<span className="storm-crew-pin legend busy onsite">🚚</span>} label="Dirba objekte" />
      <Row swatch={<span className="w-5 border-t-2 border-dashed border-cyan-400" />} label="Planuojamas maršrutas" />
      <Row swatch={<span className="w-5 border-t-2 border-amber-400" />} label="Išsiųstas maršrutas" />
    </section>

    {synthetic && (
      <section className="border-t border-[#1a2740] pt-3">
        <label className="flex items-start gap-2.5 text-[12px] text-slate-300 cursor-pointer">
          <input type="checkbox" checked={synthetic.enabled} onChange={e => synthetic.onChange(e.target.checked)} className="storm-checkbox mt-0.5" />
          <span>
            Sintetiniai papildymai
            <span className="block text-[10px] text-slate-500 leading-snug">
              Audra Utenos, Kauno, Panevėžio, Vilniaus, Alytaus, Šiaulių ir Klaipėdos apskrityse (~30k gedimo taškų), ~150 brigadų ir papildomi kreipiniai (SYN-) demonstracijai
            </span>
          </span>
        </label>
      </section>
    )}

    {schematicNote && <p className="text-[10px] leading-snug text-slate-500 border-t border-[#1a2740] pt-3">{schematicNote}</p>}
  </aside>
);
