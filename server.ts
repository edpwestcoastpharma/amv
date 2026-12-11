import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";
import { jsonrepair } from "jsonrepair";

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

function toNum(v: unknown, fallback = 0): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number(v.replace(/,/g, "").trim());
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function toNullableNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number" && Number.isFinite(v)) return v > 0 ? v : null;
  if (typeof v === "string") {
    const cleaned = v.replace(/,/g, "").trim();
    if (!cleaned || /^(--|n\/?a|null|none|not\s+printed)$/i.test(cleaned)) return null;
    const n = Number(cleaned);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

function toArr<T = any>(v: unknown): T[] {
  return Array.isArray(v) ? v : [];
}

function normalizeExtractedAmv(raw: any): Record<string, any> {
  const data = raw && typeof raw === "object" && !Array.isArray(raw) ? { ...raw } : {};
  const analytes = toArr<any>(data.analytes).filter((a) => a && typeof a === "object" && a.name);
  const primary = analytes[0];

  const productRaw = data.product && typeof data.product === "object" ? data.product : {};
  data.product = {
    name: String(productRaw.name || data.headerInfo?.compound || primary?.name || "Analyte"),
    strength: String(productRaw.strength || primary?.strength || ""),
    labelClaim: String(productRaw.labelClaim || productRaw.strength || ""),
  };

  const methodRaw = data.method && typeof data.method === "object" ? data.method : {};
  data.method = {
    runTimeMin: toNum(methodRaw.runTimeMin, 15),
    flowRate: toNum(methodRaw.flowRate, 1.0),
    columnTempC: toNum(methodRaw.columnTempC, 30),
    wavelengthNm: toNum(methodRaw.wavelengthNm, 254),
    injectionVolUl: toNum(methodRaw.injectionVolUl, 20),
    workingConcUgMl: toNum(methodRaw.workingConcUgMl, toNum(primary?.workingConcUgMl, 100)),
  };

  data.analyteRtMin = toNullableNum(data.analyteRtMin) ?? toNullableNum(primary?.rtMin) ?? null;
  if (analytes.length > 0) {
    data.analytes = analytes.map((a) => ({
      ...a,
      rtMin: toNullableNum(a.rtMin),
    }));
  }

  const pickArr = (topKey: string, primaryKey: string = topKey) => {
    const top = toArr(data[topKey]);
    if (top.length > 0) return top;
    return toArr(primary?.[primaryKey]);
  };

  data.sst = pickArr("sst");
  data.linearity = pickArr("linearity");
  data.range = pickArr("range");
  data.accuracy = pickArr("accuracy");
  data.methodPrec = pickArr("methodPrec");
  data.analyst1Prec = pickArr("analyst1Prec");
  data.intermPrec = pickArr("intermPrec");
  data.robustness = pickArr("robustness");
  data.stability = pickArr("stability");

  const specTop = toArr(data.specificityInjections);
  const specPrimary = toArr(primary?.specificity);
  data.specificityInjections = specTop.length > 0 ? specTop : specPrimary.length > 0 ? specPrimary : undefined;
  data.hasSpecificity =
    typeof data.hasSpecificity === "boolean"
      ? data.hasSpecificity
      : Boolean((data.specificityInjections && data.specificityInjections.length > 0) || analytes.some((a) => Array.isArray(a.specificity) && a.specificity.length > 0));

  const reg = data.regression && typeof data.regression === "object" ? data.regression : primary?.regression;
  data.regression = reg && typeof reg === "object"
    ? {
        slope: toNum(reg.slope, 0),
        intercept: toNum(reg.intercept, 0),
        r: toNum(reg.r, 0),
        r2: toNum(reg.r2, 0),
        ...(reg.residualSd !== undefined && reg.residualSd !== null ? { residualSd: toNum(reg.residualSd) } : {}),
      }
    : { slope: 0, intercept: 0, r: 0, r2: 0 };

  if (!data.lod && primary?.lod) data.lod = primary.lod;
  if (!data.loq && primary?.loq) data.loq = primary.loq;
  if (data.degradation === undefined) data.degradation = null;
  data.conflicts = toArr(data.conflicts);
  data.missing = toArr(data.missing).map(String);

  return data;
}

const JSON_SCHEMA_SPEC = `Return ONLY a single valid JSON object (no markdown, no explanation) conforming to this exact TypeScript structure:
{
  "headerInfo": { "company"?: string, "reportNo"?: string, "batchNo"?: string, "reportDate"?: string, "analyst"?: string, "testParameter"?: string },
  "product": { "name": string, "strength": string, "labelClaim": string },
  "method": { "runTimeMin": number, "flowRate": number, "columnTempC": number, "wavelengthNm": number, "injectionVolUl": number, "workingConcUgMl": number },
  "analyteRtMin": number | null,
  "analytes"?: [
    {
      "name": string,
      "shortName"?: string,
      "strength"?: string,
      "workingConcUgMl"?: number,
      "rtMin": number | null,
      "sst"?: [{ "sampleName"?: string, "weightMg"?: number|null, "area": number, "tailing"?: number|null, "plates"?: number|null, "rt"?: number|null, "height"?: number|null }],
      "specificity"?: [{ "sampleName": string, "rt"?: number|null, "area"?: number|null, "height"?: number|null, "tailing"?: number|null, "plates"?: number|null, "isNoPeak"?: boolean, "statusText"?: string }],
      "linearity"?: [{ "levelPct": number, "concUgMl": number, "meanArea"?: number, "area"?: number, "areas"?: number[], "replicateNo"?: number, "rt"?: number|null, "sampleName"?: string }],
      "regression"?: { "slope": number, "intercept": number, "r": number, "r2": number, "residualSd"?: number|null },
      "range"?: [{ "levelPct"?: number, "concUgMl"?: number, "levelPpm"?: number, "setNo"?: number, "replicateNo"?: number, "sampleId"?: string, "sampleName"?: string, "area"?: number, "areas"?: number[], "meanArea"?: number, "rt"?: number|null }],
      "accuracy"?: [{ "levelPct": number, "addedMg": number, "recoveredMg": number, "recoveryPct": number, "area"?: number|null, "rt"?: number|null, "sampleName"?: string }],
      "methodPrec"?: [{ "sampleName"?: string, "weightMg"?: number|null, "assayPct": number, "area"?: number|null, "rt"?: number|null, "tailing"?: number|null, "plates"?: number|null }],
      "analyst1Prec"?: [{ "sampleName"?: string, "weightMg"?: number|null, "assayPct": number, "area"?: number|null, "rt"?: number|null }],
      "intermPrec"?: [{ "sampleName"?: string, "weightMg"?: number|null, "assayPct": number, "area"?: number|null, "rt"?: number|null, "tailing"?: number|null, "plates"?: number|null }],
      "robustness"?: [{ "condition": string, "rsdPct": number, "tailing"?: number|null, "plates"?: number|null, "n": number, "meanArea"?: number, "rt"?: number|null, "injections"?: [{ "sampleName"?: string, "rt"?: number|null, "area": number, "tailing"?: number|null, "plates"?: number|null }] }],
      "stability"?: [{ "hours": number, "stdArea": number, "splArea": number, "diffPct": number, "stdRt"?: number|null, "splRt"?: number|null }],
      "lod"?: { "method"?: string|null, "slope"?: number|null, "sdResponse"?: number|null, "concUgMl": number, "pctOfWorkingConc"?: number|null, "snRatio"?: number|null, "area"?: number|null, "height"?: number|null, "rt"?: number|null },
      "loq"?: { "method"?: string|null, "slope"?: number|null, "sdResponse"?: number|null, "concUgMl": number, "pctOfWorkingConc"?: number|null, "snRatio"?: number|null, "area"?: number|null, "recoveryPct"?: number|null, "precisionRsdPct"?: number|null, "height"?: number|null, "rt"?: number|null, "injections"?: [{ "area": number, "recoveryPct"?: number|null, "height"?: number|null, "rt"?: number|null }] }
    }
  ],
  "sst": [{ "sampleName"?: string, "weightMg"?: number|null, "area": number, "tailing"?: number|null, "plates"?: number|null, "rt"?: number|null, "height"?: number|null }],
  "hasSpecificity": boolean,
  "specificityInjections"?: [{ "sampleName": string, "rt"?: number|null, "area"?: number|null, "height"?: number|null, "tailing"?: number|null, "plates"?: number|null, "isNoPeak"?: boolean, "statusText"?: string, "peaks"?: [{ "compoundName": string, "rt": number|null, "area": number, "height"?: number|null, "tailing"?: number|null, "plates"?: number|null }] }],
  "linearity": [{ "levelPct": number, "concUgMl": number, "meanArea"?: number, "area"?: number, "areas"?: number[], "replicateNo"?: number, "rt"?: number|null, "sampleName"?: string }],
  "range"?: [{ "levelPct"?: number, "concUgMl"?: number, "levelPpm"?: number, "setNo"?: number, "replicateNo"?: number, "sampleId"?: string, "sampleName"?: string, "area"?: number, "areas"?: number[], "meanArea"?: number, "rt"?: number|null }],
  "regression": { "slope": number, "intercept": number, "r": number, "r2": number, "residualSd"?: number|null },
  "accuracy": [{ "levelPct": number, "addedMg": number, "recoveredMg": number, "recoveryPct": number, "area"?: number|null, "rt"?: number|null, "sampleName"?: string }],
  "methodPrec": [{ "sampleName"?: string, "weightMg"?: number|null, "assayPct": number, "area"?: number|null, "rt"?: number|null }],
  "analyst1Prec"?: [{ "sampleName"?: string, "weightMg"?: number|null, "assayPct": number, "area"?: number|null, "rt"?: number|null }],
  "intermPrec": [{ "sampleName"?: string, "weightMg"?: number|null, "assayPct": number, "area"?: number|null, "rt"?: number|null }],
  "robustness": [{ "condition": string, "rsdPct": number, "tailing"?: number|null, "plates"?: number|null, "n": number, "meanArea"?: number, "rt"?: number|null, "injections"?: [{ "sampleName"?: string, "rt"?: number|null, "area": number, "tailing"?: number|null, "plates"?: number|null }] }],
  "stability": [{ "hours": number, "stdArea": number, "splArea": number, "diffPct": number, "stdRt"?: number|null, "splRt"?: number|null }],
  "lod"?: { "method"?: string|null, "slope"?: number|null, "sdResponse"?: number|null, "concUgMl": number, "pctOfWorkingConc"?: number|null, "snRatio"?: number|null, "area"?: number|null, "height"?: number|null, "rt"?: number|null },
  "loq"?: { "method"?: string|null, "slope"?: number|null, "sdResponse"?: number|null, "concUgMl": number, "pctOfWorkingConc"?: number|null, "snRatio"?: number|null, "area"?: number|null, "recoveryPct"?: number|null, "precisionRsdPct"?: number|null, "height"?: number|null, "rt"?: number|null, "injections"?: [{ "area": number, "recoveryPct"?: number|null, "height"?: number|null, "rt"?: number|null }] },
  "degradation": [{ "condition": string, "remainingPct": number, "degradantRrt": number }] | null,
  "contentOfUniformity"?: [{ "sampleName": string, "area": number, "contentPct": number, "rt"?: number|null }],
  "conflicts": [{ "field": string, "values": string[], "used": string }],
  "missing": string[]
}`;

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", time: new Date().toISOString() });
});

