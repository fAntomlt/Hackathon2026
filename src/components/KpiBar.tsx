import React from 'react';
import { OperationalKPIs } from '../types/grid';

interface KpiBarProps {
  kpis: OperationalKPIs;
  stormFront?: string[]; // regions; defaults to the demo scenario's front
}

export const KpiBar: React.FC<KpiBarProps> = ({ kpis, stormFront }) => {
  return (
    <div className="bg-[#0b1220] border-b border-slate-800/80 px-4 py-2 flex items-center justify-between text-xs font-mono select-none overflow-x-auto shrink-0">
      <div className="flex items-center gap-6 text-slate-300">
        {/* Active Outages */}
        <div className="flex items-center gap-2">
          <span className="text-slate-500 uppercase tracking-wider text-[11px]">Avarijos:</span>
          <span className={`font-bold tabular-nums text-sm ${kpis.activeOutages > 0 ? 'text-red-400' : 'text-emerald-400'}`}>
            {kpis.activeOutages}
          </span>
        </div>

        {/* Unserved Customers */}
        <div className="flex items-center gap-2">
          <span className="text-slate-500 uppercase tracking-wider text-[11px]">Atsijungę vartotojai:</span>
          <span className={`font-bold tabular-nums text-sm ${kpis.customersWithoutPower > 0 ? 'text-amber-400' : 'text-slate-300'}`}>
            {kpis.customersWithoutPower.toLocaleString()}
          </span>
        </div>

        {/* Critical Facilities */}
        <div className="flex items-center gap-2">
          <span className="text-slate-500 uppercase tracking-wider text-[11px]">Kritiniai objektai:</span>
          <span className={`font-bold tabular-nums text-sm ${kpis.criticalFacilitiesAffected > 0 ? 'text-rose-400' : 'text-slate-400'}`}>
            {kpis.criticalFacilitiesAffected}
            <span className="text-[10px] font-normal text-slate-400 ml-1">
              {kpis.criticalFacilitiesAffected > 0 ? '(Ligoninė, Vanduo)' : ''}
            </span>
          </span>
        </div>

        {/* Restored */}
        <div className="flex items-center gap-2">
          <span className="text-slate-500 uppercase tracking-wider text-[11px]">Atstatyta:</span>
          <span className="font-bold tabular-nums text-sm text-emerald-400">
            {kpis.estimatedCustomersRestored.toLocaleString()}
          </span>
        </div>

        {/* Available Brigades */}
        <div className="flex items-center gap-2">
          <span className="text-slate-500 uppercase tracking-wider text-[11px]">Budinčios brigados:</span>
          <span className="font-bold tabular-nums text-sm text-cyan-400">
            {kpis.availableCrews} <span className="text-slate-500 font-normal">/ {kpis.totalCrews}</span>
          </span>
        </div>
      </div>

      <div className="text-[11px] text-slate-400 hidden lg:flex items-center gap-2">
        <span>
          Vėtros frontas:{' '}
          <strong>{(stormFront ?? ['Jonava', 'Molėtai', 'Švenčionėliai']).join(' · ') || '—'}</strong>
        </span>
      </div>
    </div>
  );
};
