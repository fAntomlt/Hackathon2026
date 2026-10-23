import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crew, GridNode, TopologyLink, AssetState } from '../types/grid';
import { LITHUANIA_MUNICIPALITIES, LITHUANIA_OUTLINE, Polygon } from '../data/lithuaniaGeo';
import { PriorityClass } from '../engine/priorityModel';
import { CrewPlan, formatClockMs, formatDuration } from '../engine/crewRouting';
import { Plus, Minus, Maximize, Crosshair } from 'lucide-react';
import { DEFAULT_MAP_LAYERS, MapLayers } from './MapSidebar';

/**
 * Lithuania map (Leaflet): country outline and municipalities drawn from bundled boundaries, so it
 * works offline; the dark street basemap is an optional online layer. Municipalities are shaded by
 * active incidents, smaller grid objects appear as you zoom in, and a focus request flies to an asset.
 */

export interface MapRegion {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

export interface MapComplaintPoint {
  id: string;
  lat: number;
  lng: number;
  open: boolean;
  synthetic: boolean;
  label: string;
}

export interface MapFocusRequest {
  assetId: string;
  nonce: number; // changes on every request so re-selecting the same asset flies again
}

interface LithuaniaMapProps {
  nodes: GridNode[];
  links: TopologyLink[];
  crews: Crew[];
  selectedAsset: GridNode | null;
  onSelectAsset: (asset: GridNode) => void;
  highlightedIncidentAssetId?: string;
  focusRequest?: MapFocusRequest | null;
  // Asset ids of active (not restored) incidents, used to shade municipalities
  activeIncidentAssetIds?: string[];
  // Priority class per active incident asset; P1/P2 get a coloured ring
  priorityByAsset?: Map<string, PriorityClass>;
  regions?: MapRegion[];
  stormCenters?: { lat: number; lng: number; label: string }[];
  // Crew routes (dispatched and the one being built) and the clock they are measured against
  crewPlans?: CrewPlan[];
  nowMs?: number;
  activeCrewId?: string | null;
  onCrewClick?: (crewId: string) => void;
  layers?: MapLayers;
  complaintPoints?: MapComplaintPoint[];
  // Changing this value resets the view to the whole country (e.g. on data source switch)
  resetViewKey?: string;
}

const STATUS_COLOR: Record<AssetState, string> = {
  CONFIRMED_OUTAGE: '#ef4444',
  PROBABLE_OUTAGE: '#f59e0b',
  RESTORED: '#10b981',
  AWAITING_CONFIRMATION: '#2dd4bf',
  HEALTHY: '#38bdf8',
  UNKNOWN: '#64748b',
};

// Line styles per voltage level (healthy); faulted spans use the status colour and are thicker
const LINE_STYLE: Record<TopologyLink['lineType'], { color: string; weight: number; opacity: number }> = {
  OVERHEAD_110KV: { color: '#60a5fa', weight: 3.2, opacity: 0.9 }, // 110 kV backbone
  UNDERGROUND_10KV: { color: '#38bdf8', weight: 1.8, opacity: 0.6 }, // 10 kV trunk to substations
  OVERHEAD_10KV: { color: '#0ea5e9', weight: 1.1, opacity: 0.6 }, // 10 kV feeders
  LOW_VOLTAGE_04KV: { color: '#64748b', weight: 0.8, opacity: 0.4 },
};

const PRIORITY_RING: Record<'P1' | 'P2', string> = { P1: '#ffffff', P2: '#fb923c' };
/** Zoom from which crew pins show their call sign and time left (4 steps out from the closest zoom). */
const CREW_DETAIL_ZOOM = 13;
/** Complaint dots drawn in the country view (zoomed in, all in view are drawn). */
const MAX_COUNTRY_COMPLAINTS = 1500;

const LT_BOUNDS = L.latLngBounds([53.85, 20.9], [56.5, 26.9]);

type NodeKind = 'HV_SUBSTATION' | 'SUBSTATION' | 'FEEDER' | 'TRANSFORMER' | 'METER' | 'CRITICAL';

function kindOf(node: GridNode): NodeKind {
  if (node.criticalFacility || node.type === 'CRITICAL_FACILITY') return 'CRITICAL';
  if (node.type === 'SUBSTATION') return node.voltageLevel.includes('110') ? 'HV_SUBSTATION' : 'SUBSTATION';
  if (node.type === 'FEEDER') return 'FEEDER';
  if (node.type === 'TRANSFORMER') return 'TRANSFORMER';
  return 'METER';
}

// Zoom at which healthy objects of a kind appear / get a label; outages are always drawn.
const SHOW_FROM: Record<NodeKind, number> = {
  HV_SUBSTATION: 0,
  CRITICAL: 0,
  SUBSTATION: 9,
  FEEDER: 11,
  TRANSFORMER: 12,
  METER: 13,
};
const LABEL_FROM: Record<NodeKind, number> = {
  HV_SUBSTATION: 7,
  CRITICAL: 10,
  SUBSTATION: 12,
  FEEDER: 13.5,
  TRANSFORMER: 15,
  METER: 16,
};
const RADIUS: Record<NodeKind, number> = {
  HV_SUBSTATION: 8,
  CRITICAL: 7,
  SUBSTATION: 6,
  FEEDER: 4.5,
  TRANSFORMER: 4,
  METER: 3,
};
// Zoom used when flying to an asset of this kind
const FOCUS_ZOOM: Record<NodeKind, number> = {
  HV_SUBSTATION: 10.5,
  CRITICAL: 14,
  SUBSTATION: 12.5,
  FEEDER: 13.5,
  TRANSFORMER: 15,
  METER: 16,
};

const toLatLngs = (polygon: Polygon): L.LatLngTuple[][] =>
  polygon.map(ring => ring.map(([lng, lat]) => [lat, lng] as L.LatLngTuple));

function pointInRing(lat: number, lng: number, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function pointInPolygons(lat: number, lng: number, polygons: Polygon[]): boolean {
  return polygons.some(([outer, ...holes]) => pointInRing(lat, lng, outer) && !holes.some(h => pointInRing(lat, lng, h)));
}

// Label anchor: average of the largest outer ring's vertices
function labelPoint(polygons: Polygon[]): L.LatLngTuple {
  const ring = polygons.map(p => p[0]).sort((a, b) => b.length - a.length)[0];
  const lng = ring.reduce((s, p) => s + p[0], 0) / ring.length;
  const lat = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  return [lat, lng];
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const LithuaniaMap: React.FC<LithuaniaMapProps> = ({
  nodes,
  links,
  crews,
  selectedAsset,
  onSelectAsset,
  highlightedIncidentAssetId,
  focusRequest,
  activeIncidentAssetIds = [],
  priorityByAsset,
  regions,
  stormCenters,
  resetViewKey,
  crewPlans = [],
  nowMs = Date.now(),
  activeCrewId,
  onCrewClick,
  layers: visibleLayers = DEFAULT_MAP_LAYERS,
  complaintPoints = [],
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layersRef = useRef<{
    tiles: L.TileLayer;
    municipalities: L.Polygon[];
    muniLabels: L.LayerGroup;
    links: L.LayerGroup;
    nodes: L.LayerGroup;
    overlay: L.LayerGroup;
  } | null>(null);
  const onCrewClickRef = useRef(onCrewClick);
  onCrewClickRef.current = onCrewClick;
  const onSelectRef = useRef(onSelectAsset);
  onSelectRef.current = onSelectAsset;

  const [zoom, setZoom] = useState(7);
  // Visible area when zoomed in; markers outside it are skipped (the full network has ~9,000 objects)
  const [viewBounds, setViewBounds] = useState<L.LatLngBounds | null>(null);
  const showTiles = visibleLayers.basemap;
  const showLabels = visibleLayers.labels;
  const [activeRegion, setActiveRegion] = useState('ALL');

  // ---- One-time map setup: basemap, mask outside Lithuania, municipalities, country outline ----
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const renderer = L.canvas({ padding: 0.5 });
    const map = L.map(containerRef.current, {
      zoomControl: false,
      minZoom: 6.5,
      maxZoom: 17,
      zoomSnap: 0.25,
      maxBounds: LT_BOUNDS.pad(0.3),
      preferCanvas: true,
      renderer,
    });
    map.fitBounds(LT_BOUNDS, { padding: [10, 10] });
    map.attributionControl.setPrefix(false);
    L.control.scale({ imperial: false, position: 'bottomleft', maxWidth: 140 }).addTo(map);
    map.attributionControl.addAttribution(
      'Ribos: <a href="https://www.geoboundaries.org" target="_blank" rel="noopener">geoBoundaries</a> (CC BY 4.0)'
    );

    const tiles = L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      subdomains: 'abcd',
      maxZoom: 19,
    }).addTo(map);

    // Dim everything outside Lithuania
    const world: L.LatLngTuple[] = [[-85, -180], [-85, 180], [85, 180], [85, -180]];
    L.polygon([world, ...LITHUANIA_OUTLINE.map(p => toLatLngs(p)[0])], {
      stroke: false,
      fillColor: '#050912',
      fillOpacity: 0.72,
      interactive: false,
      renderer,
    }).addTo(map);

    const municipalities = LITHUANIA_MUNICIPALITIES.map(m =>
      L.polygon(m.polygons.map(toLatLngs), {
        color: '#334155',
        weight: 0.8,
        fillColor: '#0c1527',
        fillOpacity: 0.35,
        renderer,
      })
        .bindTooltip(m.name, { sticky: true, className: 'storm-map-tooltip' })
        .addTo(map)
    );

    L.polygon(LITHUANIA_OUTLINE.map(toLatLngs), {
      color: '#38bdf8',
      weight: 1.6,
      opacity: 0.7,
      fill: false,
      interactive: false,
      renderer,
    }).addTo(map);

    const muniLabels = L.layerGroup(
      LITHUANIA_MUNICIPALITIES.map(m =>
        L.marker(labelPoint(m.polygons), {
          interactive: false,
          icon: L.divIcon({
            className: '',
            html: `<div class="storm-muni-label">${escapeHtml(m.name)}</div>`,
            iconSize: [0, 0],
          }),
        })
      )
    );

    layersRef.current = {
      tiles,
      municipalities,
      muniLabels,
      links: L.layerGroup().addTo(map),
      nodes: L.layerGroup().addTo(map),
      overlay: L.layerGroup().addTo(map),
    };
    map.on('zoomend', () => setZoom(map.getZoom()));
    map.on('moveend', () => setViewBounds(map.getZoom() >= 10 ? map.getBounds().pad(0.4) : null));
    setZoom(map.getZoom());
    mapRef.current = map;

    // Keep the map sized to its container (e.g. when the side panel is toggled)
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(containerRef.current);
    return () => {
      observer.disconnect();
      map.remove();
      mapRef.current = null;
      layersRef.current = null;
    };
  }, []);

