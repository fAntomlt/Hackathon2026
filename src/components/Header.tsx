import React, { useState, useEffect } from 'react';
import { Zap, Play, Pause, RotateCcw, SkipForward, UploadCloud, Activity } from 'lucide-react';
import { SimulationStage } from '../types/grid';

export type DataMode = 'DEMO' | 'EXCEL';

interface HeaderProps {
  onOpenImport: () => void;
  onOpenTelemetryLog: () => void;
  dataMode: DataMode;
  onDataModeChange: (mode: DataMode) => void;
  isDatasetAvailable: boolean;
  // Date/time the dashboard is showing (replay cursor in data mode)
  dataTimeLabel?: string;
}

const STAGES: { stage: SimulationStage; label: string }[] = [
  { stage: 1, label: 'Įprasta' },
  { stage: 2, label: 'Vėtra' },
  { stage: 3, label: 'AI analizė' },
  { stage: 4, label: 'Prioritetai' },
  { stage: 5, label: 'Brigados' },
  { stage: 6, label: 'Atstatyta' },
];

export const Header: React.FC<HeaderProps> = ({
  onOpenImport,
  onOpenTelemetryLog,
  dataMode,
  onDataModeChange,
  isDatasetAvailable,
  dataTimeLabel,
}) => {
  const [clockTime, setClockTime] = useState<string>('');

  useEffect(() => {
    const updateTime = () =>
      setClockTime(new Date().toLocaleTimeString('lt-LT', { hour: '2-digit', minute: '2-digit' }));
    updateTime();
    const timer = setInterval(updateTime, 10_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <header className="h-14 bg-[#0a1120] border-b border-[#1a2740] px-4 flex items-center gap-6 z-30 shrink-0 select-none">
      {/* Brand */}
      <div className="flex items-center gap-2.5 shrink-0">
        <Zap className="w-6 h-6 text-sky-400 fill-sky-400/20" />
        <div className="leading-tight">
          <div className="font-semibold text-[15px] tracking-tight text-slate-100">Storm AI Commander</div>
          <div className="text-[10px] text-slate-500">Elektros tinklo audrų valdymas</div>
        </div>
      </div>

      <div className="h-7 w-px bg-[#1a2740]" />

      {/* Data source */}
      <nav className="flex items-center gap-1">
        {(['EXCEL', 'DEMO'] as const).map(mode => (
          <button
            key={mode}
            onClick={() => onDataModeChange(mode)}
            disabled={mode === 'EXCEL' && !isDatasetAvailable}
            className={`px-3.5 py-1.5 rounded-md text-[13px] transition-colors disabled:opacity-30 ${
              dataMode === mode
                ? 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/40 font-medium'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
            }`}
            title={mode === 'EXCEL' ? 'Skaitiklių įvykiai ir klientų kreipiniai iš Excel failų' : 'Surežisuotas 6 etapų demonstracinis scenarijus'}
          >
            {mode === 'EXCEL' ? 'Operacinis vaizdas' : 'Demo scenarijus'}
          </button>
        ))}
      </nav>

      {/* Data time + status */}
      <div className="ml-auto flex items-center gap-4">
        <div className="text-right leading-tight">
          <div className="text-[12px] font-mono text-slate-200">{dataTimeLabel ?? clockTime}</div>
          <div className="flex items-center justify-end gap-1.5 text-[10px] text-slate-500">
            <span className={`w-1.5 h-1.5 rounded-full ${dataMode === 'EXCEL' ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            {dataMode === 'EXCEL' ? 'Istorinių duomenų peržiūra' : 'Demonstracinis režimas'}
          </div>
        </div>
        <div className="h-7 w-px bg-[#1a2740]" />
        <button
          onClick={onOpenTelemetryLog}
          className="p-2 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/5"
          title="Skaitiklių telemetrijos žurnalas"
        >
          <Activity className="w-4 h-4" />
        </button>
        <button
          onClick={onOpenImport}
          className="p-2 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/5"
          title="Importuoti tinklo CSV"
        >
          <UploadCloud className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};

/** Demo scenario stage selector and playback (shown in the timeline bar under the map). */
export const DemoStageControls: React.FC<{
  currentStage: SimulationStage;
  isPlaying: boolean;
  onPlayToggle: () => void;
  onSelectStage: (stage: SimulationStage) => void;
  onNextStage: () => void;
  onReset: () => void;
}> = ({ currentStage, isPlaying, onPlayToggle, onSelectStage, onNextStage, onReset }) => (
  <div className="flex items-center gap-3 w-full">
    <button
      onClick={onPlayToggle}
      className={`w-9 h-9 shrink-0 rounded-md flex items-center justify-center border transition-colors ${
        isPlaying ? 'bg-sky-500 border-sky-400 text-slate-950' : 'bg-[#0f1a2e] border-[#22324f] text-slate-200 hover:border-sky-500/50'
      }`}
      title={isPlaying ? 'Pristabdyti' : 'Paleisti scenarijų'}
    >
      {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
    </button>
    <div className="flex-1 flex items-center">
      {STAGES.map((s, i) => {
        const reached = currentStage >= s.stage;
        return (
          <React.Fragment key={s.stage}>
            {i > 0 && <div className={`flex-1 h-px ${reached ? 'bg-sky-500/70' : 'bg-[#22324f]'}`} />}
            <button onClick={() => onSelectStage(s.stage)} className="flex flex-col items-center gap-1 px-1 group">
              <span
                className={`w-3 h-3 rounded-full border-2 transition-colors ${
                  currentStage === s.stage
                    ? 'bg-sky-400 border-sky-300 ring-4 ring-sky-500/20'
                    : reached
                    ? 'bg-sky-600 border-sky-600'
                    : 'bg-[#0f1a2e] border-[#334766] group-hover:border-sky-500/60'
                }`}
              />
              <span className={`text-[10px] whitespace-nowrap ${currentStage === s.stage ? 'text-sky-300 font-medium' : 'text-slate-500'}`}>
                {s.stage}. {s.label}
              </span>
            </button>
          </React.Fragment>
        );
      })}
    </div>
    <button
      onClick={onNextStage}
      disabled={currentStage >= 6}
      className="p-2 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/5 disabled:opacity-30"
      title="Kitas etapas"
    >
      <SkipForward className="w-4 h-4" />
    </button>
    <button onClick={onReset} className="p-2 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/5" title="Iš pradžių">
      <RotateCcw className="w-4 h-4" />
    </button>
  </div>
);
