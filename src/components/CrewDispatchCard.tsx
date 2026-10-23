import React from 'react';
import { CheckCircle2, ListOrdered, Plus, Send, Truck, X } from 'lucide-react';
import { Crew, Incident } from '../types/grid';
import { CrewPlan, formatClockMs, formatDuration } from '../engine/crewRouting';
import { PriorityBadge } from './PriorityModelViews';

interface CrewDispatchCardProps {
  crew: Crew;
  plan: CrewPlan;
  incidentsById: Map<string, Incident>;
  nowMs: number;
  selectedIncident: Incident | null; // offered as "add selected"
  onRemoveStop: (incidentId: string) => void;
  onStopDone: (incidentId: string) => void; // crew confirms the stop's primary point
  onAddIncident: (incidentId: string) => void;
  onOptimize: () => void;
  onSend: () => void;
  onEdit: () => void;
  onFinish: () => void;
  onCancel: () => void;
  onClose?: () => void;
  // Inline block in the crews panel instead of a floating card
  embedded?: boolean;
  // Open incidents offered in the "add stop" picker (priority order)
  candidates?: Incident[];
  // Automatic dispatch: the plan comes from the dispatch (current job first); `manual` when the
  // dispatcher changed it. Stops finish on their own; "Grąžinti" returns to the automatic plan.
  auto?: {
    manual: boolean;
    currentIncidentId?: string;
    nowMs: number;
    current?: { incidentId: string; title: string; arriveMs: number; finishMs: number };
  };
}

