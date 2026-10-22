import React, { useState, useEffect, useMemo } from 'react';
import {
  GridNode,
  TopologyLink,
  Crew,
  Incident,
  PriorityWeights,
  OperationalKPIs,
  SimulationStage,
} from './types/grid';
import {
  INITIAL_GRID_NODES,
  INITIAL_TOPOLOGY_LINKS,
  INITIAL_CREWS,
  INITIAL_CONTRACTORS,
  generateDefaultInspectionAct,
} from './data/lithuaniaGridData';
import {
  DEFAULT_PRIORITY_WEIGHTS,
  rankIncidents,
} from './engine/priorityEngine';
import {
  getTelemetryForStage,
  getIncidentsForStage,
  getGridNodesForStage,
  getTopologyLinksForStage,
  getCrewsForStage,
} from './engine/simulationScenarios';
import { Header } from './components/Header';
import { KpiBar } from './components/KpiBar';
import { FakeGridMap } from './components/FakeGridMap';
import { UnifiedOperationsPanel } from './components/UnifiedOperationsPanel';
import { AssetInspector } from './components/AssetInspector';
import { DataImportModal } from './components/DataImportModal';
import { TelemetryLogModal } from './components/TelemetryLogModal';
import { PanelRightClose, PanelRightOpen } from 'lucide-react';
import { Contractor } from './types/grid';

