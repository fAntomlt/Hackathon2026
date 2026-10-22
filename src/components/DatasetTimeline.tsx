import React from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { DatasetDay, formatClock } from '../engine/datasetEngine';

interface DatasetTimelineProps {
  days: DatasetDay[];
  selectedDate: string;
  onSelectDate: (date: string) => void;
  cursorMs: number;
  onCursorChange: (ms: number) => void;
  isPlaying: boolean;
  onPlayToggle: () => void;
  onJumpToPeak: () => void;
}

const DAY_MINUTES = 24 * 60;
const STEP_MINUTES = 5;

/** Day picker + time-of-day replay slider for the Excel data mode. */
export const DatasetTimeline: React.FC<DatasetTimelineProps> = ({
  days,
  selectedDate,
  onSelectDate,
  cursorMs,
  onCursorChange,
  isPlaying,
  onPlayToggle,
  onJumpToPeak,
}) => {
  const day = days.find(d => d.date === selectedDate);
  const minuteOfDay = day ? Math.round((cursorMs - day.startMs) / 60_000) : 0;

  return (
    <div className="flex items-center gap-2 bg-[#0f172a] p-1 rounded-lg border border-slate-800">
      <select
        value={selectedDate}
        onChange={e => onSelectDate(e.target.value)}
        className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-xs font-mono text-slate-200"
        title="Diena"
      >
        {days.map(d => (
          <option key={d.date} value={d.date}>
            {d.date} · {d.outageSignals > 0 ? `${d.outageSignals} sign.` : 'be signalų'} · {d.complaints} kreip.
          </option>
        ))}
      </select>

      <input
        type="range"
        min={0}
        max={DAY_MINUTES - 1}
        step={STEP_MINUTES}
        value={minuteOfDay}
        onChange={e => day && onCursorChange(day.startMs + Number(e.target.value) * 60_000)}
        className="w-32 lg:w-48 accent-amber-400"
        title="Laikas dienoje"
      />
      <span className="text-xs font-mono font-bold text-amber-400 w-11 text-center">{formatClock(cursorMs)}</span>

      <button
        onClick={onPlayToggle}
        className={`p-1.5 rounded transition-all ${
          isPlaying ? 'bg-amber-500 text-slate-950 hover:bg-amber-400' : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
        }`}
        title={isPlaying ? 'Pristabdyti' : 'Pergroti dieną'}
      >
        {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
      </button>
      <button
        onClick={onJumpToPeak}
        className="p-1.5 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800"
        title="Peršokti į daugiausiai aktyvių gedimų momentą"
      >
        <RotateCcw className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