/** Route of one crew: draft (being built on the map) or dispatched, with per-stop and total ETA. */
export const CrewDispatchCard: React.FC<CrewDispatchCardProps> = ({
  crew,
  plan,
  incidentsById,
  nowMs,
  selectedIncident,
  onRemoveStop,
  onStopDone,
  onAddIncident,
  onOptimize,
  onSend,
  onEdit,
  onFinish,
  onCancel,
  onClose,
  embedded = false,
  candidates = [],
  auto,
}) => {
  // Clock time, with the day when it falls after today (storm jobs run past midnight)
  const ref = new Date(auto?.nowMs ?? plan.startMs);
  const clock = (ms: number) => {
    const days = Math.round((new Date(ms).setHours(0, 0, 0, 0) - new Date(ref).setHours(0, 0, 0, 0)) / 86_400_000);
    return days > 0 ? `${formatClockMs(ms)} (+${days} d.)` : formatClockMs(ms);
  };
  const addable = candidates.filter(i => !plan.stops.some(s => s.incidentId === i.id) && i.id !== auto?.current?.incidentId);
  const done = !plan.isDraft && plan.stops.length > 0 && plan.stops.every(s => s.confirmed);
  const overdue = !plan.isDraft && !done && nowMs >= plan.finishMs;
  const remaining = plan.finishMs - (plan.isDraft ? plan.startMs : nowMs);
  const canAddSelected =
    plan.isDraft && selectedIncident && !plan.stops.some(s => s.incidentId === selectedIncident.id) && selectedIncident.status !== 'Restored';

  return (
    <div
      onMouseDown={e => e.stopPropagation()}
      onWheel={e => e.stopPropagation()}
      className={
        embedded
          ? `flex flex-col rounded-lg border text-[11px] font-mono ${plan.isDraft ? 'border-cyan-500/40 bg-cyan-500/[0.04]' : 'border-amber-500/30 bg-amber-500/[0.04]'}`
          : 'absolute top-14 left-3 z-[1000] w-80 max-h-[70%] flex flex-col bg-[#0f172a]/95 backdrop-blur-md border border-cyan-500/40 rounded-xl shadow-2xl text-[11px] font-mono'
      }
    >
      <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <Truck className="w-4 h-4 text-cyan-400" />
          <div>
            <div className="font-bold text-slate-100">{crew.callSign}</div>
            <div className="text-[10px] text-slate-500">
              {auto
                ? plan.isDraft
                  ? 'Keičiamas planas (nuo dabartinio darbo pabaigos)'
                  : auto.manual
                  ? 'Dispečerio planas'
                  : 'Automatinis planas'
                : plan.isDraft
                ? 'Naujas maršrutas'
                : done
                ? 'Visi objektai patvirtinti'
                : overdue
                ? 'Laukia patvirtinimo'
                : 'Maršrutas vykdomas'}
            </div>
          </div>
        </div>
        {onClose && (
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-100 rounded hover:bg-slate-800" title="Uždaryti">
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1.5">
        {/* Changing an automatic plan: the job in progress stays first and can't be removed */}
        {auto && plan.isDraft && auto.current && (
          <div className="flex items-start gap-2 opacity-80" title="Dabartinis darbas baigiamas, planas keičiamas nuo jo pabaigos">
            <span className="mt-0.5 w-4 h-4 shrink-0 rounded-full text-[9px] font-bold flex items-center justify-center bg-amber-400 text-slate-950">1</span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1 min-w-0">
                <PriorityBadge priority={incidentsById.get(auto.current.incidentId)?.priority} />
                <span className="text-slate-200 truncate" title={auto.current.title}>
                  {auto.current.title}
                </span>
              </div>
              <div className="text-[10px] text-amber-300">
                {auto.current.arriveMs > auto.nowMs ? `kelyje · atvyks ${clock(auto.current.arriveMs)}, ` : 'vykdoma · '}baigs {clock(auto.current.finishMs)}
              </div>
            </div>
          </div>
        )}
        {plan.stops.length === 0 && !(auto && plan.isDraft && auto.current) && (
          <div className="text-slate-500 font-sans">
            Pridėkite stoteles iš sąrašo žemiau arba spauskite gedimus žemėlapyje.
          </div>
        )}
        {plan.stops.map((s, i) => {
          const inc = incidentsById.get(s.incidentId);
          const stopDone = s.confirmed;
          return (
            <div key={s.incidentId} className="flex items-start gap-2">
              <span
                className={`mt-0.5 w-4 h-4 shrink-0 rounded-full text-[9px] font-bold flex items-center justify-center ${
                  stopDone ? 'bg-emerald-500 text-slate-950' : plan.isDraft ? 'bg-cyan-400 text-slate-950' : 'bg-amber-400 text-slate-950'
                }`}
              >
                {i + 1 + (auto && plan.isDraft && auto.current ? 1 : 0)}
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1 min-w-0">
                  <PriorityBadge priority={inc?.priority} />
                  <span className="text-slate-200 truncate" title={s.title}>
                    {s.title}
                  </span>
                </div>
                <div className="text-[10px] text-slate-500">
                  {auto && !plan.isDraft && s.incidentId === auto.currentIncidentId
                    ? s.arriveMs > auto.nowMs
                      ? <span className="text-amber-300">kelyje · atvyks {clock(s.arriveMs)}, baigs {clock(s.finishMs)}</span>
                      : <span className="text-amber-300">vykdoma · baigs {clock(s.finishMs)}{s.inspectionOnly ? ' · apžiūra' : ''}</span>
                    : s.restored
                    ? 'gedimas uždarytas'
                    : s.confirmed
                    ? 'brigada patvirtino'
                    : `kelias ${formatDuration(s.travelMinutes)} · ${clock(s.arriveMs)}–${clock(s.finishMs)}${
                        s.inspectionOnly ? ' · apžiūra' : ''
                      }`}
                </div>
              </div>
              {!auto && !plan.isDraft && !s.confirmed && (
                <button
                  onClick={() => onStopDone(s.incidentId)}
                  className="px-1.5 py-0.5 rounded bg-emerald-600/80 hover:bg-emerald-500 text-[10px] text-white shrink-0"
                  title="Brigada patvirtina pagrindinį tašką (relę / pastotę / TP). Kiti taškai tikrinami atskirai."
                >
                  Atlikta
                </button>
              )}
              {plan.isDraft && (
                <button onClick={() => onRemoveStop(s.incidentId)} className="p-0.5 text-slate-500 hover:text-red-400" title="Pašalinti">
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {plan.stops.length > 0 && (
        <div className="px-3 py-2 border-t border-slate-800 flex items-center justify-between">
          <span className="text-slate-400">{auto && !plan.isDraft ? 'Plano pabaiga' : 'Pašalinta iki'}</span>
          <span className="text-amber-300 font-bold text-xs">
            {clock(plan.finishMs)}
            {!done && <span className="text-slate-400 font-normal"> · {formatDuration(remaining / 60_000)}</span>}
          </span>
        </div>
      )}

      <div className="px-3 pb-3 pt-1 flex flex-wrap gap-1.5">
        {plan.isDraft ? (
          <>
            {addable.length > 0 && (
              <select
                value=""
                onChange={e => e.target.value && onAddIncident(e.target.value)}
                className="w-full mb-0.5 bg-[#0f1a2e] border border-[#22324f] rounded px-1.5 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-sky-500/60"
              >
                <option value="">+ Pridėti stotelę…</option>
                {addable.map(i => (
                  <option key={i.id} value={i.id}>
                    {i.priority?.priorityClass ?? ''} · {i.title} · {i.affectedCustomers} vart.
                  </option>
                ))}
              </select>
            )}
            {canAddSelected && (
              <button onClick={() => onAddIncident(selectedIncident!.id)} className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-1">
                <Plus className="w-3 h-3" /> Pasirinktą
              </button>
            )}
            {plan.stops.length > 1 && (
              <button onClick={onOptimize} className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-1" title="P1 pirmiausia, tada artimiausi">
                <ListOrdered className="w-3 h-3" /> Optimizuoti
              </button>
            )}
            <button
              onClick={onSend}
              disabled={plan.stops.length === 0 && !auto}
              className="ml-auto px-3 py-1 rounded bg-cyan-500 hover:bg-cyan-400 disabled:opacity-30 text-slate-950 font-bold flex items-center gap-1"
            >
              <Send className="w-3 h-3" /> {auto ? 'Patvirtinti' : 'Siųsti'}
            </button>
            <button onClick={onCancel} className="px-2 py-1 rounded text-slate-400 hover:text-slate-200">
              Atšaukti
            </button>
          </>
        ) : auto ? (
          <>
            <button onClick={onEdit} className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200" title="Pakeisti tolesnių darbų eilę (dabartinis darbas baigiamas)">
              Keisti planą
            </button>
            {auto.manual && (
              <button onClick={onCancel} className="ml-auto px-2 py-1 rounded text-slate-400 hover:text-cyan-300" title="Brigada vėl ima darbus automatiškai (P1 → P2 → P3)">
                Grąžinti automatinį
              </button>
            )}
          </>
        ) : (
          <>
            <button onClick={onEdit} className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200">
              Keisti
            </button>
            <button
              onClick={onFinish}
              className="ml-auto px-3 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold flex items-center gap-1"
              title="Grąžinti brigadą (nepatvirtinti objektai lieka atviri)"
            >
              <CheckCircle2 className="w-3 h-3" /> Grąžinti
            </button>
            <button onClick={onCancel} className="px-2 py-1 rounded text-slate-400 hover:text-red-300" title="Atšaukti maršrutą">
              Atšaukti
            </button>
          </>
        )}
      </div>
    </div>
  );
};