  // ---- Basemap toggle ----
  useEffect(() => {
    const map = mapRef.current;
    const layers = layersRef.current;
    if (!map || !layers) return;
    if (showTiles) layers.tiles.addTo(map);
    else layers.tiles.remove();
  }, [showTiles]);

  // ---- Municipality labels (only when zoomed in enough to read them) ----
  useEffect(() => {
    const map = mapRef.current;
    const layers = layersRef.current;
    if (!map || !layers) return;
    if (showLabels && zoom >= 9.5) layers.muniLabels.addTo(map);
    else layers.muniLabels.remove();
  }, [zoom, showLabels]);

  // ---- Shade municipalities by active incidents ----
  const nodeById = useMemo(() => new Map(nodes.map(n => [n.id, n])), [nodes]);
  // Municipality of each asset (positions don't move, so the polygon test runs once per asset)
  const municipalityOf = useRef(new Map<string, number>());
  useEffect(() => {
    const layers = layersRef.current;
    if (!layers) return;
    const counts = new Array(LITHUANIA_MUNICIPALITIES.length).fill(0);
    for (const id of visibleLayers.faultZones ? activeIncidentAssetIds : []) {
      const node = nodeById.get(id);
      if (!node) continue;
      const key = `${id}@${node.lat},${node.lng}`;
      let i = municipalityOf.current.get(key);
      if (i === undefined) {
        i = LITHUANIA_MUNICIPALITIES.findIndex(m => pointInPolygons(node.lat, node.lng, m.polygons));
        municipalityOf.current.set(key, i);
      }
      if (i >= 0) counts[i]++;
    }
    // Fade the shading when zoomed in so it doesn't drown the grid objects
    const fade = zoom >= 10 ? 0.3 : zoom >= 9 ? 0.6 : 1;
    layers.municipalities.forEach((poly, i) => {
      const n = counts[i];
      poly.setStyle(
        n > 0
          ? { fillColor: '#ef4444', fillOpacity: Math.min(0.5, 0.12 + n * 0.03) * fade, color: '#7f1d1d' }
          : { fillColor: '#0c1527', fillOpacity: showTiles ? 0.25 : 0.55, color: '#334155' }
      );
      poly.setTooltipContent(
        `${LITHUANIA_MUNICIPALITIES[i].name}${n > 0 ? ` · aktyvūs gedimai: ${n}` : ''}`
      );
    });
  }, [activeIncidentAssetIds, nodeById, showTiles, zoom, visibleLayers.faultZones]);

