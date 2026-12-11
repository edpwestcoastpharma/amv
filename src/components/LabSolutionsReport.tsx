import React, { useRef, useState } from "react";
import {
  AnalyteSectionMeta,
  GroupData,
  InjectionData,
  ReportHeader,
  StatsResult,
} from "../types";
import { fmt, getFixedTrace, num, stats } from "../utils/calculations";
import { ChromatogramSvg } from "./ChromatogramSvg";
import { ValidationExecutiveSummary } from "./ValidationExecutiveSummary";
import {
  Download,
  FileSpreadsheet,
  FileText,
  Zap,
} from "lucide-react";

import { ValidationChecklist } from "./ValidationChecklist";
import { ConflictsDetected, MissingData, TraceabilityTable } from "./DataBlocks";
import { SingleLabSolutionsPage } from "./SingleLabSolutionsPage";
import { SummaryCompoundPage } from "./SummaryCompoundPage";

interface LabSolutionsReportProps {
  amvSource?: any;
  groups: GroupData[];
  header: ReportHeader;
  showSummaryGrid: boolean;
  setShowSummaryGrid: (v: boolean) => void;
  showChromEach: boolean;
  setShowChromEach: (v: boolean) => void;
  scannedLook: boolean;
  setScannedLook: (v: boolean) => void;
  onDirectPdfDownload: () => void;
  onPrint: () => void;
  onExportExcel: () => void;
  onExportWord: () => void;
  isGeneratingPdf: boolean;
}

type SectionKey = NonNullable<GroupData["sectionType"]> | "other";

function resolveSectionType(g: GroupData): SectionKey {
  if (g.sectionType) return g.sectionType;
  const n = `${g.id} ${g.name}`.toLowerCase();
  if (n.includes("sst") || n.includes("system suitability")) return "sst";
  if (n.includes("spec") || n.includes("degrad")) return "specificity";
  if (n.includes("linearity")) return "linearity";
  if (n.includes("range")) return "range";
  if (n.includes("accuracy") || n.includes("recovery")) return "accuracy";
  if (n.includes("intermediate") || n.includes("rugged")) return "intermPrec";
  if (n.includes("precision") || n.includes("repeatability")) return "methodPrec";
  if (n.includes("robust")) return "robustness";
  if (n.includes("stabil")) return "stability";
  if (n.includes("lod") || n.includes("detection")) return "lod";
  if (n.includes("loq") || n.includes("quantit")) return "loq";
  if (n.includes("uniform") || n.includes("cu")) return "cu";
  return "other";
}

function getSectionCode(g: GroupData): string {
  const s = resolveSectionType(g);
  const map: Record<SectionKey, string> = {
    sst: "SST",
    specificity: "SPEC",
    linearity: "LIN",
    range: "RNG",
    accuracy: "ACC",
    methodPrec: "MP",
    intermPrec: "IP",
    robustness: "ROB",
    stability: "STAB",
    lod: "LOD",
    loq: "LOQ",
    cu: "CU",
    other: (g.id || "SEC").replace(/[^a-z0-9]/gi, "").toUpperCase().slice(0, 6) || "SEC",
  };
  return map[s];
}

function formatLcdName(
  baseName: string | undefined,
  sectionCode: string,
  injNo: string
): string {
  const cleanBase =
    (baseName || "AMV")
      .replace(/^AMV_Report_/i, "")
      .replace(/_HPLC$/i, "")
      .replace(/[^a-zA-Z0-9-]+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 18) || "AMV";
  return `${cleanBase}_${sectionCode}_${injNo}.lcd`;
}

function resolveCompoundSampleName(
  pkSampleName: string | undefined,
  injSampleName: string,
  compName: string,
  allCompNames: string[]
): string {
  if (pkSampleName && pkSampleName.trim()) return pkSampleName;
  const raw = injSampleName || "";
  if (!raw) return compName;

  const otherNames = allCompNames.filter(
    (n) => n.toLowerCase() !== compName.toLowerCase()
  );
  for (const other of otherNames) {
    const shortTokens = [
      other,
      other.slice(0, 4),
      other.slice(0, 5),
      other.slice(0, 7),
    ].filter((t) => t.length >= 3);
    for (const tok of shortTokens) {
      const rx = new RegExp(`^\\s*${tok.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\b|\\s|\\d)`, "i");
      if (rx.test(raw)) {
        return raw.replace(new RegExp(tok, "i"), compName);
      }
    }
  }
  return raw;
}

const SpecificityOverlayPlot: React.FC<{
  injections: InjectionData[];
  runTimeMin?: number;
}> = ({ injections, runTimeMin = 15 }) => {
  const blankInj = injections.find((i) =>
    /blank|diluent/i.test(i.sampleName || "")
  );
  const placeboInj = injections.find((i) => /placebo/i.test(i.sampleName || ""));
  const stdInj =
    injections.find(
      (i) => !i.isNoPeak && (i.area || 0) > 0 && /std|standard/i.test(i.sampleName || "")
    ) || injections.find((i) => !i.isNoPeak && (i.area || 0) > 0);

  if (!stdInj) return null;

  const maxX = Math.max(runTimeMin || 15, 10);
  const stdPts = getFixedTrace(stdInj, maxX);
  const blankPts = blankInj ? getFixedTrace(blankInj, maxX) : [];
  const plcPts = placeboInj ? getFixedTrace(placeboInj, maxX) : [];

  const stdPeakMax = Math.max(100, ...stdPts.map((p) => Math.abs(p[1])));
  const blankOffset = stdPeakMax * 0.52;
  const plcOffset = stdPeakMax * 0.26;
  const maxY = stdPeakMax * 1.12;

  const W = 680;
  const H = 148;
  const m = { l: 58, r: 16, t: 12, b: 22 };
  const pw = W - m.l - m.r;
  const ph = H - m.t - m.b;
  const X = (t: number) => m.l + (Math.min(maxX, Math.max(0, t)) / maxX) * pw;
  const Y = (v: number) => m.t + ph - ((v + 0.08 * maxY) / (1.08 * maxY)) * ph;

  const toPath = (pts: [number, number][], yOffset = 0) =>
    pts
      .map(
        (p, idx) =>
          `${idx === 0 ? "M" : "L"}${X(p[0]).toFixed(1)},${Y(p[1] + yOffset).toFixed(1)}`
      )
      .join(" ");

  return (
    <div className="border border-black bg-white p-1.5 mb-2">
      <div className="flex flex-wrap items-center justify-between text-[9.5px] font-sans mb-1">
        <span className="font-bold text-black">
          Specificity Overlay Chromatogram (Blank vs. Placebo vs. Standard Solution)
        </span>
        <div className="flex items-center gap-3 text-[9px]">
          {blankInj && (
            <span className="flex items-center gap-1">
              <span className="inline-block w-4 border-t border-dashed border-slate-500" />
              Blank
            </span>
          )}
          {placeboInj && (
            <span className="flex items-center gap-1">
              <span className="inline-block w-4 border-t border-dotted border-blue-700" />
              Placebo
            </span>
          )}
          <span className="flex items-center gap-1 font-semibold">
            <span className="inline-block w-4 border-t-[1.5px] border-black" />
            Standard (100%)
          </span>
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block bg-white">
        <rect x={m.l} y={m.t} width={pw} height={ph} fill="#ffffff" stroke="#000000" strokeWidth="0.7" />
        <line x1={m.l} y1={Y(0)} x2={m.l + pw} y2={Y(0)} stroke="#cbd5e1" strokeWidth="0.6" />
        {blankPts.length > 0 && (
          <>
            <path
              d={toPath(blankPts, blankOffset)}
              fill="none"
              stroke="#64748b"
              strokeWidth="0.95"
              strokeDasharray="3 2"
            />
            <text x={m.l + 4} y={Y(blankOffset) - 3} fontSize="7" fontFamily="sans-serif" fill="#475569" fontWeight="bold">
              Blank (No interference)
            </text>
          </>
        )}
        {plcPts.length > 0 && (
          <>
            <path
              d={toPath(plcPts, plcOffset)}
              fill="none"
              stroke="#1d4ed8"
              strokeWidth="0.95"
              strokeDasharray="1.5 2"
            />
            <text x={m.l + 4} y={Y(plcOffset) - 3} fontSize="7" fontFamily="sans-serif" fill="#1d4ed8" fontWeight="bold">
              Placebo (No interference)
            </text>
          </>
        )}
        <path d={toPath(stdPts, 0)} fill="none" stroke="#000000" strokeWidth="1.1" />
        <text x={m.l + 4} y={Y(0) - 3} fontSize="7" fontFamily="sans-serif" fill="#000000" fontWeight="bold">
          Standard
        </text>
        {Array.from({ length: 6 }, (_, idx) => {
          const val = (maxX / 5) * idx;
          return (
            <g key={idx}>
              <line x1={X(val)} y1={m.t + ph} x2={X(val)} y2={m.t + ph - 3} stroke="#000" strokeWidth="0.6" />
              <text x={X(val)} y={m.t + ph + 11} fontSize="7.5" textAnchor="middle" fill="#000">
                {val % 1 === 0 ? val : val.toFixed(1)}
              </text>
            </g>
          );
        })}
        <text x={m.l + pw} y={m.t + ph + 18} fontSize="7" textAnchor="end" fill="#000">
          min
        </text>
        <text x={m.l - 5} y={Y(0) + 3} fontSize="7.5" textAnchor="end" fill="#000">
          0.0
        </text>
        <text x={m.l - 5} y={m.t + 8} fontSize="7.5" textAnchor="end" fill="#000">
          {Math.round(stdPeakMax).toLocaleString()}
        </text>
      </svg>
    </div>
  );
};

