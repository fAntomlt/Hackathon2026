import React from 'react';
import {
  SimulationStage,
} from '../types/grid';
import {
  SIMULATION_STAGE_INFOS,
} from '../engine/simulationScenarios';
import {
  Play,
  Pause,
  RotateCcw,
  SkipForward,
  CloudLightning,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Compass,
} from 'lucide-react';

interface SimulationTimelineProps {
  currentStage: SimulationStage;
  onSelectStage: (stage: SimulationStage) => void;
  isPlaying: boolean;
  onPlayToggle: () => void;
  onNextStage: () => void;
  onReset: () => void;
}

export const SimulationTimeline: React.FC<SimulationTimelineProps> = ({
  currentStage,
  onSelectStage,
  isPlaying,
  onPlayToggle,
  onNextStage,
  onReset,
}) => {
  const stageInfo = SIMULATION_STAGE_INFOS[currentStage];

  const stages: SimulationStage[] = [1, 2, 3, 4, 5, 6];

  return (
    <div className="bg-slate-900 border-t border-slate-800 p-2.5 shrink-0 select-none font-mono">
      {/* Timeline Scrubber Line */}
      <div className="flex items-center justify-between mb-2 gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-100">
          <CloudLightning className="w-4 h-4 text-amber-400" />
          <span className="uppercase tracking-wider text-[11px]">Storm Timeline Scrubber</span>
        </div>

        <div className="flex items-center gap-2 text-[10px] text-slate-400">
          <span className="font-semibold text-amber-400">{stageInfo.title}</span>
          <span>•</span>
          <span className="text-slate-300">{stageInfo.subtitle}</span>
        </div>
      </div>

      {/* Scrubber Nodes */}
      <div className="relative flex items-center justify-between gap-1 my-2 px-2">
        <div className="absolute left-6 right-6 top-1/2 -translate-y-1/2 h-0.5 bg-slate-800 z-0" />

        {stages.map(st => {
          const isPassed = st < currentStage;
          const isCurrent = st === currentStage;

          return (
            <button
              key={st}
              onClick={() => onSelectStage(st)}
              className={`relative z-10 flex flex-col items-center group transition-all`}
            >
              <div
                className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold border transition-all ${
                  isCurrent
                    ? 'bg-amber-400 text-slate-950 border-amber-300 ring-4 ring-amber-500/30 scale-110 shadow-lg'
                    : isPassed
                    ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                    : 'bg-slate-800 text-slate-400 border-slate-700 hover:border-slate-500 hover:text-slate-200'
                }`}
              >
                {isPassed ? '✓' : st}
              </div>
              <span
                className={`text-[9px] mt-1 hidden sm:inline ${
                  isCurrent ? 'text-amber-300 font-bold' : 'text-slate-500'
                }`}
              >
                Stage {st}
              </span>
            </button>
          );
        })}
      </div>

      {/* Stage Key Event Log Chips */}
      <div className="mt-2 pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2 overflow-x-auto text-[10px]">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-slate-500 uppercase text-[9px] font-bold">Stage Telemetry:</span>
          {stageInfo.keyEvents.slice(0, 3).map((event, idx) => (
            <span
              key={idx}
              className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-300 truncate max-w-sm"
            >
              {event}
            </span>
          ))}
        </div>

        <span className="text-[9px] text-slate-500 whitespace-nowrap">
          Lithuania Grid Storm Protocol 2026
        </span>
      </div>
    </div>
  );
};