export default function App() {
  // Simulation Stage (1 to 6)
  const [currentStage, setCurrentStage] = useState<SimulationStage>(1);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  // Configuration Weights
  const [weights, setWeights] = useState<PriorityWeights>(DEFAULT_PRIORITY_WEIGHTS);

  // Primary Grid State
  const [nodes, setNodes] = useState<GridNode[]>(INITIAL_GRID_NODES);
  const [links, setLinks] = useState<TopologyLink[]>(INITIAL_TOPOLOGY_LINKS);
  const [crews, setCrews] = useState<Crew[]>(INITIAL_CREWS);
  const [contractors, setContractors] = useState<Contractor[]>(INITIAL_CONTRACTORS);
  const [rawIncidents, setRawIncidents] = useState<Incident[]>([]);

  // Selection State
  const [selectedAsset, setSelectedAsset] = useState<GridNode | null>(null);
  const [selectedIncident, setSelectedIncident] = useState<Incident | null>(null);

  // Sidebar Visibility Toggle for Fullscreen Map
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(true);

  // Modals
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isTelemetryModalOpen, setIsTelemetryModalOpen] = useState(false);

  // Load stage state whenever currentStage changes
  useEffect(() => {
    const updatedNodes = getGridNodesForStage(currentStage);
    const updatedLinks = getTopologyLinksForStage(currentStage);
    const updatedCrews = getCrewsForStage(currentStage);
    const stageIncidents = getIncidentsForStage(currentStage);

    setNodes(updatedNodes);
    setLinks(updatedLinks);
    setCrews(updatedCrews);
    setRawIncidents(stageIncidents);

    if (stageIncidents.length > 0) {
      setSelectedIncident(stageIncidents[0]);
    } else {
      setSelectedIncident(null);
    }
  }, [currentStage]);

  // Recalculate ranked incidents whenever raw incidents or weights change
  const rankedIncidents = useMemo(() => {
    return rankIncidents(rawIncidents, weights);
  }, [rawIncidents, weights]);

  // Auto-play timer for simulation
  useEffect(() => {
    if (!isPlaying) return;

    const timer = setInterval(() => {
      setCurrentStage(prev => {
        if (prev >= 6) {
          setIsPlaying(false);
          return 6;
        }
        return (prev + 1) as SimulationStage;
      });
    }, 5500);

    return () => clearInterval(timer);
  }, [isPlaying]);

  // Compute Live Operational KPIs
  const kpis: OperationalKPIs = useMemo(() => {
    const active = rankedIncidents.filter(i => i.status !== 'Restored' && i.status !== 'Closed');
    const customersWithoutPower = active.reduce((sum, i) => sum + i.affectedCustomers, 0);

    const critSet = new Set<string>();
    active.forEach(i => {
      i.criticalFacilities?.forEach(c => critSet.add(c.id));
    });

    const restoredIncidents = rankedIncidents.filter(i => i.status === 'Restored' || i.status === 'Closed');
    const restoredCustomers =
      currentStage === 6 ? 1840 : restoredIncidents.reduce((sum, i) => sum + i.affectedCustomers, 0);

    const availableCrewsCount = crews.filter(c => c.status === 'AVAILABLE').length;

    return {
      activeOutages: active.length,
      customersWithoutPower,
      criticalFacilitiesAffected: critSet.size,
      estimatedCustomersRestored: restoredCustomers,
      availableCrews: availableCrewsCount,
      totalCrews: crews.length,
      averageRestorationTimeHours: currentStage >= 2 ? 1.4 : 0.0,
      aiRecommendationsPending: active.length,
      systemReliabilitySaidi: currentStage >= 2 ? 42.6 : 2.1,
    };
  }, [rankedIncidents, crews, currentStage]);

  // Telemetry signals for the current stage
  const currentTelemetry = useMemo(() => {
    return getTelemetryForStage(currentStage);
  }, [currentStage]);

  // 1. Žvalgyba / Apžiūra: Dispatch crew to inspect incident site
  const handleDispatchInspection = (incidentId: string, crewId: string) => {
    setCrews(prev =>
      prev.map(c => {
        if (c.id === crewId) {
          return {
            ...c,
            status: 'EN_ROUTE',
            assignedIncidentId: incidentId,
            currentLocation: `Žvalgyba: Kelyje į ${incidentId}`,
          };
        }
        return c;
      })
    );

    setRawIncidents(prev =>
      prev.map(i => {
        if (i.id === incidentId) {
          return {
            ...i,
            status: 'Inspection dispatched',
            inspectingCrewId: crewId,
          };
        }
        return i;
      })
    );
  };

  // 2. Apžiūros aktas: Crew submits damage assessment act
  const handleSubmitInspectionAct = (incidentId: string) => {
    const targetInc = rawIncidents.find(i => i.id === incidentId);
    const crew = crews.find(c => c.id === targetInc?.inspectingCrewId);
    const act = generateDefaultInspectionAct(incidentId, targetInc?.location || 'Lietuva', crew);

    setRawIncidents(prev =>
      prev.map(i => {
        if (i.id === incidentId) {
          return {
            ...i,
            status: 'Act submitted',
            inspectionAct: act,
          };
        }
        return i;
      })
    );

    // If crew arrived on site
    if (crew) {
      setCrews(prev =>
        prev.map(c => (c.id === crew.id ? { ...c, status: 'ON_SITE', currentLocation: `${targetInc?.location} (Vieta apžiūrėta)` } : c))
      );
    }
  };

  // 3A. Dispečerio sprendimas: Priskirti Rangovui
  const handleAssignToContractor = (incidentId: string, contractorId: string) => {
    const contractor = contractors.find(c => c.id === contractorId);

    setRawIncidents(prev =>
      prev.map(i => {
        if (i.id === incidentId) {
          return {
            ...i,
            status: 'Assigned to Contractor',
            assignedContractorId: contractorId,
            assignedContractorName: contractor?.name || 'Išorinis Rangovas',
            targetRestorationTime: `Numatoma pabaiga po ${contractor?.slaResponseMinutes || 35} min.`,
          };
        }
        return i;
      })
    );
  };

  // 3B. Dispečerio sprendimas: Priskirti Vidinei Brigadai
  const handleAssignToBrigade = (incidentId: string, crewId: string) => {
    const crew = crews.find(c => c.id === crewId);

    setCrews(prev =>
      prev.map(c => {
        if (c.id === crewId) {
          return {
            ...c,
            status: 'ON_SITE',
            assignedIncidentId: incidentId,
          };
        }
        return c;
      })
    );

    setRawIncidents(prev =>
      prev.map(i => {
        if (i.id === incidentId) {
          return {
            ...i,
            status: 'Assigned to Brigade',
            assignedCrewId: crewId,
            targetRestorationTime: `Vidinė brigada vietoje (~${crew?.estimatedRepairDurationMinutes || 45} min.)`,
          };
        }
        return i;
      })
    );
  };

  // 4. Pradėti remonto darbus
  const handleStartRepair = (incidentId: string) => {
    setRawIncidents(prev =>
      prev.map(i => (i.id === incidentId ? { ...i, status: 'Repair in progress' } : i))
    );
  };

  // 5. Užbaigti atstatymą
  const handleCompleteRestoration = (incidentId: string) => {
    setRawIncidents(prev =>
      prev.map(i => (i.id === incidentId ? { ...i, status: 'Restored', restorationEta: 'ATSTATYTA' } : i))
    );

    // Free inspecting / repairing crew
    setCrews(prev =>
      prev.map(c => (c.assignedIncidentId === incidentId ? { ...c, status: 'AVAILABLE', assignedIncidentId: undefined } : c))
    );
  };

  // Handler: Apply Imported Data
  const handleApplyImportedData = (importedNodes: GridNode[], importedLinks: TopologyLink[]) => {
    setNodes(importedNodes);
    setLinks(importedLinks);
  };

  return (
    <div className="flex flex-col h-screen w-screen bg-[#080d19] text-slate-100 overflow-hidden font-sans">
      {/* 1. Sleek Top Bar */}
      <Header
        currentStage={currentStage}
        isPlaying={isPlaying}
        onPlayToggle={() => setIsPlaying(!isPlaying)}
        onSelectStage={setCurrentStage}
        onNextStage={() => {
          setCurrentStage(prev => (prev < 6 ? ((prev + 1) as SimulationStage) : prev));
        }}
        onReset={() => {
          setIsPlaying(false);
          setCurrentStage(1);
        }}
        onOpenImport={() => setIsImportModalOpen(true)}
        onOpenTelemetryLog={() => setIsTelemetryModalOpen(true)}
      />

      {/* 2. Light & Uncluttered KPI Bar */}
      <KpiBar kpis={kpis} />

      {/* 3. Main Operational Canvas */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* CENTER / DOMINANT: Vector Fake Grid Map */}
        <div className="flex-1 h-full relative">
          <FakeGridMap
            nodes={nodes}
            links={links}
            crews={crews}
            selectedAsset={selectedAsset}
            onSelectAsset={node => {
              setSelectedAsset(node);
              const relatedInc = rankedIncidents.find(
                i => i.assetId === node.id || i.assetId === node.parentId
              );
              if (relatedInc) {
                setSelectedIncident(relatedInc);
              }
            }}
            highlightedIncidentAssetId={selectedIncident?.assetId}
            stormActive={currentStage >= 2 && currentStage <= 5}
          />

          {/* Toggle Button to Collapse/Expand Right Panel */}
          <button
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className="absolute top-3 right-3 z-30 p-2 rounded-lg bg-[#0f172a]/90 backdrop-blur-md border border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800 shadow-md transition-colors"
            title={isSidebarOpen ? 'Paslėpti valdymo skydą' : 'Rodyti valdymo skydą'}
          >
            {isSidebarOpen ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
          </button>

          {/* Floating Asset SCADA Inspector when an asset is clicked */}
          {selectedAsset && (
            <AssetInspector
              asset={selectedAsset}
              onClose={() => setSelectedAsset(null)}
              allNodes={nodes}
              onSelectNode={node => setSelectedAsset(node)}
            />
          )}
        </div>

        {/* RIGHT: Unified Operations & AI Dispatch Panel */}
        {isSidebarOpen && (
          <div className="w-96 lg:w-[430px] shrink-0 h-full z-10 animate-fadeIn">
            <UnifiedOperationsPanel
              incidents={rankedIncidents}
              selectedIncident={selectedIncident}
              onSelectIncident={inc => {
                setSelectedIncident(inc);
                const matchingNode = nodes.find(n => n.id === inc.assetId);
                if (matchingNode) {
                  setSelectedAsset(matchingNode);
                }
              }}
              weights={weights}
              onUpdateWeights={setWeights}
              crews={crews}
              contractors={contractors}
              onDispatchInspection={handleDispatchInspection}
              onSubmitInspectionAct={handleSubmitInspectionAct}
              onAssignToContractor={handleAssignToContractor}
              onAssignToBrigade={handleAssignToBrigade}
              onStartRepair={handleStartRepair}
              onCompleteRestoration={handleCompleteRestoration}
              kpis={kpis}
            />
          </div>
        )}
      </div>

      {/* 4. Modals */}
      <DataImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onApplyImportedData={handleApplyImportedData}
      />

      <TelemetryLogModal
        isOpen={isTelemetryModalOpen}
        onClose={() => setIsTelemetryModalOpen(false)}
        telemetrySignals={currentTelemetry}
      />
    </div>
  );
}
