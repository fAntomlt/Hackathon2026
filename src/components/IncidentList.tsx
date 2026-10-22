import React, { useState } from 'react';
import {
  Incident,
  IncidentStatus,
} from '../types/grid';
import {
  AlertTriangle,
  Clock,
  Users,
  Building2,
  ShieldAlert,
  CheckCircle,
  Truck,
  Sparkles,
  ChevronRight,
  Filter,
} from 'lucide-react';

interface IncidentListProps {
  incidents: Incident[];
  selectedIncident: Incident | null;
  onSelectIncident: (incident: Incident) => void;
}

export const IncidentList: React.FC<IncidentListProps> = ({
  incidents,
  selectedIncident,
  onSelectIncident,
}) => {
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'RESTORED'>('ALL');

  const filteredIncidents = incidents.filter(inc => {
    if (statusFilter === 'ACTIVE') return inc.status !== 'Restored' && inc.status !== 'Closed';
    if (statusFilter === 'RESTORED') return inc.status === 'Restored' || inc.status === 'Closed';
    return true;
  });

  const getStatusBadge = (status: IncidentStatus) => {
    switch (status) {
      case 'Detected':
        return 'bg-red-500/20 text-red-400 border-red-500/40';
      case 'Investigating':
      case 'Inspection dispatched':
        return 'bg-amber-500/20 text-amber-400 border-amber-500/40';
      case 'Act submitted':
        return 'bg-blue-500/20 text-blue-400 border-blue-500/40 font-bold';
      case 'Crew assigned':
      case 'Assigned to Brigade':
        return 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40';
      case 'Assigned to Contractor':
        return 'bg-indigo-500/20 text-indigo-400 border-indigo-500/40';
      case 'Repair in progress':
        return 'bg-purple-500/20 text-purple-400 border-purple-500/40 animate-pulse';
      case 'Restored':
      case 'Closed':
        return 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40';
      default:
        return 'bg-slate-700 text-slate-300 border-slate-600';
    }
  };

  const getSeverityBadge = (severity: Incident['severity']) => {
    switch (severity) {
      case 'CRITICAL':
        return 'bg-rose-950/80 text-rose-300 border-rose-800 font-bold';
      case 'HIGH':
        return 'bg-amber-950/80 text-amber-300 border-amber-800 font-semibold';
      case 'MEDIUM':
        return 'bg-sky-950/80 text-sky-300 border-sky-800';
      default:
        return 'bg-slate-800 text-slate-400 border-slate-700';
    }
  };

  return (
    <div className="flex flex-col h-full bg-slate-900 border-r border-slate-800 select-none">
      {/* Header & Filter Tabs */}
      <div className="p-3 border-b border-slate-800 shrink-0 bg-slate-900/90">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-400" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-100 font-mono">
              Active Outages
            </h2>
          </div>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-slate-800 text-amber-400 font-semibold border border-slate-700">
            {incidents.length} Detected
          </span>
        </div>

        {/* Filter Tabs */}
        <div className="grid grid-cols-3 gap-1 bg-slate-950/80 p-0.5 rounded-lg border border-slate-800 text-[11px] font-mono">
          <button
            onClick={() => setStatusFilter('ALL')}
            className={`py-1 rounded text-center transition-all ${
              statusFilter === 'ALL'
                ? 'bg-slate-800 text-slate-100 font-semibold shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            All ({incidents.length})
          </button>
          <button
            onClick={() => setStatusFilter('ACTIVE')}
            className={`py-1 rounded text-center transition-all ${
              statusFilter === 'ACTIVE'
                ? 'bg-red-500/20 text-red-300 font-semibold border border-red-500/40 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Active ({incidents.filter(i => i.status !== 'Restored' && i.status !== 'Closed').length})
          </button>
          <button
            onClick={() => setStatusFilter('RESTORED')}
            className={`py-1 rounded text-center transition-all ${
              statusFilter === 'RESTORED'
                ? 'bg-emerald-500/20 text-emerald-300 font-semibold border border-emerald-500/40 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Restored ({incidents.filter(i => i.status === 'Restored' || i.status === 'Closed').length})
          </button>
        </div>
      </div>

      {/* Incident List Body */}
      <div className="flex-1 overflow-y-auto p-2 space-y-2">
        {filteredIncidents.length === 0 ? (
          <div className="p-6 text-center text-slate-500 font-mono text-xs">
            No incidents found for current filter.
          </div>
        ) : (
          filteredIncidents.map(inc => {
            const isSelected = selectedIncident?.id === inc.id;

            return (
              <div
                key={inc.id}
                onClick={() => onSelectIncident(inc)}
                className={`p-3 rounded-lg border transition-all cursor-pointer relative ${
                  isSelected
                    ? 'bg-slate-800/90 border-cyan-400 ring-2 ring-cyan-500/20 shadow-md'
                    : 'bg-slate-950/60 border-slate-800/80 hover:bg-slate-800/50 hover:border-slate-700'
                }`}
              >
                {/* Priority Rank Ribbon */}
                <div className="flex items-center justify-between mb-1.5">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`text-[10px] font-mono font-extrabold px-1.5 py-0.5 rounded ${
                        inc.rank === 1
                          ? 'bg-amber-400 text-slate-950 font-black'
                          : 'bg-slate-800 text-slate-300 border border-slate-700'
                      }`}
                    >
                      RANK #{inc.rank}
                    </span>
                    <span className="text-[10px] font-mono text-slate-400 font-medium">
                      {inc.id}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span
                      className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${getSeverityBadge(
                        inc.severity
                      )}`}
                    >
                      {inc.severity}
                    </span>
                    <span
                      className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${getStatusBadge(
                        inc.status
                      )}`}
                    >
                      {inc.status}
                    </span>
                  </div>
                </div>

                {/* Title & Location */}
                <h3 className="font-semibold text-xs text-slate-100 line-clamp-1 mb-1">
                  {inc.title}
                </h3>
                <div className="text-[11px] text-slate-400 font-mono mb-2 flex items-center justify-between">
                  <span>📍 {inc.location}</span>
                  <span className="text-cyan-400 text-[10px]">{inc.voltageLevel}</span>
                </div>

                {/* Metrics Grid */}
                <div className="grid grid-cols-2 gap-1.5 bg-slate-900/80 p-2 rounded border border-slate-800/80 text-[11px] font-mono mb-2">
                  <div className="flex items-center gap-1.5 text-slate-300">
                    <Users className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>
                      <strong className="text-slate-100 font-bold">
                        {inc.affectedCustomers.toLocaleString()}
                      </strong>{' '}
                      cust
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 text-slate-300">
                    <Building2 className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    <span>
                      <strong className="text-rose-400 font-bold">
                        {inc.criticalCustomersCount}
                      </strong>{' '}
                      critical
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 text-slate-300">
                    <Clock className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                    <span>
                      Duration: <strong>{inc.durationMinutes}m</strong>
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 text-slate-300">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>
                      AI Conf: <strong>{(inc.confidence * 100).toFixed(0)}%</strong>
                    </span>
                  </div>
                </div>

                {/* Crew and ETA footer */}
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 pt-1 border-t border-slate-800/60">
                  <div className="flex items-center gap-1">
                    <Truck className="w-3 h-3 text-cyan-400" />
                    <span>
                      {inc.assignedCrewId ? (
                        <span className="text-cyan-300 font-semibold">{inc.assignedCrewId}</span>
                      ) : (
                        <span className="text-slate-500">Unassigned</span>
                      )}
                    </span>
                  </div>

                  <div className="text-amber-400 font-semibold">
                    ETA: {inc.restorationEta}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
