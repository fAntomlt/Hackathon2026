import React from 'react';
import { Pause, Play, Crosshair } from 'lucide-react';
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
const TICK_HOURS = [0, 3, 6, 9, 12, 15, 18, 21, 24];

/** Replay bar for the Excel data mode: play, day picker and a time-of-day scrubber with hour ticks. */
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
  const pct = (minuteOfDay / (DAY_MINUTES - 1)) * 100;

  return (
    <div className="flex items-center gap-3 w-full">
      <button
        onClick={onPlayToggle}
        className={`w-9 h-9 shrink-0 rounded-md flex items-center justify-center border transition-colors ${
          isPlaying ? 'bg-sky-500 border-sky-400 text-slate-950' : 'bg-[#0f1a2e] border-[#22324f] text-slate-200 hover:border-sky-500/50'
        }`}
        title={isPlaying ? 'Pristabdyti' : 'Pergroti dieną'}
      >
        {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
      </button>

      <select
        value={selectedDate}
        onChange={e => onSelectDate(e.target.value)}
        className="h-9 shrink-0 bg-[#0f1a2e] border border-[#22324f] rounded-md px-2 text-[12px] font-mono text-slate-200 focus:outline-none focus:border-sky-500/60"
        title="Diena (⚡ – yra skaitiklių signalų)"
      >
        {days.map(d => (
          <option key={d.date} value={d.date}>
            {d.date}
            {d.outageSignals > 0 ? ' ⚡' : ''}
          </option>
        ))}
      </select>

      {/* Scrubber */}
      <div className="relative flex-1 h-10 px-1">
        <div
          className="absolute -top-0.5 -translate-x-1/2 text-[10px] font-mono font-semibold text-sky-300 pointer-events-none"
          style={{ left: `calc(${pct}% )` }}
        >
          {formatClock(cursorMs)}
        </div>
        <input
          type="range"
          min={0}
          max={DAY_MINUTES - 1}
          step={STEP_MINUTES}
          value={minuteOfDay}
          onChange={e => day && onCursorChange(day.startMs + Number(e.target.value) * 60_000)}
          className="storm-timeline absolute inset-x-0 top-3 w-full"
          title="Laikas dienoje"
        />
        <div className="absolute inset-x-1 top-7 flex justify-between pointer-events-none">
          {TICK_HOURS.map(h => (
            <span key={h} className="text-[9px] font-mono text-slate-500 w-0 flex justify-center">
              {String(h).padStart(2, '0')}:00
            </span>
          ))}
        </div>
      </div>

      <button
        onClick={onJumpToPeak}
        className="h-9 shrink-0 px-2.5 rounded-md border border-[#22324f] bg-[#0f1a2e] text-[11px] text-slate-300 hover:text-slate-100 hover:border-sky-500/50 flex items-center gap-1.5"
        title="Peršokti į daugiausiai aktyvių gedimų momentą"
      >
        <Crosshair className="w-3.5 h-3.5 text-red-400" />
        Pikas
      </button>
    </div>
  );
};
