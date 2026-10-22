import React from 'react';
import {
  Incident,
  OperationalKPIs,
  GridNode,
  PriorityWeights,
} from '../types/grid';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
  PieChart,
  Pie,
} from 'recharts';
import {
  Activity,
  Users,
  Building2,
  TrendingDown,
  BarChart3,
  PieChart as PieIcon,
  ShieldAlert,
} from 'lucide-react';

interface AnalyticsPanelProps {
  incidents: Incident[];
  kpis: OperationalKPIs;
  nodes: GridNode[];
  weights: PriorityWeights;
}

export const AnalyticsPanel: React.FC<AnalyticsPanelProps> = ({
  incidents,
  kpis,
  nodes,
  weights,
}) => {
  // Regional breakdown data
  const regionalData = [
    {
      region: 'Jonava',
      customers: incidents.filter(i => i.region === 'Jonava').reduce((acc, i) => acc + i.affectedCustomers, 0),
      critical: incidents.filter(i => i.region === 'Jonava').reduce((acc, i) => acc + i.criticalCustomersCount, 0),
      color: '#f59e0b',
    },
    {
      region: 'Molėtai',
      customers: incidents.filter(i => i.region === 'Molėtai').reduce((acc, i) => acc + i.affectedCustomers, 0),
      critical: incidents.filter(i => i.region === 'Molėtai').reduce((acc, i) => acc + i.criticalCustomersCount, 0),
      color: '#06b6d4',
    },
    {
      region: 'Rimkai',
      customers: incidents.filter(i => i.region === 'Rimkai').reduce((acc, i) => acc + i.affectedCustomers, 0),
      critical: incidents.filter(i => i.region === 'Rimkai').reduce((acc, i) => acc + i.criticalCustomersCount, 0),
      color: '#8b5cf6',
    },
    {
      region: 'Švenčionėliai',
      customers: incidents.filter(i => i.region === 'Švenčionėliai').reduce((acc, i) => acc + i.affectedCustomers, 0),
      critical: incidents.filter(i => i.region === 'Švenčionėliai').reduce((acc, i) => acc + i.criticalCustomersCount, 0),
      color: '#ec4899',
    },
  ];

  // Priority scores comparison data
  const priorityData = incidents.map(inc => ({
    name: inc.id.replace('INC-2026-', ''),
    title: inc.title.split(' ')[0] + ' ' + inc.assetId.replace('FDR-', ''),
    score: inc.priorityScore,
    rank: inc.rank,
    customers: inc.affectedCustomers,
  }));

  // Equipment type distribution
  const equipmentData = [
    { name: '10kV Feeders', count: nodes.filter(n => n.type === 'FEEDER').length, fill: '#38bdf8' },
    { name: 'Transformers', count: nodes.filter(n => n.type === 'TRANSFORMER').length, fill: '#818cf8' },
    { name: 'Smart Meters', count: nodes.filter(n => n.type === 'SMART_METER').length, fill: '#34d399' },
    { name: 'Substations', count: nodes.filter(n => n.type === 'SUBSTATION').length, fill: '#f59e0b' },
  ];

  return (
    <div className="flex-1 bg-slate-950 p-4 overflow-y-auto space-y-4 select-none font-mono">
      {/* Top Banner */}
      <div className="flex items-center justify-between pb-3 border-b border-slate-800">
        <div>
          <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-amber-400" />
            Grid Restoration Analytics & Priority Benchmarks
          </h2>
          <p className="text-xs text-slate-400">
            Multi-Criteria Decision Analysis & Demographic Load Restitution
          </p>
        </div>

        <span className="text-xs text-cyan-400 border border-cyan-800/60 bg-cyan-950/40 px-2.5 py-1 rounded-lg">
          Lithuania Aukštaitija DSO Zone
        </span>
      </div>

      {/* Grid of Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Priority Score vs Customer Impact */}
        <div className="bg-slate-900 border border-slate-800 p-4 rounded-xl space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-200 uppercase tracking-wider">
              Priority Ranking Score (MCDA 0-100)
            </h3>
            <span className="text-[10px] text-amber-400">Algorithmically Ranked</span>
          </div>

          <div className="h-56 w-full pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={priorityData} margin={{ top: 10, right: 10, left: -20, bottom: 20 }}>
                <XAxis dataKey="title" stroke="#64748b" tick={{ fontSize: 10 }} />
                <YAxis stroke="#64748b" tick={{ fontSize: 10 }} domain={[0, 100]} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '8px' }}
                  itemStyle={{ color: '#f59e0b' }}
                />
                <Bar dataKey="score" radius={[4, 4, 0, 0]}>
                  {priorityData.map((entry, index) => (
                    <Cell
                      key={`cell-${index}`}
                      fill={entry.rank === 1 ? '#f59e0b' : '#0284c7'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="text-[10px] text-slate-400">
            Rank #1 (Jonava F-12) dominates due to simultaneous Hospital impact and high customer load.
          </p>
        </div>

        {/* Affected Customers by Region */}
        <div className="bg-slate-900 border border-slate-800 p-4 rounded-xl space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-200 uppercase tracking-wider">
              Affected Customers by Geographic Sector
            </h3>
            <span className="text-[10px] text-cyan-400">Smart-Meter Telemetry</span>
          </div>

          <div className="h-56 w-full pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={regionalData} margin={{ top: 10, right: 10, left: -10, bottom: 20 }}>
                <XAxis dataKey="region" stroke="#64748b" tick={{ fontSize: 10 }} />
                <YAxis stroke="#64748b" tick={{ fontSize: 10 }} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '8px' }}
                />
                <Bar dataKey="customers" fill="#0ea5e9" radius={[4, 4, 0, 0]}>
                  {regionalData.map((entry, index) => (
                    <Cell key={`reg-${index}`} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="text-[10px] text-slate-400">
            Jonava accounts for 65% of dropped load, followed by Molėtai lakeside corridor (22%).
          </p>
        </div>
      </div>

      {/* Methodology and Dispatcher Guidelines */}
      <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2 text-xs">
        <h3 className="font-bold text-slate-200 uppercase text-xs tracking-wider flex items-center gap-1.5">
          <ShieldAlert className="w-4 h-4 text-amber-400" />
          Restoration Prioritization Algorithm Methodology
        </h3>
        <p className="text-slate-300 font-sans leading-relaxed text-[11px]">
          The Storm AI Commander scoring engine applies Multi-Criteria Decision Analysis (MCDA) to avoid arbitrary ad-hoc dispatching during storm crises:
        </p>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-2 pt-1 font-mono text-[10px]">
          <div className="p-2 rounded bg-slate-950 border border-slate-800">
            <div className="text-amber-400 font-bold">{weights.customerWeight}% Customer Volume</div>
            <div className="text-slate-400 mt-0.5">Rapidly minimizes total system SAIDI unserved minutes.</div>
          </div>
          <div className="p-2 rounded bg-slate-950 border border-slate-800">
            <div className="text-rose-400 font-bold">{weights.criticalWeight}% Life-Safety Priority</div>
            <div className="text-slate-400 mt-0.5">Weights Level 1 facilities (Hospitals, Water, Fire).</div>
          </div>
          <div className="p-2 rounded bg-slate-950 border border-slate-800">
            <div className="text-indigo-400 font-bold">{weights.durationWeight}% Outage Duration</div>
            <div className="text-slate-400 mt-0.5">Prevents rural pockets from being indefinitely starved.</div>
          </div>
          <div className="p-2 rounded bg-slate-950 border border-slate-800">
            <div className="text-cyan-400 font-bold">{weights.effortWeight}% Effort Feasibility</div>
            <div className="text-slate-400 mt-0.5">Rewards quick high-yield sectionalizing switch operations.</div>
          </div>
          <div className="p-2 rounded bg-slate-950 border border-slate-800">
            <div className="text-emerald-400 font-bold">{weights.confidenceWeight}% Telemetry Confidence</div>
            <div className="text-slate-400 mt-0.5">Penalizes uncertain single-meter anomalies.</div>
          </div>
        </div>
      </div>
    </div>
  );
};
