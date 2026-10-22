import React, { useState, useEffect } from 'react';
import {
  Zap,
  Play,
  Pause,
  RotateCcw,
  SkipForward,
  UploadCloud,
  Activity,
  Sliders,
} from 'lucide-react';
import { SimulationStage } from '../types/grid';

export type DataMode = 'DEMO' | 'EXCEL';

interface HeaderProps {
  currentStage: SimulationStage;
  isPlaying: boolean;
  onPlayToggle: () => void;
  onSelectStage: (stage: SimulationStage) => void;
  onNextStage: () => void;
  onReset: () => void;
  onOpenImport: () => void;
  onOpenTelemetryLog: () => void;
  dataMode: DataMode;
  onDataModeChange: (mode: DataMode) => void;
  isDatasetAvailable: boolean;
  // Replaces the demo stage pills in Excel data mode.
  datasetControls?: React.ReactNode;
}

const STAGES: { stage: SimulationStage; label: string }[] = [
  { stage: 1, label: '1. Įprasta' },
  { stage: 2, label: '2. Vėtra' },
  { stage: 3, label: '3. AI Analizė' },
  { stage: 4, label: '4. Prioritetai' },
  { stage: 5, label: '5. Brigados' },
  { stage: 6, label: '6. Atstatyta' },
];

export const Header: React.FC<HeaderProps> = ({
  currentStage,
  isPlaying,
  onPlayToggle,
  onSelectStage,
  onNextStage,
  onReset,
  onOpenImport,
  onOpenTelemetryLog,
  dataMode,
  onDataModeChange,
  isDatasetAvailable,
  datasetControls,
}) => {
  const [clockTime, setClockTime] = useState<string>('');

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setClockTime(
        now.toLocaleTimeString('lt-LT', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
    };
    updateTime();
    const timer = setInterval(updateTime, 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <header className="h-14 bg-[#0a101d] border-b border-slate-800/80 px-4 flex items-center justify-between z-30 shrink-0 select-none">
      {/* Brand Zone */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-amber-400 flex items-center justify-center text-slate-950">
            <Zap className="w-4 h-4 fill-slate-950" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-extrabold text-sm tracking-wide text-slate-100">
                STORM <span className="text-amber-400">AI</span> COMMANDER
              </span>
              <span className="text-slate-400 text-xs hidden md:inline">
                · Elektros tinklo vėtros centras
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2">
      {/* Data source: scripted demo vs. imported Excel data */}
      <div className="flex items-center gap-1 bg-[#0f172a] p-1 rounded-lg border border-slate-800">
        {(['EXCEL', 'DEMO'] as const).map(mode => (
          <button
            key={mode}
            onClick={() => onDataModeChange(mode)}
            disabled={mode === 'EXCEL' && !isDatasetAvailable}
            className={`px-2.5 py-1 rounded text-xs font-mono transition-all disabled:opacity-30 ${
              dataMode === mode
                ? 'bg-cyan-400 text-slate-950 font-bold shadow-sm'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
            title={mode === 'EXCEL' ? 'Skaitiklių įvykiai ir klientų kreipiniai iš Excel failų' : 'Surežisuotas 6 etapų demonstracinis scenarijus'}
          >
            {mode === 'EXCEL' ? 'Tikri duomenys' : 'Demo'}
          </button>
        ))}
      </div>

      {dataMode === 'EXCEL' ? (
        datasetControls
      ) : (
      /* Scenario Stage Pills (Clean, minimal, 1-click) */
      <div className="flex items-center gap-1 bg-[#0f172a] p-1 rounded-lg border border-slate-800">
        {STAGES.map(s => {
          const isCurrent = currentStage === s.stage;
          return (
            <button
              key={s.stage}
              onClick={() => onSelectStage(s.stage)}
              className={`px-2.5 py-1 rounded text-xs font-mono transition-all ${
                isCurrent
                  ? 'bg-amber-400 text-slate-950 font-bold shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              {s.label}
            </button>
          );
        })}

        <div className="h-4 w-px bg-slate-800 mx-1" />

        {/* Play / Pause */}
        <button
          onClick={onPlayToggle}
          className={`p-1.5 rounded transition-all ${
            isPlaying
              ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
          }`}
          title={isPlaying ? 'Pristabdyti simuliaciją' : 'Paleisti automatinę vėtros eigą'}
        >
          {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
        </button>

        {/* Next Stage Button */}
        <button
          onClick={onNextStage}
          disabled={currentStage >= 6}
          className="p-1.5 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800 disabled:opacity-30 disabled:hover:bg-transparent"
          title="Kitas simuliacijos etapas"
        >
          <SkipForward className="w-3.5 h-3.5" />
        </button>

        {/* Reset */}
        <button
          onClick={onReset}
          className="p-1.5 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800"
          title="Atstatyti į pradinę būseną"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>
      )}
      </div>

      {/* Right Controls: Telemetry & Import */}
      <div className="flex items-center gap-2">
        <span className="text-xs font-mono text-slate-400 hidden xl:inline">
          {clockTime} EET
        </span>

        <button
          onClick={onOpenTelemetryLog}
          className="px-2.5 py-1.5 rounded-lg text-xs font-mono text-slate-300 hover:text-white hover:bg-slate-800/80 border border-slate-800 flex items-center gap-1.5 transition-colors"
          title="Atverti skaitiklių telemetrijos žurnalą"
        >
          <Activity className="w-3.5 h-3.5 text-cyan-400" />
          <span className="hidden sm:inline">Telemetrija</span>
        </button>

        <button
          onClick={onOpenImport}
          className="px-2.5 py-1.5 rounded-lg text-xs font-mono text-slate-300 hover:text-white hover:bg-slate-800/80 border border-slate-800 flex items-center gap-1.5 transition-colors"
          title="Įkelti CSV tinklo failą"
        >
          <UploadCloud className="w-3.5 h-3.5 text-amber-400" />
          <span className="hidden sm:inline">Importuoti</span>
        </button>
      </div>
    </header>
  );
};
