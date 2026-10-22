import React, { useState } from 'react';
import {
  Incident,
  PriorityWeights,
  Crew,
} from '../types/grid';
import {
  Sparkles,
  Sliders,
  AlertCircle,
  Truck,
  CheckCircle,
  Building2,
  Users,
  Clock,
  ArrowRight,
  HelpCircle,
  RefreshCw,
  Zap,
} from 'lucide-react';
import {
  calculateIncidentPriorityScore,
  recommendBestCrew,
  generateRankComparison,
} from '../engine/priorityEngine';

interface RestorationAdvisorProps {
  incidents: Incident[];
  selectedIncident: Incident | null;
  weights: PriorityWeights;
  onUpdateWeights: (weights: PriorityWeights) => void;
  crews: Crew[];
  onDispatchCrew: (incidentId: string, crewId: string) => void;
}

export const RestorationAdvisor: React.FC<RestorationAdvisorProps> = ({
  incidents,
  selectedIncident,
  weights,
  onUpdateWeights,
  crews,
  onDispatchCrew,
}) => {
  const [showWeightSliders, setShowWeightSliders] = useState(false);
  const [isGeneratingAiBrief, setIsGeneratingAiBrief] = useState(false);
  const [aiExplanation, setAiExplanation] = useState<string | null>(null);

  // If an incident is selected, focus on it; otherwise, default to Priority #1
  const activeIncident = selectedIncident || incidents.find(i => i.rank === 1) || incidents[0];

  if (!activeIncident) {
    return (
      <div className="p-6 text-center text-slate-500 font-mono text-xs">
        No active restoration incidents to analyze.
      </div>
    );
  }

  const runnerUpIncident = incidents.find(i => i.rank === activeIncident.rank + 1) || incidents[0];
  const { totalScore, components } = calculateIncidentPriorityScore(activeIncident, weights);
  const { bestCrew, reason: crewReason } = recommendBestCrew(activeIncident, crews);
  const comparisonText = generateRankComparison(activeIncident, runnerUpIncident, weights);

  const handleFetchAiBriefing = async () => {
    setIsGeneratingAiBrief(true);
    setAiExplanation(null);

    try {
      const res = await fetch('/api/ai/advisor-explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          incident: activeIncident,
          allIncidents: incidents,
          weights,
          telemetryContext: activeIncident.telemetryEvidence,
        }),
      });

      const data = await res.json();
      if (data.explanation) {
        setAiExplanation(data.explanation);
      } else {
        setAiExplanation(activeIncident.explanation || 'Root cause and restoration analysis generated.');
      }
    } catch (err) {
      console.warn('AI Advisor call failed, using local model:', err);
      setAiExplanation(activeIncident.explanation || 'Root cause and restoration analysis generated.');
    } finally {
      setIsGeneratingAiBrief(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-slate-900 border-l border-slate-800 select-none overflow-y-auto">
      {/* Top Banner */}
      <div className="p-3 border-b border-slate-800 bg-slate-900/90 shrink-0">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-1 rounded-md bg-amber-500/20 text-amber-400">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-100 font-mono">
                AI Restoration Advisor
              </h2>
              <p className="text-[10px] text-slate-400 font-mono">
                Multi-Criteria Decision Analysis (MCDA)
              </p>
            </div>
          </div>

          <button
            onClick={() => setShowWeightSliders(!showWeightSliders)}
            className={`p-1.5 rounded-lg border text-xs font-mono flex items-center gap-1 transition-all ${
              showWeightSliders
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
            }`}
            title="Configure Priority Weights"
          >
            <Sliders className="w-3.5 h-3.5" />
            <span className="text-[10px]">Weights</span>
          </button>
        </div>

        {/* Configurable Weights Sliders Drawer */}
        {showWeightSliders && (
          <div className="mt-3 p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2 text-[11px] font-mono animate-fadeIn">
            <div className="flex justify-between items-center text-slate-300 text-[10px] font-semibold border-b border-slate-800 pb-1">
              <span>CRITERIA WEIGHT CONFIGURATION</span>
              <button
                onClick={() =>
                  onUpdateWeights({
                    customerWeight: 35,
                    criticalWeight: 30,
                    durationWeight: 15,
                    effortWeight: 10,
                    confidenceWeight: 10,
                  })
                }
                className="text-cyan-400 hover:underline"
              >
                Reset Default
              </button>
            </div>

            <div>
              <div className="flex justify-between text-slate-400 text-[10px]">
                <span>Customer Impact</span>
                <span className="text-amber-400 font-bold">{weights.customerWeight}%</span>
              </div>
              <input
                type="range"
                min="10"
                max="60"
                value={weights.customerWeight}
                onChange={e =>
                  onUpdateWeights({ ...weights, customerWeight: Number(e.target.value) })
                }
                className="w-full accent-amber-400 h-1 bg-slate-800 rounded"
              />
            </div>

            <div>
              <div className="flex justify-between text-slate-400 text-[10px]">
                <span>Critical Infrastructure</span>
                <span className="text-rose-400 font-bold">{weights.criticalWeight}%</span>
              </div>
              <input
                type="range"
                min="10"
                max="60"
                value={weights.criticalWeight}
                onChange={e =>
                  onUpdateWeights({ ...weights, criticalWeight: Number(e.target.value) })
                }
                className="w-full accent-rose-400 h-1 bg-slate-800 rounded"
              />
            </div>

            <div>
              <div className="flex justify-between text-slate-400 text-[10px]">
                <span>Outage Duration</span>
                <span className="text-indigo-400 font-bold">{weights.durationWeight}%</span>
              </div>
              <input
                type="range"
                min="5"
                max="30"
                value={weights.durationWeight}
                onChange={e =>
                  onUpdateWeights({ ...weights, durationWeight: Number(e.target.value) })
                }
                className="w-full accent-indigo-400 h-1 bg-slate-800 rounded"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1 text-[10px] text-slate-500">
              <div>Effort: {weights.effortWeight}%</div>
              <div>Confidence: {weights.confidenceWeight}%</div>
            </div>
          </div>
        )}
      </div>

      {/* Active Incident Restoration Recommendation Card */}
      <div className="p-3 space-y-3 flex-1">
        {/* Priority Rank Banner */}
        <div className="p-3 rounded-xl bg-gradient-to-r from-amber-950/40 via-slate-900 to-slate-900 border border-amber-500/40 relative overflow-hidden">
          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-extrabold bg-amber-400 text-slate-950 tracking-wider">
                  PRIORITY #{activeIncident.rank}
                </span>
                <span className="text-[10px] font-mono text-slate-400 font-bold">
                  {activeIncident.id}
                </span>
              </div>
              <h3 className="text-sm font-bold text-slate-100">{activeIncident.title}</h3>
              <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                📍 {activeIncident.location}
              </p>
            </div>

            {/* Priority Score Gauge */}
            <div className="text-right">
              <div className="text-2xl font-black font-mono text-amber-400">
                {activeIncident.priorityScore}
              </div>
              <div className="text-[9px] uppercase font-mono text-slate-400">Priority Score</div>
            </div>
          </div>

          {/* Quick Metrics */}
          <div className="grid grid-cols-3 gap-2 mt-3 pt-2 border-t border-slate-800/80 text-[11px] font-mono">
            <div className="bg-slate-950/60 p-2 rounded border border-slate-800">
              <div className="text-[9px] text-slate-400 uppercase">Customers</div>
              <div className="text-xs font-bold text-slate-100 flex items-center gap-1 mt-0.5">
                <Users className="w-3 h-3 text-amber-400" />
                {activeIncident.affectedCustomers.toLocaleString()}
              </div>
            </div>

            <div className="bg-slate-950/60 p-2 rounded border border-slate-800">
              <div className="text-[9px] text-slate-400 uppercase">Critical Fac.</div>
              <div className="text-xs font-bold text-rose-400 flex items-center gap-1 mt-0.5">
                <Building2 className="w-3 h-3 text-rose-400" />
                {activeIncident.criticalCustomersCount}
              </div>
            </div>

            <div className="bg-slate-950/60 p-2 rounded border border-slate-800">
              <div className="text-[9px] text-slate-400 uppercase">Confidence</div>
              <div className="text-xs font-bold text-emerald-400 flex items-center gap-1 mt-0.5">
                <Sparkles className="w-3 h-3 text-emerald-400" />
                {(activeIncident.confidence * 100).toFixed(0)}%
              </div>
            </div>
          </div>
        </div>

        {/* Suggested Dispatcher Action */}
        <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2">
          <div className="text-[10px] font-mono uppercase font-bold text-cyan-400 flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5" />
            Recommended Dispatch Protocol
          </div>
          <p className="text-xs text-slate-200 leading-relaxed font-sans">
            {activeIncident.recommendedAction}
          </p>
          <div className="text-[10px] text-slate-400 font-mono pt-1 border-t border-slate-800 flex items-center justify-between">
            <span>Inferred Fault: <strong>{activeIncident.inferredFailureAsset}</strong></span>
            <span>Est. Effort: {activeIncident.restorationEffortHours} hrs</span>
          </div>
        </div>

        {/* Why this ranks above alternatives */}
        <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 text-[11px] font-mono space-y-1">
          <div className="text-[10px] font-bold text-amber-400 uppercase flex items-center gap-1">
            <HelpCircle className="w-3 h-3" />
            Ranking Rationale
          </div>
          <p className="text-slate-300 leading-normal text-[11px] font-sans">
            {comparisonText}
          </p>
        </div>

        {/* AI-Assisted Crew Recommendation & 1-Click Dispatch */}
        <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="text-[10px] font-mono uppercase font-bold text-cyan-400 flex items-center gap-1.5">
              <Truck className="w-3.5 h-3.5" />
              AI Crew Recommendation
            </div>
            {bestCrew && (
              <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-cyan-950 border border-cyan-800 text-cyan-300">
                ETA: {bestCrew.estimatedTravelTimeMinutes}m
              </span>
            )}
          </div>

          {bestCrew ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between p-2 rounded bg-slate-900 border border-slate-800 text-[11px] font-mono">
                <div>
                  <div className="font-bold text-slate-100">{bestCrew.name}</div>
                  <div className="text-[10px] text-slate-400">Callsign: {bestCrew.callSign} • {bestCrew.currentLocation}</div>
                </div>
                <div className="text-right">
                  <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400 text-[10px] font-bold">
                    AVAILABLE
                  </span>
                </div>
              </div>
              <p className="text-[10px] text-slate-400 font-sans italic">{crewReason}</p>

              {activeIncident.status !== 'Restored' && (
                <button
                  onClick={() => onDispatchCrew(activeIncident.id, bestCrew.id)}
                  disabled={activeIncident.assignedCrewId === bestCrew.id}
                  className="w-full py-2 px-3 rounded-lg bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-slate-950 font-bold font-mono text-xs flex items-center justify-center gap-2 shadow-md transition-all disabled:opacity-50"
                >
                  <Truck className="w-4 h-4" />
                  {activeIncident.assignedCrewId === bestCrew.id
                    ? 'Crew Already Dispatched'
                    : `Dispatch ${bestCrew.callSign} to ${activeIncident.id}`}
                </button>
              )}
            </div>
          ) : (
            <div className="text-[11px] text-slate-400 font-mono">
              All field repair brigades currently deployed on high-voltage assignments.
            </div>
          )}
        </div>

        {/* Gemini-Powered Operational Briefing Generator */}
        <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2">
          <div className="flex items-center justify-between">
            <div className="text-[10px] font-mono uppercase font-bold text-amber-400 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              Gemini Restoration Briefing
            </div>
            <button
              onClick={handleFetchAiBriefing}
              disabled={isGeneratingAiBrief}
              className="text-[10px] font-mono text-amber-400 hover:text-amber-300 flex items-center gap-1 transition-all disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${isGeneratingAiBrief ? 'animate-spin' : ''}`} />
              {isGeneratingAiBrief ? 'Analyzing...' : 'Generate Brief'}
            </button>
          </div>

          {isGeneratingAiBrief ? (
            <div className="py-4 text-center text-slate-400 font-mono text-xs space-y-1">
              <div className="animate-pulse">Consulting Gemini 3.8 Flash & SCADA telemetry...</div>
            </div>
          ) : aiExplanation ? (
            <div className="text-xs text-slate-200 font-sans leading-relaxed whitespace-pre-line p-2.5 rounded bg-slate-900 border border-slate-800">
              {aiExplanation}
            </div>
          ) : (
            <div className="text-[11px] text-slate-400 font-sans leading-normal">
              Click &ldquo;Generate Brief&rdquo; to query Gemini 3.8 Flash for a complete 3-part operational root cause analysis, hospital risk evaluation, and step-by-step sectionalizing safety protocol.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
