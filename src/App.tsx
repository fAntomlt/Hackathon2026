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
  parseLocal,
  telemetryUntil,
} from './engine/datasetEngine';
import { Header, DataMode, DemoStageControls } from './components/Header';
import { MapSidebar, MapLayers, DEFAULT_MAP_LAYERS } from './components/MapSidebar';
import { KpiExtras } from './components/KpiBar';
import { DatasetTimeline } from './components/DatasetTimeline';
import { KpiBar } from './components/KpiBar';
import { LithuaniaMap, MapFocusRequest } from './components/LithuaniaMap';
import { CrewDispatchCard } from './components/CrewDispatchCard';
import {
  isSyntheticComplaint,
  syntheticCrews,
  withSyntheticComplaints,
  withSyntheticCriticalFacilities,
  withSyntheticNetwork,
  withSyntheticStorm,
} from './engine/syntheticData';
import { Assignment, CrewOverride, applyDispatch, simulateDispatch, stormTravelMinutes, taskFromIncident } from './engine/dispatchSimulation';
import { MapComplaintPoint } from './components/LithuaniaMap';
import { FieldReport, FieldStatus, applyClosure, isIncidentClosed } from './engine/faultClosure';
import { CrewPlan, formatClockMs, formatDuration, nearestCrews, optimizeOrder, planRoute, soonestCrews } from './engine/crewRouting';
import { UnifiedOperationsPanel } from './components/UnifiedOperationsPanel';
import { WorkReport, buildWorkReport } from './engine/workReports';
import { AssetInspector, FaultInfo } from './components/AssetInspector';
import { DataImportModal } from './components/DataImportModal';
import { TelemetryLogModal } from './components/TelemetryLogModal';
import { PanelRightClose, PanelRightOpen } from 'lucide-react';
import { Contractor } from './types/grid';

const PANEL_WIDTH_KEY = 'audra404.panelWidth';
const DEFAULT_PANEL_WIDTH = 440;
const clampPanelWidth = (w: number) => Math.round(Math.min(Math.max(w, 320), Math.max(320, Math.min(960, window.innerWidth - 520))));

