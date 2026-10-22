import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  GridNode,
  TopologyLink,
  Crew,
  AssetState,
} from '../types/grid';
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  CloudLightning,
  Layers,
  MapPin,
  Crosshair,
  Building2,
  Truck,
  Activity,
  Zap,
  X,
} from 'lucide-react';

interface FakeGridMapProps {
  nodes: GridNode[];
  links: TopologyLink[];
  crews: Crew[];
  selectedAsset: GridNode | null;
  onSelectAsset: (asset: GridNode) => void;
  highlightedIncidentAssetId?: string;
  stormActive?: boolean;
  // Excel data mode: regions drive the sector picker, background labels and map bounds.
  regions?: MapRegion[];
  // Excel data mode: where to draw storm cells (regions with the most active incidents).
  stormCenters?: { lat: number; lng: number; label: string }[];
}

export interface MapRegion {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

// Geographic bounds for central/eastern Lithuania (Jonava, Molėtai, Švenčionėliai, Rimkai)
// Lat ~ 54.95 to 55.35, Lng ~ 24.10 to 26.15
const MIN_LAT = 54.98;
const MAX_LAT = 55.32;
const MIN_LNG = 24.12;
const MAX_LNG = 26.15;

const SVG_WIDTH = 1200;
const SVG_HEIGHT = 700;

export const FakeGridMap: React.FC<FakeGridMapProps> = ({
  nodes,
  links,
  crews,
  selectedAsset,
  onSelectAsset,
  highlightedIncidentAssetId,
  stormActive = true,
  regions,
  stormCenters,
}) => {
  // Pan and Zoom state
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [activeSector, setActiveSector] = useState<'ALL' | 'JONAVA' | 'MOLETAI' | 'SVENCIONELIAI' | 'RIMKAI'>('ALL');
  const [showRadar, setShowRadar] = useState<boolean>(true);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [activeCrewPopover, setActiveCrewPopover] = useState<Crew | null>(null);

  const [activeRegionId, setActiveRegionId] = useState<string>('ALL');

  const containerRef = useRef<HTMLDivElement>(null);

  // Demo mode uses the fixed eastern-Lithuania frame; data mode fits all nodes.
  const bounds = useMemo(() => {
    if (!regions || nodes.length === 0) {
      return { minLat: MIN_LAT, maxLat: MAX_LAT, minLng: MIN_LNG, maxLng: MAX_LNG };
    }
    const lats = nodes.map(n => n.lat);
    const lngs = nodes.map(n => n.lng);
    const pad = 0.05;
    return {
      minLat: Math.min(...lats) - pad,
      maxLat: Math.max(...lats) + pad,
      minLng: Math.min(...lngs) - pad,
      maxLng: Math.max(...lngs) + pad,
    };
  }, [regions, nodes]);

  // Convert WGS84 coordinates to SVG Cartesian Coordinates
  const projectCoords = (lat: number, lng: number): { x: number; y: number } => {
    // Mercator-like projection mapped to SVG viewport
    const xRatio = (lng - bounds.minLng) / (bounds.maxLng - bounds.minLng);
    // Invert Y because latitude goes North-up, SVG goes down
    const yRatio = 1 - (lat - bounds.minLat) / (bounds.maxLat - bounds.minLat);

    const padding = 70;
    const x = padding + xRatio * (SVG_WIDTH - padding * 2);
    const y = padding + yRatio * (SVG_HEIGHT - padding * 2);

    return { x, y };
  };

  // Node position map
  const nodePositions = useMemo(() => {
    const map = new Map<string, { x: number; y: number; node: GridNode }>();
    nodes.forEach(node => {
      const { x, y } = projectCoords(node.lat, node.lng);
      map.set(node.id, { x, y, node });
    });
    return map;
  }, [nodes, bounds]);

  // Pans/zooms so that an SVG point ends up in the middle of the viewport.
  const focusSvgPoint = (point: { x: number; y: number }, targetZoom: number) => {
    const el = containerRef.current;
    if (!el) return;
    const w = el.clientWidth;
    const h = el.clientHeight;
    const scale = Math.min(w / SVG_WIDTH, h / SVG_HEIGHT);
    const px = (w - SVG_WIDTH * scale) / 2 + point.x * scale;
    const py = (h - SVG_HEIGHT * scale) / 2 + point.y * scale;
    setZoom(targetZoom);
    setPan({ x: (w / 2 - px) * targetZoom, y: (h / 2 - py) * targetZoom });
  };

  const handleSelectRegion = (regionId: string) => {
    setActiveRegionId(regionId);
    const region = regions?.find(r => r.id === regionId);
    if (!region) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    focusSvgPoint(projectCoords(region.lat, region.lng), 3.2);
  };

  // Sector zoom targets
  const handleSelectSector = (sector: 'ALL' | 'JONAVA' | 'MOLETAI' | 'SVENCIONELIAI' | 'RIMKAI') => {
    setActiveSector(sector);
    switch (sector) {
      case 'JONAVA':
        setZoom(2.2);
        setPan({ x: 380, y: 140 });
        break;
      case 'MOLETAI':
        setZoom(2.4);
        setPan({ x: -280, y: 190 });
        break;
      case 'SVENCIONELIAI':
        setZoom(2.6);
        setPan({ x: -750, y: 80 });
        break;
      case 'RIMKAI':
        setZoom(3.0);
        setPan({ x: 620, y: 170 });
        break;
      default:
        setZoom(1);
        setPan({ x: 0, y: 0 });
        break;
    }
  };

  // Mouse drag handlers
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    setIsDragging(true);
    setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging) return;
    setPan({
      x: e.clientX - dragStart.x,
      y: e.clientY - dragStart.y,
    });
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 0.88;
    setZoom(prev => Math.min(4.5, Math.max(0.8, prev * factor)));
  };

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full bg-[#080d19] overflow-hidden select-none cursor-grab active:cursor-grabbing"
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onWheel={handleWheel}
    >
      {/* Top Controls Bar - Minimal & Clean */}
      <div className="absolute top-3 left-3 z-20 flex items-center gap-1.5 bg-[#0f172a]/90 backdrop-blur-md px-2 py-1.5 rounded-lg border border-slate-800 shadow-md">
        <span className="text-[11px] font-mono text-slate-400 uppercase tracking-wider px-1">
          Sektorius:
        </span>
        {regions ? (
          <select
            value={activeRegionId}
            onMouseDown={e => e.stopPropagation()}
            onChange={e => handleSelectRegion(e.target.value)}
            className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-[11px] font-mono text-slate-200"
          >
            <option value="ALL">Visi regionai</option>
            {regions.map(r => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        ) : (['ALL', 'JONAVA', 'MOLETAI', 'SVENCIONELIAI', 'RIMKAI'] as const).map(sec => (
          <button
            key={sec}
            onClick={e => {
              e.stopPropagation();
              handleSelectSector(sec);
            }}
            className={`px-2 py-1 rounded text-[11px] font-mono transition-colors ${
              activeSector === sec
                ? 'bg-amber-400 text-slate-950 font-bold'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            {sec === 'ALL' ? 'Visi' : sec.charAt(0) + sec.slice(1).toLowerCase()}
          </button>
        ))}

        <div className="h-4 w-px bg-slate-800 mx-1" />

        <button
          onClick={e => {
            e.stopPropagation();
            setShowRadar(!showRadar);
          }}
          className={`px-2 py-1 rounded text-[11px] font-mono flex items-center gap-1 transition-colors ${
            showRadar
              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
              : 'text-slate-400 hover:text-slate-200'
          }`}
          title="Vėtros radaro sluoksnis"
        >
          <CloudLightning className="w-3 h-3 text-amber-400" />
          <span>Radaras</span>
        </button>

        <button
          onClick={e => {
            e.stopPropagation();
            setShowLabels(!showLabels);
          }}
          className={`px-2 py-1 rounded text-[11px] font-mono transition-colors ${
            showLabels ? 'text-cyan-300 font-semibold' : 'text-slate-500 line-through'
          }`}
          title="Rodyti pavadinimus"
        >
          Etiketės
        </button>
      </div>

      {/* Floating Zoom & Reset Tools (Bottom Right) */}
      <div className="absolute bottom-4 right-4 z-20 flex items-center gap-1 bg-[#0f172a]/90 backdrop-blur-md p-1 rounded-lg border border-slate-800 shadow-md">
        <button
          onClick={e => {
            e.stopPropagation();
            setZoom(z => Math.min(4.5, z * 1.25));
          }}
          className="p-1.5 rounded hover:bg-slate-800 text-slate-300 hover:text-white"
          title="Priartinti"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
        <button
          onClick={e => {
            e.stopPropagation();
            setZoom(z => Math.max(0.8, z / 1.25));
          }}
          className="p-1.5 rounded hover:bg-slate-800 text-slate-300 hover:text-white"
          title="Nutolinti"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <button
          onClick={e => {
            e.stopPropagation();
            if (regions) handleSelectRegion('ALL');
            else handleSelectSector('ALL');
          }}
          className="p-1.5 rounded hover:bg-slate-800 text-slate-300 hover:text-white"
          title="Atstatyti vaizdą"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Map Status Legend (Bottom Left) - Sleek & Quiet */}
      <div className="absolute bottom-4 left-4 z-20 flex items-center gap-3 bg-[#0f172a]/85 backdrop-blur-md px-3 py-1.5 rounded-lg border border-slate-800 text-[10px] font-mono text-slate-400">
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-red-500 shadow-sm shadow-red-500/50" />
          <span className="text-slate-300">Avarija</span>
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-amber-500 shadow-sm shadow-amber-500/50" />
          <span className="text-slate-300">Tikėtinas gedimas</span>
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-sm shadow-emerald-400/50" />
          <span className="text-slate-300">Atstatyta</span>
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-sky-400 shadow-sm shadow-sky-400/50" />
          <span className="text-slate-300">Normalus</span>
        </span>
        <span className="hidden sm:inline border-l border-slate-700 pl-2 text-slate-400">
          Lietuvos 110kV/10kV schema
        </span>
      </div>

      {/* Main Vector SVG Map */}
      <svg
        viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
        className="w-full h-full pointer-events-auto"
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: 'center center',
          transition: isDragging ? 'none' : 'transform 0.25s ease-out',
        }}
      >
        <defs>
          {/* Subtle Grid Pattern */}
          <pattern id="gridPattern" width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#162238" strokeWidth="0.5" strokeOpacity="0.4" />
          </pattern>

          {/* Radar Storm Gradient */}
          <radialGradient id="stormRadarGradient" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ef4444" stopOpacity="0.32" />
            <stop offset="45%" stopColor="#f59e0b" stopOpacity="0.18" />
            <stop offset="75%" stopColor="#38bdf8" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
          </radialGradient>

          {/* Glow Filters */}
          <filter id="glowRed" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="glowCyan" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="2.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* 1. Background Grid */}
        <rect width={SVG_WIDTH} height={SVG_HEIGHT} fill="#080d19" />
        <rect width={SVG_WIDTH} height={SVG_HEIGHT} fill="url(#gridPattern)" />

        {/* 2a. Data mode: 110 kV area labels */}
        {regions && (
          <g opacity="0.7">
            {regions.map(r => {
              const { x, y } = projectCoords(r.lat, r.lng);
              return (
                <text
                  key={r.id}
                  x={x}
                  y={y - 34}
                  textAnchor="middle"
                  fill="#334155"
                  fontSize="12"
                  fontFamily="monospace"
                  letterSpacing="2"
                >
                  {r.name.toUpperCase()}
                </text>
              );
            })}
          </g>
        )}

        {/* 2. Stylized Lithuania Regional Outlines (Lithuania Eastern/Central corridor) */}
        {!regions && <g opacity="0.6">
          {/* Schematic boundary of Lithuania Aukštaitija & Central District */}
          <path
            d="M 120 480 Q 200 450 320 540 T 560 480 T 800 520 T 1080 430 L 1120 220 Q 980 140 850 160 T 600 120 T 350 160 T 140 280 Z"
            fill="#0c1527"
            stroke="#1e293b"
            strokeWidth="1.2"
            strokeDasharray="4 4"
          />

          {/* Regional labels in background */}
          <text x="260" y="320" fill="#334155" fontSize="13" fontFamily="monospace" letterSpacing="2">
            JONAVOS RAJ.
          </text>
          <text x="590" y="240" fill="#334155" fontSize="13" fontFamily="monospace" letterSpacing="2">
            MOLĖTŲ RAJ. (EŽERŲ KRAŠTAS)
          </text>
          <text x="940" y="280" fill="#334155" fontSize="13" fontFamily="monospace" letterSpacing="2">
            ŠVENČIONĖLIŲ RAJ.
          </text>
          <text x="210" y="440" fill="#334155" fontSize="12" fontFamily="monospace" letterSpacing="2">
            RIMKAI / KAUNO KRYPTIS
          </text>
        </g>}

        {/* 3. Storm Radar Cell Overlay (Centered on Jonava & Molėtai) */}
        {showRadar && stormActive && stormCenters && (
          <g>
            {stormCenters.map(c => {
              const { x, y } = projectCoords(c.lat, c.lng);
              return (
                <g key={c.label}>
                  <circle cx={x} cy={y} r="70" fill="url(#stormRadarGradient)" />
                  <text x={x} y={y - 74} textAnchor="middle" fill="#f87171" fontSize="10" fontFamily="monospace" opacity="0.8">
                    ⛈ {c.label}
                  </text>
                </g>
              );
            })}
          </g>
        )}
        {showRadar && stormActive && !stormCenters && (
          <g>
            <circle cx="340" cy="360" r="140" fill="url(#stormRadarGradient)" />
            <circle cx="680" cy="300" r="160" fill="url(#stormRadarGradient)" />
            {/* Animated radar sweep line */}
            <line
              x1="340"
              y1="360"
              x2="460"
              y2="280"
              stroke="#ef4444"
              strokeWidth="1.2"
              strokeOpacity="0.4"
              strokeDasharray="4 2"
            />
            <text x="360" y="240" fill="#f87171" fontSize="10" fontFamily="monospace" opacity="0.8">
              ⛈ VĖTROS ŽIDINYS: 32 m/s
            </text>
          </g>
        )}

        {/* 4. Topology Transmission Lines (Feeders & Cables) */}
        <g>
          {links.map(link => {
            const src = nodePositions.get(link.sourceId);
            const tgt = nodePositions.get(link.targetId);
            if (!src || !tgt) return null;

            let strokeColor = '#0284c7'; // Healthy cyan/blue
            let strokeWidth = 2;
            let strokeDasharray = undefined;

            if (link.status === 'CONFIRMED_OUTAGE') {
              strokeColor = '#ef4444'; // Red
              strokeWidth = 3;
            } else if (link.status === 'PROBABLE_OUTAGE') {
              strokeColor = '#f59e0b'; // Amber
              strokeWidth = 2.5;
              strokeDasharray = '6 4';
            } else if (link.status === 'RESTORED') {
              strokeColor = '#10b981'; // Green
              strokeWidth = 2.5;
            }

            if (link.lineType === 'OVERHEAD_110KV') {
              strokeWidth += 1.5;
            }

            const isFocus =
              highlightedIncidentAssetId &&
              (link.sourceId === highlightedIncidentAssetId || link.targetId === highlightedIncidentAssetId);

            return (
              <g key={link.id}>
                {/* Glow underlay if outage */}
                {(link.status === 'CONFIRMED_OUTAGE' || isFocus) && (
                  <line
                    x1={src.x}
                    y1={src.y}
                    x2={tgt.x}
                    y2={tgt.y}
                    stroke={link.status === 'CONFIRMED_OUTAGE' ? '#ef4444' : '#f59e0b'}
                    strokeWidth={strokeWidth + 4}
                    strokeOpacity="0.35"
                  />
                )}
                <line
                  x1={src.x}
                  y1={src.y}
                  x2={tgt.x}
                  y2={tgt.y}
                  stroke={isFocus ? '#38bdf8' : strokeColor}
                  strokeWidth={strokeWidth}
                  strokeDasharray={strokeDasharray}
                  strokeLinecap="round"
                />
              </g>
            );
          })}
        </g>

        {/* 5. Field Repair Crews */}
        <g>
          {crews.map(crew => {
            const { x, y } = projectCoords(crew.lat, crew.lng);
            const isEnRoute = crew.status === 'EN_ROUTE';

            return (
              <g
                key={crew.id}
                transform={`translate(${x}, ${y})`}
                className="cursor-pointer"
                onClick={e => {
                  e.stopPropagation();
                  setActiveCrewPopover(crew);
                }}
              >
                <circle r={14} fill="#0f172a" stroke={isEnRoute ? '#f59e0b' : '#38bdf8'} strokeWidth="1.5" />
                <text textAnchor="middle" dy="4" fontSize="10">
                  🚚
                </text>
                {showLabels && (
                  <text
                    y={22}
                    textAnchor="middle"
                    fill={isEnRoute ? '#fbbf24' : '#38bdf8'}
                    fontSize="9"
                    fontFamily="monospace"
                    fontWeight="bold"
                  >
                    {crew.callSign}
                  </text>
                )}
              </g>
            );
          })}
        </g>

        {/* 6. Grid Nodes (Substations, Feeders, Transformers, Smart Meters, Critical Facilities) */}
        <g>
          {nodes.map(node => {
            const pos = nodePositions.get(node.id);
            if (!pos) return null;

            const isSelected = selectedAsset?.id === node.id;
            const isIncidentAsset = highlightedIncidentAssetId === node.id;

            let fillColor = '#0284c7';
            if (node.status === 'CONFIRMED_OUTAGE') fillColor = '#ef4444';
            else if (node.status === 'PROBABLE_OUTAGE') fillColor = '#f59e0b';
            else if (node.status === 'RESTORED') fillColor = '#10b981';

            const isSubstation = node.type === 'SUBSTATION';
            const isCritical = Boolean(node.criticalFacility);
            const isTransformer = node.type === 'TRANSFORMER';
            const isFeeder = node.type === 'FEEDER';
            // Data mode draws hundreds of nodes: shrink them and pulse only the focused one
            const nodeScale = regions && !isSelected && !isIncidentAsset ? 0.55 : 1;
            const showPulse = node.status === 'CONFIRMED_OUTAGE' && (!regions || isSelected || isIncidentAsset);

            return (
              <g
                key={node.id}
                transform={`translate(${pos.x}, ${pos.y}) scale(${nodeScale})`}
                onClick={e => {
                  e.stopPropagation();
                  onSelectAsset(node);
                }}
                className="cursor-pointer group"
              >
                {/* Pulsing ring for confirmed outages */}
                {showPulse && (
                  <circle
                    r={isSubstation ? 22 : 16}
                    fill="none"
                    stroke="#ef4444"
                    strokeWidth="1.5"
                    strokeOpacity="0.6"
                    className="animate-ping"
                  />
                )}

                {/* Selection Ring */}
                {(isSelected || isIncidentAsset) && (
                  <circle
                    r={isSubstation ? 24 : 18}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="2.5"
                    strokeDasharray="4 2"
                  />
                )}

                {/* Node Shape */}
                {isSubstation ? (
                  // Substation: High-voltage Hexagon / Diamond
                  <g>
                    <polygon
                      points="0,-14 14,0 0,14 -14,0"
                      fill="#0f172a"
                      stroke={fillColor}
                      strokeWidth="2.5"
                    />
                    <polygon points="0,-7 7,0 0,7 -7,0" fill={fillColor} />
                  </g>
                ) : isCritical ? (
                  // Critical Hospital / Water Facility: Circular Shield with Cross
                  <g>
                    <circle r={12} fill="#0f172a" stroke="#f43f5e" strokeWidth="2" />
                    <circle r={7} fill={fillColor} />
                    <line x1="-4" y1="0" x2="4" y2="0" stroke="#ffffff" strokeWidth="1.5" />
                    <line x1="0" y1="-4" x2="0" y2="4" stroke="#ffffff" strokeWidth="1.5" />
                  </g>
                ) : isTransformer ? (
                  // Distribution Transformer: Square
                  <rect
                    x="-6"
                    y="-6"
                    width="12"
                    height="12"
                    fill="#0f172a"
                    stroke={fillColor}
                    strokeWidth="2"
                    rx="2"
                  />
                ) : isFeeder ? (
                  // 10kV Feeder Breakpoint
                  <circle r={7} fill="#0f172a" stroke={fillColor} strokeWidth="2" />
                ) : (
                  // Smart Meter Endpoint
                  <circle r={4.5} fill={fillColor} stroke="#0f172a" strokeWidth="1" />
                )}

                {/* Labels */}
                {/* Data-mode 10 kV substations stay unlabelled unless selected (there are ~100 of them) */}
                {showLabels && ((isSubstation && node.voltageLevel !== '10kV') || isCritical || isSelected || isIncidentAsset) && (
                  <g transform="translate(0, 20)">
                    <rect
                      x="-60"
                      y="-12"
                      width="120"
                      height="16"
                      rx="3"
                      fill="#090d19"
                      fillOpacity="0.85"
                      stroke="#1e293b"
                      strokeWidth="0.5"
                    />
                    <text
                      textAnchor="middle"
                      fill={isCritical ? '#fda4af' : '#e2e8f0'}
                      fontSize="9"
                      fontFamily="monospace"
                      fontWeight={isSubstation || isCritical ? 'bold' : 'normal'}
                    >
                      {node.name.length > 20 ? node.name.slice(0, 18) + '...' : node.name}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </g>
      </svg>

      {/* Floating Interactive Crew Detail Card */}
      {activeCrewPopover && (
        <div className="absolute top-14 left-3 z-30 w-80 bg-slate-900/95 backdrop-blur-md border border-cyan-500/40 rounded-xl p-3.5 shadow-2xl text-xs font-mono select-none animate-fadeIn">
          <div className="flex items-start justify-between pb-2 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-cyan-500/20 text-cyan-400">
                <Truck className="w-4 h-4" />
              </span>
              <div>
                <div className="font-bold text-slate-100">{activeCrewPopover.name}</div>
                <div className="text-[10px] text-cyan-400">{activeCrewPopover.callSign} · {activeCrewPopover.leader}</div>
              </div>
            </div>
            <button
              onClick={() => setActiveCrewPopover(null)}
              className="p-1 text-slate-400 hover:text-slate-100 rounded hover:bg-slate-800"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="py-2 space-y-1 text-[11px] text-slate-300">
            <div>
              Būsena:{' '}
              <strong
                className={
                  activeCrewPopover.status === 'AVAILABLE'
                    ? 'text-emerald-400'
                    : 'text-amber-400'
                }
              >
                {activeCrewPopover.status === 'AVAILABLE'
                  ? 'Laisva (Budinti)'
                  : activeCrewPopover.status === 'EN_ROUTE'
                  ? 'Kelyje į objektą'
                  : 'Darbai objekte'}
              </strong>
            </div>
            <div>Baza: {activeCrewPopover.currentLocation}</div>
            <div>Transportas: {activeCrewPopover.vehicle}</div>
            <div>
              Radijas: {activeCrewPopover.contactFreq} | Tel: {activeCrewPopover.phone}
            </div>
          </div>
          <div className="pt-2 border-t border-slate-800 text-[10px] text-slate-400">
            Turima įranga:{' '}
            <span className="text-slate-200">
              {activeCrewPopover.equipment.slice(0, 3).join(', ')}...
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