const SingleInjectionTable: React.FC<{ inj: InjectionData; compoundName: string }> = ({
  inj,
  compoundName,
}) => {
  const rows =
    inj.peaks && inj.peaks.length > 1
      ? inj.peaks.map((pk, idx) => ({
          no: idx + 1,
          rt: pk.rt,
          area: Math.round(pk.area),
          height:
            pk.height !== null && pk.height !== undefined ? Math.round(pk.height) : "--",
          tailing: pk.tailing ?? null,
          plates: pk.plates ?? null,
          name: pk.compoundName || compoundName,
        }))
      : [
          {
            no: 1,
            rt: inj.rt,
            area: inj.area,
            height: inj.height !== null && inj.height !== undefined ? Math.round(inj.height) : "--",
            tailing: inj.tailing,
            plates: inj.plates,
            name: compoundName,
          },
        ];

  return (
    <div className="mt-2 text-[10px] font-sans px-1">
      <div className="font-bold mb-0.5 tracking-tight">&lt;&lt; Detector A &gt;&gt;</div>
      <table className="ls-table w-full table-fixed border-collapse text-[9px] font-sans">
        <colgroup>
          <col style={{ width: "7%" }} />
          <col style={{ width: "12%" }} />
          <col style={{ width: "13%" }} />
          <col style={{ width: "12%" }} />
          <col style={{ width: "13%" }} />
          <col style={{ width: "15%" }} />
          <col style={{ width: "28%" }} />
        </colgroup>
        <thead>
          <tr className="bg-slate-50 font-semibold">
            <th className="text-center px-1 py-0.5">Peak#</th>
            <th className="text-right px-1 py-0.5">Ret. Time</th>
            <th className="text-right px-1 py-0.5">Area</th>
            <th className="text-right px-1 py-0.5">Height</th>
            <th className="text-right px-1 py-0.5">Tailing Factor</th>
            <th className="text-right px-1 py-0.5">Theoretical Plate</th>
            <th className="text-left px-1.5 py-0.5">Name</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map((r) => (
            <tr key={r.no}>
              <td className="text-center px-1 py-0.5 font-mono">{r.no}</td>
              <td className="text-right px-1 py-0.5 font-mono">
                {r.rt ? r.rt.toFixed(3) : "--"}
              </td>
              <td className="text-right px-1 py-0.5 font-mono">
                {r.area ?? "--"}
              </td>
              <td className="text-right px-1 py-0.5 font-mono">
                {r.height}
              </td>
              <td className="text-right px-1 py-0.5 font-mono">
                {r.tailing ? r.tailing.toFixed(3) : "--"}
              </td>
              <td className="text-right px-1 py-0.5 font-mono">
                {r.plates ?? "--"}
              </td>
              <td className="text-left px-1.5 py-0.5 break-words">{r.name}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

type ColKey =
  | "sampleName"
  | "level"
  | "conc"
  | "spiked"
  | "recovered"
  | "sn"
  | "rt"
  | "area"
  | "weight"
  | "assay"
  | "recovery"
  | "height"
  | "tailing"
  | "plates"
  | "areaPct"
  | "resolution"
  | "rrt";

interface ColumnSpec {
  key: ColKey;
  header: React.ReactNode;
  align: "left" | "center" | "right";
  widthPct: number;
}

function buildColumnSpecs(flags: {
  showLevelCol: boolean;
  showConcCol: boolean;
  showSpikedRecCols: boolean;
  showSnCol: boolean;
  showWeightCol: boolean;
  showAssayCol: boolean;
  showRecoveryCol: boolean;
}): ColumnSpec[] {
  const raw: { key: ColKey; header: React.ReactNode; align: "left" | "center" | "right"; weight: number }[] = [
    { key: "sampleName", header: "Sample Name", align: "left", weight: 18.0 },
  ];

  if (flags.showLevelCol) {
    raw.push({ key: "level", header: "Level", align: "center", weight: 5.0 });
  }
  if (flags.showConcCol) {
    raw.push({
      key: "conc",
      header: (
        <>
          Conc.
          <br />
          (mcg/ml)
        </>
      ),
      align: "right",
      weight: 6.8,
    });
  }
  if (flags.showSpikedRecCols) {
    raw.push({
      key: "spiked",
      header: (
        <>
          Spiked
          <br />
          (mg)
        </>
      ),
      align: "right",
      weight: 6.2,
    });
    raw.push({
      key: "recovered",
      header: (
        <>
          Recov.
          <br />
          (mg)
        </>
      ),
      align: "right",
      weight: 6.6,
    });
  }
  if (flags.showSnCol) {
    raw.push({ key: "sn", header: "S/N", align: "right", weight: 5.2 });
  }

  raw.push({
    key: "rt",
    header: (
      <>
        Ret.
        <br />
        Time
      </>
    ),
    align: "right",
    weight: 6.4,
  });
  raw.push({ key: "area", header: "Area", align: "right", weight: 7.8 });

  if (flags.showWeightCol) {
    raw.push({
      key: "weight",
      header: (
        <>
          Weight
          <br />
          (mg)
        </>
      ),
      align: "right",
      weight: 6.8,
    });
  }
  if (flags.showAssayCol) {
    raw.push({
      key: "assay",
      header: (
        <>
          Content
          <br />
          (% LA)
        </>
      ),
      align: "right",
      weight: 7.0,
    });
  }
  if (flags.showRecoveryCol) {
    raw.push({
      key: "recovery",
      header: (
        <>
          Recov.
          <br />%
        </>
      ),
      align: "right",
      weight: 6.8,
    });
  }

  raw.push({ key: "height", header: "Height", align: "right", weight: 7.0 });
  raw.push({
    key: "tailing",
    header: (
      <>
        Tailing
        <br />
        Factor
      </>
    ),
    align: "right",
    weight: 6.4,
  });
  raw.push({
    key: "plates",
    header: (
      <>
        Plates
        <br />
        (USP)
      </>
    ),
    align: "right",
    weight: 7.8,
  });
  raw.push({ key: "areaPct", header: "Area%", align: "right", weight: 6.4 });
  raw.push({
    key: "resolution",
    header: (
      <>
        Res.
        <br />
        (USP)
      </>
    ),
    align: "center",
    weight: 6.6,
  });
  raw.push({ key: "rrt", header: "RRT", align: "center", weight: 5.2 });

  // Slightly tighten Sample Name weight on ultra-wide (13-14 col) tables so numeric cols keep breathing room
  if (raw.length >= 13) {
    const snCol = raw.find((c) => c.key === "sampleName");
    if (snCol) snCol.weight = 13.5;
  }

  const totalW = raw.reduce((s, c) => s + c.weight, 0);
  return raw.map((c) => ({
    key: c.key,
    header: c.header,
    align: c.align,
    widthPct: Number(((c.weight / totalW) * 100).toFixed(2)),
  }));
}

interface BlockStats {
  validCount: number;
  rtS: StatsResult;
  arS: StatsResult;
  htS: StatsResult;
  tfS: StatsResult;
  plS: StatsResult;
  apS: StatsResult;
  resS: StatsResult;
  rrtS: StatsResult;
  recS: StatsResult;
  assayS: StatsResult;
}

function computeBlockStats(subset: InjectionData[]): BlockStats {
  const valid = subset.filter(
    (i) =>
      i.area !== null &&
      i.area !== undefined &&
      Number(i.area) > 0 &&
      i.rt !== null &&
      i.rt !== undefined &&
      Number(i.rt) > 0 &&
      !i.isNoPeak
  );
  return {
    validCount: valid.length,
    rtS: stats(valid.map((i) => i.rt)),
    arS: stats(valid.map((i) => i.area)),
    htS: stats(valid.map((i) => i.height)),
    tfS: stats(valid.map((i) => i.tailing)),
    plS: stats(valid.map((i) => i.plates)),
    apS: stats(valid.map((i) => i.areaPct)),
    resS: stats(valid.map((i) => (i.resolution && i.resolution !== "--" ? num(i.resolution) : NaN))),
    rrtS: stats(valid.map((i) => (i.rrt && i.rrt !== "--" ? num(i.rrt) : NaN))),
    recS: stats(valid.map((i) => i.recoveryPct)),
    assayS: stats(valid.map((i) => i.assayPct)),
  };
}

interface BlockSlice {
  label: string;
  totalBlockLen: number;
  rows: InjectionData[];
  isBlockStart: boolean;
  isBlockEnd: boolean;
  blkStats: BlockStats;
}

interface PreparedCompoundContext {
  group: GroupData;
  section: SectionKey;
  sectionCode: string;
  compoundIdNum: number;
  compoundTitle: string;
  analyteMeta?: AnalyteSectionMeta;
  allRows: InjectionData[];
  shouldSplitBlocks: boolean;
  colSpecs: ColumnSpec[];
  overallStats: BlockStats;
  displayConc: number | null | undefined;
  linLevelMeans: Map<number, number>;
  linRegression: {
    slope: number;
    intercept: number;
    r: number;
    r2: number;
    residualSd?: number | null;
  } | null;
}

interface DataTableChunkPayload {
  ctx: PreparedCompoundContext;
  slices: BlockSlice[];
  showCumulativeFooter: boolean;
  showLinearitySummary: boolean;
  showOverlayPlot: boolean;
  partIndex: number;
  totalParts: number;
}

function prepareCompoundContext(
  g: GroupData,
  header: ReportHeader,
  onlyCompoundIndex?: number
): PreparedCompoundContext {
  const sampleWithPeaks = g.injections.find((i) => i.peaks && i.peaks.length > 1);
  let rows: InjectionData[] = g.injections;
  let compoundIdNum = 1;
  let compoundTitle = g.analyteMeta?.[0]?.compoundName || header.compound;
  let analyteMeta = g.analyteMeta?.[0];

  if (
    sampleWithPeaks &&
    sampleWithPeaks.peaks &&
    sampleWithPeaks.peaks.length > 1 &&
    onlyCompoundIndex !== undefined
  ) {
    const allCompNames = sampleWithPeaks.peaks.map((p) => p.compoundName);
    const compIdx = onlyCompoundIndex;
    compoundIdNum = compIdx + 1;
    compoundTitle = sampleWithPeaks.peaks[compIdx]?.compoundName || `Compound ${compIdx + 1}`;
    analyteMeta =
      g.analyteMeta?.find(
        (m) => m.compoundName.toLowerCase() === compoundTitle.toLowerCase()
      ) || g.analyteMeta?.[compIdx];

    rows = g.injections.map((inj) => {
      if (inj.isNoPeak || inj.area === 0 || !inj.peaks || !inj.peaks[compIdx]) {
        return {
          ...inj,
          sampleName: resolveCompoundSampleName(
            undefined,
            inj.sampleName,
            compoundTitle,
            allCompNames
          ),
        };
      }
      const pk = inj.peaks[compIdx];
      return {
        ...inj,
        sampleName: resolveCompoundSampleName(
          pk.sampleName,
          inj.sampleName,
          compoundTitle,
          allCompNames
        ),
        rt: pk.rt,
        renderRt: pk.renderRt ?? inj.renderRt,
        area: pk.area,
        height: pk.height ?? null,
        tailing: pk.tailing ?? null,
        plates: pk.plates ?? null,
        areaPct: pk.areaPct ?? inj.areaPct,
        resolution: pk.resolution ?? inj.resolution,
        rrt: pk.rrt || (pk.rt && pk.rt > 0 ? "1.000" : "--"),
        concUgMl: pk.concUgMl ?? inj.concUgMl,
        levelPct: pk.levelPct ?? inj.levelPct,
        addedMg: pk.addedMg ?? inj.addedMg,
        recoveredMg: pk.recoveredMg ?? inj.recoveredMg,
        recoveryPct: pk.recoveryPct ?? inj.recoveryPct,
        weightMg: pk.weightMg ?? inj.weightMg,
        assayPct: pk.assayPct ?? inj.assayPct,
        snRatio: pk.snRatio ?? inj.snRatio,
        analystLabel: pk.analystLabel ?? inj.analystLabel,
        blockLabel: pk.blockLabel ?? inj.blockLabel,
        peaks: [{ ...pk }],
      };
    });
  }

  const section = resolveSectionType(g);
  const sectionCode = getSectionCode(g);

  const showConcCol =
    section === "linearity" ||
    section === "lod" ||
    section === "loq" ||
    (section === "range" && rows.some((r) => r.concUgMl !== null && r.concUgMl !== undefined && r.concUgMl > 0));
  const showLevelCol = section === "accuracy";
  const showSpikedRecCols = section === "accuracy";
  const showSnCol = section === "lod" || section === "loq";
  const showRecoveryCol = section === "accuracy" || section === "loq";
  const showWeightCol =
    (section === "methodPrec" || section === "intermPrec") &&
    rows.some((r) => r.weightMg !== null && r.weightMg !== undefined);
  const showAssayCol =
    (section === "methodPrec" || section === "intermPrec") &&
    rows.some((r) => r.assayPct !== null && r.assayPct !== undefined);

  const colSpecs = buildColumnSpecs({
    showLevelCol,
    showConcCol,
    showSpikedRecCols,
    showSnCol,
    showWeightCol,
    showAssayCol,
    showRecoveryCol,
  });

  const shouldSplitBlocks =
    (section === "range" || section === "accuracy" || section === "intermPrec") &&
    rows.some((r) => Boolean(r.blockLabel));

  const overallStats = computeBlockStats(rows);

  let linRegression = analyteMeta?.regression || null;
  if (section === "linearity" && !linRegression) {
    const validLin = rows.filter((r) => r.concUgMl && r.area && r.area > 0);
    if (validLin.length >= 2) {
      const n = validLin.length;
      const sx = validLin.reduce((s, r) => s + (r.concUgMl || 0), 0);
      const sy = validLin.reduce((s, r) => s + (r.area || 0), 0);
      const sxy = validLin.reduce((s, r) => s + (r.concUgMl || 0) * (r.area || 0), 0);
      const sxx = validLin.reduce((s, r) => s + Math.pow(r.concUgMl || 0, 2), 0);
      const syy = validLin.reduce((s, r) => s + Math.pow(r.area || 0, 2), 0);
      const denom = n * sxx - sx * sx;
      if (denom !== 0) {
        const slope = (n * sxy - sx * sy) / denom;
        const intercept = (sy - slope * sx) / n;
        const denR = Math.sqrt((n * sxx - sx * sx) * (n * syy - sy * sy));
        const r = denR > 0 ? (n * sxy - sx * sy) / denR : 1;
        const r2 = r * r;
        const resSd =
          n > 2
            ? Math.sqrt(
                validLin.reduce(
                  (acc, pt) =>
                    acc + Math.pow((pt.area || 0) - (slope * (pt.concUgMl || 0) + intercept), 2),
                  0
                ) /
                  (n - 2)
              )
            : null;
        linRegression = { slope, intercept, r, r2, residualSd: resSd };
      }
    }
  }

  const linLevelMeans = new Map<number, number>();
  if (section === "linearity") {
    const byLevel = new Map<number, number[]>();
    rows.forEach((r) => {
      if (r.concUgMl && r.area && r.area > 0) {
        const arr = byLevel.get(r.concUgMl) || [];
        arr.push(r.area);
        byLevel.set(r.concUgMl, arr);
      }
    });
    byLevel.forEach((arr, conc) => {
      linLevelMeans.set(conc, Math.round(arr.reduce((a, b) => a + b, 0) / arr.length));
    });
  }

  const firstValidConc = rows.find((r) => r.concUgMl && r.concUgMl > 0)?.concUgMl;
  const displayConc =
    section === "lod"
      ? analyteMeta?.lod?.concUgMl ?? firstValidConc
      : section === "loq"
      ? analyteMeta?.loq?.concUgMl ?? firstValidConc
      : analyteMeta?.concUgMl;

  return {
    group: g,
    section,
    sectionCode,
    compoundIdNum,
    compoundTitle,
    analyteMeta,
    allRows: rows,
    shouldSplitBlocks,
    colSpecs,
    overallStats,
    displayConc,
    linLevelMeans,
    linRegression,
  };
}

function paginateCompoundContext(ctx: PreparedCompoundContext): DataTableChunkPayload[] {
  const { allRows, shouldSplitBlocks, section, colSpecs } = ctx;
  const blocks: { label: string; subset: InjectionData[]; blkStats: BlockStats }[] = [];

  if (shouldSplitBlocks) {
    const seenLabels: string[] = [];
    allRows.forEach((r) => {
      const lbl = r.blockLabel || "All";
      if (!seenLabels.includes(lbl)) seenLabels.push(lbl);
    });
    seenLabels.forEach((lbl) => {
      const subset = allRows.filter((r) => (r.blockLabel || "All") === lbl);
      blocks.push({ label: lbl, subset, blkStats: computeBlockStats(subset) });
    });
  } else {
    blocks.push({ label: "", subset: allRows, blkStats: computeBlockStats(allRows) });
  }

  const rowCost = colSpecs.length >= 12 ? 1.18 : 1.05;
  const baseCapacity = 39;
  const firstPageCapacity =
    section === "specificity" ? Math.max(14, baseCapacity - 10) : baseCapacity;

  const hasCumulative =
    shouldSplitBlocks &&
    blocks.length > 1 &&
    (section === "intermPrec" || section === "accuracy");
  const hasStatsPerBlock = section !== "linearity";

  const pages: { slices: BlockSlice[]; usedUnits: number; maxUnits: number }[] = [
    { slices: [], usedUnits: 0, maxUnits: firstPageCapacity },
  ];

  const startNewPage = () => {
    pages.push({ slices: [], usedUnits: 0, maxUnits: baseCapacity });
  };

  blocks.forEach((blk) => {
    const headerCost = shouldSplitBlocks ? 1.15 : 0;
    const statsCost = hasStatsPerBlock ? 5.2 : 0;
    const wholeBlockCost = headerCost + blk.subset.length * rowCost + statsCost;
    let current = pages[pages.length - 1];

    // If whole block fits on current page, place it intact
    if (current.usedUnits + wholeBlockCost <= current.maxUnits) {
      current.slices.push({
        label: blk.label,
        totalBlockLen: blk.subset.length,
        rows: blk.subset,
        isBlockStart: true,
        isBlockEnd: true,
        blkStats: blk.blkStats,
      });
      current.usedUnits += wholeBlockCost;
      return;
    }

    // If whole block fits on a fresh page and current page isn't empty, start fresh page
    if (current.slices.length > 0 && wholeBlockCost <= baseCapacity) {
      startNewPage();
      current = pages[pages.length - 1];
      current.slices.push({
        label: blk.label,
        totalBlockLen: blk.subset.length,
        rows: blk.subset,
        isBlockStart: true,
        isBlockEnd: true,
        blkStats: blk.blkStats,
      });
      current.usedUnits += wholeBlockCost;
      return;
    }

    // Otherwise split block across pages cleanly
    let cursor = 0;
    let sliceIdx = 0;
    while (cursor < blk.subset.length) {
      current = pages[pages.length - 1];
      const neededHdr = sliceIdx === 0 && shouldSplitBlocks ? 1.15 : 0;
      const availForRows = current.maxUnits - current.usedUnits - neededHdr;
      const maxRowsHere = Math.floor(availForRows / rowCost);

      if (maxRowsHere < 4 && current.slices.length > 0) {
        startNewPage();
        continue;
      }

      const remainingRows = blk.subset.length - cursor;
      let take = Math.max(1, Math.min(remainingRows, maxRowsHere > 0 ? maxRowsHere : remainingRows));
      const isLastSliceOfBlock = cursor + take >= blk.subset.length;

      // Reserve space for stats rows if this would be the last slice of the block
      if (isLastSliceOfBlock && hasStatsPerBlock) {
        const neededWithStats = neededHdr + take * rowCost + statsCost;
        if (current.usedUnits + neededWithStats > current.maxUnits) {
          if (take > 4) {
            take = Math.max(2, take - Math.ceil(statsCost / rowCost));
          } else if (current.slices.length > 0) {
            startNewPage();
            continue;
          }
        }
      }

      const sliceRows = blk.subset.slice(cursor, cursor + take);
      const isEnd = cursor + take >= blk.subset.length;
      current.slices.push({
        label: blk.label,
        totalBlockLen: blk.subset.length,
        rows: sliceRows,
        isBlockStart: sliceIdx === 0,
        isBlockEnd: isEnd,
        blkStats: blk.blkStats,
      });
      current.usedUnits += neededHdr + sliceRows.length * rowCost + (isEnd ? statsCost : 0);
      cursor += take;
      sliceIdx++;
      if (!isEnd) {
        startNewPage();
      }
    }
  });

  // Check if cumulative footer or linearity box fits on last page
  const trailingCost = hasCumulative ? 5.2 : section === "linearity" ? 4.2 : 0;
  if (trailingCost > 0) {
    const lastPage = pages[pages.length - 1];
    if (lastPage.usedUnits + trailingCost > lastPage.maxUnits + 3.0 && lastPage.slices.length > 0) {
      startNewPage();
    }
  }

  const totalParts = pages.length;
  return pages.map((pg, idx) => ({
    ctx,
    slices: pg.slices,
    showCumulativeFooter: idx === totalParts - 1 && hasCumulative,
    showLinearitySummary: idx === totalParts - 1 && section === "linearity",
    showOverlayPlot: idx === 0 && section === "specificity",
    partIndex: idx + 1,
    totalParts,
  }));
}

export const LabSolutionsReport: React.FC<LabSolutionsReportProps> = ({
  amvSource,
  groups,
  header,
  showSummaryGrid,
  setShowSummaryGrid,
  showChromEach,
  setShowChromEach,
  scannedLook,
  setScannedLook,
  onDirectPdfDownload,
  onPrint,
  onExportExcel,
  onExportWord,
  isGeneratingPdf,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [showTablePages, setShowTablePages] = useState(true);
  const [showValidationSummary, setShowValidationSummary] = useState(true);

  interface ReportPageData {
    type:
      | "single-chrom-report"
      | "combined-2up"
      | "summary-grid"
      | "chrom-large"
      | "data-table"
      | "calc-table";
    group: GroupData;
    injection?: InjectionData;
    injectionIndex?: number;
    injectionsChunk?: any[];
    compoundIndex?: number;
    tableChunk?: DataTableChunkPayload;
    title: string;
  }

  const pagesList: ReportPageData[] = [];

  groups.forEach((g) => {
    if (!g.injections.length && !g.isCalculationOnly) return;

    // Calculation-only LOD / LOQ Slope & SD section: no chromatograms, single multi-compound calculation table
    if (g.isCalculationOnly) {
      if (showTablePages) {
        pagesList.push({
          type: "calc-table",
          group: g,
          title: `Calculation Table — ${g.name}`,
        });
      }
      return;
    }

    // 1. Single Graph Per Page
    if (showChromEach) {
      g.injections.forEach((inj, injIdx) => {
        pagesList.push({
          type: "single-chrom-report",
          group: g,
          injection: inj,
          injectionIndex: injIdx,
          title: `Analysis Report — ${inj.sampleName}`,
        });
      });
    }

    // 2. Summary Grid (up to 6 chromatograms per page)
    if (showSummaryGrid) {
      for (let s = 0; s < g.injections.length; s += 6) {
        const chunk = g.injections.slice(s, s + 6);
        pagesList.push({
          type: "summary-grid",
          group: g,
          injectionsChunk: chunk,
          title: `Summary(Compound) — ${g.name}`,
        });
      }
    }

    // 3. Official LabSolutions << Detector A >> Paginated Table Pages
    if (showTablePages) {
      const sampleWithPeaks = g.injections.find((i) => i.peaks && i.peaks.length > 1);
      if (sampleWithPeaks && sampleWithPeaks.peaks && sampleWithPeaks.peaks.length > 1) {
        sampleWithPeaks.peaks.forEach((pk, compIdx) => {
          const ctx = prepareCompoundContext(g, header, compIdx);
          const chunks = paginateCompoundContext(ctx);
          chunks.forEach((chunk) => {
            pagesList.push({
              type: "data-table",
              group: g,
              compoundIndex: compIdx,
              tableChunk: chunk,
              title: `<< Detector A >> — ${g.name} (${pk.compoundName})`,
            });
          });
        });
      } else {
        const ctx = prepareCompoundContext(g, header);
        const chunks = paginateCompoundContext(ctx);
        chunks.forEach((chunk) => {
          pagesList.push({
            type: "data-table",
            group: g,
            tableChunk: chunk,
            title: `<< Detector A >> — ${g.name}`,
          });
        });
      }
    }
  });

  const leadSummaryPages = showValidationSummary ? 2 : 0;
  const trailingSummaryPages = showValidationSummary ? 1 : 0;
  const totalPages = Math.max(1, leadSummaryPages + pagesList.length + trailingSummaryPages);

  const renderStatRows = (
    labelPrefix: string,
    s: BlockStats,
    colSpecs: ColumnSpec[],
    compact: boolean
  ) => {
    const statDefs: {
      title: string;
      isRsd?: boolean;
      pick: (st: StatsResult, dec: number) => string;
      pickRatio: (st: StatsResult, dec: number) => string;
    }[] = [
      {
        title: `${labelPrefix}Average`,
        pick: (st, d) => fmt(st.avg, d),
        pickRatio: (st, d) => (st.n > 0 && st.avg !== null ? fmt(st.avg, d) : "--"),
      },
      {
        title: `${labelPrefix}%RSD`,
        isRsd: true,
        pick: (st, d) => fmt(st.rsd, d),
        pickRatio: (st, d) => (st.n >= 2 && st.rsd !== null ? fmt(st.rsd, d) : "--"),
      },
      {
        title: `${labelPrefix}Maximum`,
        pick: (st, d) => fmt(st.max, d),
        pickRatio: (st, d) => (st.n > 0 && st.max !== null ? fmt(st.max, d) : "--"),
      },
      {
        title: `${labelPrefix}Minimum`,
        pick: (st, d) => fmt(st.min, d),
        pickRatio: (st, d) => (st.n > 0 && st.min !== null ? fmt(st.min, d) : "--"),
      },
      {
        title: `${labelPrefix}Standard Deviation`,
        pick: (st, d) => fmt(st.sd, d),
        pickRatio: (st, d) => (st.n >= 2 && st.sd !== null ? fmt(st.sd, d) : "--"),
      },
    ];

    const cellPad =
      colSpecs.length >= 13
        ? "px-[2px] py-[1.5px]"
        : compact
        ? "px-1 py-[1.5px]"
        : "px-1 py-0.5";

    return statDefs.map((sd, idx) => (
      <tr key={`${labelPrefix}-${idx}`} className="font-semibold bg-slate-50/70">
        {colSpecs.map((col) => {
          const alignCls =
            col.align === "center"
              ? "text-center"
              : col.align === "right"
              ? "text-right"
              : "text-left";
          let content: React.ReactNode = "";
          let extraCls = "font-mono tabular-nums";

          switch (col.key) {
            case "sampleName":
              content = sd.title;
              extraCls = "font-sans break-words";
              break;
            case "rt":
              content = sd.pick(s.rtS, 3);
              break;
            case "area":
              content = sd.pick(s.arS, sd.isRsd ? 2 : 0);
              break;
            case "assay":
              content = sd.pick(s.assayS, 2);
              break;
            case "recovery":
              content = sd.pick(s.recS, 2);
              break;
            case "height":
              content = sd.pick(s.htS, sd.isRsd ? 2 : 0);
              break;
            case "tailing":
              content = sd.pick(s.tfS, 3);
              break;
            case "plates":
              content = sd.pick(s.plS, sd.isRsd ? 2 : 0);
              break;
            case "areaPct":
              content = sd.pickRatio(s.apS, 3);
              break;
            case "resolution":
              content = s.resS.n > 0 ? sd.pickRatio(s.resS, 3) : "--";
              break;
            case "rrt":
              content = s.rrtS.n > 0 ? sd.pickRatio(s.rrtS, 3) : "--";
              break;
            default:
              content = "";
              extraCls = "font-sans";
          }

          return (
            <td key={col.key} className={`${cellPad} ${alignCls} ${extraCls}`}>
              {content}
            </td>
          );
        })}
      </tr>
    ));
  };

  const renderDataCell = (
    col: ColumnSpec,
    inj: InjectionData,
    section: SectionKey,
    _sectionCode: string,
    cellPad: string
  ) => {
    const isBlankRow = inj.isNoPeak || (inj.area !== null && Number(inj.area) === 0);
    const alignCls =
      col.align === "center"
        ? "text-center"
        : col.align === "right"
        ? "text-right"
        : "text-left";

    switch (col.key) {
      case "sampleName":
        return (
          <td key={col.key} className={`${cellPad} ${alignCls} font-sans break-words leading-tight`}>
            {inj.sampleName}
            {isBlankRow && section === "specificity" && (
              <span className="ml-1 text-[7.5px] text-slate-600 italic">
                ({inj.statusText || "Not detected at analyte RT"})
              </span>
            )}
          </td>
        );
      case "level":
        return (
          <td key={col.key} className={`${cellPad} ${alignCls} font-mono tabular-nums`}>
            {inj.levelPct ? `${inj.levelPct}%` : "--"}
          </td>
        );
      case "conc":
        return (
          <td key={col.key} className={`${cellPad} ${alignCls} font-mono tabular-nums`}>
            {inj.concUgMl !== null && inj.concUgMl !== undefined ? inj.concUgMl : "--"}
          </td>
        );
      case "spiked":
        return (
          <td key={col.key} className={`${cellPad} ${alignCls} font-mono tabular-nums`}>
            {inj.addedMg !== null && inj.addedMg !== undefined ? inj.addedMg.toFixed(2) : "--"}
          </td>
        );
      case "recovered":
        return (
          <td key={col.key} className={`${cellPad} ${alignCls} font-mono tabular-nums`}>
            {inj.recoveredMg !== null && inj.recoveredMg !== undefined
              ? inj.recoveredMg.toFixed(2)
              : "--"}
          </td>
        );
      case "sn":
        return (
          <td key={col.key} className={`${cellPad} ${alignCls} font-mono tabular-nums`}>
            {inj.snRatio !== null && inj.snRatio !== undefined ? inj.snRatio.toFixed(2) : "--"}
          </td>
        );
      case "rt":
        return (
          <td key={col.key} className={`${cellPad} ${alignCls} font-mono font-medium tabular-nums`}>
            {isBlankRow ? "--" : fmt(inj.rt, 3)}
          </td>
        );
      case "area":
        return (
          <td key={col.key} className={`${cellPad} ${alignCls} font-mono tabular-nums`}>
            {inj.area !== null && inj.area !== undefined ? fmt(inj.area, 0) : "--"}
          </td>
        );
      case "weight":
        return (
          <td key={col.key} className={`${cellPad} ${alignCls} font-mono tabular-nums`}>
            {inj.weightMg !== null && inj.weightMg !== undefined ? inj.weightMg.toFixed(2) : "--"}
          </td>
        );
      case "assay":
        return (
          <td key={col.key} className={`${cellPad} ${alignCls} font-mono tabular-nums`}>
            {inj.assayPct !== null && inj.assayPct !== undefined ? inj.assayPct.toFixed(2) : "--"}
          </td>
        );
      case "recovery":
        return (
          <td key={col.key} className={`${cellPad} ${alignCls} font-mono tabular-nums`}>
            {inj.recoveryPct !== null && inj.recoveryPct !== undefined
              ? inj.recoveryPct.toFixed(2)
              : "--"}
          </td>
        );
      case "height":
        return (
          <td key={col.key} className={`${cellPad} ${alignCls} font-mono tabular-nums`}>
            {isBlankRow
              ? "0"
              : inj.height !== null && inj.height !== undefined
              ? fmt(inj.height, 0)
              : "--"}
          </td>
        );
      case "tailing":
        return (
          <td key={col.key} className={`${cellPad} ${alignCls} font-mono tabular-nums`}>
            {isBlankRow
              ? "--"
              : inj.tailing !== null && inj.tailing !== undefined
              ? fmt(inj.tailing, 3)
              : "--"}
          </td>
        );
      case "plates":
        return (
          <td key={col.key} className={`${cellPad} ${alignCls} font-mono tabular-nums`}>
            {isBlankRow
              ? "--"
              : inj.plates !== null && inj.plates !== undefined
              ? fmt(inj.plates, 0)
              : "--"}
          </td>
        );
      case "areaPct":
        return (
          <td key={col.key} className={`${cellPad} ${alignCls} font-mono tabular-nums`}>
            {isBlankRow
              ? "0.000"
              : inj.areaPct !== null && inj.areaPct !== undefined
              ? fmt(inj.areaPct, 3)
              : "--"}
          </td>
        );
      case "resolution":
        return (
          <td key={col.key} className={`${cellPad} ${alignCls} font-mono tabular-nums`}>
            {isBlankRow ? "--" : inj.resolution || "--"}
          </td>
        );
      case "rrt":
        return (
          <td key={col.key} className={`${cellPad} ${alignCls} font-mono tabular-nums`}>
            {isBlankRow ? "--" : inj.rrt || "--"}
          </td>
        );
    }
  };

  const renderPaginatedDetectorATable = (
    payload: DataTableChunkPayload,
    compact = false
  ) => {
    const {
      ctx,
      slices,
      showCumulativeFooter,
      showLinearitySummary,
      showOverlayPlot,
      partIndex,
      totalParts,
    } = payload;
    const {
      section,
      sectionCode,
      compoundIdNum,
      compoundTitle,
      allRows,
      shouldSplitBlocks,
      colSpecs,
      overallStats,
      displayConc,
      linLevelMeans,
      linRegression,
    } = ctx;

    const totalRowCountOnPage = slices.reduce((s, sl) => s + sl.rows.length, 0);
    const isDense = colSpecs.length >= 12 || totalRowCountOnPage > 16 || compact;
    const cellPad =
      colSpecs.length >= 13
        ? "px-[2px] py-[1.5px]"
        : isDense
        ? "px-1 py-[1.5px]"
        : "px-1 py-0.5";
    const textCls =
      colSpecs.length >= 13
        ? "text-[7.5px]"
        : colSpecs.length >= 11 || isDense
        ? "text-[8.5px]"
        : "text-[9px]";

    return (
      <div
        key={`det-id-${compoundIdNum}-${compoundTitle}-p${partIndex}`}
        className={compact ? "space-y-1 mt-2" : "space-y-2 mb-2"}
      >
        <div className="flex flex-wrap items-baseline justify-between border-b border-black pb-0.5">
          <div>
            <div className="text-[11px] font-sans font-bold text-black">
              &lt;&lt; Detector A &gt;&gt;
              {totalParts > 1 && (
                <span className="ml-2 font-normal text-[9.5px] text-slate-600">
                  (Table Part {partIndex} of {totalParts})
                </span>
              )}
            </div>
            <div className="text-[10.5px] font-sans font-semibold text-black">
              ID#{compoundIdNum} Compound Name: {compoundTitle}
            </div>
          </div>
          {displayConc !== null && displayConc !== undefined && (
            <div className="text-[9.5px] font-mono text-slate-800">
              Nominal Conc.: <strong>{displayConc} mcg/ml</strong>
            </div>
          )}
        </div>

        {slices.some((s) => s.rows.length > 0) && (
          <div className="text-[8px] font-mono text-slate-700 bg-slate-50 border border-slate-300 px-1.5 py-0.5 leading-tight whitespace-nowrap overflow-x-auto">
            <strong className="font-sans text-black">Data Files: </strong>
            {(() => {
              const allSliceRows = slices.flatMap((s) => s.rows);
              if (allSliceRows.length <= 6) {
                return allSliceRows.map((r) => formatLcdName(header.baseName, sectionCode, r.no)).join(", ");
              }
              return `${formatLcdName(header.baseName, sectionCode, allSliceRows[0].no)} … ${formatLcdName(header.baseName, sectionCode, allSliceRows[allSliceRows.length - 1].no)} (${allSliceRows.length} runs)`;
            })()}
          </div>
        )}

        {showOverlayPlot && (
          <SpecificityOverlayPlot
            injections={allRows}
            runTimeMin={amvSource?.method?.runTimeMin}
          />
        )}

        {slices.length > 0 && (
          <table className={`ls-table w-full table-fixed border-collapse ${textCls} font-sans`}>
            <colgroup>
              {colSpecs.map((col) => (
                <col key={col.key} style={{ width: `${col.widthPct}%` }} />
              ))}
            </colgroup>
            <thead>
              <tr className="bg-slate-50 font-semibold">
                {colSpecs.map((col) => (
                  <th
                    key={col.key}
                    className={`${cellPad} font-semibold leading-tight ${
                      col.align === "center"
                        ? "text-center"
                        : col.align === "right"
                        ? "text-right"
                        : "text-left"
                    }`}
                  >
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {slices.map((sl, slIdx) => {
                const blkPrefix = shouldSplitBlocks ? `${sl.label} ` : "";
                return (
                  <React.Fragment key={`sl-${slIdx}-${sl.label}`}>
                    {shouldSplitBlocks && (
                      <tr className="bg-slate-100 font-bold text-black">
                        <td colSpan={colSpecs.length} className={`${cellPad} text-left`}>
                          {sl.label} (n={sl.totalBlockLen})
                          {!sl.isBlockStart && " — Continued"}
                        </td>
                      </tr>
                    )}
                    {sl.rows.map((inj, idx) => (
                      <tr key={`row-${inj.id}-${idx}`}>
                        {colSpecs.map((col) =>
                          renderDataCell(col, inj, section, sectionCode, cellPad)
                        )}
                      </tr>
                    ))}
                    {sl.isBlockEnd &&
                      section !== "linearity" &&
                      renderStatRows(blkPrefix, sl.blkStats, colSpecs, isDense)}
                  </React.Fragment>
                );
              })}

              {showCumulativeFooter &&
                renderStatRows("Cumulative ", overallStats, colSpecs, isDense)}
            </tbody>
          </table>
        )}

        {slices.length === 0 && showCumulativeFooter && (
          <table className={`ls-table w-full table-fixed border-collapse ${textCls} font-sans`}>
            <colgroup>
              {colSpecs.map((col) => (
                <col key={col.key} style={{ width: `${col.widthPct}%` }} />
              ))}
            </colgroup>
            <thead>
              <tr className="bg-slate-50 font-semibold">
                {colSpecs.map((col) => (
                  <th
                    key={col.key}
                    className={`${cellPad} font-semibold leading-tight ${
                      col.align === "center"
                        ? "text-center"
                        : col.align === "right"
                        ? "text-right"
                        : "text-left"
                    }`}
                  >
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {renderStatRows("Cumulative ", overallStats, colSpecs, isDense)}
            </tbody>
          </table>
        )}

        {showLinearitySummary && (
          <div className="border border-black p-2 bg-slate-50/70 text-[9.5px] font-sans space-y-1.5">
            {linLevelMeans.size > 0 && (
              <div className="flex flex-wrap gap-3 text-[9px] font-mono border-b border-slate-300 pb-1">
                <span className="font-sans font-bold">Level Mean Areas:</span>
                {Array.from(linLevelMeans.entries()).map(([conc, mean]) => (
                  <span key={conc}>
                    {conc} mcg/ml: <strong>{mean.toLocaleString()}</strong>
                  </span>
                ))}
              </div>
            )}
            {linRegression && (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 font-mono text-[9.5px]">
                <div>
                  <span className="font-sans text-slate-600">r: </span>
                  <strong>{linRegression.r.toFixed(5)}</strong>
                </div>
                <div>
                  <span className="font-sans text-slate-600">r²: </span>
                  <strong>{linRegression.r2.toFixed(5)}</strong>
                </div>
                <div>
                  <span className="font-sans text-slate-600">Slope: </span>
                  <strong>{linRegression.slope.toFixed(2)}</strong>
                </div>
                <div>
                  <span className="font-sans text-slate-600">y-Intercept: </span>
                  <strong>{linRegression.intercept.toFixed(2)}</strong>
                </div>
                <div>
                  <span className="font-sans text-slate-600">Residual SD: </span>
                  <strong>
                    {linRegression.residualSd !== null && linRegression.residualSd !== undefined
                      ? linRegression.residualSd.toFixed(2)
                      : "--"}
                  </strong>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="py-6 px-2 sm:px-4 max-w-5xl mx-auto space-y-6">
      {/* Control Toolbar */}
      <div className="no-print bg-white p-3 rounded-lg border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center flex-wrap gap-4 text-slate-700">
          <label className="flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showValidationSummary}
              onChange={(e) => setShowValidationSummary(e.target.checked)}
              className="rounded text-blue-600 focus:ring-0"
            />
            <span className="font-semibold text-blue-900">ICH Q2 AMV Matrix &amp; Graphs</span>
          </label>

          <label className="flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showChromEach}
              onChange={(e) => setShowChromEach(e.target.checked)}
              className="rounded text-blue-600 focus:ring-0"
            />
            <span className="font-semibold text-blue-900">1 Graph Per Page (Format)</span>
          </label>

          <label className="flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showTablePages}
              onChange={(e) => setShowTablePages(e.target.checked)}
              className="rounded text-blue-600 focus:ring-0"
            />
            <span>Group Summary Tables</span>
          </label>

          <label className="flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showSummaryGrid}
              onChange={(e) => setShowSummaryGrid(e.target.checked)}
              className="rounded text-blue-600 focus:ring-0"
            />
            <span>Summary(Compound) Grid</span>
          </label>

          <label className="flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={scannedLook}
              onChange={(e) => setScannedLook(e.target.checked)}
              className="rounded text-blue-600 focus:ring-0"
            />
            <span>Scanned Paper Look</span>
          </label>
        </div>

        <div className="flex items-center flex-wrap gap-2">
          <button
            onClick={onExportWord}
            className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded border border-slate-300 flex items-center gap-1 font-medium"
          >
            <FileText className="w-3.5 h-3.5 text-blue-700" />
            <span>Word (.doc)</span>
          </button>

          <button
            onClick={onExportExcel}
            className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded border border-slate-300 flex items-center gap-1 font-medium"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
            <span>Excel (.xlsx)</span>
          </button>

          <button
            onClick={onPrint}
            className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded border border-emerald-300 flex items-center gap-1.5 font-bold shadow-xs transition-colors cursor-pointer"
            title="Instant 0-second vector PDF via Browser Print (Save as PDF)"
          >
            <Zap className="w-3.5 h-3.5 text-emerald-600" />
            <span>Instant PDF (0s)</span>
          </button>

          <button
            onClick={onDirectPdfDownload}
            disabled={isGeneratingPdf}
            className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded flex items-center gap-1.5 font-semibold shadow-sm transition-colors cursor-pointer"
            title="Open PDF Export options & direct download"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isGeneratingPdf ? "Generating..." : "Download PDF"}</span>
          </button>
        </div>
      </div>

      {/* Pages Container */}
      <div ref={containerRef} id="reportPagesContainer" className="space-y-6">
        {showValidationSummary && (
          <>
            <div
              data-page-type="validation-verification"
              className={`report-page w-full max-w-[210mm] min-h-[296mm] mx-auto p-[10mm_12mm_16mm_12mm] bg-white text-black shadow-md border border-slate-300 relative select-none font-serif ${
                scannedLook ? "scanned-paper" : ""
              }`}
              style={{
                fontFamily: "'Times New Roman', Times, Georgia, serif",
                pageBreakAfter: "always",
                breakAfter: "page",
              }}
            >
              <div className="text-center pt-1 pb-2">
                <div className="text-[16px] font-bold tracking-tight text-black font-serif uppercase">
                  {header.company || "WESTCOAST PHARMACEUTICAL WORKS LTD."}
                </div>
                <div className="border-b border-black mt-2 mb-3 w-full"></div>
                <div className="text-center font-bold text-[14px] mb-2 text-black font-serif">
                  Analytical Method Validation (AMV) — Verification &amp; Traceability
                </div>
                <div className="grid grid-cols-2 text-[10px] font-sans border border-black p-2 mb-3 text-left bg-slate-50 gap-x-4">
                  <div>
                    <div>
                      <strong>Compound:</strong> {header.compound}
                    </div>
                    <div>
                      <strong>Report No:</strong> {header.reportNo || "--"}
                    </div>
                    <div>
                      <strong>Batch No:</strong> {header.batchNo || "--"}
                    </div>
                  </div>
                  <div>
                    <div>
                      <strong>Strength / Claim:</strong> {header.strength || "--"}
                    </div>
                    <div>
                      <strong>Analyst:</strong> {header.analyst || "--"}
                    </div>
                    <div>
                      <strong>Date:</strong> {header.date || "--"}
                    </div>
                  </div>
                </div>
              </div>

              <ValidationChecklist groups={groups} amvSource={amvSource} />
              <ConflictsDetected amvSource={amvSource} />
              <MissingData amvSource={amvSource} />

              <div className="absolute bottom-[6mm] left-[12mm] right-[12mm] flex justify-between items-center text-[9px] font-sans text-slate-700 border-t border-black pt-1">
                <span>Analytical Method Validation Verification</span>
                <span className="font-mono text-[8px] text-slate-500">Page 1 of {totalPages}</span>
              </div>
            </div>

            <div
              data-page-type="summary"
              className={`report-page w-full max-w-[210mm] min-h-[296mm] mx-auto p-[8mm_10mm_16mm_10mm] bg-white text-black shadow-md border border-slate-300 relative select-none ${
                scannedLook ? "scanned-paper" : ""
              }`}
              style={{
                fontFamily: "'Times New Roman', Times, serif",
                pageBreakAfter: "always",
                breakAfter: "page",
              }}
            >
              <div className="text-center pt-0.5 pb-1.5">
                <div className="text-[15.5px] font-bold tracking-tight text-black font-serif uppercase">
                  {header.company || "WESTCOAST PHARMACEUTICAL WORKS LTD."}
                </div>
                <div className="border-b border-black mt-1.5 mb-1.5 w-full"></div>
                <div className="text-center font-bold text-[13px] mb-1.5 text-black font-serif">
                  Method Validation Executive Matrix (ICH Q2(R1))
                </div>
              </div>

              <div id="word-executive-summary">
                <ValidationExecutiveSummary groups={groups} header={header} />
              </div>

              <div className="absolute bottom-[6mm] left-[10mm] right-[10mm] flex justify-between items-center text-[9px] font-sans text-slate-700 border-t border-slate-300 pt-1">
                <span className="font-mono text-[8px] text-slate-500">
                  Method Validation Executive Summary
                </span>
                <span className="font-mono text-[8px] text-slate-500">Page 2 of {totalPages}</span>
              </div>
            </div>
          </>
        )}

        {!pagesList.length ? (
          <div
            data-page-type="empty"
            className="report-page bg-white w-full max-w-[210mm] min-h-[296mm] mx-auto p-[8mm_10mm_16mm_10mm] shadow-md border border-slate-300 font-serif relative"
          >
            <div className="text-center border-b-[1.5px] border-black pb-2 mb-3 mt-1">
              <div className="text-[15px] font-bold">{header.company}</div>
            </div>
            <div className="py-20 text-center text-slate-400 font-sans text-xs">
              No validation groups or injections entered. Please add data in Data Entry tab or
              upload an AMV report.
            </div>
          </div>
        ) : (
          pagesList.map((pageData, pageIdx) => {
            const pageNum = leadSummaryPages + pageIdx + 1;
            const g = pageData.group;

            if (pageData.type === "single-chrom-report" && pageData.injection) {
              return (
                <SingleLabSolutionsPage
                  key={`page-${pageIdx}`}
                  injection={pageData.injection}
                  injectionIndex={pageData.injectionIndex || 0}
                  groupName={g.name}
                  sectionCode={getSectionCode(g)}
                  fixedSampleId={g.fixedSampleId}
                  header={header}
                  runTimeMin={amvSource?.method?.runTimeMin}
                  pageNum={pageNum}
                  totalPages={totalPages}
                  scannedLook={scannedLook}
                />
              );
            }

            if (pageData.type === "summary-grid") {
              return (
                <SummaryCompoundPage
                  key={`page-${pageIdx}`}
                  group={g}
                  header={header}
                  injections={pageData.injectionsChunk}
                  runTimeMin={amvSource?.method?.runTimeMin}
                  scannedLook={scannedLook}
                />
              );
            }

            return (
              <div
                key={`page-${pageIdx}`}
                data-page-type={pageData.type}
                data-group-id={g.id}
                className={`report-page w-full max-w-[210mm] min-h-[296mm] mx-auto p-[8mm_10mm_16mm_10mm] bg-white text-black shadow-md border border-slate-300 relative select-none ${
                  scannedLook ? "scanned-paper" : ""
                }`}
                style={{
                  fontFamily: "'Times New Roman', Times, serif",
                  pageBreakAfter: "always",
                }}
              >
                <div className="text-center border-b-[1.5px] border-black pb-1.5 mb-2.5 mt-0.5">
                  <div className="text-[15px] font-bold tracking-tight uppercase font-serif">
                    {header.company || "WESTCOAST PHARMACEUTICAL WORKS LTD."}
                  </div>
                </div>

                {pageData.type === "combined-2up" && (
                  <div className="space-y-3">
                    <div>
                      <div className="text-center font-serif text-[12.5px] font-bold mb-2">
                        Summary(Compound) — {g.name}
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        {(pageData.injectionsChunk || []).map((inj, injIdx) => (
                          <div key={`${inj.id}-${injIdx}`} className="bg-white">
                            <ChromatogramSvg
                              runTimeMin={amvSource?.method?.runTimeMin}
                              injection={inj}
                              compound={header.compound}
                              detector={header.detector}
                              width={340}
                              height={165}
                              small={true}
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    {renderPaginatedDetectorATable(
                      paginateCompoundContext(prepareCompoundContext(g, header))[0],
                      true
                    )}
                  </div>
                )}

                {pageData.type === "chrom-large" && (
                  <div>
                    <div className="text-center font-serif text-[12.5px] font-bold mb-3">
                      Chromatogram — {g.name}
                    </div>
                    <div className="space-y-4">
                      {(pageData.injectionsChunk || []).map((inj, injIdx) => (
                        <div key={`${inj.id}-${injIdx}`} className="bg-white">
                          <ChromatogramSvg
                            runTimeMin={amvSource?.method?.runTimeMin}
                            injection={inj}
                            compound={header.compound}
                            detector={header.detector}
                            width={640}
                            height={195}
                          />
                          <SingleInjectionTable inj={inj} compoundName={header.compound} />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {pageData.type === "data-table" && pageData.tableChunk && (
                  <div>
                    <div className="text-center font-bold text-[13px] mb-2 text-black font-serif">
                      Summary(Compound) — {g.name}
                      {pageData.tableChunk.totalParts > 1 && (
                        <span className="ml-2 text-[10.5px] font-normal text-slate-600">
                          (Part {pageData.tableChunk.partIndex} of {pageData.tableChunk.totalParts})
                        </span>
                      )}
                    </div>
                    {renderPaginatedDetectorATable(pageData.tableChunk, false)}
                  </div>
                )}

                {pageData.type === "calc-table" && (() => {
                  const sec = resolveSectionType(g);
                  const metas = g.analyteMeta && g.analyteMeta.length > 0 ? g.analyteMeta : [];
                  const isLodOnly = sec === "lod";
                  const rows =
                    metas.length > 0
                      ? metas.map((m, idx) => {
                          const spec = isLodOnly ? m.lod : (m.loq || m.lod);
                          return {
                            sr: idx + 1,
                            compound: m.compoundName,
                            method: spec?.method || "Slope / SD (ICH Q2(R1))",
                            slope: spec?.slope ?? m.regression?.slope ?? null,
                            sd: spec?.sdResponse ?? m.regression?.residualSd ?? null,
                            lodVal: m.lod?.concUgMl ?? (isLodOnly ? spec?.concUgMl : null) ?? null,
                            loqVal: m.loq?.concUgMl ?? (!isLodOnly ? spec?.concUgMl : null) ?? null,
                            pctNom: spec?.pctOfWorkingConc ?? null,
                            rsd: m.loq?.precisionRsdPct ?? null,
                            formula: isLodOnly ? "LOD = 3.3 × σ / S" : "LOQ = 10 × σ / S",
                          };
                        })
                      : [
                          {
                            sr: 1,
                            compound: header.compound || g.compound || "Analyte",
                            method: "Slope / SD (ICH Q2(R1))",
                            slope: null,
                            sd: null,
                            lodVal: isLodOnly ? g.injections[0]?.concUgMl ?? null : null,
                            loqVal: !isLodOnly ? g.injections[0]?.concUgMl ?? null : null,
                            pctNom: null,
                            rsd: null,
                            formula: isLodOnly ? "LOD = 3.3 × σ / S" : "LOQ = 10 × σ / S",
                          },
                        ];
                  return (
                    <div className="space-y-3">
                      <div className="text-center font-bold text-[13px] mb-2 text-black font-serif">
                        {g.name} — Calculation Summary (Slope / SD Method)
                      </div>
                      <div className="text-[9.5px] font-sans text-slate-700 border border-slate-300 bg-slate-50 px-2 py-1.5">
                        <strong>Note:</strong> Limits derived from Calibration Curve Slope (<em>S</em>) and Standard Deviation of Response / y-Intercept (<em>&sigma;</em>) per ICH Q2(R1) without discrete S/N chromatograms.
                      </div>
                      <table className="ls-table w-full table-fixed border-collapse text-[9px] font-sans">
                        <thead>
                          <tr className="bg-slate-100 font-bold text-black">
                            <th className="px-1.5 py-1 text-center w-[6%]">#</th>
                            <th className="px-1.5 py-1 text-left w-[20%]">Active Compound</th>
                            <th className="px-1.5 py-1 text-left w-[18%]">Method / Formula</th>
                            <th className="px-1.5 py-1 text-right w-[12%]">Slope (S)</th>
                            <th className="px-1.5 py-1 text-right w-[12%]">SD (&sigma;)</th>
                            <th className="px-1.5 py-1 text-right w-[10%]">LOD<br/>(mcg/ml)</th>
                            <th className="px-1.5 py-1 text-right w-[10%]">LOQ<br/>(mcg/ml)</th>
                            <th className="px-1.5 py-1 text-right w-[12%]">LOQ %RSD<br/>(Limit &le;5.0%)</th>
                          </tr>
                        </thead>
                        <tbody className="font-mono tabular-nums">
                          {rows.map((r) => (
                            <tr key={r.sr}>
                              <td className="px-1.5 py-1.5 text-center">{r.sr}</td>
                              <td className="px-1.5 py-1.5 text-left font-sans font-semibold break-words">{r.compound}</td>
                              <td className="px-1.5 py-1.5 text-left font-sans text-[8.5px] break-words">{r.method}</td>
                              <td className="px-1.5 py-1.5 text-right">{r.slope !== null ? r.slope.toFixed(2) : "--"}</td>
                              <td className="px-1.5 py-1.5 text-right">{r.sd !== null ? r.sd.toFixed(2) : "--"}</td>
                              <td className="px-1.5 py-1.5 text-right font-semibold">{r.lodVal !== null ? r.lodVal : "--"}</td>
                              <td className="px-1.5 py-1.5 text-right font-semibold">{r.loqVal !== null ? r.loqVal : "--"}</td>
                              <td className="px-1.5 py-1.5 text-right">{r.rsd !== null ? `${r.rsd.toFixed(2)}%` : "--"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}

                <div className="absolute bottom-[6mm] left-[10mm] right-[10mm] flex justify-between items-center border-t border-slate-300 pt-1">
                  <span className="font-mono text-[7.5px] text-slate-500 tracking-wider">
                    DRAFT, not instrument raw data
                  </span>
                  <span className="font-mono text-[8px] text-slate-500">
                    Page {pageNum} of {totalPages}
                  </span>
                </div>
              </div>
            );
          })
        )}

        {showValidationSummary && (
          <div
            data-page-type="traceability"
            className={`report-page w-full max-w-[210mm] min-h-[296mm] mx-auto p-[10mm_12mm_16mm_12mm] bg-white text-black shadow-md border border-slate-300 relative select-none font-serif ${
              scannedLook ? "scanned-paper" : ""
            }`}
            style={{
              fontFamily: "'Times New Roman', Times, Georgia, serif",
              pageBreakAfter: "auto",
            }}
          >
            <div className="text-center pt-1 pb-2">
              <div className="text-[16px] font-bold tracking-tight text-black font-serif uppercase">
                {header.company || "WESTCOAST PHARMACEUTICAL WORKS LTD."}
              </div>
              <div className="border-b border-black mt-2 mb-3 w-full"></div>
              <div className="text-center font-bold text-[14px] mb-2 text-black font-serif">
                Summary(Compound) — Traceability &amp; Principle 0 Reconciliation
              </div>
            </div>

            <TraceabilityTable groups={groups} />

            <div className="absolute bottom-[6mm] left-[12mm] right-[12mm] flex justify-between items-center text-[9px] font-sans text-slate-700 border-t border-black pt-1">
              <span>Section 5: Traceability Table (Principle 0)</span>
              <span className="font-mono text-[8px] text-slate-500">
                Page {totalPages} of {totalPages}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
