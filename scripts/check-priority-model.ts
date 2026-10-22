// Checks that src/engine/priorityModel.ts reproduces the workbook: runs the model on the sample
// incidents of sheet "Gedimu_prioritetai" and compares score, class, safety escalation and action
// with Excel's own results. Usage: bun run check:priority
import { loadPriorityModel } from './priority-model.mjs';
import { assess } from '../src/engine/priorityModel';
const { model, examples } = loadPriorityModel();
let bad = 0;
for (const ex of examples) {
  const values = Object.fromEntries(Object.entries(ex.criteria).map(([k, v]) => [k, { value: v as number, reason: '' }])) as any;
  const r = assess(values, model as any);
  const ok = r.score === ex.score && r.priorityClass === ex.priorityClass && r.safetyEscalation === ex.safetyEscalation && r.action === ex.action;
  if (!ok) { bad++; console.log('MISMATCH', ex.id, r.score, ex.score, r.priorityClass, ex.priorityClass, r.action, '|', ex.action); }
}
console.log(`${examples.length - bad}/${examples.length} sample incidents match the workbook`);
if (bad || !examples.length) process.exit(1);
