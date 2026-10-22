import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { buildDataset } from './scripts/excel-dataset.mjs';
import { loadPriorityModel } from './scripts/priority-model.mjs';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = process.env.PORT || 3000;

app.use(express.json({ limit: '10mb' }));

// Server-side Gemini initialization with user-agent header
let ai: GoogleGenAI | null = null;
const geminiApiKey = process.env.GEMINI_API_KEY;

if (geminiApiKey && geminiApiKey !== 'MY_GEMINI_API_KEY') {
  try {
    ai = new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  } catch (err) {
    console.warn('Failed to initialize GoogleGenAI with key, will use deterministic fallback.', err);
  }
}

// GET /api/data/dataset – the Excel files (events_data*.xlsx, *kreipin*.xlsx) parsed once at startup
let datasetJson: string | null = null;
let datasetError = '';
try {
  const { dataset, summary } = buildDataset();
  datasetJson = JSON.stringify(dataset);
  console.log(`Dataset loaded: ${summary}`);
} catch (err) {
  datasetError = err instanceof Error ? err.message : String(err);
  console.warn(`Dataset not loaded, the app falls back to the demo scenario: ${datasetError}`);
}

app.get('/api/data/dataset', (_req, res) => {
  if (!datasetJson) {
    return res.status(404).json({ error: datasetError });
  }
  res.type('application/json').send(datasetJson);
});

// GET /api/data/priority-model – weights and P1–P4 thresholds from *prioritet*.xlsx
let priorityModel: unknown = null;
let priorityModelError = '';
try {
  priorityModel = loadPriorityModel().model;
  console.log('Priority model loaded from Excel');
} catch (err) {
  priorityModelError = err instanceof Error ? err.message : String(err);
  console.warn(`Priority model not loaded, the app uses built-in defaults: ${priorityModelError}`);
}

app.get('/api/data/priority-model', (_req, res) => {
  if (!priorityModel) {
    return res.status(404).json({ error: priorityModelError });
  }
  res.json(priorityModel);
});

