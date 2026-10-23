import React from 'react';
import { Truck } from 'lucide-react';
import { CrewDistance, formatDuration } from '../engine/crewRouting';
import {
  GridNode,
  TopologyLink,
  AssetState,
} from '../types/grid';
import {
  X,
  Zap,
  Activity,
  Users,
  Building2,
  ShieldCheck,
  AlertTriangle,
  ArrowUpRight,
  Radio,
  Clock,
  Compass,
} from 'lucide-react';

interface AssetInspectorProps {
  asset: GridNode | null;
  onClose: () => void;
  allNodes: GridNode[];
  onSelectNode: (node: GridNode) => void;
  // Nearest crews to this object (first = recommended)
  nearestCrews?: CrewDistance[];
  // Plans the crew to this object's fault (only offered when the object has an open incident)
  onDispatchCrew?: (crewId: string) => void;
  // The open fault at this object and the crew handling it
  fault?: FaultInfo;
}

export interface FaultInfo {
  title: string;
  priorityClass?: string;
  customers: number;
  pointsClosed: number;
  pointsTotal: number;
  powerBack: boolean; // meters show the supply is back
  nowMs: number;
  crew?: {
    callSign: string;
    name: string;
    members: string[];
    phone: string;
    phase: 'PLANNED' | 'EN_ROUTE' | 'ON_SITE';
    departMs: number;
    arriveMs: number;
    finishMs: number;
  };
}

const pad = (n: number) => String(n).padStart(2, '0');
// Clock time with the day when it is after today ("09:48 (+1 d.)")
function clockFrom(nowMs: number, ms: number): string {
  const d = new Date(ms);
  const days = Math.round((new Date(ms).setHours(0, 0, 0, 0) - new Date(nowMs).setHours(0, 0, 0, 0)) / 86_400_000);
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return days > 0 ? `${time} (+${days} d.)` : time;
}

const PHASE_LABEL: Record<NonNullable<FaultInfo['crew']>['phase'], string> = {
  PLANNED: 'Brigada suplanuota',
  EN_ROUTE: 'Brigada kelyje',
  ON_SITE: 'Šalinama vietoje',
};

