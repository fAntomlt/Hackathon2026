import React from 'react';
import { ClipboardCheck, X } from 'lucide-react';
import { WorkReport } from '../engine/workReports';
import { formatDuration } from '../engine/crewRouting';

/** Clock time with the date when it isn't the reference day ("08-25 07:48"). */
export function reportClock(refMs: number, ms: number): string {
  const d = new Date(ms);
  const pad = (v: number) => String(v).padStart(2, '0');
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return new Date(refMs).toDateString() === d.toDateString() ? time : `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${time}`;
}

const TYPE_LABEL: Record<string, string> = { SUBSTATION: 'Pastotė', FEEDER: '10 kV linija', TRANSFORMER: 'Transformatorinė (TP)' };

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div>
    <div className="text-[10px] uppercase tracking-wide text-slate-500">{label}</div>
    <div className="text-[12px] text-slate-100 font-semibold">{children}</div>
  </div>
);

/** A crew's work report for one finished job. */
export const WorkReportModal: React.FC<{ report: WorkReport | null; refMs: number; onClose: () => void }> = ({ report, refMs, onClose }) => {
  React.useEffect(() => {
    if (!report) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [report, onClose]);
  if (!report) return null;
  const clock = (ms: number) => reportClock(refMs, ms);
  return (
    <div className="fixed inset-0 z-[2000] bg-black/60 flex items-center justify-center p-4" onClick={onClose}>
      <div
        onClick={e => e.stopPropagation()}
        className="w-[640px] max-w-full max-h-[90vh] overflow-y-auto rounded-2xl bg-[#0e1829] border border-[#22324f] shadow-2xl font-sans"
      >
        <div className="flex items-start justify-between px-5 py-4 border-b border-[#1a2740]">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-emerald-500/15 text-emerald-300">
              <ClipboardCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="text-[11px] font-mono text-slate-500">{report.id}</div>
              <h3 className="text-[16px] font-semibold text-slate-50">Darbų ataskaita: {report.incidentTitle}</h3>
              <div className="text-[11.5px] text-slate-400">
                {report.location} · {TYPE_LABEL[report.assetType] ?? report.assetType}
                {report.priorityClass ? ` · ${report.priorityClass}` : ''}
              </div>
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/5" title="Uždaryti">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-4">
          <section className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-[#0b1322] border border-[#1a2740]">
            <Field label="Brigada">
              {report.crewCallSign} <span className="font-normal text-slate-400">· {report.crewName}</span>
            </Field>
            <Field label="Vykdytojai">{report.members.join(', ')}</Field>
          </section>

          <section className="grid grid-cols-4 gap-3">
            <Field label="Išvyko">{clock(report.departMs)}</Field>
            <Field label="Atvyko">{clock(report.arriveMs)}</Field>
            <Field label="Baigė">{clock(report.finishMs)}</Field>
            <Field label="Užimtas laikas">{formatDuration(report.travelMinutes + report.workMinutes)}</Field>
            <Field label="Kelionė ir privažiavimas">{formatDuration(report.travelMinutes)}</Field>
            <Field label="Darbas objekte">{formatDuration(report.workMinutes)}</Field>
            <Field label="Atstatyta vartotojų">{report.customersRestored.toLocaleString('lt-LT')}</Field>
            <Field label="Patikrinta taškų">{report.pointsChecked}</Field>
          </section>

          <section className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/5">
            <div className="text-[10px] uppercase tracking-wide text-amber-300 font-semibold mb-1">Tikslus gedimas</div>
            <div className="text-[13px] text-slate-100">{report.cause}</div>
          </section>

          <section>
            <div className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold mb-1.5">Atlikti darbai</div>
            <ol className="list-decimal list-inside space-y-0.5 text-[12.5px] text-slate-200">
              {report.actions.map(a => (
                <li key={a}>{a}</li>
              ))}
            </ol>
          </section>

          <section>
            <div className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold mb-1.5">Panaudotos medžiagos</div>
            {report.materials.length ? (
              <table className="w-full text-[12px]">
                <tbody>
                  {report.materials.map(m => (
                    <tr key={m.name} className="border-b border-[#1a2740] last:border-0">
                      <td className="py-1 text-slate-200">{m.name}</td>
                      <td className="py-1 text-right tabular-nums text-slate-100 font-semibold whitespace-nowrap">
                        {m.qty} {m.unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="text-[12px] text-slate-400">Medžiagos nenaudotos (tik apžiūra)</div>
            )}
          </section>

          <section className="grid grid-cols-2 gap-3 text-[12px]">
            <Field label="Telemetrija">
              <span className="font-normal text-slate-300">{report.telemetry}</span>
            </Field>
            <Field label="Kritiniai objektai">
              <span className="font-normal text-slate-300">{report.criticalFacilities.length ? report.criticalFacilities.join(', ') : 'nėra'}</span>
            </Field>
          </section>

          <div className="text-[10.5px] text-slate-500 border-t border-[#1a2740] pt-2">
            Gedimo priežastis, darbai ir medžiagos – modeliuota brigados ataskaita (duomenyse lauko ataskaitų nėra); laikai ir vartotojai – iš
            dispečerinės ir tinklo duomenų.
          </div>
        </div>
      </div>
    </div>
  );
};
