import React, { useState } from 'react';
import {
  Incident,
  PriorityWeights,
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
} from 'lucide-react';
import { recommendBestCrew, DEFAULT_PRIORITY_WEIGHTS } from '../engine/priorityEngine';
import { InspectionActModal } from './InspectionActModal';

interface UnifiedOperationsPanelProps {
  incidents: Incident[];
  selectedIncident: Incident | null;
  onSelectIncident: (incident: Incident) => void;
  weights: PriorityWeights;
  onUpdateWeights: (weights: PriorityWeights) => void;
  crews: Crew[];
  contractors: Contractor[];
  onDispatchInspection: (incidentId: string, crewId: string) => void;
  onSubmitInspectionAct: (incidentId: string) => void;
  onAssignToContractor: (incidentId: string, contractorId: string) => void;
  onAssignToBrigade: (incidentId: string, crewId: string) => void;
  onStartRepair: (incidentId: string) => void;
  onCompleteRestoration: (incidentId: string) => void;
  kpis: OperationalKPIs;
}

export const UnifiedOperationsPanel: React.FC<UnifiedOperationsPanelProps> = ({
  incidents,
  selectedIncident,
  onSelectIncident,
  weights,
  onUpdateWeights,
  crews,
  contractors,
  onDispatchInspection,
  onSubmitInspectionAct,
  onAssignToContractor,
  onAssignToBrigade,
  onStartRepair,
  onCompleteRestoration,
  kpis,
}) => {
  const [activeTab, setActiveTab] = useState<'priority' | 'resources' | 'ai'>('priority');
  const [resourceSubTab, setResourceSubTab] = useState<'crews' | 'contractors'>('crews');
  const [crewFilter, setCrewFilter] = useState<'ALL' | 'AVAILABLE' | 'BUSY'>('ALL');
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
          weights,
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
    <div className="flex flex-col h-full bg-[#0d1424] border-l border-slate-800/80 text-xs font-mono select-none">
      {/* Tab Navigation */}
      <div className="flex border-b border-slate-800/80 bg-[#090f1b]">
        <button
          onClick={() => setActiveTab('priority')}
          className={`flex-1 py-2.5 text-center transition-colors ${
            activeTab === 'priority'
              ? 'text-amber-400 border-b-2 border-amber-400 font-bold bg-slate-900/60'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Avarijos & Aktai ({incidents.length})
        </button>
        <button
          onClick={() => setActiveTab('resources')}
          className={`flex-1 py-2.5 text-center transition-colors ${
            activeTab === 'resources'
              ? 'text-cyan-400 border-b-2 border-cyan-400 font-bold bg-slate-900/60'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Pajėgos: Brigados & Rangovai
        </button>
        <button
          onClick={() => setActiveTab('ai')}
          className={`flex-1 py-2.5 text-center transition-colors ${
            activeTab === 'ai'
              ? 'text-indigo-400 border-b-2 border-indigo-400 font-bold bg-slate-900/60'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Dispečerio AI
        </button>
      </div>

      {/* Tab 1: Prioritized Incidents with Inspection & Contractor Assignment Flow */}
      {activeTab === 'priority' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          {/* Top Bar: Priorities header & Weights Config Toggle */}
          <div className="flex items-center justify-between pb-1 border-b border-slate-800">
            <span className="text-[10px] uppercase font-bold text-slate-400">
              Atstatymo prioritetai (MCDA)
            </span>
            <button
              onClick={() => setIsWeightsConfigOpen(!isWeightsConfigOpen)}
              className={`px-2 py-0.5 rounded text-[10px] font-mono flex items-center gap-1 border transition-colors ${
                isWeightsConfigOpen
                  ? 'bg-amber-400 text-slate-950 border-amber-400 font-bold'
                  : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
              }`}
              title="Keisti MCDA prioriteto svorius"
            >
              <Sliders className="w-3 h-3" />
              <span>Svoriai</span>
            </button>
          </div>

          {/* Interactive Weights Configuration Drawer */}
          {isWeightsConfigOpen && (
            <div className="p-3 rounded-xl bg-[#0b1220] border border-amber-500/40 space-y-2.5 text-[10px] font-mono animate-fadeIn">
              <div className="flex items-center justify-between text-slate-200 font-bold">
                <span>MCDA svorių reguliavimas:</span>
                <button
                  onClick={() => onUpdateWeights(DEFAULT_PRIORITY_WEIGHTS)}
                  className="text-amber-400 hover:text-amber-300 flex items-center gap-1 text-[10px]"
                  title="Atstatyti numatytuosius svorius"
                >
                  <RotateCcw className="w-3 h-3" /> Atstatyti
                </button>
              </div>

              <div className="space-y-2 font-sans text-[11px]">
                <div>
                  <div className="flex justify-between text-slate-300">
                    <span>Vartotojų skaičius:</span>
                    <span className="text-amber-300 font-bold font-mono">{weights.customerWeight}%</span>
                  </div>
                  <input
                    type="range"
                    min="5"
                    max="70"
                    value={weights.customerWeight}
                    onChange={e => onUpdateWeights({ ...weights, customerWeight: Number(e.target.value) })}
                    className="w-full accent-amber-400 h-1 bg-slate-800 rounded cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-slate-300">
                    <span>Kritinė infrastruktūra (Ligoninė ir kt.):</span>
                    <span className="text-rose-300 font-bold font-mono">{weights.criticalWeight}%</span>
                  </div>
                  <input
                    type="range"
                    min="5"
                    max="70"
                    value={weights.criticalWeight}
                    onChange={e => onUpdateWeights({ ...weights, criticalWeight: Number(e.target.value) })}
                    className="w-full accent-rose-400 h-1 bg-slate-800 rounded cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-slate-300">
                    <span>Avarijos trukmė:</span>
                    <span className="text-cyan-300 font-bold font-mono">{weights.durationWeight}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="50"
                    value={weights.durationWeight}
                    onChange={e => onUpdateWeights({ ...weights, durationWeight: Number(e.target.value) })}
                    className="w-full accent-cyan-400 h-1 bg-slate-800 rounded cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-slate-300">
                    <span>Remonto pastangos:</span>
                    <span className="text-purple-300 font-bold font-mono">{weights.effortWeight}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="30"
                    value={weights.effortWeight}
                    onChange={e => onUpdateWeights({ ...weights, effortWeight: Number(e.target.value) })}
                    className="w-full accent-purple-400 h-1 bg-slate-800 rounded cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-slate-300">
                    <span>AI Patikimumas:</span>
                    <span className="text-emerald-300 font-bold font-mono">{weights.confidenceWeight}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="30"
                    value={weights.confidenceWeight}
                    onChange={e => onUpdateWeights({ ...weights, confidenceWeight: Number(e.target.value) })}
                    className="w-full accent-emerald-400 h-1 bg-slate-800 rounded cursor-pointer"
                  />
                </div>
              </div>
            </div>
          )}

          {incidents.length === 0 ? (
            <div className="p-8 text-center text-slate-500">
              Avarijų nėra. Visi elektros tinklo mazgai veikia nominaliu režimu.
            </div>
          ) : (
            <>
              {/* Focused Incident Card */}
              {currentIncident && (() => {
                const { bestCrew } = recommendBestCrew(currentIncident, crews);
                const hasAct = Boolean(currentIncident.inspectionAct);
                const status = currentIncident.status;

                return (
                  <div className="p-3.5 rounded-xl bg-[#111a2e] border border-amber-500/30 space-y-3 shadow-lg">
                    {/* Header line: Priority, Category, Status */}
                    <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-amber-400 text-slate-950 font-bold text-[11px]">
                          PRIORITETAS #{currentIncident.rank}
                        </span>
                        <span className="text-slate-400 font-bold">{currentIncident.id}</span>
                      </div>
                      <span className="text-amber-400 font-bold">
                        Balas: {currentIncident.priorityScore}/100
                      </span>
                    </div>

                    {/* Title & Location */}
                    <div>
                      <h3 className="font-sans font-bold text-sm text-slate-100">
                        {currentIncident.title}
                      </h3>
                      <div className="text-[11px] text-slate-400 mt-0.5 flex items-center justify-between">
                        <span>📍 {currentIncident.location}</span>
                        <span className="text-cyan-400">{currentIncident.voltageLevel}</span>
                      </div>
                    </div>

                    {/* Excel data mode: evidence and linked customer complaints */}
                    {currentIncident.detectionSource && (
                      <div className="p-2 rounded-lg bg-[#090f1b] border border-slate-800 space-y-1.5 text-[11px]">
                        <div className="flex items-center justify-between text-[10px] uppercase font-bold">
                          <span className="text-slate-400">
                            {currentIncident.detectionSource === 'TELEMETRY' ? 'Skaitiklių duomenys' : 'Tik klientų kreipiniai'}
                          </span>
                          <span className="text-slate-500 font-mono normal-case">
                            {currentIncident.firstDetectedTime} · {currentIncident.durationMinutes} min. · patikimumas {Math.round(currentIncident.confidence * 100)}%
                          </span>
                        </div>
                        <p className="font-sans text-slate-300 leading-snug">{currentIncident.telemetryEvidence}</p>
                        {(currentIncident.customerComplaints?.length ?? 0) > 0 && (
                          <div className="space-y-1 pt-1 border-t border-slate-800">
                            <div className="text-[10px] uppercase font-bold text-slate-400">
                              Klientų kreipiniai ({currentIncident.customerComplaints!.length}):
                            </div>
                            {currentIncident.customerComplaints!.slice(0, 5).map(c => (
                              <div key={c.id} className="flex items-start justify-between gap-2 font-mono text-[10px]">
                                <span className="text-slate-300">
                                  {c.registeredAt.slice(11, 16)} · {c.subTopic}
                                  <span className="text-slate-500"> · {c.source}</span>
                                </span>
                                <span className={c.status === 'Įvykdyta' ? 'text-emerald-400' : 'text-amber-300'}>{c.status}</span>
                              </div>
                            ))}
                            {currentIncident.customerComplaints!.length > 5 && (
                              <div className="text-[10px] text-slate-500 font-mono">
                                ir dar {currentIncident.customerComplaints!.length - 5}…
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Current Dispatch Status Pill */}
                    <div className="p-2 rounded-lg bg-[#090f1b] border border-slate-800 flex items-center justify-between text-[11px]">
                      <span className="text-slate-400">Dabartinis etapas:</span>
                      <span className="font-bold text-amber-300">
                        {status === 'Detected' && '1. Užregistruota (Reikalinga žvalgyba)'}
                        {status === 'Inspection dispatched' && '2. Žvalgyba vietoje (Rengiamas aktas)'}
                        {status === 'Act submitted' && '3. Gautas aktas (Laukia dispečerio sprendimo)'}
                        {status === 'Assigned to Contractor' && `4. Vykdo Rangovas (${currentIncident.assignedContractorName})`}
                        {status === 'Assigned to Brigade' && `4. Vykdo Vidinė brigada (${currentIncident.assignedCrewId})`}
                        {status === 'Repair in progress' && '5. Vyksta remonto darbai'}
                        {status === 'Restored' && '6. Galia atstatyta'}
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
                        Dispečerio eiga: Žvalgyba → Aktas → Rangovas ar Brigada
                      </div>

                      {/* STEP 1: Not yet inspected */}
                      {status === 'Detected' && (
                        <div className="space-y-2">
                          <p className="text-[11px] font-sans text-slate-300 leading-normal">
                            {currentIncident.detectionSource === 'COMPLAINTS'
                              ? 'Gedimas nustatytas iš klientų kreipinių (skaitiklių signalų nėra).'
                              : 'Gedimas užfiksuotas telemetrijos.'}{' '}
                            Reikia išsiųsti operatyvinę brigadą įvertinti pažeidimų mąstą ir surašyti defektinį aktą.
                          </p>
                          <button
                            onClick={() => {
                              if (bestCrew) onDispatchInspection(currentIncident.id, bestCrew.id);
                            }}
                            className="w-full py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 transition-colors"
                          >
                            <Search className="w-4 h-4" />
                            Siųsti {bestCrew?.name || 'brigadą'} atlikti apžiūrą
                          </button>
                        </div>
                      )}

                      {/* STEP 2: Inspecting in progress */}
                      {status === 'Inspection dispatched' && (
                        <div className="space-y-2">
                          <div className="flex items-center gap-2 text-amber-300 text-[11px]">
                            <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-400" />
                            <span>Brigada atvyko į vietą ir fiksuoja pažeidimus...</span>
                          </div>
                          <button
                            onClick={() => onSubmitInspectionAct(currentIncident.id)}
                            className="w-full py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 transition-colors shadow-md"
                          >
                            <FileText className="w-4 h-4" />
                            Gauti ir atverti apžiūros aktą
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
                            Atverti pilną apžiūros aktą
                          </button>

                          {/* Decision Options */}
                          <div className="grid grid-cols-1 gap-2 pt-1">
                            {/* Option A: Contractor */}
                            <div className="p-2 rounded-lg bg-[#0b1220] border border-amber-500/30 space-y-1.5">
                              <div className="flex items-center justify-between text-amber-400 font-bold text-[10px]">
                                <span className="flex items-center gap-1"><Building className="w-3.5 h-3.5" /> Rangovas:</span>
                                <span className="text-slate-400">SLA ir sunkiasvorė technika</span>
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
                                Priskirti pasirinktam Rangovui
                              </button>
                            </div>

                            {/* Option B: Internal Brigade */}
                            <div className="p-2 rounded-lg bg-[#0b1220] border border-cyan-500/30 space-y-1.5">
                              <div className="flex items-center justify-between text-cyan-400 font-bold text-[10px]">
                                <span className="flex items-center gap-1"><Truck className="w-3.5 h-3.5" /> Vidinė brigada:</span>
                                <span className="text-slate-400">Operatyvinis komutavimas</span>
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
                                className="w-full py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 shadow transition-colors"
                              >
                                <Truck className="w-3.5 h-3.5" />
                                Priskirti pasirinktai Brigadai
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
                              {currentIncident.assignedContractorName || currentIncident.assignedCrewId}
                            </strong>
                            <div className="text-[10px] text-slate-400 mt-0.5">
                              Remonto komanda vietoje šalina nuvirtusius medžius ir montuoja atramą.
                            </div>
                          </div>

                          {status !== 'Repair in progress' ? (
                            <button
                              onClick={() => onStartRepair(currentIncident.id)}
                              className="w-full py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs flex items-center justify-center gap-1.5"
                            >
                              <Wrench className="w-3.5 h-3.5" />
                              Fiksuoti darbų pradžią
                            </button>
                          ) : (
                            <button
                              onClick={() => onCompleteRestoration(currentIncident.id)}
                              className="w-full py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 shadow-md"
                            >
                              <CheckCircle2 className="w-4 h-4" />
                              Patvirtinti atstatymą ir įjungti įtampą
                            </button>
                          )}
                        </div>
                      )}

                      {/* STEP 5: Restored */}
                      {status === 'Restored' && (
                        <div className="space-y-2">
                          <div className="p-2 rounded bg-emerald-950/40 border border-emerald-800/80 text-emerald-300 text-center font-bold text-xs flex items-center justify-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                            Galia atstatyta, linija veikia nominaliu režimu
                          </div>
                          {currentIncident.inspectionAct && (
                            <button
                              onClick={() => setIsActModalOpen(true)}
                              className="w-full py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-slate-300 border border-slate-700 text-[11px] flex items-center justify-center gap-1.5"
                            >
                              <FileText className="w-3.5 h-3.5 text-slate-400" />
                              Peržiūrėti užbaigtą aktą ({currentIncident.inspectionAct.actNumber})
                            </button>
                          )}
                        </div>
                      )}
                    </div>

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
                        {isGeneratingAiBrief ? 'Generuojama Gemini analizė...' : 'Gauti AI dispečerio ataskaitą'}
                      </button>
                    )}
                  </div>
                );
              })()}

              {/* Other Incidents List */}
              <div className="space-y-1.5 pt-2">
                <span className="text-slate-500 uppercase tracking-wider text-[10px]">
                  Kiti aktyvūs gedimai ({incidents.length}):
                </span>
                {incidents.map(inc => {
                  const isSelected = currentIncident?.id === inc.id;
                  return (
                    <div
                      key={inc.id}
                      onClick={() => onSelectIncident(inc)}
                      className={`p-2.5 rounded-lg border cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-slate-800/80 border-amber-400/60'
                          : 'bg-[#101828] border-slate-800/80 hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-bold text-slate-200">
                          #{inc.rank} · {inc.location}
                        </span>
                        <span className={inc.status === 'Restored' ? 'text-emerald-400' : 'text-amber-400'}>
                          {inc.status === 'Restored' ? 'Atstatyta' : `${inc.affectedCustomers} vart.`}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 font-sans truncate mt-0.5">
                        {inc.title}
                      </div>
                      <div className="text-[10px] text-slate-500 font-mono mt-1 flex items-center justify-between">
                        <span>ETA: {inc.restorationEta}</span>
                        <span className="text-cyan-400">{inc.status}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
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
              Vidinės Brigados ({crews.length})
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

              {filteredCrews.map(crew => {
                const isAvailable = crew.status === 'AVAILABLE';
                const isExpanded = expandedCrewId === crew.id;

                return (
                  <div key={crew.id} className="p-3 rounded-xl bg-[#111a2e] border border-slate-800/80 space-y-2">
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-100 text-sm">{crew.name}</span>
                          <span className="text-[10px] text-cyan-400 bg-slate-900 px-1.5 py-0.2 rounded border border-slate-700">
                            {crew.callSign}
                          </span>
                        </div>
                        <div className="text-slate-300 text-[11px] mt-0.5">
                          Vadovas: <strong>{crew.leader}</strong> ({crew.membersCount} darbuotojai)
                        </div>
                      </div>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${isAvailable ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'}`}>
                        {isAvailable ? 'Laisva' : 'Užimta'}
                      </span>
                    </div>

                    <div className="text-[11px] text-slate-300 bg-[#090f1b] p-2 rounded-lg border border-slate-800 space-y-1">
                      <div>📍 Baza: {crew.currentLocation}</div>
                      <div>🚛 Transportas: {crew.vehicle}</div>
                      <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-slate-800">
                        <span className="flex items-center gap-1"><Radio className="w-3 h-3 text-cyan-400" /> {crew.contactFreq}</span>
                        <span className="flex items-center gap-1"><Phone className="w-3 h-3 text-amber-400" /> {crew.phone}</span>
                      </div>
                    </div>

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

      {/* Tab 3: Ask Storm AI (Copilot) */}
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
