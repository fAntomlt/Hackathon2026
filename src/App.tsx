import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  GridNode,
  TopologyLink,
  Crew,
  Incident,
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
  DEFAULT_PRIORITY_MODEL,
  PriorityModelConfig,
  prioritizeIncidents,
} from './engine/priorityModel';
import {
  getTelemetryForStage,
  getIncidentsForStage,
  getGridNodesForStage,
  getTopologyLinksForStage,
  getCrewsForStage,
} from './engine/simulationScenarios';
import {
  Dataset,
  DatasetIndex,
  buildDatasetIndex,
  detectDayIncidents,
  incidentsAtCursor,
  peakTime,
  buildGrid,
  telemetryUntil,
} from './engine/datasetEngine';
import { Header, DataMode } from './components/Header';
import { DatasetTimeline } from './components/DatasetTimeline';
import { KpiBar } from './components/KpiBar';
import { LithuaniaMap, MapFocusRequest } from './components/LithuaniaMap';
import { UnifiedOperationsPanel } from './components/UnifiedOperationsPanel';
import { AssetInspector } from './components/AssetInspector';
import { DataImportModal } from './components/DataImportModal';
import { TelemetryLogModal } from './components/TelemetryLogModal';
import { PanelRightClose, PanelRightOpen } from 'lucide-react';
import { Contractor } from './types/grid';

