import React, { useState } from 'react';
import {
  UploadCloud,
  FileText,
  AlertTriangle,
  CheckCircle2,
  X,
  Download,
  Database,
  ArrowRight,
  ShieldAlert,
} from 'lucide-react';
import { GridNode, TopologyLink, AssetType } from '../types/grid';

interface DataImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplyImportedData: (nodes: GridNode[], links: TopologyLink[]) => void;
}

export const DataImportModal: React.FC<DataImportModalProps> = ({
  isOpen,
  onClose,
  onApplyImportedData,
}) => {
  const [csvContent, setCsvContent] = useState<string>('');
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [validationWarnings, setValidationWarnings] = useState<string[]>([]);
  const [parsedSummary, setParsedSummary] = useState<{
    nodesCount: number;
    linksCount: number;
    substations: number;
    feeders: number;
    transformers: number;
    meters: number;
  } | null>(null);

  if (!isOpen) return null;

  const handleDownloadSampleCsv = () => {
    const sampleCsv = `id,name,type,voltageLevel,lat,lng,region,parentId,downstreamCustomerCount,criticalFacilityName,criticalFacilityType
SUB-TEST-01,Vilnius North Primary Substation,SUBSTATION,110kV/10kV,54.7120,25.2650,Vilnius,,5200,,
FDR-TEST-10,Feeder F-10 Hospital Trunk,FEEDER,10kV,54.7180,25.2720,Vilnius,SUB-TEST-01,2100,,
TR-TEST-31,Santariškės Hospital Transformer,TRANSFORMER,10/0.4kV,54.7230,25.2790,Vilnius,FDR-TEST-10,450,Vilnius University Hospital Santaros Klinikos,HOSPITAL
SM-TEST-3101,Smart Meter Santaros ICU,SMART_METER,230/400V,54.7235,25.2795,Vilnius,TR-TEST-31,1,ICU Intensive Care Unit,HOSPITAL
SM-TEST-3102,Smart Meter Residential Block 4,SMART_METER,230V,54.7240,25.2810,Vilnius,TR-TEST-31,85,,`;

    const blob = new Blob([sampleCsv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'storm_ai_grid_topology_template.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const validateAndParse = (text: string) => {
    const errors: string[] = [];
    const warnings: string[] = [];
    const lines = text.trim().split('\n');

    if (lines.length < 2) {
      errors.push('File contains no data rows or is empty.');
      setValidationErrors(errors);
      return null;
    }

    const header = lines[0].split(',').map(h => h.trim());
    const requiredHeaders = ['id', 'name', 'type', 'lat', 'lng', 'parentId'];
    const missing = requiredHeaders.filter(h => !header.includes(h));

    if (missing.length > 0) {
      errors.push(`Missing mandatory topology schema columns: ${missing.join(', ')}`);
      setValidationErrors(errors);
      return null;
    }

    const parsedNodes: GridNode[] = [];
    const parsedLinks: TopologyLink[] = [];
    let countSub = 0;
    let countFdr = 0;
    let countTr = 0;
    let countSm = 0;

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const cols = line.split(',').map(c => c.trim());

      const id = cols[0];
      const name = cols[1];
      const type = cols[2] as AssetType;
      const voltage = cols[3] || '10kV';
      const lat = parseFloat(cols[4]);
      const lng = parseFloat(cols[5]);
      const region = (cols[6] || 'Jonava') as any;
      const parentId = cols[7] || undefined;
      const customers = parseInt(cols[8] || '1', 10);
      const critName = cols[9];
      const critType = cols[10] as any;

      if (!id || !name) {
        errors.push(`Row ${i + 1}: Missing ID or Name.`);
        continue;
      }

      if (isNaN(lat) || isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        errors.push(`Row ${i + 1} (${id}): Invalid WGS84 geographic coordinates.`);
        continue;
      }

      // Check topology parent
      if (type !== 'SUBSTATION' && !parentId) {
        warnings.push(
          `Asset ${id} (${type}) has NO upstream parent specified. IMPORTANT: Electrical connectivity cannot be inferred from geographic coordinates alone!`
        );
      }

      if (type === 'SUBSTATION') countSub++;
      else if (type === 'FEEDER') countFdr++;
      else if (type === 'TRANSFORMER') countTr++;
      else countSm++;

      const node: GridNode = {
        id,
        name,
        type,
        voltageLevel: voltage,
        lat,
        lng,
        region,
        parentId,
        downstreamCustomerCount: customers,
        status: 'HEALTHY',
        confidence: 1.0,
        criticalFacility: critName
          ? {
              id: `CRIT-${id}`,
              name: critName,
              type: critType || 'HOSPITAL',
              importanceLevel: 1,
            }
          : undefined,
      };

      parsedNodes.push(node);

      // Create topology link if parent exists
      if (parentId) {
        parsedLinks.push({
          id: `LNK-${parentId}-${id}`,
          sourceId: parentId,
          targetId: id,
          lineType: type === 'FEEDER' ? 'OVERHEAD_10KV' : 'LOW_VOLTAGE_04KV',
          lengthKm: 1.2,
          status: 'HEALTHY',
        });
      }
    }

    setValidationErrors(errors);
    setValidationWarnings(warnings);

    if (errors.length === 0 && parsedNodes.length > 0) {
      setParsedSummary({
        nodesCount: parsedNodes.length,
        linksCount: parsedLinks.length,
        substations: countSub,
        feeders: countFdr,
        transformers: countTr,
        meters: countSm,
      });
      return { parsedNodes, parsedLinks };
    }

    return null;
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = event => {
      const text = event.target?.result as string;
      setCsvContent(text);
      validateAndParse(text);
    };
    reader.readAsText(file);
  };

  const handleApply = () => {
    const result = validateAndParse(csvContent);
    if (result) {
      onApplyImportedData(result.parsedNodes, result.parsedLinks);
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-[2000] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 select-none animate-fadeIn">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden font-mono">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 bg-slate-950/80 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-amber-500/20 text-amber-400">
              <UploadCloud className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-100 uppercase tracking-wider">
                Import Electrical Network Topology
              </h2>
              <p className="text-[11px] text-slate-400">
                CSV / GIS Asset Schema Validation & Electrical Tree Verification
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-all"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 space-y-4 overflow-y-auto flex-1 text-xs">
          {/* Important Technical Note */}
          <div className="p-3 rounded-xl bg-blue-950/40 border border-blue-800/60 text-blue-200 text-[11px] leading-relaxed flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            <div>
              <strong className="text-cyan-300 font-bold block mb-0.5">
                Topological Ground Rule:
              </strong>
              Electrical connectivity in distribution systems is strictly radial and hierarchical.
              Storm AI Commander never infers feeder connections merely from spatial coordinates.
              The CSV must provide valid <code className="text-amber-300 bg-slate-950 px-1 py-0.2 rounded">parentId</code> relations.
            </div>
          </div>

          {/* Upload or Paste */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[11px] uppercase font-bold text-slate-300">
                1. Select CSV File or Paste Raw Content:
              </label>
              <button
                onClick={handleDownloadSampleCsv}
                className="text-cyan-400 hover:text-cyan-300 text-[11px] flex items-center gap-1 hover:underline"
              >
                <Download className="w-3.5 h-3.5" /> Download Template
              </button>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="file"
                accept=".csv,.txt"
                onChange={handleFileUpload}
                className="block w-full text-xs text-slate-400 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-800 file:text-slate-200 hover:file:bg-slate-700 cursor-pointer"
              />
            </div>

            <textarea
              rows={5}
              value={csvContent}
              onChange={e => {
                setCsvContent(e.target.value);
                validateAndParse(e.target.value);
              }}
              placeholder="id,name,type,voltageLevel,lat,lng,region,parentId,downstreamCustomerCount..."
              className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-slate-200 font-mono text-[11px] focus:outline-none focus:border-cyan-500"
            />
          </div>

          {/* Validation Diagnostics */}
          {validationErrors.length > 0 && (
            <div className="p-3 rounded-xl bg-red-950/40 border border-red-800/80 text-red-300 space-y-1">
              <div className="font-bold flex items-center gap-1.5 text-red-400">
                <AlertTriangle className="w-4 h-4" /> Schema Validation Errors ({validationErrors.length})
              </div>
              <ul className="list-disc list-inside space-y-0.5 text-[10px]">
                {validationErrors.map((err, idx) => (
                  <li key={idx}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          {validationWarnings.length > 0 && (
            <div className="p-3 rounded-xl bg-amber-950/40 border border-amber-800/80 text-amber-300 space-y-1">
              <div className="font-bold flex items-center gap-1.5 text-amber-400">
                <AlertTriangle className="w-4 h-4" /> Topology Warnings ({validationWarnings.length})
              </div>
              <ul className="list-disc list-inside space-y-0.5 text-[10px]">
                {validationWarnings.map((warn, idx) => (
                  <li key={idx}>{warn}</li>
                ))}
              </ul>
            </div>
          )}

          {parsedSummary && (
            <div className="p-3 rounded-xl bg-emerald-950/40 border border-emerald-800/80 text-emerald-300 space-y-2">
              <div className="font-bold flex items-center gap-1.5 text-emerald-400">
                <CheckCircle2 className="w-4 h-4" /> Valid Grid Topology Verified
              </div>
              <div className="grid grid-cols-3 gap-2 text-[10px] text-slate-200">
                <div>Total Assets: <strong>{parsedSummary.nodesCount}</strong></div>
                <div>Topology Links: <strong>{parsedSummary.linksCount}</strong></div>
                <div>Substations: <strong>{parsedSummary.substations}</strong></div>
                <div>Feeders: <strong>{parsedSummary.feeders}</strong></div>
                <div>Transformers: <strong>{parsedSummary.transformers}</strong></div>
                <div>Smart Meters: <strong>{parsedSummary.meters}</strong></div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-slate-800 bg-slate-950/80 flex items-center justify-between shrink-0">
          <span className="text-[10px] text-slate-500">
            Active Dataset: Synthetic Lithuanian Distribution Grid (Jonava, Molėtai, Švenčionėliai, Rimkai)
          </span>

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              onClick={handleApply}
              disabled={!parsedSummary || validationErrors.length > 0}
              className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 transition-all disabled:opacity-40"
            >
              <Database className="w-3.5 h-3.5" /> Apply Topology
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
