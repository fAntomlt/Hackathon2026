import React, { useState } from 'react';
import { Check, ChevronDown, ChevronUp, ShieldCheck, Zap, ZapOff, Minus } from 'lucide-react';
import { Incident } from '../types/grid';
import {
  FaultPoint,
  FieldStatus,
  FIELD_STATUS_LABEL,
  POINT_KIND_LABEL,
  POINT_STATE_LABEL,
  PointState,
} from '../engine/faultClosure';

const STATE_STYLE: Record<PointState, string> = {
  OPEN: 'text-red-300 bg-red-500/10 border-red-500/30',
  AWAITING_FIELD: 'text-teal-300 bg-teal-500/10 border-teal-500/30',
  AWAITING_TELEMETRY: 'text-amber-300 bg-amber-500/10 border-amber-500/30',
  AWAITING_DISPATCHER: 'text-amber-300 bg-amber-500/10 border-amber-500/30',
  CLOSED: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30',
};

const TelemetryIcon: React.FC<{ point: FaultPoint }> = ({ point }) =>
  point.telemetry === 'RESTORED' ? (
    <span title={`Įtampa grįžo ${point.telemetryAt?.slice(11, 16) ?? ''}`}><Zap className="w-3.5 h-3.5 text-emerald-400" /></span>
  ) : point.telemetry === 'OUTAGE' ? (
    <span title="Skaitikliai rodo, kad įtampos nėra"><ZapOff className="w-3.5 h-3.5 text-red-400" /></span>
  ) : (
    <span title="Telemetrijos nėra"><Minus className="w-3.5 h-3.5 text-slate-500" /></span>
  );

const PointRow: React.FC<{
  point: FaultPoint;
  onReport: (pointId: string, status: FieldStatus, manualClose?: boolean) => void;
}> = ({ point, onReport }) => {
  const [open, setOpen] = useState(false);
  const state = point.state ?? 'OPEN';
  const fieldOk = point.field === 'FIXED' || point.field === 'NO_DAMAGE';
  return (
    <div className="py-1.5 border-b border-[#1a2740] last:border-0">
      <div className="flex items-center gap-2 cursor-pointer" onClick={() => setOpen(v => !v)}>
        <TelemetryIcon point={point} />
        <div className="flex-1 min-w-0">
          <div className="text-[11px] text-slate-200 truncate font-sans" title={point.name}>
            {point.role === 'PRIMARY' && <span className="text-sky-300 font-semibold">● </span>}
            {point.name}
          </div>
          <div className="text-[9.5px] text-slate-500">
            {POINT_KIND_LABEL[point.kind]} · lauke: {FIELD_STATUS_LABEL[point.field ?? 'NOT_CHECKED'].toLowerCase()}
            {point.fieldSource ? ` (${point.fieldSource})` : ''}
          </div>
        </div>
        <span className={`shrink-0 px-1.5 py-0.5 rounded border text-[9.5px] ${STATE_STYLE[state]}`} title={point.reason}>
          {POINT_STATE_LABEL[state]}
        </span>
      </div>
      {open && state !== 'CLOSED' && (
        <div className="mt-1.5 pl-5 space-y-1">
          <div className="text-[10px] text-slate-500 font-sans">{point.reason}</div>
          <div className="flex flex-wrap gap-1">
            {(['FIXED', 'NO_DAMAGE', 'DAMAGE_FOUND'] as FieldStatus[]).map(st => (
              <button
                key={st}
                onClick={() => onReport(point.id, st)}
                className={`px-1.5 py-0.5 rounded border text-[10px] ${
                  point.field === st ? 'border-sky-500/60 text-sky-200 bg-sky-500/10' : 'border-[#22324f] text-slate-300 hover:border-[#334766]'
                }`}
              >
                {FIELD_STATUS_LABEL[st]}
              </button>
            ))}
            {fieldOk && point.telemetry !== 'RESTORED' && (
              <button
                onClick={() => onReport(point.id, point.field!, true)}
                className="px-1.5 py-0.5 rounded border border-amber-500/40 text-amber-200 text-[10px] hover:bg-amber-500/10"
                title="Telemetrija atstatymo nepatvirtina – uždaroma tik dispečerio sprendimu"
              >
                Uždaryti rankiniu būdu
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * Fault points of an incident and their closure state. Each point is validated on its own;
 * repairing the primary point doesn't close downstream points.
 */
export const FaultPointsView: React.FC<{
  incident: Incident;
  onReport: (pointId: string, status: FieldStatus, manualClose?: boolean) => void;
}> = ({ incident, onReport }) => {
  const [showAll, setShowAll] = useState(false);
  const points = incident.faultPoints ?? [];
  if (!points.length) return null;
  const closure = incident.closure;
  const primary = points.filter(p => p.role === 'PRIMARY');
  const downstream = points.filter(p => p.role === 'DOWNSTREAM');
  // Field confirmation for points the meters already show as energised: each is still its own check
  const energisedUnconfirmed = downstream.filter(p => p.state === 'AWAITING_FIELD');
  const shown = showAll ? downstream : downstream.slice(0, 5);

  return (
    <div className="p-2 rounded-lg bg-[#090f1b] border border-[#1a2740] space-y-1">
      <div className="flex items-center justify-between text-[10px] uppercase font-bold">
        <span className="text-slate-400 flex items-center gap-1">
          <ShieldCheck className="w-3.5 h-3.5 text-sky-400" />
          Gedimo taškai
        </span>
        <span className="text-slate-500 font-mono normal-case">
          uždaryta {closure?.closed ?? 0}/{closure?.total ?? points.length}
          {closure && closure.awaiting > 0 ? ` · laukia ${closure.awaiting}` : ''}
        </span>
      </div>
      <div className="h-1 rounded bg-slate-800 overflow-hidden">
        <div className="h-full bg-emerald-500" style={{ width: `${((closure?.closed ?? 0) / points.length) * 100}%` }} />
      </div>

      {primary.map(p => (
        <PointRow key={p.id} point={p} onReport={onReport} />
      ))}
      {downstream.length > 0 && (
        <>
          <div className="pt-1 text-[9.5px] uppercase tracking-wider text-slate-500">Žemiau esantys taškai ({downstream.length})</div>
          {shown.map(p => (
            <PointRow key={p.id} point={p} onReport={onReport} />
          ))}
          {downstream.length > 5 && (
            <button onClick={() => setShowAll(v => !v)} className="text-[10px] text-sky-400 hover:text-sky-300 flex items-center gap-0.5">
              {showAll ? 'Rodyti mažiau' : `Rodyti visus (${downstream.length})`}
              {showAll ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          )}
          {energisedUnconfirmed.length > 0 && (
            <button
              onClick={() => energisedUnconfirmed.forEach(p => onReport(p.id, 'NO_DAMAGE'))}
              className="w-full mt-1 py-1 rounded border border-teal-500/40 text-teal-200 text-[10px] hover:bg-teal-500/10 flex items-center justify-center gap-1"
              title="Brigada patikrino taškus, kuriuose skaitikliai rodo grįžusią įtampą. Kiekvienas taškas uždaromas tik su savo telemetrija."
            >
              <Check className="w-3 h-3" />
              Brigada patikrino taškus su grįžusia įtampa ({energisedUnconfirmed.length})
            </button>
          )}
        </>
      )}
      <div className="text-[9.5px] text-slate-500 font-sans leading-snug pt-0.5">
        Taškas uždaromas automatiškai tik turint telemetriją ir lauko patvirtinimą. Pagrindinio taško remontas kitų taškų neuždaro.
      </div>
    </div>
  );
};