export const AssetInspector: React.FC<AssetInspectorProps> = ({
  asset,
  onClose,
  allNodes,
  onSelectNode,
  nearestCrews = [],
  onDispatchCrew,
  fault,
}) => {
  if (!asset) return null;

  const parentNode = asset.parentId ? allNodes.find(n => n.id === asset.parentId) : null;
  const childNodes = allNodes.filter(n => n.parentId === asset.id);

  const getStatusColor = (status: AssetState) => {
    switch (status) {
      case 'CONFIRMED_OUTAGE':
        return 'bg-red-500/20 text-red-400 border-red-500/50';
      case 'PROBABLE_OUTAGE':
        return 'bg-amber-500/20 text-amber-400 border-amber-500/50';
      case 'RESTORED':
        return 'bg-emerald-500/20 text-emerald-400 border-emerald-500/50';
      case 'AWAITING_CONFIRMATION':
        return 'bg-teal-500/20 text-teal-300 border-teal-500/50';
      case 'HEALTHY':
        return 'bg-sky-500/20 text-sky-400 border-sky-500/50';
      default:
        return 'bg-slate-700 text-slate-400 border-slate-600';
    }
  };

  return (
    <div className="absolute top-16 right-4 z-[1000] w-96 max-w-[calc(100vw-2rem)] bg-slate-900/95 backdrop-blur-md border border-slate-700 rounded-2xl shadow-2xl overflow-hidden select-none animate-fadeIn">
      {/* Top Header */}
      <div className="p-3.5 border-b border-slate-800 bg-slate-950/80 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-cyan-500/20 text-cyan-400">
            <Zap className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono text-cyan-400 uppercase font-bold tracking-wider">
                {asset.type}
              </span>
              <span className="text-[10px] font-mono text-slate-500">• {asset.voltageLevel}</span>
            </div>
            <h3 className="text-xs font-bold text-slate-100 line-clamp-1">{asset.name}</h3>
          </div>
        </div>

        <button
          onClick={onClose}
          className="p-1 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-all"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3.5 space-y-3 max-h-[75vh] overflow-y-auto text-xs font-mono">
        {/* Status & Confidence Banner */}
        <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-950 border border-slate-800">
          <div>
            <div className="text-[10px] uppercase text-slate-400">Nustatyta būsena</div>
            <span
              className={`inline-block mt-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${getStatusColor(
                asset.status
              )}`}
            >
              {asset.status === 'CONFIRMED_OUTAGE'
                ? 'Avarija (Nutraukta)'
                : asset.status === 'PROBABLE_OUTAGE'
                ? 'Tikėtinas gedimas'
                : asset.status === 'RESTORED'
                ? 'Galia atstatyta'
                : asset.status === 'AWAITING_CONFIRMATION'
                ? 'Įtampa grįžo, laukia patvirtinimo'
                : 'Nominali būsena'}
            </span>
          </div>

          <div className="text-right">
            <div className="text-[10px] uppercase text-slate-400">AI Patikimumas</div>
            <div className="text-base font-black text-amber-400 mt-0.5">
              {(asset.confidence * 100).toFixed(0)}%
            </div>
          </div>
        </div>

        {/* Open fault here and the crew handling it */}
        {fault && (
          <div className="p-2.5 rounded-xl bg-slate-950/80 border border-amber-500/40 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] uppercase text-amber-300 font-bold">Gedimas</div>
                <div className="text-[11.5px] text-slate-100 font-bold truncate" title={fault.title}>{fault.title}</div>
              </div>
              {fault.priorityClass && (
                <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${fault.priorityClass === 'P1' ? 'bg-red-600 text-white' : fault.priorityClass === 'P2' ? 'bg-orange-500 text-slate-950' : 'bg-slate-700 text-slate-200'}`}>
                  {fault.priorityClass}
                </span>
              )}
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-[10px]">
              <div><div className="text-slate-500 uppercase">Vartotojai</div><div className="text-slate-100 font-bold">{fault.customers.toLocaleString('lt-LT')}</div></div>
              <div><div className="text-slate-500 uppercase">Taškai</div><div className="text-slate-100 font-bold">{fault.pointsClosed}/{fault.pointsTotal} uždaryta</div></div>
              <div><div className="text-slate-500 uppercase">Įtampa</div><div className={fault.powerBack ? 'text-teal-300 font-bold' : 'text-red-400 font-bold'}>{fault.powerBack ? 'grįžo' : 'nėra'}</div></div>
            </div>
            {fault.crew ? (
              <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-amber-200 flex items-center gap-1">
                    <Truck className="w-3.5 h-3.5" /> {PHASE_LABEL[fault.crew.phase]}: {fault.crew.callSign}
                  </span>
                </div>
                <div className="text-[10px] text-slate-400 truncate">{fault.crew.name} · {fault.crew.members.join(', ')}</div>
                <div className="grid grid-cols-2 gap-1.5 text-[10.5px]">
                  <div>
                    <div className="text-slate-500 uppercase text-[9.5px]">{fault.crew.phase === 'ON_SITE' ? 'Atvyko' : 'Atvyks'}</div>
                    <div className="text-slate-100 font-bold">{clockFrom(fault.nowMs, fault.crew.arriveMs)}</div>
                    {fault.crew.phase !== 'ON_SITE' && (
                      <div className="text-slate-500 text-[9.5px]">po {formatDuration((fault.crew.arriveMs - fault.nowMs) / 60_000)}</div>
                    )}
                  </div>
                  <div>
                    <div className="text-slate-500 uppercase text-[9.5px]">Baigs (numatoma)</div>
                    <div className="text-slate-100 font-bold">{clockFrom(fault.nowMs, fault.crew.finishMs)}</div>
                    <div className="text-slate-500 text-[9.5px]">po {formatDuration((fault.crew.finishMs - fault.nowMs) / 60_000)}</div>
                  </div>
                </div>
                {fault.crew.phase === 'PLANNED' && (
                  <div className="text-[9.5px] text-slate-500">Išvyks {clockFrom(fault.nowMs, fault.crew.departMs)}, baigusi dabartinį darbą</div>
                )}
                <div className="text-[9.5px] text-slate-500">{fault.crew.phone}</div>
              </div>
            ) : (
              <div className="p-1.5 rounded border border-red-500/40 bg-red-500/10 text-[10.5px] text-red-200">Laukia brigados – žr. artimiausias brigadas žemiau</div>
            )}
          </div>
        )}

        {/* Critical Facility Tag */}
        {asset.criticalFacility && (
          <div className="p-2.5 rounded-xl bg-rose-950/40 border border-rose-800/80 flex items-start gap-2.5 text-rose-300">
            <Building2 className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <div className="text-[10px] uppercase font-bold text-rose-400 tracking-wider">
                I KATEGORIJOS GYVYBIŠKAI SVARBUS OBJEKTAS
              </div>
              <div className="font-bold text-xs text-rose-100">{asset.criticalFacility.name}</div>
              <div className="text-[10px] text-rose-300/80 mt-0.5">
                Autonominis generatorius: {asset.criticalFacility.backupGeneratorHours} val. rezervo
              </div>
            </div>
          </div>
        )}

        {/* Core Attributes */}
        <div className="grid grid-cols-2 gap-2 bg-slate-950/80 p-2.5 rounded-xl border border-slate-800 text-[11px]">
          <div>
            <span className="text-[10px] text-slate-400 uppercase">Objekto ID</span>
            <div className="font-bold text-slate-200">{asset.id}</div>
          </div>
          <div>
            <span className="text-[10px] text-slate-400 uppercase">Regionas</span>
            <div className="font-bold text-slate-200">Lietuva ({asset.region})</div>
          </div>
          <div>
            <span className="text-[10px] text-slate-400 uppercase">Prijungti vartotojai</span>
            <div className="font-bold text-amber-300">
              {asset.downstreamCustomerCount.toLocaleString()} skaitikliai
            </div>
          </div>
          <div>
            <span className="text-[10px] text-slate-400 uppercase">Koordinatės (WGS84)</span>
            <div className="text-slate-300 text-[10px]">
              {asset.lat.toFixed(4)}°N, {asset.lng.toFixed(4)}°E
            </div>
          </div>
        </div>

        {/* Nearest crews */}
        {nearestCrews.length > 0 && (
          <div className="bg-slate-950/80 p-2.5 rounded-xl border border-slate-800 space-y-1.5">
            <div className="text-[10px] uppercase text-cyan-400 font-bold flex items-center gap-1">
              <Truck className="w-3 h-3" /> Artimiausios brigados
            </div>
            {nearestCrews.map((c, i) => {
              // With automatic dispatch every crew is busy: it takes this job when its current one is done
              const available = c.crew.status === 'AVAILABLE' || Boolean(c.freeLabel);
              return (
                <div
                  key={c.crew.id}
                  className={`flex items-center gap-2 p-1.5 rounded border ${
                    i === 0 && available ? 'bg-cyan-500/10 border-cyan-500/40' : 'bg-slate-900 border-slate-800'
                  }`}
                >
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] text-slate-100 font-bold truncate">
                      {c.crew.callSign}
                      {i === 0 && available && <span className="ml-1.5 text-[9px] font-normal text-cyan-300">rekomenduojama</span>}
                      {!available && <span className="ml-1.5 text-[9px] font-normal text-amber-300">užimta</span>}
                      {c.freeLabel && <span className="ml-1.5 text-[9px] font-normal text-amber-300">{c.freeLabel}</span>}
                    </div>
                    <div className="text-[10px] text-slate-400 truncate">{c.crew.members.map(m => m.name).join(', ')}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[13px] font-bold text-slate-100 tabular-nums">{c.km.toLocaleString('lt-LT')} km</div>
                    <div className="text-[10px] text-slate-400">~{formatDuration(c.travelMinutes)}</div>
                  </div>
                  {onDispatchCrew && available && (
                    <button
                      onClick={() => onDispatchCrew(c.crew.id)}
                      className="px-2 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-bold shrink-0"
                      title="Įtraukti šį gedimą į brigados planą pirmuoju (patvirtinama skiltyje „Brigados ir rangovai“)"
                    >
                      Siųsti
                    </button>
                  )}
                </div>
              );
            })}
            <div className="text-[9.5px] text-slate-500">Atstumas keliu apytikslis (tiesi linija × 1,3). Laikas – važiavimas iki vietos (audros metu lėčiau, be privažiavimo pro išvirtusius medžius).</div>
          </div>
        )}

        {/* Upstream / Downstream Hierarchy */}
        <div className="bg-slate-950/80 p-2.5 rounded-xl border border-slate-800 space-y-1.5">
          <div className="text-[10px] uppercase text-cyan-400 font-bold">
            Elektros tinklo topologija
          </div>
          {parentNode ? (
            <div
              onClick={() => onSelectNode(parentNode)}
              className="flex items-center justify-between p-1.5 rounded bg-slate-900 border border-slate-800 hover:border-cyan-500/50 cursor-pointer transition-all"
            >
              <span className="text-slate-400 text-[10px]">Maitinantis mazgas:</span>
              <span className="text-cyan-300 font-bold flex items-center gap-1">
                {parentNode.name} <ArrowUpRight className="w-3 h-3" />
              </span>
            </div>
          ) : (
            <div className="text-slate-500 text-[10px]">Pagrindinė 110kV perdavimo pastotė</div>
          )}

          {childNodes.length > 0 && (
            <div className="pt-1 text-[10px] space-y-1">
              <span className="text-slate-400">
                Prijungti žemesnio lygio mazgai ({childNodes.length} vnt.):
              </span>
              <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto pt-0.5">
                {childNodes.map(child => (
                  <button
                    key={child.id}
                    onClick={() => onSelectNode(child)}
                    className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 hover:border-cyan-500/50 text-[10px] text-cyan-300 font-mono text-left truncate max-w-full"
                  >
                    {child.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Probable Upstream Fault Inference */}
        {asset.inferredFailureAsset && (
          <div className="p-2.5 rounded-xl bg-amber-950/30 border border-amber-900/50 text-amber-200 space-y-1">
            <div className="text-[10px] uppercase font-bold text-amber-400 flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" />
              Tikėtina gedimo vieta
            </div>
            <p className="text-[11px] font-sans leading-normal">
              Telemetrijos sinchroniškumas rodo gedimą ties: <strong>{asset.inferredFailureAsset}</strong>.
            </p>
          </div>
        )}

        {/* Recommended Dispatcher Action */}
        {asset.recommendedAction && (
          <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
            <div className="text-[10px] uppercase font-bold text-emerald-400">
              Rekomenduojamas veiksmas
            </div>
            <p className="text-[11px] font-sans text-slate-300 leading-normal">
              {asset.recommendedAction}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
