import React, { useEffect, useState } from 'react';
import {
  Incident,
  Crew,
  Contractor,
  InspectionAct,
  OperationalKPIs,
} from '../types/grid';
import {
  Sparkles,
  Truck,
  Users,
  Building2,
  Clock,
  Zap,
  CheckCircle2,
  FileText,
  Building,
  Search,
  AlertTriangle,
  Phone,
  Radio,
  Wrench,
  Award,
  ChevronDown,
  ChevronUp,
  Send,
  RefreshCw,
  Sliders,
  RotateCcw,
  ClipboardCheck,
} from 'lucide-react';
import { recommendBestCrew } from '../engine/priorityEngine';
import { PriorityClass, PriorityModelConfig } from '../engine/priorityModel';
import { PriorityBadge, PriorityDetails, PrioritySummary, PriorityWeightsEditor } from './PriorityModelViews';
import { InspectionActModal } from './InspectionActModal';
import { FaultPointsView } from './FaultPointsView';
import { FieldStatus } from '../engine/faultClosure';
import { CrewDistance, formatDuration } from '../engine/crewRouting';
import { WorkReport, reportsToCsv } from '../engine/workReports';
import { WorkReportModal, reportClock } from './WorkReportModal';

interface UnifiedOperationsPanelProps {
  incidents: Incident[];
  selectedIncident: Incident | null;
  onSelectIncident: (incident: Incident) => void;
  priorityModel: PriorityModelConfig;
  excelPriorityModel: PriorityModelConfig;
  onUpdatePriorityModel: (model: PriorityModelConfig) => void;
  crews: Crew[];
  contractors: Contractor[];
  onDispatchInspection: (incidentId: string, crewId: string) => void;
  onSubmitInspectionAct: (incidentId: string) => void;
  onAssignToContractor: (incidentId: string, contractorId: string) => void;
  onAssignToBrigade: (incidentId: string, crewId: string) => void;
  onStartRepair: (incidentId: string) => void;
  onCompleteRestoration: (incidentId: string) => void;
  onFieldReport: (pointId: string, status: FieldStatus, manualClose?: boolean) => void;
  // Route block shown in each crew's card (build / dispatched route)
  renderCrewRoute?: (crewId: string) => React.ReactNode;
  // Nearest available crew to an incident, by distance
  recommendCrew?: (incident: Incident) => CrewDistance | undefined;
  // Switches to the crews tab and scrolls to this crew (crew clicked on the map)
  focusCrewRequest?: { crewId: string; nonce: number } | null;
  // Finished jobs' crew reports (newest first) and the replay time they are read at
  workReports?: WorkReport[];
  reportsRefMs?: number;
  // Data mode: automatic (crews take jobs P1 → P2 → P3 on their own) or manual task assignment
  dispatchMode?: { auto: boolean; onChange: (auto: boolean) => void };
  kpis: OperationalKPIs;
}

/** Queue rows rendered at once (a storm has thousands of incidents). */
const QUEUE_ROWS = 150;
/** Crew cards rendered per "show more" step. */
const CREW_PAGE = 20;

