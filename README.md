# ⚡ Audra 404 — Storm AI Commander

![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)
![Gemini AI](https://img.shields.io/badge/Google-Gemini%20API-4285F4?style=for-the-badge&logo=google&logoColor=white)
![Leaflet](https://img.shields.io/badge/Leaflet-Maps-199900?style=for-the-badge&logo=leaflet&logoColor=white)
![Express](https://img.shields.io/badge/Express-Server-000000?style=for-the-badge&logo=express&logoColor=white)

> **AI-powered electricity distribution grid restoration control center** built for severe weather storm events — combining interactive Lithuania grid mapping, automated fault prioritization, crew dispatch management, and a real-time **Ask Storm AI** assistant powered by Google Gemini.

---

## ✨ Key Features

- 🗺️ **Interactive Grid & Lithuania Map** — visualize active faults, grid topology, and incident hotspots with Leaflet (`GridMap`, `LithuaniaMap`, `FaultPointsView`).
- 🤖 **Ask Storm AI Assistant** — server-side Google Gemini integration (`@google/genai`) for rapid operational insights, triage recommendations, and storm response queries.
- 📊 **Priority Scoring Model & Analytics** — structured priority model (`Storm_AI_Commander_prioritetu_modelis.xlsx`) with live KPI bars, dataset timelines, and Recharts analytics panels.
- 🚐 **Crew Dispatch & Inspection Workflow** — assign field crews (`CrewDispatchPanel`), track fault closure, and generate inspection acts (`InspectionActModal`).
- 📥 **Excel Dataset Import** — parse and ingest storm event spreadsheets (`.xlsx`) directly through built-in dataset scripts and modal import tools.

---

## 📁 Project Structure

```text
Hackathon2026/
├── server.ts                  # Express + Vite server & Gemini API endpoints
├── src/
│   ├── App.tsx                # Main control center layout
│   └── components/            # Maps, KPI bar, Analytics, AskStormAi, Crew Dispatch
├── scripts/
│   ├── excel-dataset.mjs      # Storm event spreadsheet parser
│   ├── priority-model.mjs     # Fault prioritization engine
│   ├── check-priority-model.ts
│   ├── check-dispatch.ts
│   └── check-fault-closure.ts
├── public/                    # Static assets & favicon
└── package.json
```

---

## 🚀 Quick Start

**Prerequisites:** Node.js 20+ (or Bun)

```bash
# 1. Install dependencies
npm install

# 2. Configure your Gemini API key
echo "GEMINI_API_KEY=your_api_key_here" > .env.local

# 3. Start the development server
npm run dev
```

### Verification Scripts
```bash
npm run check:priority   # Validate fault priority scoring model
npm run check:dispatch   # Validate crew dispatch logic
npm run check:closure    # Validate fault closure flow
npm run lint             # TypeScript type-check
```
