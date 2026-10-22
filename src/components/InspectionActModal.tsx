import React from 'react';
import { InspectionAct, Contractor, Crew } from '../types/grid';
import {
  FileText,
  AlertTriangle,
  CheckCircle2,
  X,
  Truck,
  Building,
  Wrench,
  Clock,
  ShieldAlert,
} from 'lucide-react';

interface InspectionActModalProps {
  act: InspectionAct | null;
  isOpen: boolean;
  onClose: () => void;
  contractors: Contractor[];
  crews: Crew[];
  onAssignToContractor: (contractorId: string) => void;
  onAssignToBrigade: (crewId: string) => void;
}

export const InspectionActModal: React.FC<InspectionActModalProps> = ({
  act,
  isOpen,
  onClose,
  contractors,
  crews,
  onAssignToContractor,
  onAssignToBrigade,
}) => {
  const [selectedContractorId, setSelectedContractorId] = React.useState<string>(contractors[0]?.id || '');
  const [selectedBrigadeId, setSelectedBrigadeId] = React.useState<string>(
    crews.find(c => c.status === 'AVAILABLE')?.id || crews[0]?.id || ''
  );

  if (!isOpen || !act) return null;

  const isContractorRecommended = act.recommendedAssignee === 'CONTRACTOR';

  return (
    <div className="fixed inset-0 z-[2000] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4 select-none animate-fadeIn font-mono">
      <div className="bg-[#0f172a] border border-slate-700 rounded-2xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden text-xs">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 bg-[#090f1b] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-amber-400/20 text-amber-400">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-sm text-slate-100 uppercase tracking-wider">
                  Objekto apžiūros ir defektinis aktas
                </span>
                <span className="text-[10px] bg-slate-800 text-amber-400 px-1.5 py-0.2 rounded border border-slate-700">
                  {act.actNumber}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 font-sans">
                Pateikta: {act.submittedAt} · Vertintojas: {act.inspectorName} ({act.inspectedByBrigade})
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 space-y-3.5 overflow-y-auto flex-1 font-sans text-slate-200 text-xs">
          {/* Situation on Site */}
          <div className="p-3 rounded-xl bg-[#090f1b] border border-slate-800 space-y-1">
            <div className="text-[10px] font-mono uppercase font-bold text-slate-400">
              1. Faktiškai nustatyta situacija įvykio vietoje:
            </div>
            <p className="text-slate-100 leading-relaxed font-sans text-[12px]">
              {act.siteCondition}
            </p>
          </div>

          {/* Damaged Equipment List */}
          <div className="p-3 rounded-xl bg-[#090f1b] border border-slate-800 space-y-1.5">
            <div className="text-[10px] font-mono uppercase font-bold text-rose-400 flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5" />
              2. Defektuota įranga ir pažeidimai:
            </div>
            <ul className="list-disc list-inside space-y-1 font-mono text-[11px] text-slate-300">
              {act.damagedEquipment.map((eq, idx) => (
                <li key={idx} className="leading-snug">{eq}</li>
              ))}
            </ul>
          </div>

          {/* Required Heavy Machinery & Safety */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <div className="p-3 rounded-xl bg-[#090f1b] border border-slate-800 space-y-1.5">
              <div className="text-[10px] font-mono uppercase font-bold text-amber-400 flex items-center gap-1">
                <Wrench className="w-3.5 h-3.5" />
                Reikalinga technika ir resursai:
              </div>
              <ul className="list-disc list-inside space-y-0.5 font-mono text-[11px] text-slate-300">
                {act.requiredHeavyMachinery.map((m, idx) => (
                  <li key={idx}>{m}</li>
                ))}
              </ul>
              <div className="text-[10px] font-mono text-slate-400 pt-1 border-t border-slate-800">
                Numatoma remonto trukmė: <strong className="text-amber-300">{act.estimatedRepairHours} val.</strong>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[#090f1b] border border-slate-800 space-y-1.5">
              <div className="text-[10px] font-mono uppercase font-bold text-cyan-400 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                Saugos reikalavimai:
              </div>
              <ul className="list-disc list-inside space-y-0.5 font-mono text-[11px] text-slate-300">
                {act.safetyMeasuresRequired.map((s, idx) => (
                  <li key={idx}>{s}</li>
                ))}
              </ul>
            </div>
          </div>

          {/* Act Recommendation Callout */}
          <div className="p-3.5 rounded-xl bg-gradient-to-r from-amber-950/40 via-slate-900 to-slate-900 border border-amber-500/40 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-bold text-amber-400 uppercase tracking-wider">
                Apžiūros brigados rekomendacija:
              </span>
              <span
                className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded ${
                  isContractorRecommended
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-cyan-500 text-slate-950'
                }`}
              >
                {isContractorRecommended ? 'RANGOPVUI (IŠORINIŲ RESURSŲ)' : 'VIDINEI BRIGADAI'}
              </span>
            </div>
            <p className="font-sans text-xs text-slate-200 leading-relaxed">
              {act.recommendationReason}
            </p>
          </div>

          {/* Dispatcher Decision Box */}
          <div className="p-3.5 rounded-xl bg-[#111c33] border border-cyan-500/30 space-y-3 font-mono">
            <div className="text-xs font-bold text-cyan-300 flex items-center gap-1.5 uppercase">
              <CheckCircle2 className="w-4 h-4 text-cyan-400" />
              Dispečerio sprendimas: kam perduoti remonto vykdymą?
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Option 1: Contractor */}
              <div className="p-2.5 rounded-lg bg-[#0a101e] border border-slate-700/80 space-y-2">
                <div className="flex items-center gap-1.5 text-amber-400 font-bold">
                  <Building className="w-4 h-4" />
                  <span>Išorinis Rangovas</span>
                </div>
                <select
                  value={selectedContractorId}
                  onChange={e => setSelectedContractorId(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 text-slate-200 text-xs rounded p-1.5 focus:outline-none"
                >
                  {contractors.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name} (SLA: {c.slaResponseMinutes}m · {c.availableTeamsCount} komandos)
                    </option>
                  ))}
                </select>
                <button
                  onClick={() => {
                    onAssignToContractor(selectedContractorId);
                    onClose();
                  }}
                  className="w-full py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Building className="w-3.5 h-3.5" />
                  Priskirti Rangovui
                </button>
              </div>

              {/* Option 2: Internal Brigade */}
              <div className="p-2.5 rounded-lg bg-[#0a101e] border border-slate-700/80 space-y-2">
                <div className="flex items-center gap-1.5 text-cyan-400 font-bold">
                  <Truck className="w-4 h-4" />
                  <span>Vidinė ESO Brigada</span>
                </div>
                <select
                  value={selectedBrigadeId}
                  onChange={e => setSelectedBrigadeId(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 text-slate-200 text-xs rounded p-1.5 focus:outline-none"
                >
                  {crews.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.status === 'AVAILABLE' ? 'Laisva' : 'Užimta'})
                    </option>
                  ))}
                </select>
                <button
                  onClick={() => {
                    onAssignToBrigade(selectedBrigadeId);
                    onClose();
                  }}
                  className="w-full py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Truck className="w-3.5 h-3.5" />
                  Priskirti Vidinei Brigadai
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-slate-800 bg-[#090f1b] flex items-center justify-between shrink-0 font-mono text-[10px] text-slate-400">
          <span>Pasirašyta elektroniniu parašu sistemoje · ID: {act.id}</span>
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
          >
            Uždaryti peržiūrą
          </button>
        </div>
      </div>
    </div>
  );
};