  useEffect(() => {
    setActiveRegion('ALL');
    mapRef.current?.fitBounds(LT_BOUNDS, { padding: [10, 10] });
  }, [resetViewKey]);

  // ---- Grid objects, links, crews and storm cells ----
  useEffect(() => {
    const layers = layersRef.current;
    if (!layers) return;
    layers.links.clearLayers();
    layers.nodes.clearLayers();
    layers.overlay.clearLayers();

    const visible = new Set<string>();
    const incidentAssets = new Set(activeIncidentAssetIds);
    for (const node of nodes) {
      const kind = kindOf(node);
      const focused = node.id === selectedAsset?.id || node.id === highlightedIncidentAssetId;
      // With the grid layer off only faults (and the focused object) are drawn
      const healthyShown = visibleLayers.grid && (zoom >= SHOW_FROM[kind] || kind === 'HV_SUBSTATION');
      // Affected transformers/feeder breakers show as red lines from afar; their markers appear when
      // zoomed in, unless the object is itself an incident
      const faultShown =
        node.status !== 'HEALTHY' && (zoom >= 10 || (kind !== 'TRANSFORMER' && kind !== 'FEEDER') || incidentAssets.has(node.id));
      const inView = !viewBounds || viewBounds.contains([node.lat, node.lng]);
      if ((healthyShown || faultShown || focused) && (inView || focused)) visible.add(node.id);
    }

    // Lines, styled by voltage level. Healthy lines are batched into one layer per type (the full
    // network is ~3,700 spans); faulted spans are drawn individually on top in their state colour.
    const healthyByType = new Map<TopologyLink['lineType'], L.LatLngTuple[][]>();
    const faulted: TopologyLink[] = [];
    for (const link of links) {
      const a = nodeById.get(link.sourceId);
      const b = nodeById.get(link.targetId);
      if (!a || !b) continue;
      if (link.status === 'HEALTHY' || link.status === 'UNKNOWN') {
        if (!visibleLayers.grid) continue;
        const list = healthyByType.get(link.lineType) ?? [];
        list.push([
          [a.lat, a.lng],
          [b.lat, b.lng],
        ]);
        healthyByType.set(link.lineType, list);
      } else {
        faulted.push(link);
      }
    }
    const dim = zoom < 9 ? 0.75 : 1;
    healthyByType.forEach((segments, type) => {
      const style = LINE_STYLE[type];
      L.polyline(segments, { color: style.color, weight: style.weight, opacity: style.opacity * dim, interactive: false }).addTo(layers.links);
    });
    // Faulted spans batched per state and line type (a storm has thousands)
    const faultedGroups = new Map<string, { link: TopologyLink; segments: L.LatLngTuple[][] }>();
    for (const link of faulted) {
      const a = nodeById.get(link.sourceId)!;
      const b = nodeById.get(link.targetId)!;
      const key = `${link.status}|${link.lineType}`;
      const group = faultedGroups.get(key) ?? faultedGroups.set(key, { link, segments: [] }).get(key)!;
      group.segments.push([
        [a.lat, a.lng],
        [b.lat, b.lng],
      ]);
    }
    faultedGroups.forEach(({ link, segments }) => {
      L.polyline(segments, {
        color: STATUS_COLOR[link.status] ?? STATUS_COLOR.HEALTHY,
        weight: LINE_STYLE[link.lineType].weight + 1.3,
        opacity: 0.95,
        dashArray: link.status === 'PROBABLE_OUTAGE' ? '5 4' : undefined,
        interactive: false,
      }).addTo(layers.links);
    });

    // Customer complaints: small dots next to the customer's TP, open ones highlighted
    if (visibleLayers.complaints) {
      // Zoomed in: those in view; country view: the latest open ones only (a storm has thousands)
      const shown = viewBounds
        ? complaintPoints.filter(c => viewBounds.contains([c.lat, c.lng]))
        : complaintPoints.length > MAX_COUNTRY_COMPLAINTS
        ? complaintPoints.filter(c => c.open).slice(-MAX_COUNTRY_COMPLAINTS)
        : complaintPoints;
      for (const c of shown) {
        L.circleMarker([c.lat, c.lng], {
          radius: zoom >= 11 ? 4 : zoom >= 9 ? 3 : 2.2,
          stroke: zoom >= 11,
          color: '#0b1322',
          weight: 1,
          fillColor: c.open ? '#fbbf24' : '#64748b',
          fillOpacity: c.open ? 0.9 : 0.6,
        })
          .bindTooltip(escapeHtml(c.label), { direction: 'top', className: 'storm-map-tooltip' })
          .addTo(layers.links);
      }
    }

    // Draw healthy first so outages end up on top
    const ordered = nodes.filter(n => visible.has(n.id)).sort((a, b) => (a.status === 'HEALTHY' ? 0 : 1) - (b.status === 'HEALTHY' ? 0 : 1));
    for (const node of ordered) {
      const kind = kindOf(node);
      const isSelected = node.id === selectedAsset?.id;
      const isHighlighted = node.id === highlightedIncidentAssetId;
      const color = STATUS_COLOR[node.status] ?? STATUS_COLOR.HEALTHY;
      const priorityClass = priorityByAsset?.get(node.id);
      if ((priorityClass === 'P1' || priorityClass === 'P2') && !isSelected && !isHighlighted) {
        L.circleMarker([node.lat, node.lng], {
          radius: RADIUS[kind] + 5,
          color: PRIORITY_RING[priorityClass],
          weight: 2.5,
          fill: false,
          interactive: false,
        }).addTo(layers.nodes);
      }
      const marker = L.circleMarker([node.lat, node.lng], {
        radius: RADIUS[kind] + (isSelected || isHighlighted ? 3 : 0),
        color: isSelected || isHighlighted ? '#ffffff' : kind === 'CRITICAL' ? '#f43f5e' : color,
        weight: kind === 'HV_SUBSTATION' || isSelected || isHighlighted ? 2.5 : 1.5,
        fillColor: kind === 'HV_SUBSTATION' || kind === 'SUBSTATION' ? '#0f172a' : color,
        fillOpacity: kind === 'HV_SUBSTATION' || kind === 'SUBSTATION' ? 0.95 : 0.85,
      });
      if (kind === 'HV_SUBSTATION' || kind === 'SUBSTATION') {
        // Status shown as a filled core inside the substation ring
        L.circleMarker([node.lat, node.lng], { radius: RADIUS[kind] / 2, stroke: false, fillColor: color, fillOpacity: 1, interactive: false }).addTo(layers.nodes);
      }
      // Permanent labels carry just a short name; details stay in the hover tooltip
      const details = `${priorityClass ? `<b>${priorityClass}</b> · ` : ''}${escapeHtml(node.name)}${node.downstreamCustomerCount ? ` · ${node.downstreamCustomerCount} vart.` : ''}`;
      if (showLabels && (zoom >= LABEL_FROM[kind] || isSelected || isHighlighted)) {
        const short = kind === 'HV_SUBSTATION' && regions ? node.region : node.name.replace(/^Pastotė /, '');
        marker.bindTooltip(escapeHtml(short), { permanent: true, direction: 'bottom', offset: [0, 6], className: 'storm-map-label' });
      } else {
        marker.bindTooltip(details, { direction: 'top', className: 'storm-map-tooltip' });
      }
      marker.on('click', () => onSelectRef.current(node));
      marker.addTo(layers.nodes);
    }

    // Pulsing ring on the focused incident asset
    const focusNode = highlightedIncidentAssetId ? nodeById.get(highlightedIncidentAssetId) : undefined;
    if (focusNode) {
      L.marker([focusNode.lat, focusNode.lng], {
        interactive: false,
        icon: L.divIcon({
          className: '',
          html: '<span class="block w-8 h-8 -ml-4 -mt-4 rounded-full border-2 border-red-500 animate-ping"></span>',
          iconSize: [0, 0],
        }),
      }).addTo(layers.overlay);
    }

    for (const c of visibleLayers.storm ? stormCenters ?? [] : []) {
      L.circle([c.lat, c.lng], {
        radius: 14000,
        color: '#ef4444',
        weight: 1,
        dashArray: '4 4',
        fillColor: '#ef4444',
        fillOpacity: 0.08,
        interactive: false,
      }).addTo(layers.overlay);
    }

    // Crew routes: line from the crew through its stops, numbered stop markers
    for (const plan of visibleLayers.crews ? crewPlans : []) {
      if (!plan.stops.length) continue;
      const color = plan.isDraft ? '#22d3ee' : '#f59e0b';
      // With many crews only the open crew's plan is drawn in full; the others show their current job
      const full = !plan.auto || plan.isDraft || plan.crewId === activeCrewId;
      const stops = full ? plan.stops : plan.stops.slice(0, 1);
      L.polyline(
        [[plan.origin.lat, plan.origin.lng], ...stops.map(s => [s.lat, s.lng] as L.LatLngTuple)],
        { color, weight: full ? 2.5 : 1.5, opacity: full ? 0.9 : 0.55, dashArray: plan.isDraft ? '6 5' : undefined, interactive: false }
      ).addTo(layers.overlay);
      if (!full && zoom < 10) continue;
      stops.forEach((s, i) => {
        const done = s.confirmed;
        L.marker([s.lat, s.lng], {
          icon: L.divIcon({
            className: '',
            html: `<div class="storm-route-stop ${done ? 'done' : plan.isDraft ? 'draft' : ''}">${i + 1}</div>`,
            iconSize: [0, 0],
          }),
        })
          .bindTooltip(
            `<b>${escapeHtml(plan.callSign)} · ${i + 1}</b> ${escapeHtml(s.title)}<br>` +
              (s.restored ? 'jau atstatyta' : `atvyks ${formatClockMs(s.arriveMs)}, baigs ${formatClockMs(s.finishMs)}`),
            { direction: 'top', className: 'storm-map-tooltip' }
          )
          .addTo(layers.overlay);
      });
    }

    for (const crew of visibleLayers.crews ? crews : []) {
      const busy = crew.status !== 'AVAILABLE';
      const plan = crewPlans.find(p => p.crewId === crew.id && !p.isDraft);
      // Call sign and time left only when zoomed in (or for the open crew): from afar just the truck
      const detailed = zoom >= CREW_DETAIL_ZOOM || crew.id === activeCrewId;
      // Estimated time until the crew's route is finished, shown next to the crew
      // ✓ only once every stop is confirmed in the field; an elapsed estimate alone is not completion
      const eta = !detailed
        ? ''
        : plan?.auto
        ? plan.stops[0]
          ? ` ⏱ ${formatDuration((plan.stops[0].finishMs - nowMs) / 60_000)}`
          : ''
        : plan && plan.stops.length
        ? plan.stops.every(s => s.confirmed)
          ? ' ✓'
          : nowMs >= plan.finishMs
          ? ' ⏱ laukia patvirt.'
          : ` ⏱ ${formatDuration((plan.finishMs - nowMs) / 60_000)}`
        : '';
      L.marker([crew.lat, crew.lng], {
        zIndexOffset: 1000,
        icon: L.divIcon({
          className: '',
          // A pin above the crew's position (the object under it stays clickable); colour = state,
          // call sign shown when zoomed in or for the open crew
          html: `<div class="storm-crew-pin ${busy ? 'busy' : 'free'} ${crew.status === 'ON_SITE' ? 'onsite' : crew.status === 'EN_ROUTE' ? 'enroute' : ''} ${
            crew.id === activeCrewId ? 'active' : ''
          } ${detailed ? '' : 'compact'}"><span class="storm-crew-truck">🚚</span>${detailed ? `<b>${escapeHtml(crew.callSign)}</b>` : ''}${eta}</div>`,
          iconSize: [0, 0],
        }),
      })
        .bindTooltip(
          `<b>${escapeHtml(crew.callSign)} · ${escapeHtml(crew.name)}</b><br>Vairuotojai: ${escapeHtml(
            crew.members.map(m => m.name).join(', ')
          )}<br>${escapeHtml(crew.currentLocation)}<br>${
            plan?.auto && plan.stops[0]
              ? `Dabar: ${escapeHtml(plan.stops[0].title)} (iki ${formatClockMs(plan.stops[0].finishMs)})<br>Toliau: ${plan.stops.length - 1} obj.`
              : plan && plan.stops.length
              ? `Maršrutas: ${plan.stops.length} obj., pašalinta iki ${formatClockMs(plan.finishMs)}`
              : crew.status === 'AVAILABLE'
              ? 'Laisva – spauskite, kad sudarytumėte maršrutą'
              : crew.status === 'EN_ROUTE'
              ? 'Kelyje'
              : 'Darbai objekte'
          }`,
          { direction: 'top', className: 'storm-map-tooltip' }
        )
        .on('click', () => onCrewClickRef.current?.(crew.id))
        .addTo(layers.overlay);
    }
  }, [nodes, links, crews, nodeById, activeIncidentAssetIds, complaintPoints, viewBounds, zoom, selectedAsset, highlightedIncidentAssetId, stormCenters, showLabels, regions, priorityByAsset, crewPlans, nowMs, activeCrewId, visibleLayers]);