// POST /api/ai/advisor-explain
app.post('/api/ai/advisor-explain', async (req, res) => {
  const { incident, allIncidents, weights, telemetryContext } = req.body;

  if (!incident) {
    return res.status(400).json({ error: 'Missing incident data' });
  }

  const prompt = `
You are the Senior Power Grid Dispatch AI Advisor in the Storm AI Commander control room during a severe storm in Lithuania.
Analyze this restoration incident and provide a grounded, technically precise operational briefing for the senior dispatcher.

Incident Data:
- ID: ${incident.id}
- Name: ${incident.title}
- Location: ${incident.location}
- Asset Type: ${incident.assetType} (${incident.voltageLevel || '10kV'})
- Inferred Failure: ${incident.inferredFailureAsset}
- Confidence Score: ${(incident.confidence * 100).toFixed(0)}%
- Total Estimated Affected Customers: ${incident.affectedCustomers}
- Critical Facilities Affected: ${incident.criticalCustomersCount} (${(incident.criticalFacilities || []).map((f: any) => `${f.name} [${f.type}]`).join(', ') || 'None'})
- Outage Duration: ${incident.durationMinutes || 42} minutes
- Estimated Restoration Effort: ${incident.restorationEffortHours || 2.5} hours
- Priority Score: ${incident.priorityScore} / 100 (Rank #${incident.rank}${incident.priority ? `, class ${incident.priority.priorityClass}${incident.priority.safetyEscalation ? ', URGENT SAFETY ESCALATION' : ''}; model action: ${incident.priority.action}` : ''})
- Supporting Telemetry: ${telemetryContext || 'Synchronized Power Down signals across 14 downstream smart meters within 45-second window'}

Provide a 3-part structured dispatcher briefing:
1. "Root Cause Inference": Explain the topology and telemetry evidence that pinpoints the failure upstream rather than isolated downstream faults.
2. "Prioritization Justification": Explain why this incident is prioritized based on critical life-safety/infrastructure facilities and customer volume vs other outages.
3. "Actionable Dispatch Protocol": Recommended field crew action, safety precautions (e.g. isolating feeder switch, verifying de-energization, earthing), and expected customer restoration impact upon fix.

Keep it concise (180-240 words), authoritative, and strictly grounded in the provided electrical data. Do not invent ungrounded data.
`;

  if (ai) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: prompt,
        config: {
          systemInstruction: 'You are an expert SCADA and electrical distribution system restoration dispatcher advisor. Give succinct, technically accurate power grid operations analysis.',
          temperature: 0.2,
        },
      });

      if (response && response.text) {
        return res.json({ explanation: response.text, source: 'gemini-3.8-flash' });
      }
    } catch (apiErr) {
      console.warn('Gemini API call failed, falling back to deterministic explanation:', apiErr);
    }
  }

  // Deterministic fallback response grounded in the provided incident
  const criticalList = (incident.criticalFacilities || []).map((f: any) => f.name).join(' and ');
  const fallbackExplanation = `### 1. Root Cause & Telemetry Correlation
Telemetry correlation confirms ${incident.affectedCustomers} downstream meters under ${incident.inferredFailureAsset} (${incident.location}) triggered synchronized POWER_DOWN signals within a tight 45-second window. In accordance with radial distribution tree analysis, this synchrony eliminates isolated low-voltage customer premises faults and isolates the failure to ${incident.inferredFailureAsset} with ${(incident.confidence * 100).toFixed(0)}% algorithmic confidence.

### 2. Prioritization Justification (Score: ${incident.priorityScore}/100)
Ranked #${incident.rank} overall. ${incident.criticalCustomersCount > 0 ? `Critical facilities at risk: ${criticalList}. Maintaining primary feed to emergency public infrastructure is prioritized under regulatory emergency restoration protocols.` : 'High customer density corridor.'} The MCDA restoration engine scored this priority factoring ${incident.affectedCustomers} unserved customers (${weights?.customerWeight || 35}% weight) and life-safety priority (${weights?.criticalWeight || 30}% weight).

### 3. Actionable Dispatch Protocol
- Recommended Action: Dispatch nearest available qualified crew (High-Voltage 10kV line crew) to ${incident.location} feeder trunk line.
- Operational Protocol: Perform sectionalizing open/close inspection at sectionalizer switch S-${incident.id.slice(-2)}, isolate downstream short-circuit segment, and back-feed un-faulted segments via tie-switch if available.
- Expected Restoration: ${incident.affectedCustomers} customers restored immediately upon trunk re-energization.`;

  return res.json({ explanation: fallbackExplanation, source: 'local-deterministic-engine' });
});