app.post("/api/extract-amv", async (req, res) => {
  try {
    const { base64Data, mimeType, customKey } = req.body;
    if (!base64Data || !mimeType) {
      res.status(400).json({ error: "Missing file data or mimeType" });
      return;
    }
    const apiKey = customKey?.trim() || process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(400).json({
        error: "GEMINI_API_KEY is not configured.",
      });
      return;
    }
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });

    const promptText = `Extract EVERY exact printed number from this Analytical Method Validation (AMV) report strictly. Never invent, never scale across compounds, never replace missing fields with defaults.

CRITICAL RULES:
1. PRINCIPLE 0 — EXTRACT EVERY SINGLE ROW VERBATIM:
   * headerInfo: company name, reportNo, batchNo, reportDate, analyst, testParameter. If a field is NOT printed, set it to "" or null (never carry over anything).
   * Retention Time (rtMin, analyteRtMin, row.rt): Extract ONLY if numeric retention times are actually printed in the report! If RT is NOT printed in the report, set rtMin: null, analyteRtMin: null, rt: null — NEVER guess 5.0, 7.0, or 9.0!
   * System Suitability (sst): extract all 5-6 injection rows (e.g. Std-01..06) with exact printed Area, Working Standard Weight in mg (weightMg, if printed), RT (or null), and ONLY extract numeric Tailing / Plates / Height if actually measured and printed in the SST table. If the report only writes acceptance limits (e.g. "NMT 2.0", "NLT 800"), set tailing = null and plates = null!
   * Specificity (specificityInjections & per-analyte specificity): extract Blank and ALL Placebo replicates (e.g. Blank, Placebo-1, Placebo-2, Placebo-3) plus Standard & Sample rows for EVERY compound. Mark Blank/Placebo as isNoPeak: true, area: 0, statusText: "Not detected at analyte RT".
   * Linearity: if each level has 3 replicate injections (e.g. 5 levels x 3 = 15 injections), extract ALL individual areas in \`areas: [a1, a2, a3]\` plus \`meanArea\`, \`concUgMl\`, \`levelPct\`. Also extract \`regression\`: \`slope\`, \`intercept\`, \`r\`, \`r2\`, and \`residualSd\`.
   * Range: extract EVERY set AND EVERY replicate injection at EVERY level (e.g. 6 sets x 3 injections = 18 at lower level + 6 sets x 3 = 18 at upper level = 36 rows per analyte!). You may emit all 36 individual rows OR 12 sets each with \`areas: [a1, a2, a3]\`, \`setNo\`, \`levelPct\`, \`concUgMl\`. NEVER omit sets, NEVER repeat the same area across injections, and ALWAYS use THAT analyte's own \`concUgMl\` (e.g. 16/24 vs 256/384 vs 20/30)!
   * Accuracy / Recovery: extract ALL levels (e.g. 80%, 100%, 120% or 50%, 100%, 150%) x ALL replicates (9 rows per analyte) with exact \`levelPct\`, \`addedMg\` (spiked mg), \`recoveredMg\`, \`recoveryPct\`, and exact \`area\`. NEVER stop after the first level!
   * Method Precision: extract all 6 preparations with exact \`sampleName\`, \`weightMg\` (2 decimals if printed), \`assayPct\` (Content % of LA), and exact \`area\`.
   * Intermediate Precision: extract BOTH Analyst-1 (\`analyst1Prec\`, 6 preparations) AND Analyst-2 (\`intermPrec\`, 6 preparations) with exact \`weightMg\`, \`assayPct\`, and exact \`area\`.
   * Robustness: extract every condition, %RSD, n, tailing/plates (if numerically printed), meanArea, and individual \`injections\` if listed (or [] if Robustness is absent).
   * Solution Stability: extract all time points (stdArea, splArea, diffPct, RT) (or [] if Stability is absent).
   * LOD & LOQ: ONLY if present in the report, extract \`lod\` (\`method\`: "Slope/SD" or "S/N", \`slope\`, \`sdResponse\`, \`concUgMl\`, \`pctOfWorkingConc\`, \`snRatio\`, \`area\`) and \`loq\` (\`method\`, \`slope\`, \`sdResponse\`, \`concUgMl\`, \`pctOfWorkingConc\`, \`snRatio\`, \`area\`, \`recoveryPct\`, \`precisionRsdPct\`, and all 6 LOQ replicate \`injections: [{ area, recoveryPct }]\`). If LOD is calculated purely by Slope/SD without an injected peak area, set \`lod.area = null\`. If LOD/LOQ are NOT in the report, set them to null.

2. MULTI-CONTENT / MULTI-API AMV REPORTS (2, 3, or more active APIs):
   * Always populate \`analytes\` with FULL compound names (e.g. "Amlodipine", "Valsartan", "Hydrochlorothiazide" — NEVER truncate names).
   * For EACH analyte in \`analytes[]\`, extract its OWN exact tables (\`sst\`, \`specificity\`, \`linearity\`, \`regression\`, \`range\`, \`accuracy\`, \`methodPrec\`, \`analyst1Prec\`, \`intermPrec\`, \`robustness\`, \`stability\`, \`lod\`, \`loq\`) directly from that compound's own section/table block.
   * NEVER estimate, copy, or scale Valsartan or HCTZ areas or concentrations from Amlodipine!
   * Set \`analytes[0]\` as the primary reference analyte and also mirror its arrays into top-level fields (\`analyteRtMin\`, \`sst\`, \`linearity\`, etc.).
   * Keep \`conflicts\` for any contradictions found between narrative text and result tables, and \`missing\` for any truly absent fields.

${JSON_SCHEMA_SPEC}`;

    const filePart = {
      inlineData: { mimeType, data: base64Data },
    };

    const candidateModels = [
      "gemini-2.5-flash",
      "gemini-flash-latest",
      "gemini-4-hydrogen",
      "gemini-3.5-flash-lite",
      ...(customKey ? ["gemini-2.5-pro", "gemini-3.1-pro-preview"] : []),
    ];

    let resultText = "";
    let lastError: any = null;

    for (const modelName of candidateModels) {
      let attempts = 0;
      let shouldSkipModel = false;

      while (attempts < 2 && !shouldSkipModel) {
        try {
          console.log(`[Gemini Extraction] Trying ${modelName} (attempt ${attempts + 1})...`);
          const isGemini4 = modelName.startsWith("gemini-4-");
          const isGemini25Flash = modelName === "gemini-2.5-flash";
          const response = await ai.models.generateContent({
            model: modelName,
            contents: { parts: [filePart, { text: promptText }] },
            config: {
              systemInstruction:
                "You are a precision pharmaceutical AMV data extraction engine. Output strictly valid JSON matching the requested schema. Copy numbers verbatim and use null for unprinted values.",
              ...(isGemini4 ? {} : { temperature: 0.1 }),
              ...(isGemini25Flash ? { thinkingConfig: { thinkingBudget: 1024 } } : {}),
              maxOutputTokens: 65536,
              responseMimeType: "application/json",
            },
          });
          resultText = response.text || "";
          if (resultText) {
            console.log(`[Gemini Extraction] Model ${modelName} succeeded!`);
            break;
          }
          attempts++;
          console.warn(`[Gemini Extraction] Model ${modelName} returned empty response (attempt ${attempts}).`);
        } catch (err: any) {
          lastError = err;
          const errMsg = err?.message || String(err);
          console.error(`[Gemini Extraction] Error with ${modelName}:`, errMsg);

          const isQuotaExhausted =
            err?.status === "RESOURCE_EXHAUSTED" ||
            errMsg.includes("RESOURCE_EXHAUSTED") ||
            errMsg.includes("Quota exceeded") ||
            errMsg.includes("limit: 20") ||
            errMsg.includes("rate-limit") ||
            errMsg.includes("429");

          if (isQuotaExhausted) {
            console.warn(`[Gemini Extraction] Model ${modelName} quota exhausted, skipping to next model immediately.`);
            shouldSkipModel = true;
            break;
          }

          const isHighDemand =
            err?.status === "UNAVAILABLE" ||
            errMsg.includes("503") ||
            errMsg.includes("high demand") ||
            errMsg.includes("spikes in demand") ||
            errMsg.includes("overloaded");

          if (isHighDemand && attempts === 0) {
            attempts++;
            console.log(`[Gemini Extraction] Model ${modelName} high demand, waiting 1.5s before retry...`);
            await new Promise((r) => setTimeout(r, 1500));
            continue;
          }

          shouldSkipModel = true;
          break;
        }
      }

      if (resultText) break;
    }

    if (!resultText) {
      throw lastError || new Error("Failed to extract data using available AI models");
    }

    const cleanedText = resultText
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    const parsed = JSON.parse(jsonrepair(cleanedText));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("AI response was not a valid JSON object");
    }
    const normalized = normalizeExtractedAmv(parsed);
    res.json({ success: true, data: normalized });
  } catch (error: any) {
    console.error("AMV extraction error:", error);

    let raw = error?.message || (typeof error === "string" ? error : JSON.stringify(error));
    let isQuota = false;
    let isHighDemand = false;

    try {
      if (typeof raw === "string" && (raw.trim().startsWith("{") || raw.includes('"error"'))) {
        const parsed = JSON.parse(raw);
        if (parsed?.error) {
          if (parsed.error.code === 429 || parsed.error.status === "RESOURCE_EXHAUSTED") isQuota = true;
          if (parsed.error.code === 503 || parsed.error.status === "UNAVAILABLE") isHighDemand = true;
          if (parsed.error.message) raw = parsed.error.message;
        }
      }
    } catch (_) {}

    if (raw.includes("RESOURCE_EXHAUSTED") || raw.includes("429") || raw.includes("Quota exceeded") || raw.includes("limit: 20")) {
      isQuota = true;
    }
    if (raw.includes("503") || raw.includes("UNAVAILABLE") || raw.includes("high demand") || raw.includes("spikes in demand")) {
      isHighDemand = true;
    }

    let userFriendlyMessage = raw;
    let errorType = "ERROR";

    if (isQuota) {
      errorType = "QUOTA_EXHAUSTED";
      userFriendlyMessage =
        "Gemini Free-Tier daily quota limit reached (20 requests/day). To extract without limits, paste your Gemini API key in 'Custom Gemini Key' below, or select a pre-loaded AMV report preset to preview and export.";
    } else if (isHighDemand) {
      errorType = "HIGH_DEMAND";
      userFriendlyMessage =
        "Google Gemini is currently experiencing temporary high demand across public servers. Please wait a few moments and try again, or enter your custom Gemini API key.";
    } else {
      userFriendlyMessage = raw.length > 280 ? raw.substring(0, 280) + "..." : raw;
    }

    // Never emit 503/502/504/403 from API routes because the nginx proxy intercepts those
    // status codes and replaces the JSON body with warmup.html (HTTP 200).
    res.status(isQuota ? 429 : 500).json({
      success: false,
      error: userFriendlyMessage,
      errorType,
      detail: raw,
    });
  }
});

app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (req.path.startsWith("/api/")) {
    const rawStatus = Number(err?.status || err?.statusCode || 500);
    const safeStatus = rawStatus === 403 || rawStatus === 502 || rawStatus === 503 || rawStatus === 504 ? 500 : rawStatus;
    const message = err?.message || "Unexpected server error";
    res.status(safeStatus).json({ success: false, error: message });
    return;
  }
  next(err);
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: "spa" });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => res.sendFile(path.join(distPath, "index.html")));
  }
  app.listen(PORT, "0.0.0.0", () => console.log(`Server running on port ${PORT}`));
}
startServer();