export default function App() {
  // Data source: imported Excel dataset (default when it loads) or the scripted demo
  const [dataMode, setDataMode] = useState<DataMode>('DEMO');
  const [rawDataset, setRawDataset] = useState<Dataset | null>(null);
  // Synthetic additions for demonstration (more crews and complaints), switchable in the sidebar
  const [useSynthetic, setUseSynthetic] = useState(true);
  const datasetIndex = useMemo<DatasetIndex | null>(
    () =>
      rawDataset
        ? buildDatasetIndex(
            useSynthetic
              ? withSyntheticStorm(withSyntheticCriticalFacilities(withSyntheticNetwork(withSyntheticComplaints(rawDataset))))
              : rawDataset
          )
        : null,
    [rawDataset, useSynthetic]
  );
  // Crews in data mode: the five base crews, plus ESO and contractor crews in every region when synthetic data is on
  const dataModeCrews = (dataset: Dataset | null = rawDataset, synthetic = useSynthetic): Crew[] =>
    synthetic && dataset ? [...INITIAL_CREWS, ...syntheticCrews(dataset)] : INITIAL_CREWS;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const baseCrews = useMemo(() => dataModeCrews(), [rawDataset, useSynthetic]);
  const [datasetError, setDatasetError] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [cursorMs, setCursorMs] = useState<number>(0);
  // Dispatcher actions in data mode, re-applied whenever incidents are recomputed for a new cursor time
  const [incidentOverrides, setIncidentOverrides] = useState<Record<string, Partial<Incident>>>({});
  // Automatic dispatch (data mode): crews work through the queue P1 → P2 → P3 on their own; the
  // dispatcher can change any crew's plan. Decisions made up to the replay time are kept.
  const [autoDispatch, setAutoDispatch] = useState(true);
  // Committed decisions live in a ref updated with each simulation run (no extra render per step);
  // `dispatchEpoch` restarts the dispatch (new day, mode switch, …)
  const dispatchLog = React.useRef<Assignment[]>([]);
  const [dispatchEpoch, setDispatchEpoch] = useState(0);
  const [crewOverrides, setCrewOverrides] = useState<Record<string, CrewOverride>>({});

  // Crew routes: dispatched routes, the route being built on the map, and the crew whose card is open
  const [crewRoutes, setCrewRoutes] = useState<Record<string, { incidentIds: string[]; startedAt: number }>>({});
  const crewRoutesRef = React.useRef(crewRoutes);
  crewRoutesRef.current = crewRoutes;
  const [routeDraft, setRouteDraft] = useState<{ crewId: string; incidentIds: string[] } | null>(null);
  const [openCrewId, setOpenCrewId] = useState<string | null>(null);
  // Asks the right panel to show a crew (set when a crew is clicked on the map)
  const [focusCrewRequest, setFocusCrewRequest] = useState<{ crewId: string; nonce: number } | null>(null);
  // Clock for route ETAs in demo mode (data mode uses the replay cursor)
  const [demoNow, setDemoNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setDemoNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const [mapLayers, setMapLayers] = useState<MapLayers>(DEFAULT_MAP_LAYERS);
  // Field confirmations per fault point (crew reports / dispatcher), see engine/faultClosure.ts
  const [fieldReports, setFieldReports] = useState<Record<string, FieldReport>>({});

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
  const [demoNodes, setNodes] = useState<GridNode[]>(INITIAL_GRID_NODES);
  const [demoLinks, setLinks] = useState<TopologyLink[]>(INITIAL_TOPOLOGY_LINKS);
  const [crews, setCrews] = useState<Crew[]>(INITIAL_CREWS);
  const [contractors, setContractors] = useState<Contractor[]>(INITIAL_CONTRACTORS);
  const [demoIncidents, setRawIncidents] = useState<Incident[]>([]);

  // Selection State
  const [selectedAsset, setSelectedAsset] = useState<GridNode | null>(null);
  const [selectedIncident, setSelectedIncident] = useState<Incident | null>(null);

  // Sidebar Visibility Toggle for Fullscreen Map
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(true);
  // Right panel width, set by dragging its left edge (remembered in this browser)
  const [panelWidth, setPanelWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(PANEL_WIDTH_KEY));
      return saved ? clampPanelWidth(saved) : DEFAULT_PANEL_WIDTH;
    } catch {
      return DEFAULT_PANEL_WIDTH;
    }
  });
  const savePanelWidth = (width: number) => {
    const w = clampPanelWidth(width);
    setPanelWidth(w);
    try {
      localStorage.setItem(PANEL_WIDTH_KEY, String(w));
    } catch {
      // storage unavailable: the width just isn't remembered
    }
  };
  const startPanelResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = panelWidth;
    let width = startWidth;
    const move = (ev: PointerEvent) => {
      width = clampPanelWidth(startWidth + (startX - ev.clientX));
      setPanelWidth(width);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      savePanelWidth(width);
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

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
        setRawDataset(dataset);
        setCrews(dataModeCrews(dataset));
        setDataMode('EXCEL');
      })
      .catch(err => {
        console.warn('Dataset unavailable, staying in demo mode:', err);
        setDatasetError(err instanceof Error ? err.message : String(err));
      });
  }, []);

  // Start on the day with the most outage signals (the storm), at its busiest moment
  useEffect(() => {
    if (!datasetIndex || selectedDate) return;
    const busiest = [...datasetIndex.days].sort((a, b) => b.outageSignals - a.outageSignals)[0];
    if (busiest) {
      setSelectedDate(busiest.date);
      setCursorMs(peakTime(detectDayIncidents(datasetIndex, busiest)));
    }
  }, [datasetIndex, selectedDate]);

  const selectedDay = useMemo(
    () => datasetIndex?.days.find(d => d.date === selectedDate) ?? null,
    [datasetIndex, selectedDate]
  );

  const dayIncidents = useMemo(
    () => (datasetIndex && selectedDay ? detectDayIncidents(datasetIndex, selectedDay) : null),
    [datasetIndex, selectedDay]
  );

  // Data mode: incidents at the replay cursor, keeping dispatcher actions (computed during render,
  // so one cursor step is one render pass)
  const dataIncidents = useMemo(() => {
    if (dataMode !== 'EXCEL' || !datasetIndex || !dayIncidents) return null;
    return incidentsAtCursor(datasetIndex, dayIncidents, cursorMs).map(inc => {
      const override = incidentOverrides[inc.id];
      if (!override) return inc;
      // Restoration seen in the meter data wins over a stale dispatcher status
      return inc.status === 'Restored' ? { ...inc, ...override, status: inc.status, restorationEta: inc.restorationEta } : { ...inc, ...override };
    });
  }, [dataMode, datasetIndex, dayIncidents, cursorMs, incidentOverrides]);
  const rawIncidents = dataIncidents ?? demoIncidents;
  // A selected incident that doesn't exist at this time is dropped (the top one is picked again)
  useEffect(() => {
    if (dataIncidents) setSelectedIncident(prev => (prev && dataIncidents.some(i => i.id === prev.id) ? prev : null));
  }, [dataIncidents]);


  // Fault closure rules: an incident is closed only when each of its fault points is
  const closedIncidents = useMemo(() => rawIncidents.map(i => applyClosure(i, fieldReports)), [rawIncidents, fieldReports]);

  // Crews not on a route are released once their incident is closed
  useEffect(() => {
    const closedIds = new Set(closedIncidents.filter(isIncidentClosed).map(i => i.id));
    const isFreed = (c: Crew) => Boolean(c.assignedIncidentId && closedIds.has(c.assignedIncidentId) && !crewRoutesRef.current[c.id]);
    setCrews(prev => (prev.some(isFreed) ? prev.map(c => (isFreed(c) ? { ...c, status: 'AVAILABLE', assignedIncidentId: undefined } : c)) : prev));
  }, [closedIncidents]);

  const reportField = (pointId: string, status: FieldStatus, by: string, manualClose = false) =>
    setFieldReports(prev => ({ ...prev, [pointId]: { status, at: nowMs, by, manualClose } }));

  // Field confirmation of the incident's primary point (relay / substation / TP) – downstream points are untouched
  const confirmPrimaryFixed = (incidentId: string, by: string) => {
    const inc = closedIncidents.find(i => i.id === incidentId);
    const primary = inc?.faultPoints?.find(p => p.role === 'PRIMARY');
    if (primary) reportField(primary.id, 'FIXED', by);
  };

  const handleDataModeChange = (mode: DataMode) => {
    if (mode === dataMode) return;
    setIsPlaying(false);
    setSelectedAsset(null);
    setIncidentOverrides({});
    setCrews(dataModeCrews());
    clearRoutes();
    setFieldReports({});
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
    clearRoutes();
    setFieldReports({});
    setCrews(dataModeCrews());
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
  // In data mode positions and network size come from the dataset, so scoring doesn't depend on the
  // map state (which itself follows the dispatch result)
  const isData = dataMode === 'EXCEL' && Boolean(datasetIndex);
  const assetPositions = useMemo<Map<string, { lat: number; lng: number }>>(
    () => (isData ? datasetIndex!.positions : new Map(demoNodes.map((n: GridNode) => [n.id, { lat: n.lat, lng: n.lng }]))),
    [isData, datasetIndex, demoNodes]
  );
  const customerReference = useMemo(() => {
    const sizes = isData
      ? [...datasetIndex!.feeders.keys(), ...datasetIndex!.substations.keys()].map(id => datasetIndex!.meterCount.get(id) ?? 0)
      : demoNodes.filter(n => n.type === 'FEEDER' || (n.type === 'SUBSTATION' && !n.voltageLevel.includes('110'))).map(n => n.downstreamCustomerCount);
    return Math.max(0, ...sizes) || 3000;
  }, [isData, datasetIndex, demoNodes]);
  const autoActive = isData && autoDispatch;
  const scoredIncidents = useMemo(() => {
    const activeByRegion = new Map<string, number>();
    closedIncidents
      .filter(i => !isIncidentClosed(i))
      .forEach(i => activeByRegion.set(i.region, (activeByRegion.get(i.region) ?? 0) + 1));
    // With automatic dispatch crew availability is scored from the crews' bases (all crews are always busy)
    const scoringCrews = autoActive ? baseCrews : crews;
    return prioritizeIncidents(closedIncidents, { crews: scoringCrews, positions: assetPositions, activeByRegion, customerReference }, priorityModel);
  }, [closedIncidents, crews, baseCrews, autoActive, assetPositions, customerReference, priorityModel]);

  // ---- Automatic dispatch ----
  const nowMs = dataMode === 'EXCEL' ? cursorMs : demoNow;
  const dispatchTasks = useMemo(
    () =>
      autoActive
        ? scoredIncidents
            .filter(i => assetPositions.has(i.assetId))
            .map(i => taskFromIncident(i, assetPositions.get(i.assetId)!, parseLocal(`${i.firstDetectedTime.replace(' ', 'T')}:00`), isIncidentClosed(i)))
        : [],
    [autoActive, scoredIncidents, assetPositions]
  );
  const simAssignments = useMemo(() => {
    if (!autoActive || !selectedDay) return [];
    const result = simulateDispatch({
      tasks: dispatchTasks,
      crews: baseCrews,
      committed: dispatchLog.current.filter(a => a.decidedAt <= cursorMs),
      overrides: crewOverrides,
      startMs: selectedDay.startMs,
      untilMs: cursorMs,
      // Storm jobs take many hours: project far enough to show each crew's next jobs
      horizonMs: 7 * 24 * 3600_000,
      futurePerCrew: 3,
    });
    // Decisions up to the replay time become final
    dispatchLog.current = result.filter(a => a.decidedAt <= cursorMs);
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoActive, selectedDay, dispatchTasks, baseCrews, crewOverrides, cursorMs, dispatchEpoch]);
  const callSigns = useMemo(() => new Map(baseCrews.map(c => [c.id, c.callSign])), [baseCrews]);
  // Crews' finished jobs close the incidents' points (telemetry + field report per point)
  const finalIncidents = useMemo(() => {
    if (!autoActive) return scoredIncidents;
    const applied = applyDispatch(scoredIncidents, simAssignments, callSigns, cursorMs);
    const reports = { ...applied.reports, ...fieldReports };
    return applied.incidents.map(i => applyClosure(i, reports));
  }, [autoActive, scoredIncidents, simAssignments, callSigns, cursorMs, fieldReports]);
  const jobsByCrew = useMemo(() => {
    const map = new Map<string, Assignment[]>();
    simAssignments.forEach(a => (map.get(a.crewId) ?? map.set(a.crewId, []).get(a.crewId)!).push(a));
    map.forEach(list => list.sort((a, b) => a.decidedAt - b.decidedAt));
    return map;
  }, [simAssignments]);
  const taskTitles = useMemo(() => new Map(dispatchTasks.map(t => [t.id, t.title])), [dispatchTasks]);
  const currentJob = (crewId: string) => jobsByCrew.get(crewId)?.find(a => a.decidedAt <= cursorMs && a.finishMs > cursorMs);
  const upcomingJobs = (crewId: string) => (jobsByCrew.get(crewId) ?? []).filter(a => a.decidedAt > cursorMs);
  // Crews as the dispatch has them at the replay time: on the way (position along the drive), on site, or free
  const crewsView = useMemo<Crew[]>(() => {
    if (!autoActive) return crews;
    return baseCrews.map(c => {
      const jobs = jobsByCrew.get(c.id) ?? [];
      const job = jobs.find(a => a.decidedAt <= cursorMs && a.finishMs > cursorMs);
      if (!job) {
        const last = [...jobs].reverse().find(a => a.finishMs <= cursorMs);
        return last ? { ...c, ...last.to, currentLocation: `Laisva: ${taskTitles.get(last.taskId) ?? ''}` } : c;
      }
      const title = taskTitles.get(job.taskId) ?? job.taskId;
      if (job.arriveMs > cursorMs) {
        const f = (cursorMs - job.decidedAt) / Math.max(1, job.arriveMs - job.decidedAt);
        return {
          ...c,
          status: 'EN_ROUTE' as const,
          assignedIncidentId: job.taskId,
          lat: job.from.lat + (job.to.lat - job.from.lat) * f,
          lng: job.from.lng + (job.to.lng - job.from.lng) * f,
          currentLocation: `Kelyje į ${title} (atvyks ${formatClockMs(job.arriveMs)})`,
        };
      }
      return { ...c, status: 'ON_SITE' as const, assignedIncidentId: job.taskId, ...job.to, currentLocation: `Darbai: ${title} (iki ${formatClockMs(job.finishMs)})` };
    });
  }, [autoActive, crews, baseCrews, jobsByCrew, taskTitles, cursorMs]);

  const dataGrid = useMemo(
    () => (dataMode === 'EXCEL' && datasetIndex ? buildGrid(datasetIndex, finalIncidents) : null),
    [dataMode, datasetIndex, finalIncidents]
  );
  const nodes = dataGrid?.nodes ?? demoNodes;
  const links = dataGrid?.links ?? demoLinks;

  // ---- Crew routes ----
  const scoredById = useMemo(() => new Map(finalIncidents.map(i => [i.id, i])), [finalIncidents]);

  const crewPlans = useMemo<CrewPlan[]>(() => {
    const plans: CrewPlan[] = [];
    if (autoActive) {
      // Current job and the next planned ones of every crew
      for (const crew of crewsView) {
        if (routeDraft?.crewId === crew.id) continue;
        // Current job + the next three, or the dispatcher's whole queue
        const shown = 1 + Math.max(3, crewOverrides[crew.id]?.queue.length ?? 0);
        const jobs = (jobsByCrew.get(crew.id) ?? []).filter(a => a.finishMs > cursorMs).slice(0, shown);
        if (!jobs.length) continue;
        plans.push({
          auto: true,
          crewId: crew.id,
          callSign: crew.callSign,
          origin: { lat: crew.lat, lng: crew.lng },
          stops: jobs.map(a => ({
            incidentId: a.taskId,
            assetId: scoredById.get(a.taskId)?.assetId ?? a.taskId,
            title: taskTitles.get(a.taskId) ?? a.taskId,
            ...a.to,
            travelMinutes: Math.round((a.arriveMs - a.decidedAt) / 60_000),
            repairMinutes: Math.round((a.finishMs - a.arriveMs) / 60_000),
            arriveMs: a.arriveMs,
            finishMs: a.finishMs,
            restored: false,
            confirmed: false,
            inspectionOnly: a.inspectionOnly,
          })),
          startMs: cursorMs,
          finishMs: jobs[jobs.length - 1].finishMs,
          isDraft: false,
        });
      }
      if (routeDraft && selectedDay) {
        // Preview of the changed plan: the dispatch run with it, so its times match what will happen
        // (it starts when the crew's current job is done, from that place)
        const crew = crewsView.find(c => c.id === routeDraft.crewId);
        const removed = upcomingJobs(routeDraft.crewId).map(a => a.taskId).filter(id => !routeDraft.incidentIds.includes(id));
        const preview = simulateDispatch({
          tasks: dispatchTasks,
          crews: baseCrews,
          committed: dispatchLog.current.filter(a => a.decidedAt <= cursorMs),
          overrides: { ...crewOverrides, [routeDraft.crewId]: { at: cursorMs, queue: routeDraft.incidentIds, excluded: removed } },
          startMs: selectedDay.startMs,
          untilMs: cursorMs,
          horizonMs: 7 * 24 * 3600_000,
          futurePerCrew: 0,
        });
        const byTask = new Map(preview.filter(a => a.crewId === routeDraft.crewId && a.decidedAt > cursorMs).map(a => [a.taskId, a]));
        const jobs = routeDraft.incidentIds.map(id => byTask.get(id)).filter((a): a is Assignment => Boolean(a));
        if (crew)
          plans.push({
            auto: true,
            crewId: crew.id,
            callSign: crew.callSign,
            origin: { lat: crew.lat, lng: crew.lng },
            stops: jobs.map(a => ({
              incidentId: a.taskId,
              assetId: scoredById.get(a.taskId)?.assetId ?? a.taskId,
              title: taskTitles.get(a.taskId) ?? a.taskId,
              ...a.to,
              travelMinutes: Math.round((a.arriveMs - a.decidedAt) / 60_000),
              repairMinutes: Math.round((a.finishMs - a.arriveMs) / 60_000),
              arriveMs: a.arriveMs,
              finishMs: a.finishMs,
              restored: false,
              confirmed: false,
              inspectionOnly: a.inspectionOnly,
            })),
            startMs: cursorMs,
            finishMs: jobs.at(-1)?.finishMs ?? cursorMs,
            isDraft: true,
          });
      }
      return plans;
    }
    for (const [crewId, route] of Object.entries(crewRoutes)) {
      const crew = crews.find(c => c.id === crewId);
      if (!crew || routeDraft?.crewId === crewId) continue; // the draft replaces a route being edited
      const incs = route.incidentIds.map(id => scoredById.get(id)).filter((i): i is Incident => Boolean(i));
      plans.push(planRoute(crew, incs, assetPositions, route.startedAt, false));
    }
    if (routeDraft) {
      const crew = crews.find(c => c.id === routeDraft.crewId);
      const incs = routeDraft.incidentIds.map(id => scoredById.get(id)).filter((i): i is Incident => Boolean(i));
      if (crew) plans.push(planRoute(crew, incs, assetPositions, nowMs, true));
    }
    return plans;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoActive, selectedDay, dispatchTasks, baseCrews, crewsView, jobsByCrew, crewOverrides, crewRoutes, routeDraft, crews, scoredById, taskTitles, assetPositions, nowMs, cursorMs]);

  // Incidents on a dispatched route show the crew's estimated finish time as their ETA
  const rankedIncidents = useMemo(() => {
    if (autoActive) {
      const byTask = new Map(simAssignments.map(a => [a.taskId, a]));
      return finalIncidents.map(inc => {
        if (isIncidentClosed(inc)) return inc;
        const a = byTask.get(inc.id);
        if (!a) return { ...inc, restorationEta: 'Laukia brigados' };
        if (a.finishMs <= cursorMs) return inc;
        const cs = callSigns.get(a.crewId) ?? a.crewId;
        return {
          ...inc,
          restorationEta: a.arriveMs > cursorMs ? `${cs} atvyks ${formatClockMs(a.arriveMs)}` : `${cs} ~${formatDuration((a.finishMs - cursorMs) / 60_000)}`,
          targetRestorationTime: `${cs}: pašalinta iki ${formatClockMs(a.finishMs)}`,
        };
      });
    }
    const stopById = new Map<string, { plan: CrewPlan; finishMs: number }>();
    crewPlans.filter(p => !p.isDraft).forEach(p => p.stops.forEach(s => stopById.set(s.incidentId, { plan: p, finishMs: s.finishMs })));
    if (stopById.size === 0) return finalIncidents;
    return finalIncidents.map(inc => {
      const stop = stopById.get(inc.id);
      if (!stop || inc.status === 'Restored' || inc.status === 'Closed') return inc;
      const left = (stop.finishMs - nowMs) / 60_000;
      return {
        ...inc,
        restorationEta: left > 0 ? `${stop.plan.callSign} ~${formatDuration(left)}` : `${stop.plan.callSign} ✓`,
        targetRestorationTime: `${stop.plan.callSign}: pašalinta iki ${formatClockMs(stop.finishMs)}`,
      };
    });
  }, [autoActive, simAssignments, callSigns, finalIncidents, crewPlans, nowMs, cursorMs]);

  function clearRoutes() {
    setCrewRoutes({});
    setRouteDraft(null);
    setOpenCrewId(null);
    dispatchLog.current = [];
    setDispatchEpoch(n => n + 1);
    setCrewOverrides({});
  }

  const handleAutoDispatchChange = (enabled: boolean) => {
    clearRoutes();
    setCrews(dataModeCrews());
    setAutoDispatch(enabled);
  };

  // Start building a route for a crew (its block in the crews panel switches to draft mode)
  const startRouteDraft = (crewId: string) => {
    setOpenCrewId(crewId);
    setRouteDraft({ crewId, incidentIds: autoActive ? upcomingJobs(crewId).map(a => a.taskId) : crewRoutes[crewId]?.incidentIds ?? [] });
  };

  // Clicking a crew on the map opens it in the crews panel: its route, or a new draft
  const handleCrewClick = (crewId: string) => {
    // The crew's current job opens in the object window (status, arrival, finish)
    const jobAsset = autoActive
      ? scoredById.get(currentJob(crewId)?.taskId ?? '')?.assetId
      : crewPlans.find(p => p.crewId === crewId && !p.isDraft)?.stops.find(st => !st.confirmed)?.assetId;
    const jobNode = jobAsset ? nodes.find(n => n.id === jobAsset) : undefined;
    if (jobNode) {
      setSelectedAsset(jobNode);
      focusOnAsset(jobNode.id);
    }
    setOpenCrewId(crewId);
    setRouteDraft(crewRoutes[crewId] || autoActive ? null : { crewId, incidentIds: [] });
    setIsSidebarOpen(true);
    setFocusCrewRequest({ crewId, nonce: Date.now() });
  };

  const toggleDraftStop = (incidentId: string) => {
    setRouteDraft(prev =>
      prev
        ? {
            ...prev,
            incidentIds: prev.incidentIds.includes(incidentId)
              ? prev.incidentIds.filter(id => id !== incidentId)
              : [...prev.incidentIds, incidentId],
          }
        : prev
    );
  };

  const handleOptimizeDraft = () => {
    if (!routeDraft) return;
    const crew = crewsView.find(c => c.id === routeDraft.crewId);
    if (!crew) return;
    const job = autoActive ? currentJob(crew.id) : undefined;
    const incs = routeDraft.incidentIds.map(id => scoredById.get(id)).filter((i): i is Incident => Boolean(i));
    setRouteDraft({ ...routeDraft, incidentIds: optimizeOrder(job ? { ...crew, ...job.to } : crew, incs, assetPositions).map(i => i.id) });
  };

  const handleSendRoute = () => {
    const plan = crewPlans.find(p => p.isDraft);
    if (autoActive && routeDraft) {
      // The dispatcher's plan: these jobs first (in this order), the removed ones go to other crews
      const queue = plan?.stops.map(s => s.incidentId) ?? [];
      const removed = upcomingJobs(routeDraft.crewId).map(a => a.taskId).filter(id => !queue.includes(id));
      setCrewOverrides(prev => ({ ...prev, [routeDraft.crewId]: { at: cursorMs, queue, excluded: removed } }));
      setRouteDraft(null);
      return;
    }
    if (!routeDraft || !plan || plan.stops.length === 0) return;
    const crew = crews.find(c => c.id === routeDraft.crewId)!;
    setCrewRoutes(prev => ({ ...prev, [crew.id]: { incidentIds: plan.stops.map(s => s.incidentId), startedAt: nowMs } }));
    setCrews(prev =>
      prev.map(c =>
        c.id === crew.id
          ? { ...c, status: 'EN_ROUTE', assignedIncidentId: plan.stops[0].incidentId }
          : c
      )
    );
    plan.stops.forEach(s => {
      if (!s.restored) updateIncident(s.incidentId, { status: 'Assigned to Brigade', assignedCrewId: crew.id });
    });
    setRouteDraft(null);
  };

  const handleCancelRoute = (crewId: string) => {
    if (routeDraft?.crewId === crewId) {
      // Cancelling an edit keeps the dispatched route; cancelling a new draft just drops it
      if (!crewRoutes[crewId] && !autoActive) setOpenCrewId(null);
      setRouteDraft(null);
      return;
    }
    if (autoActive) {
      // Back to the automatic plan
      setCrewOverrides(prev => {
        const { [crewId]: _removed, ...rest } = prev;
        return rest;
      });
      return;
    }
    const openCrewId = crewId;
    if (!crewRoutes[openCrewId]) return;
    const route = crewRoutes[openCrewId];
    route.incidentIds.forEach(id => {
      const inc = scoredById.get(id);
      if (inc && inc.status !== 'Restored') updateIncident(id, { status: 'Detected', assignedCrewId: undefined });
    });
    setCrews(prev => prev.map(c => (c.id === openCrewId ? { ...c, status: 'AVAILABLE', assignedIncidentId: undefined } : c)));
    setCrewRoutes(prev => {
      const { [openCrewId]: _removed, ...rest } = prev;
      return rest;
    });
    setOpenCrewId(null);
  };

  const handleFinishRoute = (openCrewId: string) => {
    const plan = crewPlans.find(p => p.crewId === openCrewId && !p.isDraft);
    if (!plan) return;
    // Returning the crew does not close anything: each stop is confirmed on its own (route card / fault points)
    const last = plan.stops[plan.stops.length - 1];
    setCrews(prev =>
      prev.map(c =>
        c.id === openCrewId
          ? { ...c, status: 'AVAILABLE', assignedIncidentId: undefined, ...(last ? { lat: last.lat, lng: last.lng, currentLocation: last.title } : {}) }
          : c
      )
    );
    setCrewRoutes(prev => {
      const { [openCrewId]: _removed, ...rest } = prev;
      return rest;
    });
    setOpenCrewId(null);
  };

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
    // Customers are counted as without power until telemetry / work orders show supply is back,
    // independently of whether the fault ticket is closed
    const customersWithoutPower = active
      .filter(i => !i.restoredAt && !i.closure?.primaryTelemetryRestored)
      .reduce((sum, i) => sum + i.affectedCustomers, 0);

    const critSet = new Set<string>();
    active.forEach(i => {
      i.criticalFacilities?.forEach(c => critSet.add(c.id));
    });

    const restoredIncidents = rankedIncidents.filter(i => i.status === 'Restored' || i.status === 'Closed');
    const restoredCustomers =
      dataMode === 'DEMO' && currentStage === 6
        ? 1840
        : restoredIncidents.reduce((sum, i) => sum + i.affectedCustomers, 0);

    const availableCrewsCount = crewsView.filter(c => c.status === 'AVAILABLE').length;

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
        totalCrews: crewsView.length,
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
  }, [rankedIncidents, crews, crewsView, currentStage, dataMode, datasetIndex]);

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

  // Customer complaints of the selected day up to the replay cursor, as map points next to their TP
  const complaintPoints = useMemo<MapComplaintPoint[]>(() => {
    if (dataMode !== 'EXCEL' || !datasetIndex || !selectedDay) return [];
    const { complaints } = datasetIndex.dataset;
    const points: MapComplaintPoint[] = [];
    complaints.forEach((c, i) => {
      const t = datasetIndex.complaintTimes[i];
      if (t < selectedDay.startMs || t > cursorMs || !c.transformerId) return;
      const pos = datasetIndex.positions.get(c.transformerId);
      if (!pos) return;
      // Spread customers of the same TP around it (stable per meter)
      let h = 0;
      for (const ch of c.meterId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
      const angle = (h % 360) * (Math.PI / 180);
      const done = Boolean(c.completedAt && new Date(c.completedAt).getTime() <= cursorMs);
      points.push({
        id: c.id,
        lat: pos.lat + Math.sin(angle) * 0.0018,
        lng: pos.lng + Math.cos(angle) * 0.003,
        open: !done,
        synthetic: isSyntheticComplaint(c),
        label: `${c.registeredAt.slice(11, 16)} · ${c.subTopic} · ${c.source}${isSyntheticComplaint(c) ? ' (sintetinis)' : ''}`,
      });
    });
    return points;
  }, [dataMode, datasetIndex, selectedDay, cursorMs]);

  const handleSyntheticChange = (enabled: boolean) => {
    setUseSynthetic(enabled);
    clearRoutes();
    setFieldReports({});
    setIncidentOverrides({});
    setCrews(dataModeCrews(rawDataset, enabled));
  };

  // Extra KPI tiles: priority counts and damaged network elements (network totals from the dataset or demo grid)
  const kpiExtras = useMemo<KpiExtras>(() => {
    const active = rankedIncidents.filter(i => i.status !== 'Restored' && i.status !== 'Closed');
    const count = (pred: (n: GridNode) => boolean) => nodes.filter(pred).length;
    return {
      p1: active.filter(i => i.priority?.priorityClass === 'P1').length,
      p2: active.filter(i => i.priority?.priorityClass === 'P2').length,
      openPoints: active.reduce((sum, i) => sum + (i.faultPoints?.filter(p => p.state !== 'CLOSED').length ?? 0), 0),
      safetyEscalations: active.filter(i => i.priority?.safetyEscalation).length,
      faultedFeeders: active.filter(i => i.assetType === 'FEEDER').length,
      totalFeeders: dataMode === 'EXCEL' && datasetIndex ? datasetIndex.feeders.size : count(n => n.type === 'FEEDER'),
      awaitingConfirmation: active.filter(i => i.closure && i.closure.open === 0 && i.closure.awaiting > 0).length,
      faultedStations: active.filter(i => i.assetType === 'SUBSTATION' || i.assetType === 'TRANSFORMER').length,
      totalStations:
        dataMode === 'EXCEL' && datasetIndex
          ? datasetIndex.substations.size + datasetIndex.transformers.size
          : count(n => n.type === 'SUBSTATION' || n.type === 'TRANSFORMER'),
    };
  }, [rankedIncidents, nodes, dataMode, datasetIndex]);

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
  // "Repair done" confirms the primary point only; the incident closes when all its points are validated
  const handleCompleteRestoration = (incidentId: string) => {
    const crew = crews.find(c => c.assignedIncidentId === incidentId || c.id === rankedIncidents.find(i => i.id === incidentId)?.assignedCrewId);
    confirmPrimaryFixed(incidentId, crew?.callSign ?? 'Dispečeris');

    // Free inspecting / repairing crew
    setCrews(prev =>
      prev.map(c => (c.assignedIncidentId === incidentId ? { ...c, status: 'AVAILABLE', assignedIncidentId: undefined } : c))
    );
  };

  // Nearest crews to a map object, and adding an incident to a crew's route from the map / card
  const nearestForAsset = (assetId: string) => {
    const pos = assetPositions.get(assetId);
    if (!pos) return [];
    if (!autoActive) return nearestCrews(pos, crews);
    // Every crew is working: recommend the one that can be there first after its current job
    return soonestCrews(
      pos,
      crewsView,
      crew => {
        const job = currentJob(crew.id);
        return job ? { at: job.finishMs, from: job.to } : { at: cursorMs, from: crew };
      },
      cursorMs,
      3,
      stormTravelMinutes
    );
  };
  const planCrewToIncident = (crewId: string, incidentId: string) => {
    const existing =
      routeDraft?.crewId === crewId
        ? routeDraft.incidentIds
        : autoActive
        ? upcomingJobs(crewId).map(a => a.taskId)
        : crewRoutes[crewId]?.incidentIds ?? [];
    setOpenCrewId(crewId);
    setRouteDraft({
      crewId,
      incidentIds: existing.includes(incidentId)
        ? existing
        : autoActive
        ? [incidentId, ...existing] // with automatic dispatch: the chosen job next
        : [...existing, incidentId],
    });
    setIsSidebarOpen(true);
    setFocusCrewRequest({ crewId, nonce: Date.now() });
  };
  // Open incident of the object or of the network above it (TP → feeder → substation)
  const openIncidentAt = (node: GridNode) => {
    const nodeById = new Map(nodes.map(n => [n.id, n]));
    const open = new Map(rankedIncidents.filter(i => !isIncidentClosed(i)).map(i => [i.assetId, i]));
    for (let n: GridNode | undefined = node; n; n = n.parentId ? nodeById.get(n.parentId) : undefined) {
      const inc = open.get(n.id);
      if (inc) return inc;
    }
    return undefined;
  };

  // Crew work reports for finished jobs, newest first (automatic dispatch: finished jobs; manual:
  // route stops the crew confirmed)
  const workReports = useMemo<WorkReport[]>(() => {
    const crewById = new Map(crewsView.map(c => [c.id, c]));
    const jobs: { incidentId: string; crewId: string; departMs: number; arriveMs: number; finishMs: number; inspectionOnly: boolean }[] = autoActive
      ? simAssignments.filter(a => a.finishMs <= cursorMs).map(a => ({ incidentId: a.taskId, crewId: a.crewId, departMs: a.decidedAt, arriveMs: a.arriveMs, finishMs: a.finishMs, inspectionOnly: a.inspectionOnly }))
      : crewPlans
          .filter(p => !p.isDraft)
          .flatMap(p => p.stops.filter(st => st.confirmed && !st.restored).map(st => ({ incidentId: st.incidentId, crewId: p.crewId, departMs: p.startMs, arriveMs: st.arriveMs, finishMs: Math.min(st.finishMs, nowMs), inspectionOnly: st.inspectionOnly })));
    return jobs
      .flatMap(j => {
        const inc = scoredById.get(j.incidentId);
        const crew = crewById.get(j.crewId) ?? baseCrews.find(c => c.id === j.crewId);
        return inc && crew ? [buildWorkReport(inc, crew, j)] : [];
      })
      .sort((a, b) => b.finishMs - a.finishMs);
  }, [autoActive, simAssignments, crewPlans, cursorMs, nowMs, scoredById, crewsView, baseCrews]);

  // The fault at an object and the crew on it (automatic dispatch: its job; manual: its route stop)
  const faultInfoFor = (inc: Incident): FaultInfo => {
    let crew: FaultInfo['crew'];
    const job = autoActive ? simAssignments.find(a => a.taskId === inc.id) : undefined;
    const manualPlan = autoActive ? undefined : crewPlans.find(p => !p.isDraft && p.stops.some(st => st.incidentId === inc.id));
    const stop = manualPlan?.stops.find(st => st.incidentId === inc.id);
    const timing = job
      ? { crewId: job.crewId, departMs: job.decidedAt, arriveMs: job.arriveMs, finishMs: job.finishMs }
      : stop && manualPlan
      ? { crewId: manualPlan.crewId, departMs: manualPlan.startMs, arriveMs: stop.arriveMs, finishMs: stop.finishMs }
      : undefined;
    const c = timing && crewsView.find(x => x.id === timing.crewId);
    if (timing && c) {
      crew = {
        callSign: c.callSign,
        name: c.name,
        members: c.members.map(m => m.name),
        phone: c.phone,
        phase: timing.departMs > nowMs ? 'PLANNED' : timing.arriveMs > nowMs ? 'EN_ROUTE' : 'ON_SITE',
        ...timing,
      };
    }
    return {
      title: inc.title,
      priorityClass: inc.priority?.priorityClass,
      customers: inc.affectedCustomers,
      pointsClosed: inc.closure?.closed ?? 0,
      pointsTotal: inc.closure?.total ?? inc.faultPoints?.length ?? 1,
      powerBack: Boolean(inc.restoredAt || inc.closure?.primaryTelemetryRestored),
      nowMs,
      crew,
    };
  };

  // Route block of a crew in the crews panel: dispatched route, draft being built, or a start button
  // Jobs a crew can still take: open, and (automatic dispatch) not already under way with another crew
  const startedJobs = new Set(autoActive ? simAssignments.filter(a => a.decidedAt <= cursorMs).map(a => a.taskId) : []);
  const routeCandidates = rankedIncidents.filter(i => !isIncidentClosed(i) && !startedJobs.has(i.id));
  const incidentsById = new Map(rankedIncidents.map(i => [i.id, i]));
  const renderCrewRoute = (crewId: string): React.ReactNode => {
    const crew = crewsView.find(c => c.id === crewId);
    if (!crew) return null;
    const plan = crewPlans.find(p => p.crewId === crewId && (routeDraft?.crewId === crewId ? p.isDraft : !p.isDraft));
    if (!plan) {
      return (
        <button
          onClick={() => startRouteDraft(crewId)}
          className="w-full py-1.5 rounded-md border border-dashed border-cyan-500/40 text-cyan-300 hover:bg-cyan-500/10 text-[11px] font-sans"
        >
          + Sudaryti maršrutą
        </button>
      );
    }
    return (
      <CrewDispatchCard
        embedded
        crew={crew}
        plan={plan}
        incidentsById={incidentsById}
        candidates={routeCandidates}
        nowMs={nowMs}
        selectedIncident={selectedIncident}
        onRemoveStop={toggleDraftStop}
        onStopDone={incidentId => confirmPrimaryFixed(incidentId, crew.callSign)}
        onAddIncident={toggleDraftStop}
        onOptimize={handleOptimizeDraft}
        onSend={handleSendRoute}
        onEdit={() => startRouteDraft(crewId)}
        onFinish={() => handleFinishRoute(crewId)}
        onCancel={() => handleCancelRoute(crewId)}
        auto={
          autoActive
            ? {
                manual: Boolean(crewOverrides[crewId]),
                currentIncidentId: currentJob(crewId)?.taskId,
                nowMs: cursorMs,
                // While the plan is changed, the job in progress stays first (it isn't part of the change)
                current: (() => {
                  const job = currentJob(crewId);
                  return job && { incidentId: job.taskId, title: taskTitles.get(job.taskId) ?? job.taskId, arriveMs: job.arriveMs, finishMs: job.finishMs };
                })(),
              }
            : undefined
        }
      />
    );
  };

  // Handler: Apply Imported Data
  const handleApplyImportedData = (importedNodes: GridNode[], importedLinks: TopologyLink[]) => {
    setNodes(importedNodes);
    setLinks(importedLinks);
  };

  return (
    <div className="flex flex-col h-screen w-screen bg-[#070c17] text-slate-100 overflow-hidden font-sans">
      {/* 1. Sleek Top Bar */}
      <Header
        onOpenImport={() => setIsImportModalOpen(true)}
        onOpenTelemetryLog={() => setIsTelemetryModalOpen(true)}
        dataMode={dataMode}
        onDataModeChange={handleDataModeChange}
        isDatasetAvailable={Boolean(datasetIndex)}
        dataTimeLabel={dataMode === 'EXCEL' && selectedDate ? `${selectedDate} ${formatClockMs(cursorMs)}` : undefined}
      />
      {datasetError && dataMode === 'DEMO' && !datasetIndex && (
        <div className="px-4 py-1 text-[11px] font-mono text-amber-300 bg-amber-500/10 border-b border-amber-500/20">
          Excel duomenys neįkelti ({datasetError}) – rodomas demo scenarijus.
        </div>
      )}

      {/* 2. Light & Uncluttered KPI Bar */}
      <KpiBar
        kpis={kpis}
        extras={kpiExtras}
        stormFront={dataMode === 'EXCEL' ? (stormCenters ?? []).map(c => c.label.split(':')[0]) : undefined}
      />

      {/* 3. Main Operational Canvas */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* LEFT: map layers and legend */}
        <MapSidebar
          layers={mapLayers}
          onChange={setMapLayers}
          synthetic={dataMode === 'EXCEL' ? { enabled: useSynthetic, onChange: handleSyntheticChange } : undefined}
          schematicNote={dataMode === 'EXCEL' ? 'Objektų vietos schematinės: duomenyse nėra koordinačių, objektai išdėstyti aplink savo regioną.' : undefined}
        />

        {/* CENTER: map + timeline */}
        <div className="flex-1 min-w-0 flex flex-col">
        <div className="flex-1 min-h-0 relative">
          <LithuaniaMap
            nodes={nodes}
            links={links}
            crews={crewsView}
            selectedAsset={selectedAsset}
            onSelectAsset={node => {
              // While building a route, clicking a fault adds it to (or removes it from) the route
              if (routeDraft) {
                const inc = rankedIncidents.find(i => i.assetId === node.id || i.assetId === node.parentId);
                if (inc && inc.status !== 'Restored' && inc.status !== 'Closed') toggleDraftStop(inc.id);
                return;
              }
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
            crewPlans={crewPlans}
            nowMs={nowMs}
            activeCrewId={openCrewId}
            onCrewClick={handleCrewClick}
            regions={dataMode === 'EXCEL' ? datasetIndex?.dataset.regions : undefined}
            stormCenters={stormCenters}
            layers={mapLayers}
            complaintPoints={complaintPoints}
            resetViewKey={dataMode}
          />

          {/* Toggle Button to Collapse/Expand Right Panel */}
          <button
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className="absolute top-3 right-3 z-[1000] p-2 rounded-md bg-[#0b1322]/90 backdrop-blur border border-[#22324f] text-slate-300 hover:text-white hover:bg-white/5 shadow-lg transition-colors"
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
              nearestCrews={nearestForAsset(selectedAsset.id)}
              {...(() => {
                const inc = openIncidentAt(selectedAsset);
                if (!inc) return {};
                const fault = faultInfoFor(inc);
                // A crew already on the way or on site: nothing to send
                const started = fault.crew && fault.crew.phase !== 'PLANNED';
                return { fault, onDispatchCrew: started ? undefined : (crewId: string) => planCrewToIncident(crewId, inc.id) };
              })()}
            />
          )}
        </div>

        {/* Timeline: replay in data mode, scenario stages in demo mode */}
        <div className="h-16 shrink-0 flex items-center px-4 bg-[#0b1322] border-t border-[#1a2740]">
          {dataMode === 'EXCEL' && datasetIndex ? (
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
          ) : (
            <DemoStageControls
              currentStage={currentStage}
              isPlaying={isPlaying}
              onPlayToggle={() => setIsPlaying(!isPlaying)}
              onSelectStage={setCurrentStage}
              onNextStage={() => setCurrentStage(prev => (prev < 6 ? ((prev + 1) as SimulationStage) : prev))}
              onReset={() => {
                setIsPlaying(false);
                setCurrentStage(1);
              }}
            />
          )}
        </div>
        </div>

        {/* RIGHT: Unified Operations & AI Dispatch Panel */}
        {isSidebarOpen && (
          <div className="relative shrink-0 h-full z-10 animate-fadeIn" style={{ width: panelWidth }}>
            {/* Drag the left edge to make the panel narrower or wider */}
            <div
              onPointerDown={startPanelResize}
              onDoubleClick={() => savePanelWidth(DEFAULT_PANEL_WIDTH)}
              className="absolute left-0 top-0 h-full w-1.5 -ml-0.5 z-20 cursor-col-resize hover:bg-sky-500/40 active:bg-sky-500/60 transition-colors"
              title="Tempkite, kad pakeistumėte plotį (dukart spustelėkite – numatytasis)"
            />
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
              crews={crewsView}
              contractors={contractors}
              dispatchMode={dataMode === 'EXCEL' ? { auto: autoDispatch, onChange: handleAutoDispatchChange } : undefined}
              workReports={workReports}
              reportsRefMs={nowMs}
              onDispatchInspection={autoActive ? (incidentId, crewId) => planCrewToIncident(crewId, incidentId) : handleDispatchInspection}
              onSubmitInspectionAct={handleSubmitInspectionAct}
              onAssignToContractor={handleAssignToContractor}
              onAssignToBrigade={autoActive ? (incidentId, crewId) => planCrewToIncident(crewId, incidentId) : handleAssignToBrigade}
              onStartRepair={handleStartRepair}
              onCompleteRestoration={handleCompleteRestoration}
              renderCrewRoute={renderCrewRoute}
              recommendCrew={inc => (autoActive ? nearestForAsset(inc.assetId)[0] : nearestForAsset(inc.assetId).find(c => c.crew.status === 'AVAILABLE'))}
              focusCrewRequest={focusCrewRequest}
              onFieldReport={(pointId, status, manualClose) => {
                const inc = rankedIncidents.find(i => i.faultPoints?.some(p => p.id === pointId));
                const crew = crewsView.find(c => c.id === inc?.assignedCrewId);
                reportField(pointId, status, manualClose ? 'Dispečeris' : crew?.callSign ?? 'Dispečeris', manualClose);
              }}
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