// POST /api/ai/ask
app.post('/api/ai/ask', async (req, res) => {
  const { question, operationalSummary } = req.body;

  if (!question) {
    return res.status(400).json({ error: 'Missing question' });
  }

  const prompt = `
You are Storm AI Commander, an intelligent grid restoration assistant for electricity distribution dispatchers in Lithuania.
Current Control Room Operational Status:
- Total Active Outages: ${operationalSummary?.activeOutages ?? 4}
- Total Customers Without Power: ${operationalSummary?.unservedCustomers ?? 2840}
- Critical Facilities Affected: ${operationalSummary?.criticalFacilitiesAffected ?? 3} (${operationalSummary?.criticalFacilitiesList || 'Jonava District Hospital, Molėtai Water Pumping Station, Švenčionėliai Health Center'})
- Customers Restored: ${operationalSummary?.restoredCustomers ?? 420}
- Available Field Crews: ${operationalSummary?.availableCrews ?? 3} out of ${operationalSummary?.totalCrews ?? 5}
- Top Priority Incident: ${operationalSummary?.topIncident || 'INC-2026-088: Jonava Feeder F-12 (1,840 customers, Hospital impacted)'}
- Active Weather Alert: Severe Gale Storm Amber Warning (Wind gusts 32 m/s, localized tree falls)

Dispatcher Question: "${question}"

Provide a direct, factual, expert answer (100-180 words) tailored to a distribution control room dispatcher. Reference specific figures, electrical topology reasoning, and actionable field procedures where relevant. Do not speculate beyond the given grid state.
`;

  if (ai) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: prompt,
        config: {
          systemInstruction: 'You are Storm AI Commander dispatch copilot. Provide concise, crisp, professional grid dispatch advice.',
          temperature: 0.2,
        },
      });

      if (response && response.text) {
        return res.json({ answer: response.text, source: 'gemini-3.8-flash' });
      }
    } catch (apiErr) {
      console.warn('Gemini chat failed, using deterministic dispatch copilot fallback:', apiErr);
    }
  }

  // Deterministic fallback based on common query patterns
  const qLower = question.toLowerCase();
  let answer = '';

  if (qLower.includes('why') && (qLower.includes('jonava') || qLower.includes('first') || qLower.includes('priority #1') || qLower.includes('ranked'))) {
    answer = `Jonava Feeder F-12 is ranked #1 because it combines the highest customer volume (1,840 households) with direct impact on Jonava District Hospital (Level 1 Critical Facility operating on backup generators). Under the 35% Customer Impact and 30% Critical Facility weight formula, it scored 94.2/100, outranking Molėtai (Score 82.5) where 620 customers and a municipal water station are affected. Restoring Jonava F-12 secures vital regional medical care and restores 65% of all currently unserved customers.`;
  } else if (qLower.includes('critical') || qLower.includes('facility') || qLower.includes('facilities') || qLower.includes('hospital')) {
    answer = `Currently, 3 critical facilities are impacted across the network:
1. Jonava District Hospital (Feed: Feeder F-12 / TR-44) - Priority #1 (1,840 customers affected). Currently on internal UPS/diesel generator backup.
2. Molėtai Water Treatment Station (Feed: Feeder F-03 / TR-12) - Priority #2 (620 customers affected). Potable water pressure risk after 3 hours.
3. Švenčionėliai Emergency Medical Post (Feed: Feeder F-07 / TR-81) - Priority #3 (380 customers affected).
Restoration teams are prioritized to clear tree damage along Jonava F-12 trunk first.`;
  } else if (qLower.includes('evidence') || qLower.includes('upstream') || qLower.includes('failure') || qLower.includes('pattern')) {
    answer = `The outage reconstruction engine inferred an upstream trunk fault rather than localized meter issues because 28 distinct smart meters across 4 distribution transformers under Feeder F-12 sent synchronized POWER_DOWN "last gasp" telegrams within a 42-second interval. Single meter faults occur asynchronously; a synchronized loss of phase voltage across downstream branch points points directly to the 10kV feeder breaker trip or physical overhead line severance at span KM-4.2. Algorithmic confidence is 96%.`;
  } else if (qLower.includes('crew') || qLower.includes('alpha') || qLower.includes('travel') || qLower.includes('how many')) {
    answer = `Crew ALPHA (High-Voltage Overhead Line Specialist) is located 14 minutes away from the Jonava F-12 fault zone. Assigning Crew ALPHA will initiate switchgear isolation within 20 minutes, followed by tree branch clearing along span KM-4.2. Resolving this incident will restore power to 1,840 customers and immediately reconnect the Jonava District Hospital to main utility grid power.`;
  } else {
    answer = `Based on current SCADA telemetry, the control room has ${operationalSummary?.activeOutages ?? 4} active outages impacting ${operationalSummary?.unservedCustomers ?? 2840} customers across Jonava, Molėtai, and Švenčionėliai. The AI Restoration Advisor recommends immediately dispatching Crew Alpha to Jonava Feeder F-12 (Priority #1) to protect hospital operations and restore 65% of all dropped load, while preparing Crew Bravo for Molėtai Pumping Station.`;
  }

  return res.json({ answer, source: 'local-deterministic-engine' });
});

// Setup Vite or static serving
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(port, () => {
    console.log(`Storm AI Commander server listening on port ${port}`);
  });
}

startServer();
