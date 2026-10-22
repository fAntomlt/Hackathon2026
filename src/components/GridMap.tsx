import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  GridNode,
  TopologyLink,
  Crew,
  AssetState,
  AssetType,
} from '../types/grid';
import {
  Layers,
  Maximize2,
  Crosshair,
  Eye,
  EyeOff,
  Activity,
  Compass,
  AlertTriangle,
} from 'lucide-react';

interface GridMapProps {
  nodes: GridNode[];
  links: TopologyLink[];
  crews: Crew[];
  selectedAsset: GridNode | null;
  onSelectAsset: (asset: GridNode) => void;
  highlightedIncidentAssetId?: string;
}

export const GridMap: React.FC<GridMapProps> = ({
  nodes,
  links,
  crews,
  selectedAsset,
  onSelectAsset,
  highlightedIncidentAssetId,
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const layersGroupRef = useRef<{
    markers: L.LayerGroup;
    links: L.LayerGroup;
    crews: L.LayerGroup;
  } | null>(null);

  // Layer Visibility Filters
  const [showSubstations, setShowSubstations] = useState(true);
  const [showFeeders, setShowFeeders] = useState(true);
  const [showTransformers, setShowTransformers] = useState(true);
  const [showMeters, setShowMeters] = useState(true);
  const [showCriticalOnly, setShowCriticalOnly] = useState(false);
  const [showCrews, setShowCrews] = useState(true);
  const [activeRegion, setActiveRegion] = useState<string>('all');

  // Initialize Map
  useEffect(() => {
    if (!mapContainerRef.current) return;
    if (mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [55.15, 24.95],
      zoom: 10,
      minZoom: 8,
      maxZoom: 17,
      zoomControl: false,
    });

    // CartoDB Dark Matter tile layer for dark SCADA interface
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution:
        '&copy; <a href="https://carto.com/">CARTO</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      subdomains: 'abcd',
      maxZoom: 19,
    }).addTo(map);

    // Zoom control at bottom right
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    const markersGroup = L.layerGroup().addTo(map);
    const linksGroup = L.layerGroup().addTo(map);
    const crewsGroup = L.layerGroup().addTo(map);

    layersGroupRef.current = {
      markers: markersGroup,
      links: linksGroup,
      crews: crewsGroup,
    };

    mapInstanceRef.current = map;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // Update Markers, Links, and Crews whenever data or filters change
  useEffect(() => {
    if (!mapInstanceRef.current || !layersGroupRef.current) return;

    const { markers, links: linksGroup, crews: crewsGroup } = layersGroupRef.current;
    markers.clearLayers();
    linksGroup.clearLayers();
    crewsGroup.clearLayers();

    const nodeMap = new Map<string, GridNode>();
    nodes.forEach(n => nodeMap.set(n.id, n));

    // 1. Render Topology Links (Electrical Cables & Lines)
    links.forEach(link => {
      const source = nodeMap.get(link.sourceId);
      const target = nodeMap.get(link.targetId);

      if (!source || !target) return;

      // Color based on electrical state
      let color = '#38bdf8'; // Healthy cyan/blue
      let dashArray: string | undefined = undefined;
      let weight = 2.5;

      if (link.status === 'CONFIRMED_OUTAGE') {
        color = '#ef4444'; // Red
        weight = 3.5;
      } else if (link.status === 'PROBABLE_OUTAGE') {
        color = '#f97316'; // Orange
        dashArray = '5, 5';
        weight = 3;
      } else if (link.status === 'RESTORED') {
        color = '#10b981'; // Green
        weight = 3.5;
      }

      if (link.lineType === 'OVERHEAD_110KV') {
        weight = 4;
      } else if (link.lineType === 'UNDERGROUND_10KV') {
        dashArray = '3, 6';
      }

      const isHighlighted =
        highlightedIncidentAssetId &&
        (link.sourceId === highlightedIncidentAssetId || link.targetId === highlightedIncidentAssetId);

      if (isHighlighted) {
        color = '#f59e0b'; // Amber glow
        weight = 5;
      }

      const polyline = L.polyline(
        [
          [source.lat, source.lng],
          [target.lat, target.lng],
        ],
        {
          color,
          weight,
          dashArray,
          opacity: 0.85,
        }
      );

      polyline.bindTooltip(
        `<div class="text-xs font-mono font-bold">${link.id}</div>
         <div class="text-[10px] text-slate-300">${link.lineType} (${link.lengthKm} km)</div>
         <div class="text-[10px] font-semibold text-amber-400">Status: ${link.status}</div>`,
        { sticky: true }
      );

      polyline.addTo(linksGroup);
    });

    // 2. Render Grid Nodes (Substations, Feeders, Transformers, Meters)
    nodes.forEach(node => {
      // Filter checks
      if (node.type === 'SUBSTATION' && !showSubstations) return;
      if (node.type === 'FEEDER' && !showFeeders) return;
      if (node.type === 'TRANSFORMER' && !showTransformers) return;
      if (node.type === 'SMART_METER' && !showMeters) return;
      if (showCriticalOnly && !node.criticalFacility) return;

      const isSelected = selectedAsset?.id === node.id;
      const isIncidentFocus = highlightedIncidentAssetId === node.id;

      // Status color
      let statusColor = '#0ea5e9'; // Blue
      let pulseClass = '';
      if (node.status === 'CONFIRMED_OUTAGE') {
        statusColor = '#ef4444'; // Red
        pulseClass = 'pulse-outage-red';
      } else if (node.status === 'PROBABLE_OUTAGE') {
        statusColor = '#f97316'; // Orange
        pulseClass = 'pulse-outage-orange';
      } else if (node.status === 'RESTORED') {
        statusColor = '#10b981'; // Green
      }

      // Marker Icon creation based on Asset Type
      let iconHtml = '';
      let iconSize: [number, number] = [28, 28];

      if (node.type === 'SUBSTATION') {
        iconSize = [36, 36];
        iconHtml = `
          <div class="relative flex items-center justify-center w-9 h-9 rounded-lg bg-slate-900 border-2 ${
            isSelected || isIncidentFocus ? 'border-cyan-400 ring-4 ring-cyan-500/40' : 'border-slate-600'
          } ${pulseClass} shadow-lg cursor-pointer">
            <svg class="w-5 h-5 text-amber-400" fill="currentColor" viewBox="0 0 24 24">
              <path d="M13 2L3 14h7v8l10-12h-7l3-8z" />
            </svg>
            <span class="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 rounded-full border border-slate-950" style="background-color: ${statusColor};"></span>
          </div>
        `;
      } else if (node.type === 'FEEDER') {
        iconSize = [30, 30];
        iconHtml = `
          <div class="relative flex items-center justify-center w-7 h-7 rounded-md bg-slate-900 border ${
            isSelected || isIncidentFocus ? 'border-cyan-400 ring-2 ring-cyan-500/40' : 'border-slate-700'
          } ${pulseClass} shadow-md cursor-pointer">
            <span class="text-[10px] font-mono font-bold" style="color: ${statusColor};">10k</span>
            <span class="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full border border-slate-950" style="background-color: ${statusColor};"></span>
          </div>
        `;
      } else if (node.type === 'TRANSFORMER') {
        iconSize = [26, 26];
        iconHtml = `
          <div class="relative flex items-center justify-center w-6 h-6 rounded bg-slate-900 border ${
            isSelected || isIncidentFocus ? 'border-cyan-400 ring-2 ring-cyan-500/40' : 'border-slate-700'
          } ${pulseClass} shadow-sm cursor-pointer">
            <span class="text-[9px] font-mono font-bold text-slate-300">TR</span>
            <span class="absolute -top-1 -right-1 w-2 h-2 rounded-full" style="background-color: ${statusColor};"></span>
          </div>
        `;
      } else {
        // Smart Meter / Critical Facility
        const isCritical = Boolean(node.criticalFacility);
        iconSize = isCritical ? [28, 28] : [18, 18];

        if (isCritical) {
          iconHtml = `
            <div class="relative flex items-center justify-center w-7 h-7 rounded-full bg-slate-900 border-2 ${
              isSelected ? 'border-cyan-400 ring-2 ring-cyan-500/50' : 'border-rose-500'
            } ${pulseClass} shadow-lg cursor-pointer">
              <svg class="w-4 h-4 text-rose-400" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M12 4.5v15m7.5-7.5h-15"/>
              </svg>
              <span class="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full border border-slate-950" style="background-color: ${statusColor};"></span>
            </div>
          `;
        } else {
          iconHtml = `
            <div class="w-3.5 h-3.5 rounded-full border border-slate-950 shadow-sm cursor-pointer ${
              isSelected ? 'ring-2 ring-cyan-400' : ''
            }" style="background-color: ${statusColor};"></div>
          `;
        }
      }

      const customIcon = L.divIcon({
        className: 'custom-scada-marker',
        html: iconHtml,
        iconSize,
        iconAnchor: [iconSize[0] / 2, iconSize[1] / 2],
      });

      const marker = L.marker([node.lat, node.lng], { icon: customIcon });

      // Tooltip with SCADA telemetry info
      marker.bindTooltip(
        `<div class="p-1 font-sans">
          <div class="font-bold text-xs text-slate-100">${node.name}</div>
          <div class="text-[10px] text-slate-400 font-mono">${node.id} • ${node.voltageLevel}</div>
          <div class="mt-1 flex items-center gap-1.5 text-[11px] font-semibold" style="color: ${statusColor};">
            <span>●</span> Status: ${node.status.replace('_', ' ')}
          </div>
          ${node.criticalFacility ? `<div class="text-[10px] text-rose-400 font-bold mt-0.5">⚠️ ${node.criticalFacility.name}</div>` : ''}
          <div class="text-[10px] text-slate-400 mt-0.5">Downstream Customers: ${node.downstreamCustomerCount.toLocaleString()}</div>
        </div>`,
        { direction: 'top', offset: [0, -10] }
      );

      marker.on('click', () => {
        onSelectAsset(node);
      });

      marker.addTo(markers);
    });

    // 3. Render Field Repair Crews
    if (showCrews) {
      crews.forEach(crew => {
        const isDispatched = crew.status === 'EN_ROUTE' || crew.status === 'ON_SITE';
        const crewIconHtml = `
          <div class="flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-slate-900 border ${
            isDispatched ? 'border-amber-400 animate-bounce' : 'border-cyan-500'
          } shadow-md cursor-pointer">
            <span class="text-xs">🚚</span>
            <span class="text-[9px] font-mono font-bold ${isDispatched ? 'text-amber-300' : 'text-cyan-300'}">
              ${crew.callSign}
            </span>
          </div>
        `;

        const crewIcon = L.divIcon({
          className: 'custom-crew-marker',
          html: crewIconHtml,
          iconSize: [60, 24],
          iconAnchor: [30, 12],
        });

        const crewMarker = L.marker([crew.lat, crew.lng], { icon: crewIcon });

        crewMarker.bindTooltip(
          `<div class="p-1">
            <div class="font-bold text-xs text-cyan-300">${crew.name} (${crew.callSign})</div>
            <div class="text-[10px] text-slate-300">Status: <b class="${isDispatched ? 'text-amber-400' : 'text-emerald-400'}">${crew.status}</b></div>
            <div class="text-[10px] text-slate-400">Current Base: ${crew.currentLocation}</div>
            <div class="text-[10px] text-slate-400">Radio: ${crew.contactFreq}</div>
          </div>`,
          { direction: 'top' }
        );

        crewMarker.addTo(crewsGroup);
      });
    }
  }, [
    nodes,
    links,
    crews,
    selectedAsset,
    highlightedIncidentAssetId,
    showSubstations,
    showFeeders,
    showTransformers,
    showMeters,
    showCriticalOnly,
    showCrews,
  ]);

  // Pan to selected asset
  useEffect(() => {
    if (!mapInstanceRef.current || !selectedAsset) return;
    mapInstanceRef.current.panTo([selectedAsset.lat, selectedAsset.lng], {
      animate: true,
      duration: 0.8,
    });
  }, [selectedAsset]);

  // Quick Region Zoom helper
  const handleZoomRegion = (region: string) => {
    if (!mapInstanceRef.current) return;
    setActiveRegion(region);

    switch (region) {
      case 'jonava':
        mapInstanceRef.current.setView([55.078, 24.285], 14, { animate: true });
        break;
      case 'moletai':
        mapInstanceRef.current.setView([55.234, 25.435], 14, { animate: true });
        break;
      case 'svencioneliai':
        mapInstanceRef.current.setView([55.168, 26.005], 14, { animate: true });
        break;
      case 'rimkai':
        mapInstanceRef.current.setView([55.088, 24.248], 15, { animate: true });
        break;
      default:
        mapInstanceRef.current.setView([55.15, 24.95], 10, { animate: true });
        break;
    }
  };

  return (
    <div className="relative w-full h-full bg-slate-950 overflow-hidden flex flex-col">
      {/* Map Control Overlay Bar */}
      <div className="absolute top-3 left-3 z-[1000] flex flex-wrap items-center gap-2 bg-slate-900/95 backdrop-blur-md p-1.5 rounded-xl border border-slate-800 shadow-xl max-w-full">
        {/* Region Quick Filters */}
        <div className="flex items-center gap-1 pr-2 border-r border-slate-800">
          <span className="text-[10px] text-slate-400 font-mono uppercase px-1 font-semibold flex items-center gap-1">
            <Compass className="w-3 h-3 text-cyan-400" /> Sector:
          </span>
          <button
            onClick={() => handleZoomRegion('all')}
            className={`px-2 py-1 rounded text-[11px] font-mono transition-all ${
              activeRegion === 'all'
                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            All Grid
          </button>
          <button
            onClick={() => handleZoomRegion('jonava')}
            className={`px-2 py-1 rounded text-[11px] font-mono transition-all ${
              activeRegion === 'jonava'
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Jonava
          </button>
          <button
            onClick={() => handleZoomRegion('moletai')}
            className={`px-2 py-1 rounded text-[11px] font-mono transition-all ${
              activeRegion === 'moletai'
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Molėtai
          </button>
          <button
            onClick={() => handleZoomRegion('rimkai')}
            className={`px-2 py-1 rounded text-[11px] font-mono transition-all ${
              activeRegion === 'rimkai'
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Rimkai
          </button>
          <button
            onClick={() => handleZoomRegion('svencioneliai')}
            className={`px-2 py-1 rounded text-[11px] font-mono transition-all ${
              activeRegion === 'svencioneliai'
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Švenčionėliai
          </button>
        </div>

        {/* Layer Toggles */}
        <div className="flex items-center gap-1">
          <button
            onClick={() => setShowSubstations(!showSubstations)}
            className={`px-2 py-1 rounded text-[11px] font-mono transition-all ${
              showSubstations
                ? 'bg-slate-800 text-slate-100 border border-slate-700'
                : 'text-slate-500 line-through'
            }`}
            title="Toggle 110kV Substations"
          >
            ⚡ SS
          </button>
          <button
            onClick={() => setShowFeeders(!showFeeders)}
            className={`px-2 py-1 rounded text-[11px] font-mono transition-all ${
              showFeeders
                ? 'bg-slate-800 text-slate-100 border border-slate-700'
                : 'text-slate-500 line-through'
            }`}
            title="Toggle 10kV Feeders"
          >
            〰 Feeders
          </button>
          <button
            onClick={() => setShowTransformers(!showTransformers)}
            className={`px-2 py-1 rounded text-[11px] font-mono transition-all ${
              showTransformers
                ? 'bg-slate-800 text-slate-100 border border-slate-700'
                : 'text-slate-500 line-through'
            }`}
            title="Toggle Distribution Transformers"
          >
            ⧉ TR
          </button>
          <button
            onClick={() => setShowMeters(!showMeters)}
            className={`px-2 py-1 rounded text-[11px] font-mono transition-all ${
              showMeters
                ? 'bg-slate-800 text-slate-100 border border-slate-700'
                : 'text-slate-500 line-through'
            }`}
            title="Toggle Smart Meters"
          >
            • Meters
          </button>
          <button
            onClick={() => setShowCriticalOnly(!showCriticalOnly)}
            className={`px-2 py-1 rounded text-[11px] font-mono transition-all ${
              showCriticalOnly
                ? 'bg-rose-500/30 text-rose-300 border border-rose-500/60 font-semibold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
            title="Filter Critical Facilities Only (Hospitals, Water)"
          >
            🚨 Critical Only
          </button>
          <button
            onClick={() => setShowCrews(!showCrews)}
            className={`px-2 py-1 rounded text-[11px] font-mono transition-all ${
              showCrews
                ? 'bg-slate-800 text-cyan-300 border border-slate-700'
                : 'text-slate-500 line-through'
            }`}
            title="Toggle Repair Crews"
          >
            🚚 Crews
          </button>
        </div>
      </div>

      {/* Map Legend (Bottom Left) */}
      <div className="absolute bottom-4 left-4 z-[1000] bg-slate-900/90 backdrop-blur-md p-2.5 rounded-lg border border-slate-800 shadow-xl text-[11px] select-none max-w-xs">
        <div className="text-[10px] font-mono uppercase font-bold text-slate-400 tracking-wider mb-1.5 flex items-center justify-between">
          <span>Grid SCADA Status</span>
          <span className="text-cyan-400 font-normal">Lithuania Radial MV</span>
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-slate-300 font-mono text-[10px]">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 shadow-sm shadow-red-500/50"></span>
            <span>Confirmed Outage</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shadow-sm shadow-amber-500/50"></span>
            <span>Probable Upstream</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-sm shadow-emerald-500/50"></span>
            <span>Power Restored</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-sky-500 shadow-sm shadow-sky-500/50"></span>
            <span>Nominal Voltage</span>
          </div>
        </div>
        <div className="mt-2 pt-1.5 border-t border-slate-800 text-[10px] text-slate-400 flex items-center justify-between">
          <span>Topology modeled independently from distance</span>
          <span className="text-cyan-400 font-semibold">10kV/0.4kV</span>
        </div>
      </div>

      {/* Leaflet Map Canvas */}
      <div ref={mapContainerRef} className="w-full h-full flex-1" />
    </div>
  );
};
