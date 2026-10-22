import React, { useState } from 'react';
import {
  TelemetrySignal,
  TelemetryEventType,
} from '../types/grid';
import {
  X,
  Activity,
  Filter,
  Download,
  AlertTriangle,
  Zap,
  Radio,
} from 'lucide-react';

interface TelemetryLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  telemetrySignals: TelemetrySignal[];
}

export const TelemetryLogModal: React.FC<TelemetryLogModalProps> = ({
  isOpen,
  onClose,
  telemetrySignals,
}) => {
  const [filterType, setFilterType] = useState<string>('ALL');

  if (!isOpen) return null;

  const filtered = telemetrySignals.filter(s => {
    if (filterType === 'ALL') return true;
    return s.eventType === filterType;
  });

  const getEventBadge = (type: TelemetryEventType) => {
    switch (type) {
      case 'POWER_DOWN':
        return 'bg-red-500/20 text-red-400 border-red-500/50';
      case 'VOLTAGE_MISSING':
        return 'bg-amber-500/20 text-amber-400 border-amber-500/50';
      case 'POWER_UP':
        return 'bg-emerald-500/20 text-emerald-400 border-emerald-500/50';
      case 'VOLTAGE_NORMAL':
        return 'bg-sky-500/20 text-sky-400 border-sky-500/50';
      case 'COMMUNICATION_LOST':
        return 'bg-slate-700 text-slate-400 border-slate-600';
    }
  };

  const handleExportCsv = () => {
    const header = 'id,timestamp,meterId,eventType,voltageV,frequencyHz,rssi,rawPayload\n';
    const rows = filtered
      .map(
        s =>
          `${s.id},${s.timestamp},${s.meterId},${s.eventType},${s.voltageV},${s.frequencyHz || ''},${s.rssi || ''},"${s.rawPayload || ''}"`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `storm_telemetry_export_${new Date().toISOString().slice(0, 19)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="fixed inset-0 z-[2000] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 select-none animate-fadeIn font-mono">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-4xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden text-xs">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 bg-slate-950/80 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-cyan-500/20 text-cyan-400">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-100 uppercase tracking-wider">
                Raw Smart Meter Telemetry Stream
              </h2>
              <p className="text-[11px] text-slate-400">
                Live Last-Gasp & Voltage Quality Ingest Feed
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleExportCsv}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 flex items-center gap-1.5 transition-colors"
              title="Atsisiųsti telemetrijos duomenis CSV formatu"
            >
              <Download className="w-3.5 h-3.5 text-cyan-400" />
              <span>Eksportuoti CSV</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-all"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="p-3 border-b border-slate-800 bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[10px] text-slate-400 uppercase font-semibold mr-1 flex items-center gap-1">
              <Filter className="w-3 h-3" /> Event Filter:
            </span>
            {['ALL', 'POWER_DOWN', 'VOLTAGE_MISSING', 'POWER_UP', 'VOLTAGE_NORMAL', 'COMMUNICATION_LOST'].map(t => (
              <button
                key={t}
                onClick={() => setFilterType(t)}
                className={`px-2 py-1 rounded text-[10px] transition-all ${
                  filterType === t
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-bold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t.replace('_', ' ')}
              </button>
            ))}
          </div>

          <span className="text-[10px] text-slate-400">
            Showing {filtered.length} of {telemetrySignals.length} events
          </span>
        </div>

        {/* Table Body */}
        <div className="flex-1 overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-slate-950 text-[10px] text-slate-400 uppercase sticky top-0 border-b border-slate-800">
              <tr>
                <th className="py-2.5 px-3">Timestamp (EET)</th>
                <th className="py-2.5 px-3">Meter ID</th>
                <th className="py-2.5 px-3">Event Type</th>
                <th className="py-2.5 px-3">Voltage</th>
                <th className="py-2.5 px-3">Freq</th>
                <th className="py-2.5 px-3">RSSI</th>
                <th className="py-2.5 px-3">Payload Telegram</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-[11px]">
              {filtered.map(signal => (
                <tr key={signal.id} className="hover:bg-slate-800/40 transition-colors">
                  <td className="py-2 px-3 text-slate-400">
                    {new Date(signal.timestamp).toLocaleTimeString('en-GB')}
                  </td>
                  <td className="py-2 px-3 font-bold text-slate-200">{signal.meterId}</td>
                  <td className="py-2 px-3">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold border ${getEventBadge(
                        signal.eventType
                      )}`}
                    >
                      {signal.eventType}
                    </span>
                  </td>
                  <td className="py-2 px-3 text-slate-300">
                    <span className={signal.voltageV < 100 ? 'text-red-400 font-bold' : 'text-emerald-400'}>
                      {signal.voltageV.toFixed(1)} V
                    </span>
                  </td>
                  <td className="py-2 px-3 text-slate-400">
                    {signal.frequencyHz ? `${signal.frequencyHz.toFixed(2)} Hz` : '—'}
                  </td>
                  <td className="py-2 px-3 text-slate-400">
                    {signal.rssi ? `${signal.rssi} dBm` : '—'}
                  </td>
                  <td className="py-2 px-3 text-slate-400 truncate max-w-xs font-mono text-[10px]">
                    {signal.rawPayload || 'STANDARD_TELEGRAM'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-slate-800 bg-slate-950/80 flex items-center justify-between shrink-0">
          <span className="text-[10px] text-slate-500">
            Note: Missing communication alone is separated from confirmed power down signals.
          </span>
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
          >
            Close Feed
          </button>
        </div>
      </div>
    </div>
  );
};