export default function App() {
  // Data source: imported Excel dataset (default when it loads) or the scripted demo
  const [dataMode, setDataMode] = useState<DataMode>('DEMO');
  const [datasetIndex, setDatasetIndex] = useState<DatasetIndex | null>(null);
  const [datasetError, setDatasetError] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [cursorMs, setCursorMs] = useState<number>(0);
  // Dispatcher actions in data mode, re-applied whenever incidents are recomputed for a new cursor time
  const [incidentOverrides, setIncidentOverrides] = useState<Record<string, Partial<Incident>>>({});

  // Map fly-to requests (set on user selection only, so recomputing data never moves the map)
  const [focusRequest, setFocusRequest] = useState<MapFocusRequest | null>(null);
  const focusOnAsset = (assetId: string) => setFocusRequest({ assetId, nonce: Date.now() });

  // Simulation Stage (1 to 6)
  const [currentStage, setCurrentStage] = useState<SimulationStage>(1);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  // Configuration Weights
  // Priority model from Storm_AI_Commander_prioritetu_modelis.xlsx; `priorityModel` holds the dispatcher's weight edits
  const [excelPriorityModel, setExcelPriorityModel] = useState<PriorityModelConfig>(DEFAULT_PRIORITY_MODEL);
  const [priorityModel, setPriorityModel] = useState<PriorityModelConfig>(DEFAULT_PRIORITY_MODEL);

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

  // Load the Excel-derived dataset once
  useEffect(() => {
    fetch('/api/data/dataset')
      .then(async res => {
        if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `HTTP ${res.status}`);
        return res.json() as Promise<Dataset>;
      })
      .then(dataset => {
        const index = buildDatasetIndex(dataset);
        setDatasetIndex(index);
        // Start on the day with the most outage signals (the storm), at its busiest moment
        const busiest = [...index.days].sort((a, b) => b.outageSignals - a.outageSignals)[0];
        if (busiest) {
          setSelectedDate(busiest.date);
          setCursorMs(peakTime(detectDayIncidents(index, busiest)));
        }
        setCrews(INITIAL_CREWS);
        setDataMode('EXCEL');
      })
      .catch(err => {
        console.warn('Dataset unavailable, staying in demo mode:', err);
        setDatasetError(err instanceof Error ? err.message : String(err));
      });
  }, []);

  const selectedDay = useMemo(
    () => datasetIndex?.days.find(d => d.date === selectedDate) ?? null,
    [datasetIndex, selectedDate]
  );

  const dayIncidents = useMemo(
    () => (datasetIndex && selectedDay ? detectDayIncidents(datasetIndex, selectedDay) : null),
    [datasetIndex, selectedDay]
  );

  // Data mode: recompute incidents + map for the replay cursor, keeping dispatcher actions
  useEffect(() => {
    if (dataMode !== 'EXCEL' || !datasetIndex || !dayIncidents) return;
    const incidents = incidentsAtCursor(datasetIndex, dayIncidents, cursorMs).map(inc => {
      const override = incidentOverrides[inc.id];
      if (!override) return inc;
      // Restoration seen in the meter data wins over a stale dispatcher status
      return inc.status === 'Restored' ? { ...inc, ...override, status: inc.status, restorationEta: inc.restorationEta } : { ...inc, ...override };
    });
    // Free crews whose incident the meters report as restored
    const restoredIds = new Set(incidents.filter(i => i.status === 'Restored').map(i => i.id));
    setCrews(prev =>
      prev.some(c => c.assignedIncidentId && restoredIds.has(c.assignedIncidentId))
        ? prev.map(c =>
            c.assignedIncidentId && restoredIds.has(c.assignedIncidentId)
              ? { ...c, status: 'AVAILABLE', assignedIncidentId: undefined }
              : c
          )
        : prev
    );
    setRawIncidents(incidents);
    setSelectedIncident(prev => {
      const same = prev && incidents.find(i => i.id === prev.id);
      // No selection yet: the effect below picks the highest-priority incident once ranked
      return same ?? null;
    });
  }, [dataMode, datasetIndex, dayIncidents, cursorMs, incidentOverrides]);

  // Data mode map: rebuilt when incidents change; the selected incident's area also shows its transformers
  const focusedIncidentAssetId = selectedIncident?.assetId;
  useEffect(() => {
    if (dataMode !== 'EXCEL' || !datasetIndex) return;
    const grid = buildGrid(datasetIndex, rawIncidents, focusedIncidentAssetId);
    setNodes(grid.nodes);
    setLinks(grid.links);
  }, [dataMode, datasetIndex, rawIncidents, focusedIncidentAssetId]);

  const handleDataModeChange = (mode: DataMode) => {
    if (mode === dataMode) return;
    setIsPlaying(false);
    setSelectedAsset(null);
    setIncidentOverrides({});
    setCrews(INITIAL_CREWS);
    setDataMode(mode);
    if (mode === 'DEMO') {
      setCurrentStage(1);
      loadDemoStage(1);
    }
  };

  const handleSelectDate = (date: string) => {
    if (!datasetIndex) return;
    const day = datasetIndex.days.find(d => d.date === date);
    if (!day) return;
    setIsPlaying(false);
    setSelectedDate(date);
    setCursorMs(peakTime(detectDayIncidents(datasetIndex, day)));
  };

  const loadDemoStage = (stage: SimulationStage) => {
    const updatedNodes = getGridNodesForStage(stage);
    const updatedLinks = getTopologyLinksForStage(stage);
    const updatedCrews = getCrewsForStage(stage);
    const stageIncidents = getIncidentsForStage(stage);

    setNodes(updatedNodes);
    setLinks(updatedLinks);
    setCrews(updatedCrews);
    setRawIncidents(stageIncidents);

    if (stageIncidents.length > 0) {
      setSelectedIncident(stageIncidents[0]);
    } else {
      setSelectedIncident(null);
    }
  };

  // Load stage state whenever currentStage changes (demo mode)
  useEffect(() => {
    if (dataMode === 'DEMO') loadDemoStage(currentStage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentStage]);

  // Load the priority model settings (falls back to the built-in copy of the workbook values)
  useEffect(() => {
    fetch('/api/data/priority-model')
      .then(res => (res.ok ? (res.json() as Promise<PriorityModelConfig>) : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then(model => {
        setExcelPriorityModel(model);
        setPriorityModel(model);
      })
      .catch(err => console.warn('Priority model unavailable, using built-in defaults:', err));
  }, []);

  // Score and rank incidents with the priority model whenever incidents, crews or weights change
  const rankedIncidents = useMemo(() => {
    const positions = new Map(nodes.map(n => [n.id, { lat: n.lat, lng: n.lng }]));
    const activeByRegion = new Map<string, number>();
    rawIncidents
      .filter(i => i.status !== 'Restored' && i.status !== 'Closed')
      .forEach(i => activeByRegion.set(i.region, (activeByRegion.get(i.region) ?? 0) + 1));
    const customerReference = Math.max(
      0,
      ...nodes
        .filter(n => n.type === 'FEEDER' || (n.type === 'SUBSTATION' && !n.voltageLevel.includes('110')))
        .map(n => n.downstreamCustomerCount)
    ) || 3000;
    return prioritizeIncidents(rawIncidents, { crews, positions, activeByRegion, customerReference }, priorityModel);
  }, [rawIncidents, crews, nodes, priorityModel]);

  // Data mode replay: advance the cursor 15 minutes every 1.5 s until the end of the day
  useEffect(() => {
    if (!isPlaying || dataMode !== 'EXCEL' || !selectedDay) return;
    const dayEnd = selectedDay.startMs + 24 * 3600_000 - 60_000;
    const timer = setInterval(() => {
      setCursorMs(prev => {
        if (prev >= dayEnd) {
          setIsPlaying(false);
          return dayEnd;
        }
        return Math.min(dayEnd, prev + 15 * 60_000);
      });
    }, 1500);
    return () => clearInterval(timer);
  }, [isPlaying, dataMode, selectedDay]);

  // Auto-play timer for simulation
  useEffect(() => {
    if (!isPlaying || dataMode !== 'DEMO') return;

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
  }, [isPlaying, dataMode]);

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
      dataMode === 'DEMO' && currentStage === 6
        ? 1840
        : restoredIncidents.reduce((sum, i) => sum + i.affectedCustomers, 0);

    const availableCrewsCount = crews.filter(c => c.status === 'AVAILABLE').length;

    if (dataMode === 'EXCEL') {
      const avgRestorationHours = restoredIncidents.length
        ? restoredIncidents.reduce((sum, i) => sum + i.durationMinutes, 0) / restoredIncidents.length / 60
        : 0;
      // SAIDI for the day so far: customer-minutes interrupted / all metered customers
      const customerMinutes = rankedIncidents.reduce((sum, i) => sum + i.affectedCustomers * i.durationMinutes, 0);
      return {
        activeOutages: active.length,
        customersWithoutPower,
        criticalFacilitiesAffected: critSet.size,
        estimatedCustomersRestored: restoredCustomers,
        availableCrews: availableCrewsCount,
        totalCrews: crews.length,
        averageRestorationTimeHours: Math.round(avgRestorationHours * 10) / 10,
        aiRecommendationsPending: active.length,
        systemReliabilitySaidi: datasetIndex ? Math.round((customerMinutes / datasetIndex.totalMeters) * 10) / 10 : 0,
      };
    }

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
  }, [rankedIncidents, crews, currentStage, dataMode, datasetIndex]);

  // Telemetry signals for the current stage / replay cursor
  const currentTelemetry = useMemo(() => {
    if (dataMode === 'EXCEL' && datasetIndex && selectedDay) {
      return telemetryUntil(datasetIndex, selectedDay, cursorMs);
    }
    return getTelemetryForStage(currentStage);
  }, [currentStage, dataMode, datasetIndex, selectedDay, cursorMs]);

  // Default selection: the top-priority active incident
  useEffect(() => {
    if (selectedIncident || rankedIncidents.length === 0) return;
    setSelectedIncident(rankedIncidents.find(i => i.status !== 'Restored' && i.status !== 'Closed') ?? rankedIncidents[0]);
  }, [rankedIncidents, selectedIncident]);

  // Priority class of each active incident asset, for map emphasis
  const priorityByAsset = useMemo(
    () =>
      new Map(
        rankedIncidents
          .filter(i => i.priority && i.status !== 'Restored' && i.status !== 'Closed')
          .map(i => [i.assetId, i.priority!.priorityClass])
      ),
    [rankedIncidents]
  );

  const activeIncidentAssetIds = useMemo(
    () => rankedIncidents.filter(i => i.status !== 'Restored' && i.status !== 'Closed').map(i => i.assetId),
    [rankedIncidents]
  );

  // Map storm cells over the regions with the most active incidents (data mode)
  const stormCenters = useMemo(() => {
    if (dataMode !== 'EXCEL' || !datasetIndex) return undefined;
    const activeByRegion = new Map<string, number>();
    rankedIncidents
      .filter(i => i.status !== 'Restored' && i.status !== 'Closed')
      .forEach(i => activeByRegion.set(i.region, (activeByRegion.get(i.region) ?? 0) + 1));
    return [...activeByRegion.entries()]
      .filter(([, n]) => n >= 3)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .flatMap(([name, n]) => {
        const region = datasetIndex.dataset.regions.find(r => r.name === name);
        return region ? [{ lat: region.lat, lng: region.lng, label: `${name}: ${n} gedim.` }] : [];
      });
  }, [dataMode, datasetIndex, rankedIncidents]);

  // Applies a dispatcher change to an incident; in data mode it is also remembered across cursor moves
  const updateIncident = useCallback(
    (incidentId: string, patch: Partial<Incident>) => {
      setRawIncidents(prev => prev.map(i => (i.id === incidentId ? { ...i, ...patch } : i)));
      if (dataMode === 'EXCEL') {
        setIncidentOverrides(prev => ({ ...prev, [incidentId]: { ...prev[incidentId], ...patch } }));
      }
    },
    [dataMode]
  );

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

    updateIncident(incidentId, { status: 'Inspection dispatched', inspectingCrewId: crewId });
  };

  // 2. Apžiūros aktas: Crew submits damage assessment act
  const handleSubmitInspectionAct = (incidentId: string) => {
    const targetInc = rawIncidents.find(i => i.id === incidentId);
    const crew = crews.find(c => c.id === targetInc?.inspectingCrewId);
    const act = generateDefaultInspectionAct(incidentId, targetInc?.location || 'Lietuva', crew);

    updateIncident(incidentId, { status: 'Act submitted', inspectionAct: act });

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

    updateIncident(incidentId, {
      status: 'Assigned to Contractor',
      assignedContractorId: contractorId,
      assignedContractorName: contractor?.name || 'Išorinis Rangovas',
      targetRestorationTime: `Numatoma pabaiga po ${contractor?.slaResponseMinutes || 35} min.`,
    });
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

    updateIncident(incidentId, {
      status: 'Assigned to Brigade',
      assignedCrewId: crewId,
      targetRestorationTime: `Vidinė brigada vietoje (~${crew?.estimatedRepairDurationMinutes || 45} min.)`,
    });
  };

  // 4. Pradėti remonto darbus
  const handleStartRepair = (incidentId: string) => {
    updateIncident(incidentId, { status: 'Repair in progress' });
  };

  // 5. Užbaigti atstatymą
  const handleCompleteRestoration = (incidentId: string) => {
    updateIncident(incidentId, { status: 'Restored', restorationEta: 'ATSTATYTA' });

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
        dataMode={dataMode}
        onDataModeChange={handleDataModeChange}
        isDatasetAvailable={Boolean(datasetIndex)}
        datasetControls={
          datasetIndex && (
            <DatasetTimeline
              days={datasetIndex.days}
              selectedDate={selectedDate}
              onSelectDate={handleSelectDate}
              cursorMs={cursorMs}
              onCursorChange={setCursorMs}
              isPlaying={isPlaying}
              onPlayToggle={() => setIsPlaying(!isPlaying)}
              onJumpToPeak={() => {
                setIsPlaying(false);
                if (dayIncidents) setCursorMs(peakTime(dayIncidents));
              }}
            />
          )
        }
      />
      {datasetError && dataMode === 'DEMO' && !datasetIndex && (
        <div className="px-4 py-1 text-[11px] font-mono text-amber-300 bg-amber-500/10 border-b border-amber-500/20">
          Excel duomenys neįkelti ({datasetError}) – rodomas demo scenarijus.
        </div>
      )}

      {/* 2. Light & Uncluttered KPI Bar */}
      <KpiBar
        kpis={kpis}
        stormFront={dataMode === 'EXCEL' ? (stormCenters ?? []).map(c => c.label.split(':')[0]) : undefined}
      />

      {/* 3. Main Operational Canvas */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* CENTER / DOMINANT: Lithuania map */}
        <div className="flex-1 h-full relative">
          <LithuaniaMap
            nodes={nodes}
            links={links}
            crews={crews}
            selectedAsset={selectedAsset}
            onSelectAsset={node => {
              setSelectedAsset(node);
              focusOnAsset(node.id);
              const relatedInc = rankedIncidents.find(
                i => i.assetId === node.id || i.assetId === node.parentId
              );
              if (relatedInc) {
                setSelectedIncident(relatedInc);
              }
            }}
            highlightedIncidentAssetId={selectedIncident?.assetId}
            focusRequest={focusRequest}
            activeIncidentAssetIds={activeIncidentAssetIds}
            priorityByAsset={priorityByAsset}
            regions={dataMode === 'EXCEL' ? datasetIndex?.dataset.regions : undefined}
            stormCenters={stormCenters}
            schematicNote={dataMode === 'EXCEL' ? 'Objektų vietos schematinės (duomenyse nėra koordinačių)' : undefined}
            resetViewKey={dataMode}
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
              selectedIncident={
                (selectedIncident && rankedIncidents.find(i => i.id === selectedIncident.id)) ?? selectedIncident
              }
              onSelectIncident={inc => {
                // Only fly to the fault; the asset inspector opens when an object is clicked on the map
                setSelectedIncident(inc);
                setSelectedAsset(null);
                focusOnAsset(inc.assetId);
              }}
              priorityModel={priorityModel}
              excelPriorityModel={excelPriorityModel}
              onUpdatePriorityModel={setPriorityModel}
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
