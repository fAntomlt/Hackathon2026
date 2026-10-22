import React from 'react';
import {
  Crew,
  Incident,
} from '../types/grid';
import {
  Truck,
  MapPin,
  Clock,
  Wrench,
  CheckCircle2,
  AlertCircle,
  Radio,
  ChevronRight,
} from 'lucide-react';

interface CrewDispatchPanelProps {
  crews: Crew[];
  incidents: Incident[];
  onAssignCrew: (incidentId: string, crewId: string) => void;
  onSelectCrewLocation?: (lat: number, lng: number) => void;
}

export const CrewDispatchPanel: React.FC<CrewDispatchPanelProps> = ({
  crews,
  incidents,
  onAssignCrew,
  onSelectCrewLocation,
}) => {
  const getStatusColor = (status: Crew['status']) => {
    switch (status) {
      case 'AVAILABLE':
        return 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40';
      case 'EN_ROUTE':
        return 'bg-amber-500/20 text-amber-400 border-amber-500/40 animate-pulse';
      case 'ON_SITE':
        return 'bg-purple-500/20 text-purple-400 border-purple-500/40';
      case 'OFF_DUTY':
        return 'bg-slate-800 text-slate-500 border-slate-700';
    }
  };

  const activeIncidents = incidents.filter(i => i.status !== 'Restored' && i.status !== 'Closed');

  return (
    <div className="flex flex-col h-full bg-slate-900 border-l border-slate-800 select-none overflow-y-auto">
      {/* Header */}
      <div className="p-3 border-b border-slate-800 bg-slate-900/90 shrink-0">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-1 rounded-md bg-cyan-500/20 text-cyan-400">
              <Truck className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-100 font-mono">
                Field Repair Brigades
              </h2>
              <p className="text-[10px] text-slate-400 font-mono">
                Simulated Transit Times & Qualified Crews
              </p>
            </div>
          </div>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-cyan-400 border border-slate-700">
            {crews.filter(c => c.status === 'AVAILABLE').length} Available
          </span>
        </div>
      </div>

      {/* Note on simulated times */}
      <div className="px-3 py-2 bg-amber-950/30 border-b border-amber-900/40 text-[10px] font-mono text-amber-300/90 flex items-center gap-1.5">
        <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
        <span>Simulated travel times account for storm road conditions and tree clearance obstacles.</span>
      </div>

      {/* Crew Cards */}
      <div className="p-3 space-y-3 flex-1">
        {crews.map(crew => {
          const assignedInc = incidents.find(i => i.id === crew.assignedIncidentId);

          return (
            <div
              key={crew.id}
              className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 hover:border-slate-700 transition-all space-y-2"
            >
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-slate-100">{crew.name}</span>
                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-800 text-cyan-400 border border-slate-700">
                      {crew.callSign}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400 font-mono flex items-center gap-1 mt-0.5">
                    <MapPin className="w-3 h-3 text-cyan-400" />
                    <span>{crew.currentLocation}</span>
                  </div>
                </div>

                <span className={`text-[9px] font-mono px-2 py-0.5 rounded border ${getStatusColor(crew.status)} font-bold`}>
                  {crew.status}
                </span>
              </div>

              {/* Qualifications Chips */}
              <div className="flex flex-wrap gap-1">
                {crew.qualifications.map((q, idx) => (
                  <span
                    key={idx}
                    className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-900 text-slate-300 border border-slate-800"
                  >
                    {q}
                  </span>
                ))}
              </div>

              {/* Status and Travel Metrics */}
              <div className="grid grid-cols-2 gap-2 p-2 rounded bg-slate-900 border border-slate-800 text-[10px] font-mono text-slate-300">
                <div className="flex items-center gap-1">
                  <Clock className="w-3 h-3 text-amber-400" />
                  <span>Est. Travel: <strong>{crew.estimatedTravelTimeMinutes}m</strong></span>
                </div>
                <div className="flex items-center gap-1">
                  <Wrench className="w-3 h-3 text-cyan-400" />
                  <span>Est. Fix: <strong>{crew.estimatedRepairDurationMinutes}m</strong></span>
                </div>
                <div className="col-span-2 text-slate-400 flex items-center gap-1">
                  <Radio className="w-3 h-3 text-indigo-400" />
                  <span>Radio: {crew.contactFreq}</span>
                </div>
              </div>

              {/* Current Assignment or Manual Dispatch Select */}
              <div className="pt-1 border-t border-slate-800/80">
                {crew.status === 'AVAILABLE' ? (
                  <div className="flex items-center gap-2">
                    <select
                      className="flex-1 bg-slate-900 border border-slate-800 text-slate-200 text-xs rounded px-2 py-1.5 font-mono focus:outline-none focus:border-cyan-500"
                      defaultValue=""
                      onChange={e => {
                        if (e.target.value) {
                          onAssignCrew(e.target.value, crew.id);
                        }
                      }}
                    >
                      <option value="" disabled>
                        Assign to incident...
                      </option>
                      {activeIncidents.map(inc => (
                        <option key={inc.id} value={inc.id}>
                          {inc.id} - {inc.title.slice(0, 32)}...
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span className="text-slate-400">Assignment:</span>
                    <span className="text-amber-400 font-bold">
                      {assignedInc ? `${assignedInc.id} (${assignedInc.location})` : crew.assignedIncidentId}
                    </span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