  // ---- Fly to the requested asset ----
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusRequest) return;
    const node = nodeById.get(focusRequest.assetId);
    if (!node) return;
    map.flyTo([node.lat, node.lng], Math.max(FOCUS_ZOOM[kindOf(node)], 0), { duration: 1.1 });
    // nodeById is intentionally not a dependency: only a new request should move the map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest]);

  // Region picker: data-mode regions, or region centres derived from the demo nodes
  const regionOptions = useMemo<MapRegion[]>(() => {
    if (regions) return regions;
    const groups = new Map<string, GridNode[]>();
    nodes.forEach(n => groups.set(n.region, [...(groups.get(n.region) ?? []), n]));
    return [...groups.entries()].map(([name, list]) => ({
      id: name,
      name,
      lat: list.reduce((s, n) => s + n.lat, 0) / list.length,
      lng: list.reduce((s, n) => s + n.lng, 0) / list.length,
    }));
  }, [regions, nodes]);

  const handleSelectRegion = (id: string) => {
    setActiveRegion(id);
    const map = mapRef.current;
    if (!map) return;
    const region = regionOptions.find(r => r.id === id);
    if (region) map.flyTo([region.lat, region.lng], 11, { duration: 1 });
    else map.flyToBounds(LT_BOUNDS, { duration: 1 });
  };

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  return (
    <div className="relative w-full h-full z-0 bg-[#080d19]">
      <div ref={containerRef} className="absolute inset-0" />

      {/* Region picker */}
      <div
        onMouseDown={stop}
        onDoubleClick={stop}
        onWheel={stop}
        className="absolute top-3 left-3 z-[1000] flex items-center gap-2 bg-[#0b1322]/90 backdrop-blur px-2 py-1.5 rounded-md border border-[#22324f] shadow-lg"
      >
        <span className="text-[10px] uppercase tracking-[0.12em] text-slate-500 pl-1">Regionas</span>
        <select
          value={activeRegion}
          onChange={e => handleSelectRegion(e.target.value)}
          className="bg-[#0f1a2e] border border-[#22324f] rounded px-1.5 py-1 text-[12px] text-slate-200 focus:outline-none focus:border-sky-500/60"
        >
          <option value="ALL">Visa Lietuva</option>
          {regionOptions.map(r => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </div>

      {/* Zoom stack */}
      <div
        onMouseDown={stop}
        onDoubleClick={stop}
        className="absolute top-14 right-3 z-[1000] flex flex-col bg-[#0b1322]/90 backdrop-blur rounded-md border border-[#22324f] shadow-lg overflow-hidden divide-y divide-[#22324f]"
      >
        <button onClick={() => mapRef.current?.zoomIn()} className="p-2 text-slate-300 hover:text-white hover:bg-white/5" title="Priartinti">
          <Plus className="w-4 h-4" />
        </button>
        <button onClick={() => mapRef.current?.zoomOut()} className="p-2 text-slate-300 hover:text-white hover:bg-white/5" title="Nutolinti">
          <Minus className="w-4 h-4" />
        </button>
        {highlightedIncidentAssetId && (
          <button
            onClick={() => {
              const node = nodeById.get(highlightedIncidentAssetId);
              if (node) mapRef.current?.flyTo([node.lat, node.lng], FOCUS_ZOOM[kindOf(node)], { duration: 1.1 });
            }}
            className="p-2 text-red-400 hover:text-red-300 hover:bg-white/5"
            title="Priartinti prie pasirinkto gedimo"
          >
            <Crosshair className="w-4 h-4" />
          </button>
        )}
        <button onClick={() => handleSelectRegion('ALL')} className="p-2 text-slate-300 hover:text-white hover:bg-white/5" title="Visa Lietuva">
          <Maximize className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
