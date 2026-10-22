import React from 'react';
import { AlertTriangle, Users, Zap, Box, Truck, CheckCircle2, CloudLightning } from 'lucide-react';
import { OperationalKPIs } from '../types/grid';

export interface KpiExtras {
  p1: number;
  p2: number;
  openPoints: number; // fault points of active incidents not yet closed
  safetyEscalations: number;
  awaitingConfirmation: number; // all fault points either closed or waiting for evidence
  faultedFeeders: number;
  totalFeeders: number;
  faultedStations: number; // substations + transformers
  totalStations: number;
}

interface KpiBarProps {
  kpis: OperationalKPIs;
  extras?: KpiExtras;
  stormFront?: string[]; // regions; defaults to the demo scenario's front
}

type Tone = 'red' | 'amber' | 'sky' | 'emerald' | 'slate';

const TONE: Record<Tone, { icon: string; value: string; card: string }> = {
  red: { icon: 'text-red-400', value: 'text-red-400', card: 'border-red-500/40 bg-gradient-to-br from-red-500/10 to-transparent' },
  amber: { icon: 'text-amber-400', value: 'text-slate-100', card: 'border-[#1a2740]' },
  sky: { icon: 'text-sky-400', value: 'text-slate-100', card: 'border-[#1a2740]' },
  emerald: { icon: 'text-emerald-400', value: 'text-slate-100', card: 'border-[#1a2740]' },
  slate: { icon: 'text-slate-400', value: 'text-slate-100', card: 'border-[#1a2740]' },
};

const Kpi: React.FC<{
  icon: React.ElementType;
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  tone: Tone;
  title?: string;
}> = ({ icon: Icon, label, value, sub, tone, title }) => (
  <div className={`flex-1 min-w-[150px] flex items-center gap-3 px-3.5 py-2.5 rounded-lg border bg-[#0b1322] ${TONE[tone].card}`} title={title}>
    <Icon className={`w-6 h-6 shrink-0 ${TONE[tone].icon}`} strokeWidth={1.6} />
    <div className="min-w-0 leading-tight">
      <div className="text-[11px] text-slate-400 truncate">{label}</div>
      <div className={`text-[22px] font-semibold tabular-nums ${TONE[tone].value}`}>{value}</div>
      {sub && <div className="text-[10px] text-slate-500 truncate">{sub}</div>}
    </div>
  </div>
);

export const KpiBar: React.FC<KpiBarProps> = ({ kpis, extras, stormFront }) => {
  const front = stormFront ?? ['Jonava', 'Molėtai', 'Švenčionėliai'];
  return (
    <div className="flex gap-2.5 px-3 py-2.5 bg-[#070c17] border-b border-[#1a2740] overflow-x-auto shrink-0 select-none">
      <Kpi
        icon={AlertTriangle}
        tone={kpis.activeOutages > 0 ? 'red' : 'emerald'}
        label={extras ? 'Gedimo taškai' : 'Aktyvūs gedimai'}
        value={extras ? extras.openPoints.toLocaleString('lt-LT') : kpis.activeOutages}
        title="Atviri gedimo taškai (relės, linijos, TP, klientų taškai) ir gedimai (incidentai) eilėje"
        sub={
          extras ? (
            <>
              {kpis.activeOutages.toLocaleString('lt-LT')} ged. · <span className="text-red-400">P1 {extras.p1}</span> · <span className="text-orange-300">P2 {extras.p2}</span>
              {extras.safetyEscalations > 0 && <span className="text-red-300"> · ⚠ {extras.safetyEscalations}</span>}
              {extras.awaitingConfirmation > 0 && <span className="text-teal-300"> · laukia patv. {extras.awaitingConfirmation}</span>}
            </>
          ) : undefined
        }
      />
      <Kpi icon={Users} tone="amber" label="Be elektros" value={kpis.customersWithoutPower.toLocaleString('lt-LT')} sub="vartotojų" />
      {extras && (
        <>
          <Kpi icon={Zap} tone="sky" label="Pažeistos 10 kV linijos" value={extras.faultedFeeders} sub={`iš ${extras.totalFeeders.toLocaleString('lt-LT')}`} />
          <Kpi
            icon={Box}
            tone="sky"
            label="Pažeistos pastotės / TP"
            value={extras.faultedStations}
            sub={`iš ${extras.totalStations.toLocaleString('lt-LT')}`}
          />
        </>
      )}
      <Kpi
        icon={Truck}
        tone="sky"
        label="Brigados"
        value={
          <>
            {kpis.totalCrews - kpis.availableCrews}
            <span className="text-slate-500 text-base"> / {kpis.totalCrews}</span>
          </>
        }
        sub={`dirba · laisvos ${kpis.availableCrews}`}
      />
      <Kpi
        icon={CheckCircle2}
        tone="emerald"
        label="Atstatyta"
        value={kpis.estimatedCustomersRestored.toLocaleString('lt-LT')}
        sub={kpis.averageRestorationTimeHours ? `vid. ${kpis.averageRestorationTimeHours} h` : 'vartotojų'}
      />
      <Kpi
        icon={CloudLightning}
        tone="slate"
        label="Audros frontas"
        value={<span className="text-[15px] font-medium">{front.slice(0, 2).join(', ') || '—'}</span>}
        sub={front.length > 2 ? `+${front.length - 2} regionai` : kpis.criticalFacilitiesAffected ? `kritiniai objektai: ${kpis.criticalFacilitiesAffected}` : 'pagal aktyvius gedimus'}
        title={front.join(', ')}
      />
    </div>
  );
};
