import React, { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';
import { Incident } from '../types/grid';
import {
  PriorityAssessment,
  PriorityClass,
  PriorityModelConfig,
  PRIORITY_CLASS_LABEL,
} from '../engine/priorityModel';

/** Small views for the priority model (Storm_AI_Commander_prioritetu_modelis.xlsx). */

export const PRIORITY_CLASS_STYLE: Record<PriorityClass, string> = {
  P1: 'bg-red-500/90 text-white',
  P2: 'bg-orange-500/85 text-white',
  P3: 'bg-amber-300/90 text-slate-950',
  P4: 'bg-slate-600 text-slate-100',
};

export const PriorityBadge: React.FC<{ priority?: PriorityAssessment; className?: string }> = ({ priority, className = '' }) =>
  priority ? (
    <span
      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold font-mono ${PRIORITY_CLASS_STYLE[priority.priorityClass]} ${className}`}
      title={`${priority.priorityClass} – ${PRIORITY_CLASS_LABEL[priority.priorityClass]} · balas ${priority.score}${
        priority.safetyEscalation ? ' · skubus saugos įvertinimas' : ''
      }`}
    >
      {priority.safetyEscalation && <AlertTriangle className="w-3 h-3" />}
      {priority.priorityClass}
    </span>
  ) : null;

/** P1–P4 counts of active incidents (sheet "Suvestine"); clicking a class filters the list. */
export const PrioritySummary: React.FC<{
  incidents: Incident[];
  filter: PriorityClass | null;
  onFilter: (cls: PriorityClass | null) => void;
}> = ({ incidents, filter, onFilter }) => {
  const active = incidents.filter(i => i.status !== 'Restored' && i.status !== 'Closed');
  const count = (cls: PriorityClass) => active.filter(i => i.priority?.priorityClass === cls).length;
  const escalations = active.filter(i => i.priority?.safetyEscalation).length;
  const tab = (key: PriorityClass | null, label: string, n: number, dot?: string) => (
    <button
      key={label}
      onClick={() => onFilter(key)}
      className={`flex-1 flex items-center justify-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-sans transition-colors ${
        filter === key ? 'bg-sky-500/15 text-sky-200 ring-1 ring-sky-500/40' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
      }`}
      title={key ? PRIORITY_CLASS_LABEL[key] : 'Visi aktyvūs gedimai'}
    >
      {dot && <span className={`w-2 h-2 rounded-sm ${dot}`} />}
      {label}
      <span className="font-mono text-slate-500">{n}</span>
    </button>
  );
  return (
    <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#0a111f] border border-[#1a2740]">
      {tab(null, 'Visi', active.length)}
      {tab('P1', 'P1', count('P1'), 'bg-red-500')}
      {tab('P2', 'P2', count('P2'), 'bg-orange-400')}
      {tab('P3', 'P3', count('P3'), 'bg-amber-200')}
      {tab('P4', 'P4', count('P4'), 'bg-slate-500')}
      {escalations > 0 && (
        <span className="flex items-center gap-0.5 px-1.5 text-[11px] text-red-400" title="Skubūs saugos įvertinimai">
          <AlertTriangle className="w-3 h-3" />
          {escalations}
        </span>
      )}
    </div>
  );
};

/** Score, class, recommended action and an expandable per-criterion breakdown. */
export const PriorityDetails: React.FC<{ priority: PriorityAssessment }> = ({ priority }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="p-2 rounded-lg bg-[#090f1b] border border-slate-800 space-y-1.5 text-[11px]">
      {priority.safetyEscalation && (
        <div className="flex items-center gap-1.5 px-2 py-1 rounded bg-red-500/15 border border-red-500/40 text-red-300 font-bold text-[10px] uppercase">
          <AlertTriangle className="w-3.5 h-3.5" />
          Skubus saugos įvertinimas
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-slate-200 font-semibold">{priority.action}</span>
        <button
          onClick={() => setOpen(v => !v)}
          className="shrink-0 flex items-center gap-0.5 text-[10px] text-cyan-400 hover:text-cyan-300"
        >
          Kodėl? {open ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        </button>
      </div>
      {open && (
        <div className="space-y-1 pt-1 border-t border-slate-800">
          {priority.criteria.map(c => (
            <div key={c.key} title={c.reason}>
              <div className="flex items-center justify-between text-[10px] font-mono">
                <span className="text-slate-400 truncate">
                  {c.label} <span className="text-slate-600">· {Math.round(c.weight * 100)}%</span>
                </span>
                <span className="text-slate-200 shrink-0">
                  {c.value} <span className="text-slate-500">→ +{c.contribution.toFixed(1)}</span>
                </span>
              </div>
              <div className="h-1 rounded bg-slate-800 overflow-hidden">
                <div
                  className={`h-full ${c.value >= 80 ? 'bg-red-500' : c.value >= 50 ? 'bg-amber-400' : 'bg-cyan-500'}`}
                  style={{ width: `${c.value}%` }}
                />
              </div>
              <div className="text-[9px] text-slate-500 truncate">{c.reason}</div>
            </div>
          ))}
          <div className="flex justify-between text-[10px] font-mono pt-1 border-t border-slate-800">
            <span className="text-slate-400">Balas</span>
            <span className="text-amber-300 font-bold">{priority.score}</span>
          </div>
        </div>
      )}
    </div>
  );
};

/** Weight sliders (percent); the model normalises weights, so the sum only needs to be > 0. */
export const PriorityWeightsEditor: React.FC<{
  model: PriorityModelConfig;
  excelModel: PriorityModelConfig;
  onChange: (model: PriorityModelConfig) => void;
}> = ({ model, excelModel, onChange }) => {
  const sum = Math.round(model.criteria.reduce((s, c) => s + c.weight, 0) * 100);
  const setWeight = (key: string, percent: number) =>
    onChange({ ...model, criteria: model.criteria.map(c => (c.key === key ? { ...c, weight: percent / 100 } : c)) });

  return (
    <div className="p-3 rounded-xl bg-[#0b1220] border border-amber-500/40 space-y-2 text-[10px] font-mono animate-fadeIn">
      <div className="flex items-center justify-between text-slate-200 font-bold">
        <span>
          Svoriai <span className={sum === 100 ? 'text-slate-500' : 'text-amber-400'}>Σ {sum}%</span>
        </span>
        <button
          onClick={() => onChange(excelModel)}
          className="text-amber-400 hover:text-amber-300 flex items-center gap-1"
          title={`Atstatyti: ${excelModel.source}`}
        >
          <RotateCcw className="w-3 h-3" /> Excel
        </button>
      </div>
      {model.criteria.map(c => (
        <div key={c.key} title={c.description}>
          <div className="flex justify-between text-slate-300 font-sans text-[11px]">
            <span>{c.label}</span>
            <span className="text-amber-300 font-bold font-mono">{Math.round(c.weight * 100)}%</span>
          </div>
          <input
            type="range"
            min="0"
            max="50"
            value={Math.round(c.weight * 100)}
            onChange={e => setWeight(c.key, Number(e.target.value))}
            className="w-full accent-amber-400 h-1 bg-slate-800 rounded cursor-pointer"
          />
        </div>
      ))}
      <div className="text-slate-500 font-sans">
        P1 ≥ {model.thresholds.P1} · P2 ≥ {model.thresholds.P2} · P3 ≥ {model.thresholds.P3} · sauga ≥ {model.safetyEscalationAt} → eskalacija
      </div>
    </div>
  );
};