export const UnifiedOperationsPanel: React.FC<UnifiedOperationsPanelProps> = ({
  incidents,
  selectedIncident,
  onSelectIncident,
  priorityModel,
  excelPriorityModel,
  onUpdatePriorityModel,
  crews,
  contractors,
  onDispatchInspection,
  onSubmitInspectionAct,
  onAssignToContractor,
  onAssignToBrigade,
  onStartRepair,
  onCompleteRestoration,
  onFieldReport,
  renderCrewRoute,
  recommendCrew,
  focusCrewRequest,
  dispatchMode,
  workReports = [],
  reportsRefMs = Date.now(),
  kpis,
}) => {
  const auto = Boolean(dispatchMode?.auto);
  const [activeTab, setActiveTab] = useState<'priority' | 'resources' | 'reports' | 'ai'>('priority');
  // Work reports: crew filter and the report open in the modal
  const [reportCrew, setReportCrew] = useState<string>('ALL');
  const [openReport, setOpenReport] = useState<WorkReport | null>(null);
  const reportsByIncident = new Map(workReports.map(r => [r.incidentId, r]));
  const reportsPerCrew = new Map<string, number>();
  workReports.forEach(r => reportsPerCrew.set(r.crewId, (reportsPerCrew.get(r.crewId) ?? 0) + 1));
  const [classFilter, setClassFilter] = useState<PriorityClass | null>(null);

  useEffect(() => {
    if (!focusCrewRequest) return;
    setActiveTab('resources');
    setResourceSubTab('crews');
    setCrewFilter('ALL');
    // Wait for the tab to render before scrolling
    requestAnimationFrame(() =>
      document.getElementById(`crew-card-${focusCrewRequest.crewId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    );
  }, [focusCrewRequest]);
  const [resourceSubTab, setResourceSubTab] = useState<'crews' | 'contractors'>('crews');
  const [crewFilter, setCrewFilter] = useState<'ALL' | 'AVAILABLE' | 'BUSY'>('ALL');
  const [crewLimit, setCrewLimit] = useState(CREW_PAGE);
  const [expandedCrewId, setExpandedCrewId] = useState<string | null>(null);
  const [isActModalOpen, setIsActModalOpen] = useState(false);
  const [isWeightsConfigOpen, setIsWeightsConfigOpen] = useState(false);
  const [selectedContractorForDecision, setSelectedContractorForDecision] = useState<string>(contractors[0]?.id || '');
  const [selectedBrigadeForDecision, setSelectedBrigadeForDecision] = useState<string>(
    crews.find(c => c.status === 'AVAILABLE')?.id || crews[0]?.id || ''
  );

  // Gemini Briefing
  const [isGeneratingAiBrief, setIsGeneratingAiBrief] = useState(false);
  const [aiBriefing, setAiBriefing] = useState<string | null>(null);

  // Copilot Chat
  const [chatInput, setChatInput] = useState('');
  const [chatMessages, setChatMessages] = useState<Array<{ sender: 'user' | 'ai'; text: string }>>([
    {
      sender: 'ai',
      text: 'Sveiki, dispečeri. Sistema stebi avarijų apžiūros aktus ir rangovų SLA. Galite klausti apie defektus, rangovų techniką arba prioriteto parinkimą.',
    },
  ]);
  const [isChatLoading, setIsChatLoading] = useState(false);

  const currentIncident = selectedIncident || incidents.find(i => i.rank === 1) || incidents[0];
  // Queue: open incidents in priority order, closed ones after them
  const isDone = (i: Incident) => i.status === 'Restored' || i.status === 'Closed';
  const queue = incidents
    .filter(i => !classFilter || i.priority?.priorityClass === classFilter)
    .sort((a, b) => Number(isDone(a)) - Number(isDone(b)));

  const handleFetchAiBriefing = async (inc: Incident) => {
    setIsGeneratingAiBrief(true);
    setAiBriefing(null);
    try {
      const res = await fetch('/api/ai/advisor-explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          incident: inc,
          allIncidents: incidents,
          // Weight names the AI endpoint understands (percent)
          weights: {
            customerWeight: Math.round((priorityModel.criteria.find(c => c.key === 'customers')?.weight ?? 0) * 100),
            criticalWeight: Math.round((priorityModel.criteria.find(c => c.key === 'critical')?.weight ?? 0) * 100),
          },
          telemetryContext: inc.telemetryEvidence,
        }),
      });
      const data = await res.json();
      setAiBriefing(data.explanation || inc.explanation || 'Analizė parengta.');
    } catch {
      setAiBriefing(inc.explanation || 'Analizė parengta remiantis skaitiklių duomenimis.');
    } finally {
      setIsGeneratingAiBrief(false);
    }
  };

  const handleSendMessage = async (text: string) => {
    if (!text.trim() || isChatLoading) return;
    const userText = text.trim();
    setChatMessages(prev => [...prev, { sender: 'user', text: userText }]);
    setChatInput('');
    setIsChatLoading(true);

    try {
      const res = await fetch('/api/ai/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: userText,
          operationalSummary: {
            activeOutages: kpis.activeOutages,
            unservedCustomers: kpis.customersWithoutPower,
            criticalFacilitiesAffected: kpis.criticalFacilitiesAffected,
            restoredCustomers: kpis.estimatedCustomersRestored,
            availableCrews: kpis.availableCrews,
            totalCrews: kpis.totalCrews,
            topIncident: currentIncident ? `${currentIncident.id}: ${currentIncident.title}` : '',
          },
        }),
      });
      const data = await res.json();
      setChatMessages(prev => [...prev, { sender: 'ai', text: data.answer || 'Duomenys apdoroti.' }]);
    } catch {
      setChatMessages(prev => [
        ...prev,
        {
          sender: 'ai',
          text: `Šiuo metu be elektros yra ${kpis.customersWithoutPower.toLocaleString()} vartotojų. Jonava F-12 išlieka prioritetas #1 dėl Jonavos ligoninės saugumo.`,
        },
      ]);
    } finally {
      setIsChatLoading(false);
    }
  };

  const filteredCrews = crews.filter(c => {
    if (crewFilter === 'AVAILABLE') return c.status === 'AVAILABLE';
    if (crewFilter === 'BUSY') return c.status !== 'AVAILABLE';
    return true;
  });

  return (
    <div className="flex flex-col h-full bg-[#0b1322] border-l border-[#1a2740] text-xs font-mono select-none">
      {/* Tab Navigation */}
      <div className="flex border-b border-[#1a2740] bg-[#0a111f] font-sans text-[12px]">
        <button
          onClick={() => setActiveTab('priority')}
          className={`flex-1 py-2.5 text-center transition-colors ${
            activeTab === 'priority'
              ? 'text-sky-300 border-b-2 border-sky-400 font-semibold'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Restauracija
        </button>
        <button
          onClick={() => setActiveTab('resources')}
          className={`flex-1 py-2.5 text-center transition-colors ${
            activeTab === 'resources'
              ? 'text-sky-300 border-b-2 border-sky-400 font-semibold'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Brigados ir rangovai
        </button>
        <button
          onClick={() => setActiveTab('reports')}
          className={`flex-1 py-2.5 text-center transition-colors ${
            activeTab === 'reports'
              ? 'text-sky-300 border-b-2 border-sky-400 font-semibold'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Ataskaitos
        </button>
        <button
          onClick={() => setActiveTab('ai')}
          className={`flex-1 py-2.5 text-center transition-colors ${
            activeTab === 'ai'
              ? 'text-sky-300 border-b-2 border-sky-400 font-semibold'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          AI asistentas
        </button>
      </div>
      <WorkReportModal report={openReport} refMs={reportsRefMs} onClose={() => setOpenReport(null)} />

      {/* Tab 1: Prioritized Incidents with Inspection & Contractor Assignment Flow */}
      {activeTab === 'priority' && (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Restoration queue */}
          <div className="shrink-0 border-b border-[#1a2740]">
            <div className="flex items-center justify-between px-3.5 pt-3 pb-2">
              <span className="font-sans text-[14px] font-semibold text-slate-100">
                Restauracijos eilė{' '}
                <span className="text-slate-500 font-normal">
                  ({incidents.filter(i => i.status !== 'Restored' && i.status !== 'Closed').length})
                </span>
              </span>
              <button
                onClick={() => setIsWeightsConfigOpen(!isWeightsConfigOpen)}
                className={`px-2 py-1 rounded-md text-[11px] font-sans flex items-center gap-1.5 border transition-colors ${
                  isWeightsConfigOpen
                    ? 'bg-sky-500/15 text-sky-300 border-sky-500/40'
                    : 'text-slate-400 border-[#22324f] hover:text-slate-200 hover:border-[#334766]'
                }`}
                title="Prioritetų modelio svoriai"
              >
                <Sliders className="w-3 h-3" />
                Svoriai
              </button>
            </div>
            <div className="px-3.5 pb-2.5">
              <PrioritySummary incidents={incidents} filter={classFilter} onFilter={setClassFilter} />
            </div>
            {isWeightsConfigOpen && (
              <div className="px-3.5 pb-3">
                <PriorityWeightsEditor model={priorityModel} excelModel={excelPriorityModel} onChange={onUpdatePriorityModel} />
              </div>
            )}

            {/* Queue table */}
            <div className="grid grid-cols-[22px_minmax(0,1fr)_48px_minmax(0,92px)_36px] gap-2 px-3.5 py-1.5 text-[10px] uppercase tracking-wider text-slate-500 border-y border-[#1a2740] bg-[#0a111f]">
              <span>#</span>
              <span>Objektas</span>
              <span className="text-right">Vart.</span>
              <span>ETA</span>
              <span className="text-right">Pr.</span>
            </div>
            <div className="max-h-[32vh] overflow-y-auto">
              {incidents.length === 0 && (
                <div className="px-3.5 py-6 text-center font-sans text-slate-500">Gedimų nėra – tinklas veikia normaliai.</div>
              )}
              {queue
                .slice(0, QUEUE_ROWS)
                .map(inc => {
                  const isSelected = currentIncident?.id === inc.id;
                  const restored = inc.status === 'Restored' || inc.status === 'Closed';
                  return (
                    <div
                      key={inc.id}
                      onClick={() => onSelectIncident(inc)}
                      className={`grid grid-cols-[22px_minmax(0,1fr)_48px_minmax(0,92px)_36px] gap-2 items-center px-3.5 py-1.5 cursor-pointer border-l-2 transition-colors ${
                        isSelected ? 'bg-sky-500/10 border-sky-400' : 'border-transparent hover:bg-white/[0.03]'
                      } ${restored ? 'opacity-50' : ''}`}
                    >
                      <span className="text-[11px] text-slate-500 tabular-nums">{inc.rank}</span>
                      <span className="min-w-0 leading-tight">
                        <span className="block font-sans text-[12px] font-medium text-slate-100 truncate" title={inc.title}>
                          {inc.title}
                        </span>
                        <span className="block text-[10px] text-slate-500 truncate">
                          {inc.region} · {inc.voltageLevel}
                        </span>
                      </span>
                      <span className="text-right text-[11px] tabular-nums text-slate-200">{inc.affectedCustomers.toLocaleString('lt-LT')}</span>
                      <span className={`text-[10px] truncate ${restored ? 'text-emerald-400' : 'text-slate-400'}`} title={inc.restorationEta}>
                        {restored ? 'Atstatyta' : inc.restorationEta}
                      </span>
                      <span className="flex justify-end">
                        <PriorityBadge priority={inc.priority} />
                      </span>
                    </div>
                  );
                })}
              {(() => {
                const total = queue.length;
                return total > QUEUE_ROWS ? (
                  <div className="px-3.5 py-2 text-center font-sans text-[10.5px] text-slate-500">
                    Rodoma {QUEUE_ROWS} iš {total.toLocaleString('lt-LT')} – filtruokite pagal prioritetą arba pasirinkite gedimą žemėlapyje
                  </div>
                ) : null;
              })()}
            </div>
          </div>

          {/* Selected incident */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3">
          {/* Focused Incident Card */}
          {currentIncident && (() => {
            // Nearest available crew by distance (falls back to the qualification-based pick)
            const nearest = recommendCrew?.(currentIncident);
            const bestCrew = nearest?.crew ?? recommendBestCrew(currentIncident, crews).bestCrew;
            const hasAct = Boolean(currentIncident.inspectionAct);
            const status = currentIncident.status;

            return (
              <div className="p-3.5 rounded-lg bg-[#0e1829] border border-[#22324f] space-y-3">
                    {/* Title, class and key facts */}
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-sans font-semibold text-[15px] leading-snug text-slate-50">{currentIncident.title}</h3>
                        <PriorityBadge priority={currentIncident.priority} className="text-[11px] px-2 shrink-0" />
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10.5px] text-slate-400">
                        <span>{currentIncident.location}</span>
                        <span className="text-sky-300">{currentIncident.voltageLevel}</span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 pt-1">
                        {[
                          ['Eilėje', `#${currentIncident.rank}`],
                          ['Balas', String(currentIncident.priorityScore)],
                          ['Vartotojai', currentIncident.affectedCustomers.toLocaleString('lt-LT')],
                        ].map(([k, v]) => (
                          <div key={k} className="px-2 py-1 rounded bg-[#0a1322] border border-[#1a2740]">
                            <div className="text-[9.5px] uppercase tracking-wider text-slate-500">{k}</div>
                            <div className="text-[13px] font-semibold text-slate-100 tabular-nums">{v}</div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {currentIncident.priority && <PriorityDetails priority={currentIncident.priority} />}

                {/* Excel data mode: evidence and linked customer complaints */}
                {currentIncident.detectionSource && (
                  <div className="p-2 rounded-lg bg-[#090f1b] border border-slate-800 space-y-1.5 text-[11px]">
                    <div className="flex items-center justify-between text-[10px] uppercase font-bold">
                      <span className="text-slate-400">
                        {currentIncident.detectionSource === 'TELEMETRY' ? 'Skaitikliai' : 'Tik kreipiniai'}
                      </span>
                      <span className="text-slate-500 font-mono normal-case" title="Pradžia · trukmė · patikimumas">
                        {currentIncident.firstDetectedTime.slice(-5)} · {currentIncident.durationMinutes} min · {Math.round(currentIncident.confidence * 100)}%
                      </span>
                    </div>
                    <p className="font-sans text-slate-300 leading-snug">{currentIncident.telemetryEvidence}</p>
                    {(currentIncident.customerComplaints?.length ?? 0) > 0 && (
                      <div className="space-y-1 pt-1 border-t border-slate-800">
                        <div className="text-[10px] uppercase font-bold text-slate-400">
                          Kreipiniai ({currentIncident.customerComplaints!.length})
                        </div>
                        {currentIncident.customerComplaints!.slice(0, 3).map(c => (
                          <div key={c.id} className="flex items-start justify-between gap-2 font-mono text-[10px]">
                            <span className="text-slate-300">
                              {c.registeredAt.slice(11, 16)} · {c.subTopic}
                            </span>
                            <span className={c.status === 'Įvykdyta' ? 'text-emerald-400' : 'text-amber-300'}>{c.status}</span>
                          </div>
                        ))}
                        {currentIncident.customerComplaints!.length > 3 && (
                          <div className="text-[10px] text-slate-500 font-mono">
                            +{currentIncident.customerComplaints!.length - 3}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <FaultPointsView incident={currentIncident} onReport={onFieldReport} />

                {/* Current Dispatch Status Pill */}
                <div className="p-2 rounded-lg bg-[#090f1b] border border-slate-800 flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Etapas:</span>
                  <span className="font-bold text-amber-300">
                    {status === 'Detected' && '1. Užregistruota'}
                    {status === 'Inspection dispatched' && '2. Žvalgyba vietoje'}
                    {status === 'Act submitted' && '3. Gautas aktas'}
                    {status === 'Assigned to Contractor' && '4. Vykdo rangovas'}
                    {status === 'Assigned to Brigade' && '4. Vykdo brigada'}
                    {status === 'Repair in progress' && '5. Remontas'}
                    {status === 'Restored' && '6. Atstatyta'}
                  </span>
                </div>

                {/* Affected Facilities List */}
                {currentIncident.affectedFacilitiesDetail && currentIncident.affectedFacilitiesDetail.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] uppercase font-bold text-slate-400">
                      Paveikti objektai:
                    </div>
                    {currentIncident.affectedFacilitiesDetail.map((fac, idx) => (
                      <div key={idx} className="p-2 rounded-lg bg-[#0c1322] border border-slate-800 text-[11px] font-sans">
                        <div className="flex items-center justify-between font-bold text-slate-200">
                          <span>{fac.name}</span>
                          <span className="text-[9px] text-rose-300 font-mono">{fac.category}</span>
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5 flex items-center justify-between">
                          <span>{fac.type}</span>
                          <span className="text-rose-400 font-semibold">{fac.backupTimeLeft}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* DISPATCHER WORKFLOW CONTROLS */}
                <div className="p-3 rounded-xl bg-[#090f1b] border border-slate-700/80 space-y-2.5">
                  <div className="text-[10px] uppercase font-bold text-cyan-300 flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-cyan-400" />
                    Dispečerio eiga
                  </div>

                  {/* STEP 1: Not yet inspected */}
                  {status === 'Detected' && (
                    <div className="space-y-2">
                      <button
                        onClick={() => {
                          if (bestCrew) onDispatchInspection(currentIncident.id, bestCrew.id);
                        }}
                        className="w-full py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors"
                      >
                        <Search className="w-4 h-4" />
                        {auto ? `Skirti ${bestCrew?.callSign || 'brigadai'} kitu darbu` : `Siųsti ${bestCrew?.callSign || 'brigadą'} apžiūrai`}
                        {nearest && (
                          <span className="font-normal opacity-80">
                            · {nearest.km.toLocaleString('lt-LT')} km, ~{formatDuration(nearest.travelMinutes)}
                            {nearest.freeLabel && nearest.freeLabel !== 'laisva' ? ` · ${nearest.freeLabel}` : ''}
                          </span>
                        )}
                      </button>
                    </div>
                  )}

                  {/* STEP 2: Inspecting in progress */}
                  {status === 'Inspection dispatched' && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-amber-300 text-[11px]">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-400" />
                        <span>Brigada vietoje, rengiamas aktas…</span>
                      </div>
                      <button
                        onClick={() => onSubmitInspectionAct(currentIncident.id)}
                        className="w-full py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 transition-colors shadow-md"
                      >
                        <FileText className="w-4 h-4" />
                        Gauti aktą
                      </button>
                    </div>
                  )}

                  {/* STEP 3: Act submitted -> DISPATCHER DECISION */}
                  {status === 'Act submitted' && currentIncident.inspectionAct && (
                    <div className="space-y-2.5">
                      {/* Act Summary Box */}
                      <div className="p-2.5 rounded-lg bg-[#111c33] border border-cyan-500/40 text-[11px] font-sans space-y-1.5">
                        <div className="flex items-center justify-between font-mono text-[10px]">
                          <span className="text-cyan-300 font-bold">AKTO IŠVADA:</span>
                          <span className="text-slate-400">{currentIncident.inspectionAct.actNumber}</span>
                        </div>
                        <div className="text-slate-100 font-medium">
                          {currentIncident.inspectionAct.siteCondition}
                        </div>
                        <div className="text-[10px] text-amber-300 font-mono">
                          Rekomendacija: <strong>{currentIncident.inspectionAct.recommendedAssignee === 'CONTRACTOR' ? 'RANGOVAS (Reikalingas autokranas)' : 'VIDINĖ BRIGADA'}</strong>
                        </div>
                      </div>

                      {/* Full Act Review Button */}
                      <button
                        onClick={() => setIsActModalOpen(true)}
                        className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold flex items-center justify-center gap-1.5"
                      >
                        <FileText className="w-3.5 h-3.5 text-amber-400" />
                        Atverti aktą
                      </button>

                      {/* Decision Options */}
                      <div className="grid grid-cols-1 gap-2 pt-1">
                        {/* Option A: Contractor */}
                        <div className="p-2 rounded-lg bg-[#0b1220] border border-amber-500/30 space-y-1.5">
                          <div className="flex items-center justify-between text-amber-400 font-bold text-[10px]">
                            <span className="flex items-center gap-1"><Building className="w-3.5 h-3.5" /> Rangovas</span>
                          </div>
                          <select
                            value={selectedContractorForDecision}
                            onChange={e => setSelectedContractorForDecision(e.target.value)}
                            className="w-full bg-[#111a2e] border border-slate-700 text-slate-200 text-xs rounded p-1.5 focus:outline-none"
                          >
                            {contractors.map(c => (
                              <option key={c.id} value={c.id}>
                                {c.name} (SLA: {c.slaResponseMinutes}m · {c.availableTeamsCount} brig.)
                              </option>
                            ))}
                          </select>
                          <button
                            onClick={() => onAssignToContractor(currentIncident.id, selectedContractorForDecision)}
                            className="w-full py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 shadow transition-colors"
                          >
                            <Building className="w-3.5 h-3.5" />
                            Priskirti rangovui
                          </button>
                        </div>

                        {/* Option B: Internal Brigade */}
                        <div className="p-2 rounded-lg bg-[#0b1220] border border-cyan-500/30 space-y-1.5">
                          <div className="flex items-center justify-between text-cyan-400 font-bold text-[10px]">
                            <span className="flex items-center gap-1"><Truck className="w-3.5 h-3.5" /> Vidinė brigada</span>
                          </div>
                          <select
                            value={selectedBrigadeForDecision}
                            onChange={e => setSelectedBrigadeForDecision(e.target.value)}
                            className="w-full bg-[#111a2e] border border-slate-700 text-slate-200 text-xs rounded p-1.5 focus:outline-none"
                          >
                            {crews.map(c => (
                              <option key={c.id} value={c.id}>
                                {c.name} ({c.status === 'AVAILABLE' ? 'Laisva' : 'Užimta'})
                              </option>
                            ))}
                          </select>
                          <button
                            onClick={() => onAssignToBrigade(currentIncident.id, selectedBrigadeForDecision)}
                            className="w-full py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow transition-colors"
                          >
                            <Truck className="w-3.5 h-3.5" />
                            Priskirti brigadai
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* STEP 4: Assigned & In Progress */}
                  {(status === 'Assigned to Contractor' || status === 'Assigned to Brigade' || status === 'Repair in progress') && (
                    <div className="space-y-2">
                      <div className="p-2 rounded bg-[#0b1220] border border-slate-800 text-[11px] text-slate-300">
                        Vykdytojas: <strong className="text-amber-300">
                          {currentIncident.assignedContractorName || crews.find(c => c.id === currentIncident.assignedCrewId)?.callSign || currentIncident.assignedCrewId}
                        </strong>
                      </div>

                      {auto ? (
                        <div className="p-2 rounded bg-[#0b1220] border border-slate-800 text-[11px] text-slate-300 font-sans">
                          {currentIncident.targetRestorationTime ?? currentIncident.restorationEta}
                        </div>
                      ) : status !== 'Repair in progress' ? (
                        <button
                          onClick={() => onStartRepair(currentIncident.id)}
                          className="w-full py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs flex items-center justify-center gap-1.5"
                        >
                          <Wrench className="w-3.5 h-3.5" />
                          Pradėti darbus
                        </button>
                      ) : currentIncident.closure?.primaryFieldConfirmed ? (
                        <div className="p-2 rounded bg-teal-500/10 border border-teal-500/30 text-teal-200 text-[11px] font-sans">
                          Pagrindinis taškas sutaisytas. Kiti taškai tikrinami atskirai (žr. „Gedimo taškai“).
                        </div>
                      ) : (
                        <button
                          onClick={() => onCompleteRestoration(currentIncident.id)}
                          className="w-full py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 shadow-md"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          Pagrindinis taškas sutaisytas
                        </button>
                      )}
                    </div>
                  )}

                  {/* STEP 5: Restored */}
                  {status === 'Restored' && (
                    <div className="space-y-2">
                      <div className="p-2 rounded bg-emerald-950/40 border border-emerald-800/80 text-emerald-300 text-center font-bold text-xs flex items-center justify-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        Galia atstatyta
                      </div>
                      {currentIncident.inspectionAct && (
                        <button
                          onClick={() => setIsActModalOpen(true)}
                          className="w-full py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-slate-300 border border-slate-700 text-[11px] flex items-center justify-center gap-1.5"
                        >
                          <FileText className="w-3.5 h-3.5 text-slate-400" />
                          Aktas {currentIncident.inspectionAct.actNumber}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {reportsByIncident.has(currentIncident.id) && (
                  <button
                    onClick={() => setOpenReport(reportsByIncident.get(currentIncident.id)!)}
                    className="w-full py-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20 text-xs font-sans font-semibold flex items-center justify-center gap-1.5"
                  >
                    <ClipboardCheck className="w-4 h-4" /> Brigados darbų ataskaita ({reportsByIncident.get(currentIncident.id)!.crewCallSign})
                  </button>
                )}

                {/* AI Briefing Button / Text */}
                {aiBriefing ? (
                  <div className="p-2.5 rounded-lg bg-[#0b1220] border border-slate-800 font-sans text-[11px] leading-relaxed text-slate-200 whitespace-pre-line">
                    {aiBriefing}
                  </div>
                ) : (
                  <button
                    onClick={() => handleFetchAiBriefing(currentIncident)}
                    disabled={isGeneratingAiBrief}
                    className="text-amber-400 hover:text-amber-300 flex items-center gap-1 text-[11px] transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {isGeneratingAiBrief ? 'Generuojama…' : 'AI ataskaita'}
                  </button>
                )}
              </div>
            );
          })()}

          </div>
        </div>
      )}

      {/* Tab 2: Resources: Brigades & Contractors */}
      {activeTab === 'resources' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          {/* Subtabs: Brigados / Rangovai */}
          <div className="grid grid-cols-2 bg-[#090f1b] p-1 rounded-lg border border-slate-800 text-[11px]">
            <button
              onClick={() => setResourceSubTab('crews')}
              className={`py-1.5 text-center rounded font-bold transition-colors ${
                resourceSubTab === 'crews' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Brigados ({crews.length})
            </button>
            <button
              onClick={() => setResourceSubTab('contractors')}
              className={`py-1.5 text-center rounded font-bold transition-colors ${
                resourceSubTab === 'contractors' ? 'bg-amber-400 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Išoriniai Rangovai ({contractors.length})
            </button>
          </div>

          {/* Subtab 1: Internal Brigades */}
          {resourceSubTab === 'crews' && (
            <div className="space-y-2.5">
              {dispatchMode && (
                <div className="p-2.5 rounded-lg bg-[#0e1829] border border-[#22324f] space-y-1.5 font-sans">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-200">Užduočių skirstymas</span>
                    <div className="flex rounded-md border border-[#22324f] overflow-hidden text-[11px]">
                      {([
                        [true, 'Automatinis'],
                        [false, 'Rankinis'],
                      ] as const).map(([value, label]) => (
                        <button
                          key={label}
                          onClick={() => dispatchMode.auto !== value && dispatchMode.onChange(value)}
                          className={`px-2.5 py-1 ${dispatchMode.auto === value ? 'bg-sky-500/20 text-sky-200 font-semibold' : 'text-slate-400 hover:text-slate-200'}`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="text-[10.5px] text-slate-400 leading-snug">
                    {dispatchMode.auto
                      ? 'Brigados nuolat dirba: baigusi darbą brigada ima kitą – pirmiausia P1, tada P2, P3 (artimiausią). Bet kurios brigados planą galima pakeisti („Keisti planą“).'
                      : 'Brigadas siunčia dispečeris: sudarykite maršrutą brigados kortelėje arba spauskite brigadą žemėlapyje.'}
                  </div>
                </div>
              )}
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Filtruoti būseną:</span>
                <div className="flex gap-1">
                  <button
                    onClick={() => setCrewFilter('ALL')}
                    className={`px-2 py-0.5 rounded text-[10px] ${crewFilter === 'ALL' ? 'bg-slate-700 text-white font-bold' : 'text-slate-400'}`}
                  >
                    Visos
                  </button>
                  <button
                    onClick={() => setCrewFilter('AVAILABLE')}
                    className={`px-2 py-0.5 rounded text-[10px] ${crewFilter === 'AVAILABLE' ? 'bg-emerald-500/20 text-emerald-300 font-bold' : 'text-slate-400'}`}
                  >
                    Laisvos ({crews.filter(c => c.status === 'AVAILABLE').length})
                  </button>
                  <button
                    onClick={() => setCrewFilter('BUSY')}
                    className={`px-2 py-0.5 rounded text-[10px] ${crewFilter === 'BUSY' ? 'bg-amber-500/20 text-amber-300 font-bold' : 'text-slate-400'}`}
                  >
                    Užimtos ({crews.filter(c => c.status !== 'AVAILABLE').length})
                  </button>
                </div>
              </div>

              {filteredCrews
                .filter((c, i) => i < crewLimit || c.id === focusCrewRequest?.crewId)
                .map(crew => {
                const isAvailable = crew.status === 'AVAILABLE';
                const isExpanded = expandedCrewId === crew.id;

                return (
                  <div
                    key={crew.id}
                    id={`crew-card-${crew.id}`}
                    className={`p-3 rounded-xl bg-[#111a2e] border space-y-2 scroll-mt-3 ${
                      focusCrewRequest?.crewId === crew.id ? 'border-cyan-500/50' : 'border-slate-800/80'
                    }`}
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-100 text-sm">{crew.name}</span>
                          <span className="text-[10px] text-cyan-400 bg-slate-900 px-1.5 py-0.2 rounded border border-slate-700">
                            {crew.callSign}
                          </span>
                        </div>
                        <div className="text-slate-300 text-[11px] mt-0.5">
                          Sudėtis: 2 vairuotojai –{' '}
                          {crew.members.map((m, i) => (
                            <React.Fragment key={m.name}>
                              {i > 0 && ', '}
                              <strong title={m.role}>{m.name}</strong>
                            </React.Fragment>
                          ))}
                        </div>
                      </div>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${isAvailable ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'}`}>
                        {isAvailable ? 'Laisva' : 'Užimta'}
                      </span>
                    </div>

                    <div className="text-[11px] text-slate-300 bg-[#090f1b] p-2 rounded-lg border border-slate-800 space-y-1">
                      <div>📍 {crew.currentLocation}</div>
                      <div>🚛 Transportas: {crew.vehicle}</div>
                      <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-slate-800">
                        <span className="flex items-center gap-1"><Radio className="w-3 h-3 text-cyan-400" /> {crew.contactFreq}</span>
                        <span className="flex items-center gap-1"><Phone className="w-3 h-3 text-amber-400" /> {crew.phone}</span>
                      </div>
                    </div>

                    {/* Route: dispatched stops with ETAs, or building a new one */}
                    {renderCrewRoute?.(crew.id)}
                    {(reportsPerCrew.get(crew.id) ?? 0) > 0 && (
                      <button
                        onClick={() => {
                          setReportCrew(crew.id);
                          setActiveTab('reports');
                        }}
                        className="w-full py-1.5 rounded-md border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/10 text-[11px] font-sans flex items-center justify-center gap-1.5"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" /> Atlikti darbai ({reportsPerCrew.get(crew.id)})
                      </button>
                    )}

                    {/* Direct Dispatch Button for this crew */}
                    {isAvailable && currentIncident && currentIncident.status !== 'Restored' && (
                      <button
                        onClick={() => {
                          if (currentIncident.status === 'Detected') {
                            onDispatchInspection(currentIncident.id, crew.id);
                          } else {
                            onAssignToBrigade(currentIncident.id, crew.id);
                          }
                        }}
                        className="w-full py-2 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Truck className="w-3.5 h-3.5" />
                        {currentIncident.status === 'Detected'
                          ? `Siųsti apžiūrai į #${currentIncident.id}`
                          : `Priskirti remontui į #${currentIncident.id}`}
                      </button>
                    )}

                    <button
                      onClick={() => setExpandedCrewId(isExpanded ? null : crew.id)}
                      className="w-full flex items-center justify-between text-[10px] text-slate-400 hover:text-slate-200 py-1"
                    >
                      <span>Kvalifikacijos ir įranga ({crew.qualifications.length + crew.equipment.length})</span>
                      {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>

                    {isExpanded && (
                      <div className="p-2.5 rounded-lg bg-[#0a1120] border border-slate-800 space-y-2 text-[10px]">
                        <div>
                          <div className="text-cyan-400 font-bold mb-1">Kvalifikacijos:</div>
                          <ul className="list-disc list-inside space-y-0.5 text-slate-300">
                            {crew.qualifications.map((q, idx) => (
                              <li key={idx}>{q}</li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <div className="text-amber-400 font-bold mb-1">Turima įranga:</div>
                          <ul className="list-disc list-inside space-y-0.5 text-slate-300">
                            {crew.equipment.map((eq, idx) => (
                              <li key={idx}>{eq}</li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <div className="text-emerald-400 font-bold mb-1">Saugos pažymėjimai:</div>
                          <ul className="list-disc list-inside space-y-0.5 text-slate-300">
                            {crew.certifications.map((c, idx) => (
                              <li key={idx}>{c}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              {filteredCrews.length > crewLimit && (
                <button
                  onClick={() => setCrewLimit(n => n + CREW_PAGE)}
                  className="w-full py-1.5 rounded-md border border-[#22324f] text-slate-300 hover:bg-white/5 text-[11px] font-sans"
                >
                  Rodyti daugiau ({crewLimit} iš {filteredCrews.length})
                </button>
              )}
            </div>
          )}

          {/* Subtab 2: External Contractors */}
          {resourceSubTab === 'contractors' && (
            <div className="space-y-3">
              <div className="p-2.5 rounded-lg bg-blue-950/30 border border-blue-900/40 text-blue-200 text-[11px] leading-relaxed">
                Akredituoti išoriniai energetikos statybos rangovai avarijų likvidavimui (kranai, atramų keitimas, sunkiasvorė technika).
              </div>

              {contractors.map(c => (
                <div key={c.id} className="p-3.5 rounded-xl bg-[#111a2e] border border-slate-800/80 space-y-2">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-100 text-sm flex items-center gap-1.5">
                          <Building className="w-4 h-4 text-amber-400" />
                          {c.name}
                        </span>
                        <span className="text-[10px] bg-emerald-500/20 text-emerald-300 px-1.5 py-0.2 rounded font-bold">
                          {c.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-300 mt-1">
                        {c.specialization}
                      </div>
                    </div>
                  </div>

                  {/* Heavy equipment & SLA */}
                  <div className="p-2 rounded-lg bg-[#090f1b] border border-slate-800 text-[10px] space-y-1">
                    <div className="text-amber-400 font-bold">Turima sunkiasvorė technika:</div>
                    <ul className="list-disc list-inside space-y-0.5 text-slate-300">
                      {c.heavyEquipment.map((eq, idx) => (
                        <li key={idx}>{eq}</li>
                      ))}
                    </ul>
                    <div className="flex items-center justify-between text-slate-400 pt-1.5 border-t border-slate-800">
                      <span>SLA reagavimo laikas: <strong className="text-amber-300">{c.slaResponseMinutes} min.</strong></span>
                      <span>Laisvos brigados: <strong className="text-cyan-300">{c.availableTeamsCount}</strong></span>
                    </div>
                  </div>

                  <div className="text-[10px] text-slate-400 flex items-center justify-between pt-1">
                    <span>Kontaktai: {c.contactPerson}</span>
                    <span className="text-slate-300 font-bold">{c.phone}</span>
                  </div>

                  {currentIncident && currentIncident.status !== 'Restored' && (
                    <button
                      onClick={() => onAssignToContractor(currentIncident.id, c.id)}
                      className="w-full py-2 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 text-amber-300 border border-amber-500/40 text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Building className="w-3.5 h-3.5" />
                      Iškviesti šį rangovą į #{currentIncident.id} ({currentIncident.location})
                    </button>
                  )}

                  <div className="text-[9px] text-slate-500 italic">
                    {c.activeContract}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Ask Audra 404 (Copilot) */}
      {activeTab === 'reports' && (() => {
        const list = workReports.filter(r => reportCrew === 'ALL' || r.crewId === reportCrew);
        const restored = list.reduce((s, r) => s + r.customersRestored, 0);
        const hours = list.reduce((s, r) => s + r.travelMinutes + r.workMinutes, 0) / 60;
        const crewIds = [...new Set(workReports.map(r => r.crewId))];
        const downloadCsv = () => {
          const blob = new Blob([reportsToCsv(list, ms => reportClock(reportsRefMs, ms))], { type: 'text/csv;charset=utf-8' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = `audra404-ataskaitos${reportCrew === 'ALL' ? '' : `-${reportCrew}`}.csv`;
          a.click();
          URL.revokeObjectURL(a.href);
        };
        return (
          <div className="flex-1 flex flex-col min-h-0 font-sans">
            <div className="shrink-0 p-3.5 space-y-2.5 border-b border-[#1a2740]">
              <div className="flex items-center justify-between">
                <span className="text-[14px] font-semibold text-slate-100">
                  Atlikti darbai <span className="text-slate-500 font-normal">({list.length})</span>
                </span>
                <button
                  onClick={downloadCsv}
                  disabled={!list.length}
                  className="px-2 py-1 rounded-md text-[11px] border border-[#22324f] text-slate-300 hover:text-white hover:border-[#334766] disabled:opacity-40"
                  title="Atsisiųsti ataskaitas CSV (atsidaro Excel)"
                >
                  CSV
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  ['Darbų', list.length.toLocaleString('lt-LT')],
                  ['Atstatyta vart.', restored.toLocaleString('lt-LT')],
                  ['Brigadų val.', Math.round(hours).toLocaleString('lt-LT')],
                ].map(([k, v]) => (
                  <div key={k} className="p-2 rounded-md bg-[#0e1829] border border-[#22324f]">
                    <div className="text-[10px] uppercase text-slate-500">{k}</div>
                    <div className="text-[15px] font-semibold text-slate-100 tabular-nums">{v}</div>
                  </div>
                ))}
              </div>
              <select
                value={reportCrew}
                onChange={e => setReportCrew(e.target.value)}
                className="w-full bg-[#0f1a2e] border border-[#22324f] rounded px-1.5 py-1 text-[11.5px] text-slate-200 focus:outline-none focus:border-sky-500/60"
              >
                <option value="ALL">Visos brigados</option>
                {crewIds.map(id => {
                  const r = workReports.find(x => x.crewId === id)!;
                  return (
                    <option key={id} value={id}>
                      {r.crewCallSign} · {reportsPerCrew.get(id)} darb.
                    </option>
                  );
                })}
              </select>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto">
              {list.length === 0 && (
                <div className="px-3.5 py-6 text-center text-[12px] text-slate-500">
                  Dar nėra baigtų darbų – ataskaitos atsiranda, kai brigada baigia darbą objekte.
                </div>
              )}
              {list.slice(0, 200).map(r => (
                <button
                  key={r.id}
                  onClick={() => setOpenReport(r)}
                  className="w-full text-left px-3.5 py-2 border-b border-[#1a2740] hover:bg-white/[0.03]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-medium text-slate-100 truncate">{r.incidentTitle}</span>
                    <span className="text-[10.5px] font-mono text-slate-400 shrink-0">{reportClock(reportsRefMs, r.finishMs)}</span>
                  </div>
                  <div className="text-[10.5px] text-slate-400 truncate">
                    <span className="text-cyan-300 font-mono">{r.crewCallSign}</span> · {r.inspectionOnly ? 'apžiūra' : r.cause}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {r.customersRestored.toLocaleString('lt-LT')} vart. · užimta {formatDuration(r.travelMinutes + r.workMinutes)}
                    {r.materials.length ? ` · ${r.materials.length} medž.` : ''}
                  </div>
                </button>
              ))}
              {list.length > 200 && <div className="px-3.5 py-2 text-center text-[10.5px] text-slate-500">Rodoma 200 naujausių iš {list.length} – visos CSV faile</div>}
            </div>
          </div>
        );
      })()}

      {activeTab === 'ai' && (
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="p-2.5 border-b border-slate-800/80 bg-[#090f1b] flex flex-wrap gap-1">
            {[
              'Kodėl Jonava F-12 rekomenduojama Rangovui?',
              'Kokie nuostoliai nurodyti apžiūros akte?',
              'Koks UAB „Tetas“ atvykimo SLA laikas?',
            ].map((q, idx) => (
              <button
                key={idx}
                onClick={() => handleSendMessage(q)}
                className="text-[10px] px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 transition-colors text-left"
              >
                {q}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
            {chatMessages.map((m, idx) => (
              <div
                key={idx}
                className={`p-2.5 rounded-lg text-[11px] font-sans leading-relaxed ${
                  m.sender === 'user'
                    ? 'bg-amber-500/20 text-amber-200 border border-amber-500/30 ml-6'
                    : 'bg-[#101828] text-slate-200 border border-slate-800 mr-4'
                }`}
              >
                {m.text}
              </div>
            ))}
            {isChatLoading && (
              <div className="text-slate-400 text-[11px] flex items-center gap-1.5 p-2">
                <RefreshCw className="w-3 h-3 animate-spin text-cyan-400" />
                <span>Analizuojama SCADA telemetrija...</span>
              </div>
            )}
          </div>

          <div className="p-2.5 border-t border-slate-800/80 bg-[#090f1b] flex gap-2">
            <input
              type="text"
              value={chatInput}
              onChange={e => setChatInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') handleSendMessage(chatInput);
              }}
              placeholder="Klauskite apie aktą, rangovus, brigadas..."
              className="flex-1 bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-400"
            />
            <button
              onClick={() => handleSendMessage(chatInput)}
              className="px-3 py-1.5 rounded bg-amber-400 text-slate-950 font-bold hover:bg-amber-300"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Formal Inspection Act Modal */}
      <InspectionActModal
        act={currentIncident?.inspectionAct || null}
        isOpen={isActModalOpen}
        onClose={() => setIsActModalOpen(false)}
        contractors={contractors}
        crews={crews}
        onAssignToContractor={contractorId => {
          if (currentIncident) onAssignToContractor(currentIncident.id, contractorId);
        }}
        onAssignToBrigade={crewId => {
          if (currentIncident) onAssignToBrigade(currentIncident.id, crewId);
        }}
      />
    </div>
  );
};
