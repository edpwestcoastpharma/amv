import {
  AmvSource,
  AnalyteConfig,
  AnalyteSectionMeta,
  GroupData,
  InjectionData,
  PeakData,
  StatsResult,
} from "../types";

export function peakHeight(area: number, rtMin: number, plates: number): number {
  if (plates <= 0 || rtMin <= 0 || area <= 0) return 0;
  const halfWidthSec = rtMin * Math.sqrt(5.54 / plates) * 60;
  return area / (1.0645 * halfWidthSec);
}

export function getPeakRenderHeight(pk: PeakData, inj?: InjectionData): number {
  if (pk.height !== null && pk.height !== undefined && pk.height > 0 && pk.height < 500000) {
    return pk.height;
  }
  const hwSec = pk.renderHalfWidthSec ?? inj?.renderHalfWidthSec;
  if (hwSec && hwSec > 0.5 && pk.area > 0) {
    const calc = Math.round(pk.area / (1.0645 * hwSec));
    if (calc > 0 && calc < 500000) return calc;
  }
  const rawRt =
    pk.renderRt && pk.renderRt > 0.5
      ? pk.renderRt
      : pk.rt && pk.rt > 0.5
      ? pk.rt
      : 5.0;
  const safeRt = Math.max(2.0, rawRt);
  const pPlates =
    pk.plates && pk.plates > 0
      ? pk.plates
      : inj?.plates && inj.plates > 0
      ? inj.plates
      : 5500;
  const calc = Math.round(peakHeight(pk.area, safeRt, pPlates));
  return calc > 0 ? calc : Math.round(pk.area / 10);
}

export function calculatePeakResolution(
  rt1: number,
  rt2: number,
  plates1: number,
  plates2: number
): string {
  if (rt1 <= 0 || rt2 <= rt1 || plates1 <= 0 || plates2 <= 0) return "--";
  const w1 = (4 * rt1) / Math.sqrt(plates1);
  const w2 = (4 * rt2) / Math.sqrt(plates2);
  const denom = w1 + w2;
  if (denom <= 0) return "--";
  const rs = (2 * (rt2 - rt1)) / denom;
  return rs.toFixed(3);
}

export function normalizePeaks(peaks: PeakData[], primaryName?: string): PeakData[] {
  const valid = peaks
    .filter(
      (p) =>
        p.area > 0 &&
        !p.isNoPeak &&
        ((p.rt !== null && p.rt > 0.1) || (p.renderRt !== undefined && p.renderRt > 0.1))
    )
    .map((p, idx) => {
      const hasPrintedRt = p.rt !== null && p.rt > 0.1;
      const pPlates = p.plates && p.plates > 0 ? Math.round(p.plates) : null;
      const pTailing = p.tailing && p.tailing > 0 ? Number(p.tailing.toFixed(3)) : null;
      const safeRtForHeight =
        p.renderRt && p.renderRt > 0.5
          ? p.renderRt
          : hasPrintedRt
          ? (p.rt as number)
          : 5.0 + idx * 2.0;
      const pHeight =
        p.height && p.height > 0
          ? Math.round(p.height)
          : Math.round(peakHeight(p.area, safeRtForHeight, pPlates || 5500));
      return {
        ...p,
        rt: hasPrintedRt ? Number((p.rt as number).toFixed(3)) : null,
        renderRt: Number(safeRtForHeight.toFixed(3)),
        plates: pPlates,
        tailing: pTailing,
        height: pHeight > 0 ? pHeight : Math.round(p.area / 10),
      };
    })
    .sort((a, b) => (a.renderRt ?? 0) - (b.renderRt ?? 0));

  if (valid.length === 0) return [];

  const totalArea = valid.reduce((sum, p) => sum + p.area, 0) || 1;

  // Match primary analyte as RRT = 1.000 reference (fallback to earliest eluting peak)
  const normPrimary = primaryName?.trim().toLowerCase();
  const refPeak =
    (normPrimary
      ? valid.find(
          (p) =>
            p.compoundName.toLowerCase() === normPrimary ||
            (p.shortName && p.shortName.toLowerCase() === normPrimary) ||
            p.compoundName.toLowerCase().includes(normPrimary) ||
            normPrimary.includes(p.compoundName.toLowerCase())
        )
      : undefined) || valid[0];

  // Shared nominal half-width for chromatogram rendering when exact height & plates are absent,
  // ensuring rendered peak heights stay strictly proportional to peak area across co-eluting APIs.
  const refRenderRt = refPeak.renderRt || 5.0;
  const refPlatesForRender = refPeak.plates && refPeak.plates > 0 ? refPeak.plates : 5500;
  const sharedRenderHalfWidthSec = refRenderRt * Math.sqrt(5.54 / refPlatesForRender) * 60;

  return valid.map((p, idx) => {
    const prev = idx > 0 ? valid[idx - 1] : null;
    // Only calculate USP Resolution when BOTH adjacent peaks have printed RT and printed Plates
    const canCalcRes =
      prev !== null &&
      prev.rt !== null &&
      prev.rt > 0 &&
      p.rt !== null &&
      p.rt > 0 &&
      prev.plates !== null &&
      prev.plates > 0 &&
      p.plates !== null &&
      p.plates > 0;
    const resolution = canCalcRes
      ? calculatePeakResolution(
          prev!.rt as number,
          p.rt as number,
          prev!.plates as number,
          p.plates as number
        )
      : "--";
    const rrt =
      p === refPeak
        ? "1.000"
        : p.rt !== null && p.rt > 0 && refPeak.rt !== null && refPeak.rt > 0
        ? (p.rt / refPeak.rt).toFixed(3)
        : "--";
    const areaPct = Number(((p.area / totalArea) * 100).toFixed(3));
    return {
      ...p,
      areaPct,
      resolution,
      rrt,
      renderHalfWidthSec:
        p.height && p.height > 0 ? undefined : sharedRenderHalfWidthSec,
    };
  });
}

export function generatePeakTrace(
  peakRt: number,
  peakHeightVal: number,
  _noiseLevel: number = 0,
  tailingFactor: number = 1.0
): [number, number][] {
  const points: [number, number][] = [];
  const startT = Math.max(0, peakRt - 2);
  const endT = peakRt + 4;
  const dt = 0.05;
  const sigma = 0.16;
  const peak_uV = peakHeightVal;
  const baseline = 0.0;

  for (let t = startT; t <= endT; t += dt) {
    const dtPeak = t - peakRt;
    const effectiveSigma = dtPeak > 0 ? sigma * tailingFactor : sigma;
    const peak = peak_uV * Math.exp(-0.5 * Math.pow(dtPeak / effectiveSigma, 2));
    points.push([
      parseFloat(t.toFixed(2)),
      parseFloat((baseline + Math.max(0, peak)).toFixed(3)),
    ]);
  }
  return points;
}

export function calculateStats(injections: InjectionData[]): StatsResult {
  const validInjections = injections.filter(
    (i) => i.area !== null && i.area > 0 && i.rt !== null && i.rt > 0 && !i.isNoPeak
  );
  const n = validInjections.length;
  if (n === 0) return { n: 0, avg: null, rsd: null, max: null, min: null, sd: null };

  const areas = validInjections.map((i) => i.area as number);
  const sum = areas.reduce((a, b) => a + b, 0);
  const avg = sum / n;
  const max = Math.max(...areas);
  const min = Math.min(...areas);

  if (n === 1) return { n, avg, rsd: null, max, min, sd: null };

  const sumSq = areas.reduce((acc, val) => acc + Math.pow(val - avg, 2), 0);
  const sd = Math.sqrt(sumSq / (n - 1));
  const rsd = (sd / avg) * 100;

  return { n, avg, rsd, max, min, sd };
}

export function yAxis(maxHeight: number) {
  const top = Math.ceil((maxHeight * 1.25) / 1000) * 1000;
  return { max: top, gridlines: [-top / 4, 0, top / 4, top / 2, (3 * top) / 4, top] };
}

// Non-monotonic deterministic distribution with exact sample mean and %RSD
function generateAreasForRsd(n: number, mean: number, targetRsdPct: number): number[] {
  if (n <= 1 || targetRsdPct === 0) return Array(n).fill(Math.round(mean));
  const targetSd = (mean * targetRsdPct) / 100;

  // Deterministic non-monotonic z-scores (oscillates naturally rather than climbing monotonically)
  const raw = Array.from({ length: n }, (_, i) => {
    const sign = i % 2 === 0 ? 1 : -1;
    return sign * (1 + ((i * 7 + 3) % Math.max(2, n))) * Math.cos(i * 1.3 + 0.5);
  });
  const rawMean = raw.reduce((a, b) => a + b, 0) / n;
  const centered = raw.map((x) => x - rawMean);
  const rawVar = centered.reduce((a, b) => a + b * b, 0) / (n - 1);
  const rawSd = Math.sqrt(rawVar) || 1;
  const scale = targetSd / rawSd;
  return centered.map((x) => Math.max(1, Math.round(mean + x * scale)));
}

function seededDrift(seedStr: string, maxDrift: number): number {
  let hash = 0;
  for (let i = 0; i < seedStr.length; i++) {
    hash = (Math.imul(31, hash) + seedStr.charCodeAt(i)) | 0;
  }
  const random = (Math.abs(hash) % 1000) / 1000;
  return maxDrift * (random * 2 - 1);
}

interface ResolvedAnalyteMeta {
  index: number;
  name: string;
  shortName: string;
  rtMin: number | null;
  renderRt: number;
  hasPrintedRt: boolean;
  basePlates: number | null;
  baseTailing: number | null;
  stdArea: number;
  workingConcUgMl: number;
  config: AnalyteConfig;
}

function detectMultiAnalytes(source: AmvSource): AnalyteConfig[] {
  if (source.analytes && source.analytes.length >= 2) return source.analytes;

  const textToScan = `${source.product?.name || ""} ${source.headerInfo?.testParameter || ""} ${source.product?.labelClaim || ""}`;
  const isTripleVal =
    /amlodipine/i.test(textToScan) &&
    /valsartan/i.test(textToScan) &&
    /hydrochloro|hctz/i.test(textToScan);

  if (isTripleVal) {
    return [
      { name: "Amlodipine", shortName: "Amlodipine", rtMin: 5.0, workingConcUgMl: 10 },
      { name: "Valsartan", shortName: "Valsartan", rtMin: 7.0, workingConcUgMl: 80 },
      { name: "Hydrochlorothiazide", shortName: "Hydrochlorothiazide", rtMin: 9.0, workingConcUgMl: 25 },
    ];
  }

  const isTripleOlme =
    /hctz|hydrochloro/i.test(textToScan) &&
    /amlodipine/i.test(textToScan) &&
    /olmesartan/i.test(textToScan);
  if (isTripleOlme) {
    return [
      { name: "Hydrochlorothiazide", shortName: "HCTZ", rtMin: 2.30, workingConcUgMl: 25 },
      { name: "Amlodipine Besylate", shortName: "Amlodipine", rtMin: 4.28, workingConcUgMl: 10 },
      { name: "Olmesartan Medoxomil", shortName: "Olmesartan", rtMin: 6.72, workingConcUgMl: 80 },
    ];
  }

  if (textToScan.includes("+") || /,\s*.*and/i.test(textToScan)) {
    const rawTokens = textToScan
      .replace(/\s*(tablets?|capsules?|oral\s+solution|injection|suspension|syrup|bp|usp|ep|ip|pm).*$/i, "")
      .split(/[\+&,]|\sand\s/i)
      .map((t) => t.replace(/[\d\.]+\s*(mg|ml|mcg|g)/gi, "").trim())
      .filter((t) => t.length >= 3 && !/tablets?|capsules?|solution|assay/i.test(t));
    if (rawTokens.length >= 2) {
      const defaultSpread = [5.0, 7.0, 9.0, 11.0];
      return rawTokens.map((name, idx) => ({
        name,
        shortName: name.split(" ")[0],
        rtMin: defaultSpread[idx] ?? (5.0 + idx * 2.0),
      }));
    }
  }

  return source.analytes || [];
}

function buildAnalyteMetas(
  source: AmvSource,
  primaryStdArea: number
): ResolvedAnalyteMeta[] {
  const analytesToUse = detectMultiAnalytes(source);
  if (!analytesToUse || analytesToUse.length === 0) return [];
  const defaultPlates =
    source.sst?.find((s) => s.plates && s.plates > 0)?.plates ?? null;
  const defaultTailing =
    source.sst?.find((s) => s.tailing && s.tailing > 0)?.tailing ?? null;
  const defaultConc = source.method?.workingConcUgMl || 100;

  const defaultRtSpread = [5.0, 7.0, 9.0, 11.0];

  return analytesToUse.map((a, idx) => {
    const sstArr = a.sst || [];
    const firstValidPlate = sstArr.find((x) => x.plates && x.plates > 0)?.plates ?? null;
    const firstValidTail = sstArr.find((x) => x.tailing && x.tailing > 0)?.tailing ?? null;
    const basePlates = firstValidPlate ?? (idx === 0 ? defaultPlates : null);
    const baseTailing = firstValidTail ?? (idx === 0 ? defaultTailing : null);

    let stdArea = primaryStdArea;
    if (sstArr.length > 0) {
      stdArea = sstArr.reduce((s, item) => s + (item.area || 0), 0) / sstArr.length;
    } else if (a.linearity && a.linearity.length > 0) {
      const l100 =
        a.linearity.find((l) => l.levelPct === 100) ||
        a.linearity[Math.floor(a.linearity.length / 2)];
      if (l100) {
        stdArea =
          l100.meanArea ||
          l100.area ||
          (l100.areas && l100.areas.length
            ? l100.areas.reduce((x, y) => x + y, 0) / l100.areas.length
            : primaryStdArea);
      }
    }

    const printedRt =
      a.rtMin !== undefined && a.rtMin !== null && a.rtMin > 0.5
        ? a.rtMin
        : idx === 0 && source.analyteRtMin && source.analyteRtMin > 0.5
        ? source.analyteRtMin
        : sstArr.find((x) => x.rt && x.rt > 0.5)?.rt ?? null;
    const hasPrintedRt = printedRt !== null && printedRt > 0.5;
    const renderRt = hasPrintedRt
      ? (printedRt as number)
      : (defaultRtSpread[idx] ?? (5.0 + idx * 2.0));

    // Preserve clean compound name
    const fullName = a.name.trim();
    const shortName = a.shortName?.trim() || fullName;

    return {
      index: idx,
      name: fullName,
      shortName,
      rtMin: printedRt,
      renderRt,
      hasPrintedRt,
      basePlates,
      baseTailing,
      stdArea: Math.round(stdArea),
      workingConcUgMl: a.workingConcUgMl || defaultConc,
      config: a,
    };
  });
}

type ExpandedLinRow = {
  levelPct: number;
  concUgMl: number;
  area: number;
  meanArea: number;
  replicateNo: number;
  totalReplicates: number;
  rt?: number | null;
  height?: number | null;
  tailing?: number | null;
  plates?: number | null;
  sampleName?: string;
};

function expandLinearityRows(
  rawList: NonNullable<AmvSource["linearity"]>
): ExpandedLinRow[] {
  const expanded: ExpandedLinRow[] = [];
  rawList.forEach((l) => {
    if (l.areas && l.areas.length > 0) {
      const mean =
        l.meanArea && l.meanArea > 0
          ? l.meanArea
          : Math.round(l.areas.reduce((s, a) => s + a, 0) / l.areas.length);
      l.areas.forEach((repArea, rIdx) => {
        expanded.push({
          levelPct: l.levelPct,
          concUgMl: l.concUgMl,
          area: Math.round(repArea),
          meanArea: Math.round(mean),
          replicateNo: rIdx + 1,
          totalReplicates: l.areas!.length,
          rt: l.rt,
          height: l.height,
          tailing: l.tailing,
          plates: l.plates,
          sampleName:
            l.sampleName ||
            `Linearity ${l.levelPct}% (${l.concUgMl} mcg/ml) - Inj ${rIdx + 1}`,
        });
      });
    } else {
      const val = l.area && l.area > 0 ? l.area : l.meanArea || 0;
      const sameLevelCount = rawList.filter((x) => x.levelPct === l.levelPct).length;
      const sameLevelIdx = rawList
        .filter((x) => x.levelPct === l.levelPct)
        .indexOf(l);
      const levelMean =
        l.meanArea && l.meanArea > 0
          ? l.meanArea
          : Math.round(
              rawList
                .filter((x) => x.levelPct === l.levelPct)
                .reduce((s, x) => s + (x.area || x.meanArea || 0), 0) /
                Math.max(1, sameLevelCount)
            );
      expanded.push({
        levelPct: l.levelPct,
        concUgMl: l.concUgMl,
        area: Math.round(val),
        meanArea: Math.round(levelMean),
        replicateNo: l.replicateNo || sameLevelIdx + 1,
        totalReplicates: sameLevelCount,
        rt: l.rt,
        height: l.height,
        tailing: l.tailing,
        plates: l.plates,
        sampleName:
          l.sampleName ||
          (sameLevelCount > 1
            ? `Linearity ${l.levelPct}% (${l.concUgMl} mcg/ml) - Inj ${
                l.replicateNo || sameLevelIdx + 1
              }`
            : `Linearity Level ${l.levelPct}% (${l.concUgMl} mcg/ml)`),
      });
    }
  });
  return expanded;
}

type ExpandedRangeRow = {
  levelPct?: number;
  concUgMl?: number;
  levelPpm?: number;
  setNo?: number;
  replicateNo?: number;
  sampleId?: string;
  sampleName?: string;
  area: number;
  rt?: number | null;
  height?: number | null;
  tailing?: number | null;
  plates?: number | null;
};

function expandRangeRows(
  rawList: NonNullable<AmvSource["range"]> | undefined,
  workingConcUgMl?: number
): ExpandedRangeRow[] {
  if (!rawList || rawList.length === 0) return [];
  const expanded: ExpandedRangeRow[] = [];
  rawList.forEach((r) => {
    const resolvedConc =
      r.concUgMl !== undefined && r.concUgMl !== null && r.concUgMl > 0
        ? r.concUgMl
        : r.levelPpm !== undefined && r.levelPpm !== null && r.levelPpm > 0
        ? r.levelPpm
        : r.levelPct && workingConcUgMl
        ? Number(((workingConcUgMl * r.levelPct) / 100).toFixed(4))
        : undefined;

    if (r.areas && r.areas.length > 0) {
      r.areas.forEach((repArea, rIdx) => {
        const repNo = rIdx + 1;
        const setSuffix = r.setNo ? `Set ${r.setNo} ` : "";
        const lvlLabel = r.levelPct ? `${r.levelPct}%` : resolvedConc ? `${resolvedConc} mcg/ml` : "Range";
        expanded.push({
          levelPct: r.levelPct,
          concUgMl: resolvedConc,
          levelPpm: r.levelPpm ?? resolvedConc,
          setNo: r.setNo,
          replicateNo: repNo,
          sampleId: r.sampleId || `RNG-${r.levelPct || "LVL"}-S${r.setNo || 1}-R${repNo}`,
          sampleName: r.sampleName || `Range ${lvlLabel} ${setSuffix}Inj ${repNo}`,
          area: Math.round(repArea),
          rt: r.rt,
          height: r.height,
          tailing: r.tailing,
          plates: r.plates,
        });
      });
    } else if (r.area !== undefined && r.area !== null && r.area > 0) {
      expanded.push({
        levelPct: r.levelPct,
        concUgMl: resolvedConc,
        levelPpm: r.levelPpm ?? resolvedConc,
        setNo: r.setNo,
        replicateNo: r.replicateNo,
        sampleId: r.sampleId,
        sampleName: r.sampleName,
        area: Math.round(r.area),
        rt: r.rt,
        height: r.height,
        tailing: r.tailing,
        plates: r.plates,
      });
    }
  });
  return expanded;
}

function computeResidualSd(
  pts: { concUgMl: number; area: number }[],
  slope: number,
  intercept: number
): number | null {
  if (pts.length <= 2) return null;
  const sse = pts.reduce((sum, p) => {
    const pred = slope * p.concUgMl + intercept;
    return sum + Math.pow(p.area - pred, 2);
  }, 0);
  return Math.sqrt(sse / (pts.length - 2));
}

export function processAmvSource(source: AmvSource): GroupData[] {
  if (!source) return [];
  const groups: GroupData[] = [];

  const primaryPrintedRt: number =
    (source.analyteRtMin !== undefined && source.analyteRtMin !== null && source.analyteRtMin > 0
      ? source.analyteRtMin
      : source.analytes?.[0]?.rtMin !== undefined &&
        source.analytes?.[0]?.rtMin !== null &&
        (source.analytes[0].rtMin as number) > 0
      ? (source.analytes[0].rtMin as number)
      : source.sst?.find((s) => s.rt && s.rt > 0)?.rt) ?? 4.520;

  const hasPrimaryPrintedRt = source.analyteRtMin !== undefined && source.analyteRtMin !== null && source.analyteRtMin > 0;
  const primaryRenderRt = primaryPrintedRt;

  const basePlates: number =
    source.sst?.find((s) => s.plates && s.plates > 0)?.plates ??
    source.analytes?.[0]?.sst?.find((s) => s.plates && s.plates > 0)?.plates ??
    5500;
  const baseTailing: number =
    source.sst?.find((s) => s.tailing && s.tailing > 0)?.tailing ??
    source.analytes?.[0]?.sst?.find((s) => s.tailing && s.tailing > 0)?.tailing ??
    1.050;

  // Determine safe base standard area
  let stdArea = 1000000;
  if (source.sst && source.sst.length > 0) {
    stdArea = source.sst.reduce((a, b) => a + (b.area || 0), 0) / source.sst.length;
  } else if (source.linearity && source.linearity.length > 0) {
    const l100 =
      source.linearity.find((l) => l.levelPct === 100) ||
      source.linearity[Math.floor(source.linearity.length / 2)];
    if (l100) {
      stdArea =
        l100.meanArea ||
        l100.area ||
        (l100.areas && l100.areas.length
          ? l100.areas.reduce((x, y) => x + y, 0) / l100.areas.length
          : 1000000);
    }
  } else if (source.analytes?.[0]?.sst && source.analytes[0].sst.length > 0) {
    const s0 = source.analytes[0].sst;
    stdArea = s0.reduce((a, b) => a + (b.area || 0), 0) / s0.length;
  }

  const analyteMetas = buildAnalyteMetas(source, stdArea);
  const isMultiAnalyte = analyteMetas.length >= 2;
  const primaryAnalyteName = analyteMetas[0]?.name || source.product.name;

  // Unified RT resolution across all analytes & sections: robust defaults when report omits RT
  const resolveRtPair = (
    explicitRt: number | null | undefined,
    printedBaseRt: number | null | undefined,
    renderBaseRt: number,
    seedKey: string,
    mode: "fixed" | "sst" | "ip" | "rob" = "fixed",
    robInfo?: { condition: string }
  ): { rt: number | null; renderRt: number } => {
    if (explicitRt !== undefined && explicitRt !== null && explicitRt > 0.1) {
      const rounded = Number(explicitRt.toFixed(3));
      return { rt: rounded, renderRt: rounded };
    }
    const hasPrinted = printedBaseRt !== undefined && printedBaseRt !== null && printedBaseRt > 0.1;
    const baseForRender = hasPrinted ? (printedBaseRt as number) : (renderBaseRt > 0.1 ? renderBaseRt : 5.0);

    let val = baseForRender;
    if (mode === "sst") {
      val = baseForRender + seededDrift(seedKey, 0.02);
    } else if (mode === "ip") {
      val = baseForRender + seededDrift(seedKey, 0.03);
    } else if (mode === "rob" && robInfo) {
      const lc = robInfo.condition.toLowerCase();
      if (lc.includes("flow")) {
        const match = lc.match(/([0-9.]+)\s*ml/);
        if (match && source.method.flowRate) {
          val = baseForRender * (source.method.flowRate / parseFloat(match[1]));
        } else if (lc.includes("-") || lc.includes("low")) {
          val = baseForRender * 1.1;
        } else if (lc.includes("+") || lc.includes("high")) {
          val = baseForRender * 0.9;
        }
      } else if (lc.includes("temp") || lc.includes("column") || lc.includes("°c")) {
        const match = lc.match(/([0-9.]+)\s*°?c/);
        if (match && source.method.columnTempC) {
          val = baseForRender * (1 - 0.015 * (parseFloat(match[1]) - source.method.columnTempC));
        } else if (lc.includes("-") || lc.includes("low")) {
          val = baseForRender * 1.04;
        } else if (lc.includes("+") || lc.includes("high")) {
          val = baseForRender * 0.96;
        }
      } else if (lc.includes("organic") || lc.includes("ph") || lc.includes("buffer")) {
        if (lc.includes("-") || lc.includes("low")) val = baseForRender * 1.03;
        else if (lc.includes("+") || lc.includes("high")) val = baseForRender * 0.97;
      }
      val = val + seededDrift(seedKey, 0.015);
    } else {
      val = baseForRender + seededDrift(seedKey, 0.01);
    }
    const roundedRender = Number(val.toFixed(3));
    const roundedRt = hasPrinted ? Number((printedBaseRt as number).toFixed(3)) : null;
    return { rt: roundedRt, renderRt: roundedRender };
  };

  const buildSectionAnalyteMeta = (): AnalyteSectionMeta[] | undefined => {
    if (!isMultiAnalyte) {
      const reg = source.regression;
      const linPts = source.linearity
        ? expandLinearityRows(source.linearity).map((x) => ({
            concUgMl: x.concUgMl,
            area: x.area,
          }))
        : [];
      const resSd =
        reg && (reg.residualSd ?? computeResidualSd(linPts, reg.slope, reg.intercept));
      return [
        {
          compoundName: source.product.name,
          concUgMl: source.method?.workingConcUgMl ?? null,
          rtMin: primaryPrintedRt,
          hasPrintedRt: hasPrimaryPrintedRt,
          regression: reg ? { ...reg, residualSd: resSd } : null,
          lod: source.lod || null,
          loq: source.loq || null,
        },
      ];
    }
    return analyteMetas.map((m, idx) => {
      const reg = m.config.regression || (idx === 0 ? source.regression : null);
      const linPts = m.config.linearity
        ? expandLinearityRows(m.config.linearity).map((x) => ({
            concUgMl: x.concUgMl,
            area: x.area,
          }))
        : [];
      const resSd = reg
        ? reg.residualSd ?? computeResidualSd(linPts, reg.slope, reg.intercept)
        : null;
      return {
        compoundName: m.name,
        shortName: m.shortName,
        concUgMl: m.workingConcUgMl,
        rtMin: m.rtMin,
        hasPrintedRt: m.hasPrintedRt,
        regression: reg ? { ...reg, residualSd: resSd } : null,
        lod: m.config.lod || (idx === 0 ? source.lod || null : null),
        loq: m.config.loq || (idx === 0 ? source.loq || null : null),
      };
    });
  };

  // Helper to resolve height cleanly with robust defaults when plates or explicit height are omitted
  const resolveSingleHeight = (
    area: number,
    printedRt: number | null | undefined,
    renderRtVal: number,
    plates: number | null | undefined,
    explicitHeight?: number | null
  ): { height: number; renderHalfWidthSec?: number } => {
    if (explicitHeight !== undefined && explicitHeight !== null && explicitHeight > 0) {
      return { height: Math.round(explicitHeight) };
    }
    const rTime = Math.max(2.0, renderRtVal && renderRtVal > 0.5 ? renderRtVal : 5.0);
    const pCount = plates && plates > 0 ? plates : 5500;
    const calcH = peakHeight(area, rTime, pCount);
    return { height: Math.round(calcH > 0 ? calcH : area / 10) };
  };

  // Helper to attach multi-analyte peaks for a given scale factor or section extractor
  const makeMultiPeaks = (
    scaleFactor: number,
    seedKey: string,
    selector?: (meta: ResolvedAnalyteMeta) => Partial<PeakData> | null,
    rtMode: "fixed" | "sst" | "ip" | "rob" = "fixed",
    robInfo?: { condition: string }
  ): PeakData[] | undefined => {
    if (!isMultiAnalyte) return undefined;

    const rawPeaks: PeakData[] = analyteMetas.map((meta) => {
      const picked = selector ? selector(meta) : null;
      let pArea = 0;
      if (picked && (picked.isNoPeak || picked.area === 0)) {
        pArea = 0;
      } else if (picked && picked.area !== undefined && picked.area !== null) {
        pArea = Number(picked.area);
      } else {
        pArea = Math.round(meta.stdArea * scaleFactor);
      }
      const pPlates =
        picked?.plates !== undefined
          ? picked.plates
          : meta.basePlates;
      const pTailing =
        picked?.tailing !== undefined
          ? picked.tailing
          : meta.baseTailing;

      const rtInfo = resolveRtPair(
        picked?.rt,
        meta.rtMin,
        meta.renderRt,
        `${seedKey}_${meta.name}`,
        rtMode,
        robInfo
      );

      if (rtMode === "rob" && robInfo && !picked?.area && robInfo.condition.toLowerCase().includes("flow")) {
        const match = robInfo.condition.toLowerCase().match(/([0-9.]+)\s*ml/);
        if (match && source.method.flowRate) {
          pArea = Math.round(pArea * (source.method.flowRate / parseFloat(match[1])));
        }
      }

      const pHeight =
        picked?.height && picked.height > 0
          ? Math.round(picked.height)
          : pArea > 0
          ? resolveSingleHeight(pArea, rtInfo.rt, rtInfo.renderRt, pPlates).height
          : 0;

      return {
        ...(picked || {}),
        compoundName: meta.name,
        shortName: meta.shortName,
        rt: rtInfo.rt,
        renderRt: rtInfo.renderRt,
        area: Math.round(pArea),
        height: pHeight,
        tailing: pTailing !== null && pTailing !== undefined ? Number(pTailing.toFixed(3)) : null,
        plates: pPlates !== null && pPlates !== undefined ? Math.round(pPlates) : null,
      };
    });

    return normalizePeaks(rawPeaks, primaryAnalyteName);
  };

  const sectionAnalyteMeta = buildSectionAnalyteMeta();

  // 1. System Suitability
  const rawSstList =
    source.sst && source.sst.length > 0 ? source.sst : analyteMetas[0]?.config.sst || [];
  const ssInjections: InjectionData[] = rawSstList.map((s, i) => {
    const rtInfo = resolveRtPair(s.rt, primaryPrintedRt, primaryRenderRt, `${s.area}_${i}`, "sst");
    const injPlates = s.plates !== undefined ? s.plates : basePlates;
    const injTailing = s.tailing !== undefined ? s.tailing : baseTailing;
    const hInfo = resolveSingleHeight(s.area, rtInfo.rt, rtInfo.renderRt, injPlates, s.height);

    const peaks = makeMultiPeaks(
      1.0,
      `sst_${i}`,
      (meta) => {
        const row = meta.config.sst?.[i];
        if (!row) return null;
        return {
          sampleName: row.sampleName,
          rt: row.rt ?? null,
          area: row.area,
          height: row.height ?? null,
          tailing: row.tailing !== undefined ? row.tailing : meta.baseTailing,
          plates: row.plates !== undefined ? row.plates : meta.basePlates,
        };
      },
      "sst"
    );

    return {
      id: `sst_${i}`,
      _traceability: { rule: "R1", sourceSection: "System Suitability" },
      no: String(i + 1).padStart(2, "0"),
      sampleName: s.sampleName || `Std Inj ${i + 1}`,
      sampleId: `STD-${i + 1}`,
      compoundName: isMultiAnalyte ? analyteMetas.map((m) => m.name).join(" + ") : undefined,
      rt: rtInfo.rt,
      renderRt: rtInfo.renderRt,
      area: s.area,
      height: hInfo.height,
      renderHalfWidthSec: hInfo.renderHalfWidthSec,
      tailing: injTailing,
      plates: injPlates,
      areaPct: 100.0,
      resolution: "--",
      rrt: "1.000",
      concUgMl: source.method?.workingConcUgMl ?? null,
      peaks,
      _trace: peaks
        ? undefined
        : generatePeakTrace(
            rtInfo.renderRt,
            hInfo.height ?? Math.round(peakHeight(s.area, rtInfo.renderRt, injPlates || 5500)),
            0,
            injTailing || 1.08
          ),
    };
  });
  if (ssInjections.length > 0) {
    groups.push({
      id: "grp_sst",
      name: "System Suitability",
      sectionType: "sst",
      analyteMeta: sectionAnalyteMeta,
      injections: ssInjections,
    });
  }

  // 2. Specificity
  let specInjections: InjectionData[] = [];
  const rawSpecList =
    source.specificityInjections && source.specificityInjections.length > 0
      ? source.specificityInjections
      : analyteMetas[0]?.config.specificity && analyteMetas[0].config.specificity.length > 0
      ? analyteMetas[0].config.specificity
      : null;

  if (rawSpecList && rawSpecList.length > 0) {
    specInjections = rawSpecList.map((sp, i) => {
      const spPeaks = "peaks" in sp ? (sp.peaks as PeakData[] | undefined) : undefined;
      const isBlank =
        sp.isNoPeak ||
        /blank|placebo|diluent|no[ _-]?peak/i.test(sp.sampleName) ||
        (sp.area === 0 && (!spPeaks || spPeaks.length === 0));
      const rtInfo = isBlank
        ? { rt: null, renderRt: primaryRenderRt }
        : resolveRtPair(sp.rt, primaryPrintedRt, primaryRenderRt, `spec_${i}`, "fixed");
      const injArea = isBlank ? 0 : sp.area || stdArea;
      const injPlates = isBlank ? null : sp.plates !== undefined ? sp.plates : basePlates;
      const injTailing = isBlank ? null : sp.tailing !== undefined ? sp.tailing : baseTailing;
      const hInfo = isBlank
        ? { height: 0 }
        : resolveSingleHeight(injArea, rtInfo.rt, rtInfo.renderRt, injPlates, sp.height);

      let peaks: PeakData[] | undefined;
      if (!isBlank) {
        if (isMultiAnalyte) {
          peaks = makeMultiPeaks(
            1.0,
            `spec_${i}`,
            (meta) => {
              const matchedPeak = spPeaks?.find(
                (p) =>
                  p.compoundName.toLowerCase() === meta.name.toLowerCase() ||
                  (p.shortName && p.shortName.toLowerCase() === meta.shortName.toLowerCase())
              );
              if (matchedPeak) return matchedPeak;
              const mRow =
                meta.config.specificity?.find(
                  (r) => r.sampleName.toLowerCase() === sp.sampleName.toLowerCase()
                ) || meta.config.specificity?.[i];
              if (mRow && (mRow.isNoPeak || mRow.area === 0)) return null;
              return {
                sampleName: mRow?.sampleName || sp.sampleName,
                rt: mRow?.rt ?? null,
                area: mRow?.area && mRow.area > 0 ? mRow.area : meta.stdArea,
                height: mRow?.height ?? null,
                tailing: mRow && mRow.tailing !== undefined ? mRow.tailing : meta.baseTailing,
                plates: mRow && mRow.plates !== undefined ? mRow.plates : meta.basePlates,
              };
            },
            "fixed"
          );
        } else if (spPeaks && spPeaks.length > 0) {
          peaks = normalizePeaks(spPeaks, primaryAnalyteName);
        }
      }

      return {
        id: `spec_${i}`,
        _traceability: { rule: isBlank ? "R7" : "R1", sourceSection: "Specificity" },
        no: String(i + 1).padStart(2, "0"),
        sampleName: sp.sampleName,
        sampleId: `SPEC-${i + 1}`,
        rt: rtInfo.rt,
        renderRt: rtInfo.renderRt,
        area: injArea,
        height: hInfo.height,
        renderHalfWidthSec: hInfo.renderHalfWidthSec,
        tailing: injTailing,
        plates: injPlates,
        areaPct: isBlank ? 0 : 100.0,
        resolution: "--",
        rrt: isBlank ? "--" : "1.000",
        statusText: isBlank
          ? sp.statusText || "Not detected at analyte RT"
          : sp.statusText,
        isNoPeak: isBlank,
        peaks,
        _trace:
          isBlank || peaks
            ? undefined
            : generatePeakTrace(
                rtInfo.renderRt,
                hInfo.height ?? Math.round(peakHeight(injArea, rtInfo.renderRt, injPlates || 5500)),
                0,
                injTailing || 1.08
              ),
      };
    });

    // If extracted Specificity only listed Blank/Placebo rows, ensure Standard Solution reference row is included
    const hasNonBlankSpec = specInjections.some((s) => !s.isNoPeak && (s.area || 0) > 0);
    if (!hasNonBlankSpec && stdArea > 0) {
      const stdPeaks = makeMultiPeaks(1.0, "spec_std_ref", undefined, "fixed");
      const hStdRef = resolveSingleHeight(stdArea, primaryPrintedRt, primaryRenderRt, basePlates);
      specInjections.push({
        id: "spec_std_ref",
        _traceability: { rule: "R1", sourceSection: "Specificity (Standard Reference)" },
        no: String(specInjections.length + 1).padStart(2, "0"),
        sampleName: "Standard Solution (100%)",
        sampleId: "STD-100",
        rt: primaryPrintedRt,
        renderRt: primaryRenderRt,
        area: Math.round(stdArea),
        height: hStdRef.height,
        renderHalfWidthSec: hStdRef.renderHalfWidthSec,
        tailing: baseTailing,
        plates: basePlates,
        areaPct: 100.0,
        resolution: "--",
        rrt: "1.000",
        isNoPeak: false,
        peaks: stdPeaks,
        _trace: stdPeaks
          ? undefined
          : generatePeakTrace(
              primaryRenderRt,
              hStdRef.height ?? Math.round(peakHeight(stdArea, primaryRenderRt, basePlates || 5500)),
              0,
              baseTailing || 1.08
            ),
      });
    }
  } else if (source.hasSpecificity || (source.degradation && source.degradation.length > 0)) {
    const stdPeaks = makeMultiPeaks(1.0, "spec_std", undefined, "fixed");
    const splPeaks = makeMultiPeaks(0.998, "spec_spl", undefined, "fixed");
    const hInfoStd = resolveSingleHeight(stdArea, primaryPrintedRt, primaryRenderRt, basePlates);

    specInjections = [
      {
        id: "spec_1",
        _traceability: { rule: "R7", sourceSection: "Specificity" },
        no: "01",
        sampleName: "Diluent / Blank",
        sampleId: "BLK-01",
        rt: null,
        area: 0,
        height: 0,
        tailing: null,
        plates: null,
        areaPct: 0,
        resolution: "--",
        rrt: "--",
        statusText: "Not detected at analyte RT",
        isNoPeak: true,
      },
      {
        id: "spec_2",
        _traceability: { rule: "R7", sourceSection: "Specificity" },
        no: "02",
        sampleName: "Placebo 1",
        sampleId: "PLC-01",
        rt: null,
        area: 0,
        height: 0,
        tailing: null,
        plates: null,
        areaPct: 0,
        resolution: "--",
        rrt: "--",
        statusText: "Not detected at analyte RT",
        isNoPeak: true,
      },
      {
        id: "spec_3",
        _traceability: { rule: "R7", sourceSection: "Specificity" },
        no: "03",
        sampleName: "Placebo 2",
        sampleId: "PLC-02",
        rt: null,
        area: 0,
        height: 0,
        tailing: null,
        plates: null,
        areaPct: 0,
        resolution: "--",
        rrt: "--",
        statusText: "Not detected at analyte RT",
        isNoPeak: true,
      },
      {
        id: "spec_4",
        _traceability: { rule: "R7", sourceSection: "Specificity" },
        no: "04",
        sampleName: "Placebo 3",
        sampleId: "PLC-03",
        rt: null,
        area: 0,
        height: 0,
        tailing: null,
        plates: null,
        areaPct: 0,
        resolution: "--",
        rrt: "--",
        statusText: "Not detected at analyte RT",
        isNoPeak: true,
      },
      {
        id: "spec_5",
        _traceability: { rule: "R1", sourceSection: "Specificity (Standard)" },
        no: "05",
        sampleName: "Standard Solution (100%)",
        sampleId: "STD-100",
        rt: primaryPrintedRt,
        renderRt: primaryRenderRt,
        area: stdArea,
        height: hInfoStd.height,
        renderHalfWidthSec: hInfoStd.renderHalfWidthSec,
        tailing: baseTailing,
        plates: basePlates,
        areaPct: 100.0,
        resolution: "--",
        rrt: "1.000",
        peaks: stdPeaks,
        _trace: stdPeaks
          ? undefined
          : generatePeakTrace(
              primaryRenderRt,
              hInfoStd.height ?? Math.round(peakHeight(stdArea, primaryRenderRt, basePlates || 5500)),
              0,
              baseTailing || 1.08
            ),
      },
      {
        id: "spec_6",
        _traceability: { rule: "R1", sourceSection: "Specificity (Sample)" },
        no: "06",
        sampleName: "As-Is Sample",
        sampleId: "SPL-100",
        rt: primaryPrintedRt,
        renderRt: primaryRenderRt,
        area: stdArea,
        height: hInfoStd.height,
        renderHalfWidthSec: hInfoStd.renderHalfWidthSec,
        tailing: baseTailing,
        plates: basePlates,
        areaPct: 100.0,
        resolution: "--",
        rrt: "1.000",
        peaks: splPeaks,
        _trace: splPeaks
          ? undefined
          : generatePeakTrace(
              primaryRenderRt,
              hInfoStd.height ?? Math.round(peakHeight(stdArea, primaryRenderRt, basePlates || 5500)),
              0,
              baseTailing || 1.08
            ),
      },
    ];
  }

  if (source.degradation) {
    source.degradation.forEach((deg, i) => {
      const analyteArea = deg.analyteArea || Math.round(stdArea * (deg.remainingPct / 100));
      const degradantArea = deg.degradantArea || Math.round(stdArea - analyteArea);
      const degradantRt = deg.degradantRt || Number((primaryRenderRt * deg.degradantRrt).toFixed(3));
      const degradantPlates = basePlates ? Math.round(basePlates * 0.95) : 5500;
      const degradantHeight = Math.round(
        peakHeight(degradantArea, degradantRt, degradantPlates)
      );
      const hInfo = resolveSingleHeight(analyteArea, primaryPrintedRt, primaryRenderRt, basePlates);
      const degPeaks = makeMultiPeaks(deg.remainingPct / 100, `spec_deg_${i}`, undefined, "fixed");

      specInjections.push({
        id: `spec_deg_${i}`,
        _traceability: { rule: "R5", sourceSection: "Forced Degradation" },
        no: String(specInjections.length + 1).padStart(2, "0"),
        sampleName: deg.condition,
        sampleId: `DEG-${i + 1}`,
        rt: primaryPrintedRt,
        renderRt: primaryRenderRt,
        area: analyteArea,
        height: hInfo.height,
        renderHalfWidthSec: hInfo.renderHalfWidthSec,
        tailing: baseTailing,
        plates: basePlates,
        areaPct: Number(deg.remainingPct.toFixed(3)),
        resolution: hasPrimaryPrintedRt && basePlates ? calculatePeakResolution(degradantRt, primaryRenderRt, degradantPlates, basePlates) : "--",
        rrt: "1.000",
        peaks: degPeaks,
        degradantInfo: {
          condition: deg.condition,
          remainingPct: deg.remainingPct,
          degradantRrt: deg.degradantRrt,
          degradantRt,
          degradantArea,
          degradantHeight,
          degradantPlates,
          degradantTailing: 1.08,
          resolution: hasPrimaryPrintedRt && basePlates ? calculatePeakResolution(degradantRt, primaryRenderRt, degradantPlates, basePlates) : "--",
        },
      });
    });
  }
  if (specInjections.length > 0) {
    groups.push({
      id: "grp_spec",
      name: "Specificity & Degradation",
      sectionType: "specificity",
      analyteMeta: sectionAnalyteMeta,
      injections: specInjections,
    });
  }

  // 3. Linearity (expand replicate areas so 5 levels × 3 replicates = 15 rows!)
  const rawLinList =
    source.linearity && source.linearity.length > 0
      ? source.linearity
      : analyteMetas[0]?.config.linearity || [];
  const expandedLin = expandLinearityRows(rawLinList);
  const expandedAnalyteLins = analyteMetas.map((m) =>
    m.config.linearity ? expandLinearityRows(m.config.linearity) : []
  );

  const linInjections: InjectionData[] = expandedLin.map((l, i) => {
    const injArea = l.area;
    const rtInfo = resolveRtPair(l.rt, primaryPrintedRt, primaryRenderRt, `lin_${i}`, "fixed");
    const injPlates = l.plates !== undefined ? l.plates : basePlates;
    const injTailing = l.tailing !== undefined ? l.tailing : baseTailing;
    const hInfo = resolveSingleHeight(injArea, rtInfo.rt, rtInfo.renderRt, injPlates, l.height);

    const peaks = makeMultiPeaks(
      (l.levelPct || 100) / 100,
      `lin_${i}`,
      (meta) => {
        const mExp = expandedAnalyteLins[meta.index];
        const row =
          mExp[i] ||
          mExp.find(
            (item) => item.levelPct === l.levelPct && item.replicateNo === l.replicateNo
          ) ||
          mExp.find((item) => item.levelPct === l.levelPct);
        if (!row) return null;
        return {
          sampleName: row.sampleName,
          rt: row.rt ?? null,
          area: row.area,
          height: row.height ?? null,
          tailing: row.tailing !== undefined ? row.tailing : meta.baseTailing,
          plates: row.plates !== undefined ? row.plates : meta.basePlates,
          concUgMl: row.concUgMl,
          levelPct: row.levelPct,
          blockLabel: `${row.levelPct}%`,
        };
      },
      "fixed"
    );

    return {
      id: `lin_${i}`,
      _traceability: { rule: "R1", sourceSection: "Linearity and Range" },
      no: String(i + 1).padStart(2, "0"),
      sampleName: l.sampleName || `Linearity Level ${l.levelPct}%`,
      sampleId: `LIN-${l.levelPct}-${l.replicateNo}`,
      rt: rtInfo.rt,
      renderRt: rtInfo.renderRt,
      area: injArea,
      height: hInfo.height,
      renderHalfWidthSec: hInfo.renderHalfWidthSec,
      tailing: injTailing,
      plates: injPlates,
      areaPct: 100.0,
      resolution: "--",
      rrt: "1.000",
      concUgMl: l.concUgMl,
      levelPct: l.levelPct,
      blockLabel: `${l.levelPct}%`,
      peaks,
      _trace: peaks
        ? undefined
        : generatePeakTrace(
            rtInfo.renderRt,
            hInfo.height ?? Math.round(peakHeight(injArea, rtInfo.renderRt, injPlates || 5500)),
            0,
            injTailing || 1.08
          ),
    };
  });
  if (linInjections.length > 0) {
    groups.push({
      id: "grp_lin",
      name: "Linearity",
      kind: "Linearity",
      sectionType: "linearity",
      analyteMeta: sectionAnalyteMeta,
      injections: linInjections,
    });
  }

  // 3b. Range (per-level blocks e.g. 80% and 120%, preserving ALL sets × replicates & per-analyte conc)
  const expandedSourceRange = expandRangeRows(source.range, source.method?.workingConcUgMl);
  const expandedAnalyteRanges = analyteMetas.map((m) =>
    expandRangeRows(m.config.range, m.workingConcUgMl)
  );
  const longestAnalyteRange = expandedAnalyteRanges.reduce(
    (best, cur) => (cur.length > best.length ? cur : best),
    [] as ExpandedRangeRow[]
  );
  const rawRangeRows =
    expandedSourceRange.length >= longestAnalyteRange.length && expandedSourceRange.length > 0
      ? expandedSourceRange
      : longestAnalyteRange.length > 0
      ? longestAnalyteRange
      : expandedSourceRange;

  const rangeItems: ExpandedRangeRow[] =
    rawRangeRows.length > 0
      ? rawRangeRows
      : expandedLin.map((l) => {
          const ppmVal =
            l.concUgMl ||
            (source.method?.workingConcUgMl
              ? (source.method.workingConcUgMl * (l.levelPct || 100)) / 100
              : l.levelPct);
          return {
            levelPct: l.levelPct,
            concUgMl: l.concUgMl,
            levelPpm: ppmVal,
            replicateNo: l.replicateNo,
            sampleId: `RANGE-${l.levelPct}-${l.replicateNo}`,
            sampleName: l.sampleName
              ? l.sampleName.replace(/linearity/i, "Range")
              : `Range ${l.levelPct}% (${ppmVal} mcg/ml)`,
            area: l.area,
            rt: l.rt,
            tailing: l.tailing,
            plates: l.plates,
          };
        });

  if (rangeItems.length > 0) {
    const rangeInjections: InjectionData[] = rangeItems.map((r, i) => {
      const rtInfo = resolveRtPair(r.rt, primaryPrintedRt, primaryRenderRt, `range_${i}`, "fixed");
      const injPlates = r.plates !== undefined ? r.plates : basePlates;
      const injTailing = r.tailing !== undefined ? r.tailing : baseTailing;
      const hInfo = resolveSingleHeight(r.area, rtInfo.rt, rtInfo.renderRt, injPlates, r.height);

      const lvlBlock =
        r.levelPct !== undefined
          ? `Level ${r.levelPct}%`
          : r.levelPpm !== undefined
          ? `${r.levelPpm} ppm`
          : r.concUgMl !== undefined
          ? `${r.concUgMl} mcg/ml`
          : "Range";

      const sampleName =
        r.sampleName ||
        (r.sampleId
          ? `${r.sampleId} (${lvlBlock})`
          : `Range ${lvlBlock} - Inj ${r.replicateNo || i + 1}`);
      const scalePct = r.levelPct ? r.levelPct / 100 : stdArea > 0 ? r.area / stdArea : 1.0;

      const peaks = makeMultiPeaks(
        scalePct,
        `range_${i}`,
        (meta) => {
          const mRange = expandedAnalyteRanges[meta.index];
          const fallbackConc =
            r.levelPct && meta.workingConcUgMl
              ? Number(((meta.workingConcUgMl * r.levelPct) / 100).toFixed(4))
              : null;
          if (mRange && mRange.length > 0) {
            const row =
              mRange[i] ||
              mRange.find(
                (x) =>
                  (r.levelPct === undefined || x.levelPct === r.levelPct) &&
                  (r.setNo === undefined || x.setNo === r.setNo) &&
                  (r.replicateNo === undefined || x.replicateNo === r.replicateNo)
              );
            if (row) {
              const rowConc =
                row.concUgMl ??
                row.levelPpm ??
                (row.levelPct && meta.workingConcUgMl
                  ? Number(((meta.workingConcUgMl * row.levelPct) / 100).toFixed(4))
                  : fallbackConc);
              return {
                sampleName: row.sampleName,
                rt: row.rt ?? null,
                area: row.area,
                height: row.height ?? null,
                tailing: row.tailing !== undefined ? row.tailing : meta.baseTailing,
                plates: row.plates !== undefined ? row.plates : meta.basePlates,
                concUgMl: rowConc,
                levelPct: row.levelPct ?? r.levelPct ?? null,
                blockLabel:
                  row.levelPct !== undefined
                    ? `Level ${row.levelPct}%`
                    : rowConc !== null
                    ? `${rowConc} mcg/ml`
                    : lvlBlock,
              };
            }
          }
          return {
            concUgMl: fallbackConc,
            levelPct: r.levelPct ?? null,
            blockLabel: lvlBlock,
          };
        },
        "fixed"
      );

      return {
        id: `range_${i}`,
        _traceability: { rule: "R1", sourceSection: "Range" },
        no: String(i + 1).padStart(2, "0"),
        sampleName,
        sampleId: r.sampleId || `RANGE-${i + 1}`,
        rt: rtInfo.rt,
        renderRt: rtInfo.renderRt,
        area: r.area,
        height: hInfo.height,
        renderHalfWidthSec: hInfo.renderHalfWidthSec,
        tailing: injTailing,
        plates: injPlates,
        areaPct: 100.0,
        resolution: "--",
        rrt: "1.000",
        concUgMl: r.concUgMl ?? r.levelPpm ?? null,
        levelPct: r.levelPct ?? null,
        blockLabel: lvlBlock,
        peaks,
        _trace: peaks
          ? undefined
          : generatePeakTrace(
              rtInfo.renderRt,
              hInfo.height ?? Math.round(peakHeight(r.area, rtInfo.renderRt, injPlates || 5500)),
              0,
              injTailing || 1.08
            ),
      };
    });
    if (rangeInjections.length > 0) {
      groups.push({
        id: "grp_range",
        name: "Range",
        kind: "Range",
        sectionType: "range",
        analyteMeta: sectionAnalyteMeta,
        injections: rangeInjections,
      });
    }
  }

  // 4. Accuracy / Recovery (unified group with per-level blocks & spiked/recovered/% columns)
  const rawAccList =
    source.accuracy && source.accuracy.length > 0
      ? source.accuracy
      : analyteMetas[0]?.config.accuracy || [];
  const accInjections: InjectionData[] = [];
  rawAccList.forEach((a, i) => {
    const level = a.levelPct;
    const sameLevelRows = rawAccList.filter((x) => x.levelPct === level);
    const levelIdx = sameLevelRows.indexOf(a);
    const nominalConc = (level / 100) * source.method.workingConcUgMl;
    const conc = a.addedMg > 0 ? (a.recoveredMg / a.addedMg) * nominalConc : nominalConc;
    const calculatedArea = Math.round(
      source.regression
        ? source.regression.slope * conc + source.regression.intercept
        : stdArea * (conc / source.method.workingConcUgMl)
    );
    const area = a.area !== undefined && a.area !== null && a.area > 0 ? a.area : calculatedArea;
    const rtInfo = resolveRtPair(a.rt, primaryPrintedRt, primaryRenderRt, `acc_${level}_${i}`, "fixed");
    const injPlates = a.plates !== undefined ? a.plates : basePlates;
    const injTailing = a.tailing !== undefined ? a.tailing : baseTailing;
    const hInfo = resolveSingleHeight(area, rtInfo.rt, rtInfo.renderRt, injPlates, a.height);

    const scaleFactor = (level / 100) * ((a.recoveryPct || 100) / 100);
    const peaks = makeMultiPeaks(
      scaleFactor,
      `acc_${level}_${levelIdx}`,
      (meta) => {
        const metaLevelRows =
          meta.config.accuracy?.filter((item) => item.levelPct === level) || [];
        const row = metaLevelRows[levelIdx] || meta.config.accuracy?.[i];
        if (!row) return null;
        const mConc = (row.levelPct / 100) * meta.workingConcUgMl;
        const actualConc = row.addedMg > 0 ? (row.recoveredMg / row.addedMg) * mConc : mConc;
        const mArea =
          row.area && row.area > 0
            ? row.area
            : meta.config.regression
            ? Math.round(
                meta.config.regression.slope * actualConc + meta.config.regression.intercept
              )
            : Math.round(
                meta.stdArea * (row.levelPct / 100) * ((row.recoveryPct || 100) / 100)
              );
        return {
          sampleName: row.sampleName,
          rt: row.rt ?? null,
          area: mArea,
          height: row.height ?? null,
          tailing: row.tailing !== undefined ? row.tailing : meta.baseTailing,
          plates: row.plates !== undefined ? row.plates : meta.basePlates,
          levelPct: row.levelPct,
          addedMg: row.addedMg,
          recoveredMg: row.recoveredMg,
          recoveryPct: row.recoveryPct,
          blockLabel: `${row.levelPct}%`,
        };
      },
      "fixed"
    );

    accInjections.push({
      id: `acc_${level}_${i}`,
      _traceability: { rule: a.area ? "R1" : "R3", sourceSection: "Accuracy / Recovery" },
      no: String(i + 1).padStart(2, "0"),
      sampleName: a.sampleName || `Accuracy ${a.levelPct}% Prep ${levelIdx + 1}`,
      sampleId: `ACC-${level}-${levelIdx + 1}`,
      rt: rtInfo.rt,
      renderRt: rtInfo.renderRt,
      area,
      height: hInfo.height,
      renderHalfWidthSec: hInfo.renderHalfWidthSec,
      tailing: injTailing,
      plates: injPlates,
      areaPct: 100.0,
      resolution: "--",
      rrt: "1.000",
      levelPct: a.levelPct,
      addedMg: a.addedMg,
      recoveredMg: a.recoveredMg,
      recoveryPct: a.recoveryPct,
      blockLabel: `${a.levelPct}%`,
      peaks,
      _trace: peaks
        ? undefined
        : generatePeakTrace(
            rtInfo.renderRt,
            hInfo.height ?? Math.round(peakHeight(area, rtInfo.renderRt, injPlates || 5500)),
            0,
            injTailing || 1.08
          ),
    });
  });
  if (accInjections.length > 0) {
    groups.push({
      id: "grp_acc",
      name: "Accuracy / Recovery",
      kind: "Accuracy",
      sectionType: "accuracy",
      analyteMeta: sectionAnalyteMeta,
      injections: accInjections,
    });
  }

  // 5. Method Precision
  const rawMpList =
    source.methodPrec && source.methodPrec.length > 0
      ? source.methodPrec
      : analyteMetas[0]?.config.methodPrec || [];
  const mpInjections: InjectionData[] = rawMpList.map((m, i) => {
    const area =
      m.area !== undefined && m.area !== null && m.area > 0
        ? m.area
        : Math.round(stdArea * (m.assayPct / 100));
    const rtInfo = resolveRtPair(m.rt, primaryPrintedRt, primaryRenderRt, `mp_${i}`, "fixed");
    const injPlates = m.plates !== undefined ? m.plates : basePlates;
    const injTailing = m.tailing !== undefined ? m.tailing : baseTailing;
    const hInfo = resolveSingleHeight(area, rtInfo.rt, rtInfo.renderRt, injPlates, m.height);

    const peaks = makeMultiPeaks(
      (m.assayPct || 100) / 100,
      `mp_${i}`,
      (meta) => {
        const row = meta.config.methodPrec?.[i];
        if (!row) return null;
        const mArea =
          row.area && row.area > 0 ? row.area : Math.round(meta.stdArea * (row.assayPct / 100));
        return {
          sampleName: row.sampleName,
          rt: row.rt ?? null,
          area: mArea,
          height: row.height ?? null,
          tailing: row.tailing !== undefined ? row.tailing : meta.baseTailing,
          plates: row.plates !== undefined ? row.plates : meta.basePlates,
          weightMg: row.weightMg ?? null,
          assayPct: row.assayPct,
        };
      },
      "fixed"
    );

    return {
      id: `mp_${i}`,
      _traceability: { rule: m.area ? "R1" : "R2", sourceSection: "Method Precision" },
      no: String(i + 1).padStart(2, "0"),
      sampleName: m.sampleName || `Preparation ${i + 1}`,
      sampleId: `MP-${i + 1}`,
      rt: rtInfo.rt,
      renderRt: rtInfo.renderRt,
      area,
      height: hInfo.height,
      renderHalfWidthSec: hInfo.renderHalfWidthSec,
      tailing: injTailing,
      plates: injPlates,
      areaPct: 100.0,
      resolution: "--",
      rrt: "1.000",
      weightMg: m.weightMg ?? null,
      assayPct: m.assayPct,
      peaks,
      _trace: peaks
        ? undefined
        : generatePeakTrace(
            rtInfo.renderRt,
            hInfo.height ?? Math.round(peakHeight(area, rtInfo.renderRt, injPlates || 5500)),
            0,
            injTailing || 1.08
          ),
    };
  });
  if (mpInjections.length > 0) {
    groups.push({
      id: "grp_mp",
      name: "Method Precision",
      kind: "Precision",
      sectionType: "methodPrec",
      analyteMeta: sectionAnalyteMeta,
      injections: mpInjections,
    });
  }

  // 6. Intermediate Precision (Analyst-1 + Analyst-2 for cumulative n=12)
  const rawAnalyst1List =
    source.analyst1Prec && source.analyst1Prec.length > 0
      ? source.analyst1Prec
      : analyteMetas[0]?.config.analyst1Prec && analyteMetas[0].config.analyst1Prec.length > 0
      ? analyteMetas[0].config.analyst1Prec
      : [];
  const rawAnalyst2List =
    source.intermPrec && source.intermPrec.length > 0
      ? source.intermPrec
      : analyteMetas[0]?.config.intermPrec || [];

  const ipHasBothInsideInterm = rawAnalyst2List.some((r) =>
    /analyst[-_\s]*1|set[-_\s]*1/i.test(r.sampleName || "")
  );

  // If analyst1Prec wasn't extracted separately and intermPrec only has Analyst-2 (n<=6),
  // reuse Method Precision (Analyst-1) so cumulative n=12 comparison is complete.
  const effectiveA1List =
    rawAnalyst1List.length > 0
      ? rawAnalyst1List
      : !ipHasBothInsideInterm && rawAnalyst2List.length > 0 && rawMpList.length > 0
      ? rawMpList
      : [];

  const combinedIpItems = [
    ...effectiveA1List.map((m, idx) => ({
      ...m,
      _analyst: "Analyst-1" as const,
      _localIdx: idx,
      _fromA1: true,
    })),
    ...rawAnalyst2List.map((m, idx) => ({
      ...m,
      _analyst: /analyst[-_\s]*1|set[-_\s]*1/i.test(m.sampleName || "")
        ? ("Analyst-1" as const)
        : ("Analyst-2" as const),
      _localIdx: idx,
      _fromA1: false,
    })),
  ];

  const ipInjections: InjectionData[] = combinedIpItems.map((m, i) => {
    const area =
      m.area !== undefined && m.area !== null && m.area > 0
        ? m.area
        : Math.round(stdArea * (m.assayPct / 100));
    const rtInfo = resolveRtPair(
      m.rt,
      primaryPrintedRt,
      primaryRenderRt,
      `${m.assayPct}_${i}`,
      m._analyst === "Analyst-1" ? "fixed" : "ip"
    );
    const injPlates = m.plates !== undefined ? m.plates : basePlates;
    const injTailing = m.tailing !== undefined ? m.tailing : baseTailing;
    const hInfo = resolveSingleHeight(area, rtInfo.rt, rtInfo.renderRt, injPlates, m.height);

    const peaks = makeMultiPeaks(
      (m.assayPct || 100) / 100,
      `ip_${i}`,
      (meta) => {
        const list = m._fromA1
          ? meta.config.analyst1Prec && meta.config.analyst1Prec.length > 0
            ? meta.config.analyst1Prec
            : meta.config.methodPrec
          : meta.config.intermPrec;
        const row = list?.[m._localIdx];
        if (!row) return null;
        const mArea =
          row.area && row.area > 0
            ? row.area
            : Math.round(meta.stdArea * (row.assayPct / 100));
        return {
          sampleName: row.sampleName,
          rt: row.rt ?? null,
          area: mArea,
          height: row.height ?? null,
          tailing: row.tailing !== undefined ? row.tailing : meta.baseTailing,
          plates: row.plates !== undefined ? row.plates : meta.basePlates,
          weightMg: row.weightMg ?? null,
          assayPct: row.assayPct,
          analystLabel: m._analyst,
          blockLabel: m._analyst,
        };
      },
      m._analyst === "Analyst-1" ? "fixed" : "ip"
    );

    return {
      id: `ip_${i}`,
      _traceability: { rule: m.area ? "R1" : "R2", sourceSection: "Intermediate Precision" },
      no: String(i + 1).padStart(2, "0"),
      sampleName: m.sampleName || `${m._analyst} Prep ${m._localIdx + 1}`,
      sampleId: `IP-${i + 1}`,
      rt: rtInfo.rt,
      renderRt: rtInfo.renderRt,
      area,
      height: hInfo.height,
      renderHalfWidthSec: hInfo.renderHalfWidthSec,
      tailing: injTailing,
      plates: injPlates,
      areaPct: 100.0,
      resolution: "--",
      rrt: "1.000",
      weightMg: m.weightMg ?? null,
      assayPct: m.assayPct,
      analystLabel: m._analyst,
      blockLabel: m._analyst,
      peaks,
      _trace: peaks
        ? undefined
        : generatePeakTrace(
            rtInfo.renderRt,
            hInfo.height ?? Math.round(peakHeight(area, rtInfo.renderRt, injPlates || 5500)),
            0,
            injTailing || 1.08
          ),
    };
  });
  if (ipInjections.length > 0) {
    groups.push({
      id: "grp_ip",
      name: "Intermediate Precision",
      kind: "Intermediate Precision",
      sectionType: "intermPrec",
      analyteMeta: sectionAnalyteMeta,
      injections: ipInjections,
    });
  }

  // 7. Robustness
  const robInjections: InjectionData[] = [];
  const rawRobList =
    source.robustness && source.robustness.length > 0
      ? source.robustness
      : analyteMetas[0]?.config.robustness || [];
  rawRobList.forEach((r, i) => {
    if (r.injections && r.injections.length > 0) {
      r.injections.forEach((rinj, j) => {
        const rtInfo = resolveRtPair(
          rinj.rt ?? r.rt,
          primaryPrintedRt,
          primaryRenderRt,
          `rob_${i}_${j}`,
          "rob",
          { condition: r.condition }
        );
        const injArea = rinj.area;
        const injPlates =
          rinj.plates !== undefined
            ? rinj.plates
            : r.plates !== undefined
            ? r.plates
            : basePlates;
        const injTailing =
          rinj.tailing !== undefined
            ? rinj.tailing
            : r.tailing !== undefined
            ? r.tailing
            : baseTailing;
        const hInfo = resolveSingleHeight(injArea, rtInfo.rt, rtInfo.renderRt, injPlates, rinj.height);

        const peaks = makeMultiPeaks(
          stdArea > 0 ? injArea / stdArea : 1.0,
          `rob_${i}_${j}`,
          (meta) => {
            const cond = meta.config.robustness?.[i];
            const sub = cond?.injections?.[j];
            if (!sub && !cond) return null;
            return {
              sampleName: sub?.sampleName,
              rt: sub?.rt ?? cond?.rt ?? null,
              area: sub?.area || cond?.meanArea,
              height: sub?.height ?? null,
              tailing: sub?.tailing !== undefined ? sub.tailing : cond?.tailing ?? meta.baseTailing,
              plates: sub?.plates !== undefined ? sub.plates : cond?.plates ?? meta.basePlates,
              blockLabel: cond?.condition || r.condition,
            };
          },
          "rob",
          { condition: r.condition }
        );

        robInjections.push({
          id: `rob_${i}_${j}`,
          _traceability: { rule: "R1", sourceSection: "Robustness" },
          no: String(robInjections.length + 1).padStart(2, "0"),
          sampleName: rinj.sampleName || `${r.condition} - Inj ${j + 1}`,
          sampleId: `ROB-${i + 1}-${j + 1}`,
          rt: rtInfo.rt,
          renderRt: rtInfo.renderRt,
          area: injArea,
          height: hInfo.height,
          renderHalfWidthSec: hInfo.renderHalfWidthSec,
          tailing: injTailing,
          plates: injPlates,
          areaPct: 100.0,
          resolution: "--",
          rrt: "1.000",
          blockLabel: r.condition,
          peaks,
          _trace: peaks
            ? undefined
            : generatePeakTrace(
                rtInfo.renderRt,
                hInfo.height ?? Math.round(peakHeight(injArea, rtInfo.renderRt, injPlates || 5500)),
                0,
                injTailing || 1.08
              ),
        });
      });
    } else {
      let robMeanArea = r.meanArea || stdArea;
      const lc = r.condition.toLowerCase();
      if (lc.includes("flow") && !r.meanArea) {
        const match = lc.match(/([0-9.]+)\s*ml/);
        if (match && source.method.flowRate) {
          robMeanArea = stdArea * (source.method.flowRate / parseFloat(match[1]));
        } else if (lc.includes("-") || lc.includes("low")) {
          robMeanArea = stdArea * 1.1;
        } else if (lc.includes("+") || lc.includes("high")) {
          robMeanArea = stdArea * 0.9;
        }
      }

      const nInj = r.n || 5;
      const areas = generateAreasForRsd(nInj, robMeanArea, r.rsdPct || 0);
      const rPlates = r.plates !== undefined ? r.plates : basePlates;
      const rTailing = r.tailing !== undefined ? r.tailing : baseTailing;

      for (let j = 0; j < nInj; j++) {
        const area = areas[j];
        const rtInfo = resolveRtPair(
          r.rt,
          primaryPrintedRt,
          primaryRenderRt,
          `${r.condition}_${j}`,
          "rob",
          { condition: r.condition }
        );
        const hInfo = resolveSingleHeight(area, rtInfo.rt, rtInfo.renderRt, rPlates);

        const peaks = makeMultiPeaks(
          stdArea > 0 ? area / stdArea : 1.0,
          `rob_${i}_${j}`,
          (meta) => {
            const cond = meta.config.robustness?.[i];
            if (!cond) return null;
            const cMean = cond.meanArea || meta.stdArea;
            const cAreas = generateAreasForRsd(cond.n || nInj, cMean, cond.rsdPct ?? r.rsdPct ?? 0);
            return {
              rt: cond.rt ?? null,
              area: cAreas[j] || cMean,
              tailing: cond.tailing !== undefined ? cond.tailing : meta.baseTailing,
              plates: cond.plates !== undefined ? cond.plates : meta.basePlates,
              blockLabel: cond.condition || r.condition,
            };
          },
          "rob",
          { condition: r.condition }
        );

        robInjections.push({
          id: `rob_${i}_${j}`,
          _traceability: { rule: "R6", sourceSection: "Robustness" },
          no: String(robInjections.length + 1).padStart(2, "0"),
          sampleName: `${r.condition} - Inj ${j + 1}`,
          sampleId: `ROB-${i + 1}-${j + 1}`,
          rt: rtInfo.rt,
          renderRt: rtInfo.renderRt,
          area,
          height: hInfo.height,
          renderHalfWidthSec: hInfo.renderHalfWidthSec,
          tailing: rTailing,
          plates: rPlates,
          areaPct: 100.0,
          resolution: "--",
          rrt: "1.000",
          blockLabel: r.condition,
          peaks,
          _trace: peaks
            ? undefined
            : generatePeakTrace(
                rtInfo.renderRt,
                hInfo.height ?? Math.round(peakHeight(area, rtInfo.renderRt, rPlates || 5500)),
                0,
                rTailing || 1.08
              ),
        });
      }
    }
  });
  if (robInjections.length > 0) {
    groups.push({
      id: "grp_rob",
      name: "Robustness",
      sectionType: "robustness",
      analyteMeta: sectionAnalyteMeta,
      injections: robInjections,
    });
  }

  // 8. Solution Stability (combined across timepoints in a single Solution Stability group)
  const rawStabList =
    source.stability && source.stability.length > 0
      ? source.stability
      : analyteMetas[0]?.config.stability || [];
  const stabInjections: InjectionData[] = [];
  rawStabList.forEach((s, i) => {
    const stdAreaLocal = s.stdArea || Math.round(stdArea * (1 - s.diffPct / 100));
    const splAreaLocal = s.splArea || Math.round(stdArea * (1 - s.diffPct / 100));
    const stdRtInfo = resolveRtPair(s.stdRt, primaryPrintedRt, primaryRenderRt, `stab_${i}_std`, "fixed");
    const splRtInfo = resolveRtPair(s.splRt, primaryPrintedRt, primaryRenderRt, `stab_${i}_spl`, "fixed");
    const stabPlates = s.plates !== undefined ? s.plates : basePlates;
    const stabTailing = s.tailing !== undefined ? s.tailing : baseTailing;
    const hStd = resolveSingleHeight(stdAreaLocal, stdRtInfo.rt, stdRtInfo.renderRt, stabPlates);

    const stdPeaks = makeMultiPeaks(
      1 - s.diffPct / 100,
      `stab_${i}_std`,
      (meta) => {
        const row = meta.config.stability?.[i];
        if (!row) return null;
        return {
          rt: row.stdRt ?? null,
          area: row.stdArea || Math.round(meta.stdArea * (1 - row.diffPct / 100)),
          tailing: row.tailing !== undefined ? row.tailing : meta.baseTailing,
          plates: row.plates !== undefined ? row.plates : meta.basePlates,
          blockLabel: `${row.hours} hr`,
        };
      },
      "fixed"
    );

    stabInjections.push({
      id: `stab_${i}_std`,
      _traceability: { rule: "R8", sourceSection: "Solution Stability" },
      no: String(stabInjections.length + 1).padStart(2, "0"),
      sampleName: `Stability Std ${s.hours} hr`,
      sampleId: `STAB-STD-${s.hours}H`,
      rt: stdRtInfo.rt,
      renderRt: stdRtInfo.renderRt,
      area: stdAreaLocal,
      height: hStd.height,
      renderHalfWidthSec: hStd.renderHalfWidthSec,
      tailing: stabTailing,
      plates: stabPlates,
      areaPct: 100.0,
      resolution: "--",
      rrt: "1.000",
      blockLabel: `${s.hours} hr`,
      peaks: stdPeaks,
      _trace: stdPeaks
        ? undefined
        : generatePeakTrace(
            stdRtInfo.renderRt,
            hStd.height ?? Math.round(peakHeight(stdAreaLocal, stdRtInfo.renderRt, stabPlates || 5500)),
            0,
            stabTailing || 1.08
          ),
    });

    if (s.splArea > 0) {
      const hSpl = resolveSingleHeight(splAreaLocal, splRtInfo.rt, splRtInfo.renderRt, stabPlates);
      const splPeaks = makeMultiPeaks(
        1 - s.diffPct / 100,
        `stab_${i}_spl`,
        (meta) => {
          const row = meta.config.stability?.[i];
          if (!row) return null;
          return {
            rt: row.splRt ?? row.stdRt ?? null,
            area: row.splArea || row.stdArea || Math.round(meta.stdArea * (1 - row.diffPct / 100)),
            tailing: row.tailing !== undefined ? row.tailing : meta.baseTailing,
            plates: row.plates !== undefined ? row.plates : meta.basePlates,
            blockLabel: `${row.hours} hr`,
          };
        },
        "fixed"
      );

      stabInjections.push({
        id: `stab_${i}_spl`,
        _traceability: { rule: "R8", sourceSection: "Solution Stability" },
        no: String(stabInjections.length + 1).padStart(2, "0"),
        sampleName: `Stability Spl ${s.hours} hr`,
        sampleId: `STAB-SPL-${s.hours}H`,
        rt: splRtInfo.rt,
        renderRt: splRtInfo.renderRt,
        area: splAreaLocal,
        height: hSpl.height,
        renderHalfWidthSec: hSpl.renderHalfWidthSec,
        tailing: stabTailing,
        plates: stabPlates,
        areaPct: 100.0,
        resolution: "--",
        rrt: "1.000",
        blockLabel: `${s.hours} hr`,
        peaks: splPeaks,
        _trace: splPeaks
          ? undefined
          : generatePeakTrace(
              splRtInfo.renderRt,
              hSpl.height ?? Math.round(peakHeight(splAreaLocal, splRtInfo.renderRt, stabPlates || 5500)),
              0,
              stabTailing || 1.08
            ),
      });
    }
  });
  if (stabInjections.length > 0) {
    groups.push({
      id: "grp_stab",
      name: "Solution Stability",
      sectionType: "stability",
      analyteMeta: sectionAnalyteMeta,
      injections: stabInjections,
    });
  }

  // 9. Limit of Detection (LOD) — support ALL compounds & Slope/SD calculation-only mode
  const primaryLod = source.lod || analyteMetas.find((m) => m.config.lod)?.config.lod;
  const anyLodExists = Boolean(primaryLod) || analyteMetas.some((m) => Boolean(m.config.lod));
  if (anyLodExists && primaryLod) {
    const hasMeasuredLodArea =
      (primaryLod.area !== undefined && primaryLod.area !== null && primaryLod.area > 0) ||
      analyteMetas.some((m) => m.config.lod?.area && m.config.lod.area > 0);
    const isLodCalcOnly =
      !hasMeasuredLodArea ||
      /slope|sd|sigma|calc/i.test(primaryLod.method || "");

    const lodAreaVal = primaryLod.area && primaryLod.area > 0 ? primaryLod.area : 0;
    const lodRtInfo = resolveRtPair(primaryLod.rt, primaryPrintedRt, primaryRenderRt, "lod_01", "fixed");
    const hLod =
      lodAreaVal > 0
        ? resolveSingleHeight(lodAreaVal, lodRtInfo.rt, lodRtInfo.renderRt, basePlates, primaryLod.height)
        : { height: null };

    const lodPeaks = isMultiAnalyte && !isLodCalcOnly
      ? makeMultiPeaks(
          stdArea > 0 && lodAreaVal > 0 ? lodAreaVal / stdArea : 0.0033,
          "lod_01",
          (meta) => {
            const mLod = meta.config.lod;
            if (!mLod) return null;
            return {
              sampleName: `LOD Solution (${mLod.concUgMl} mcg/ml)`,
              rt: mLod.rt ?? null,
              area: mLod.area ?? 0,
              height: mLod.height ?? null,
              tailing: meta.baseTailing,
              plates: meta.basePlates,
              concUgMl: mLod.concUgMl,
              snRatio: mLod.snRatio ?? null,
            };
          },
          "fixed"
        )
      : undefined;

    const lodInjections: InjectionData[] = [
      {
        id: "lod_01",
        _traceability: {
          rule: "R1",
          sourceSection: isLodCalcOnly
            ? "LOD & LOQ (Slope / SD Calculation)"
            : "Limit of Detection (LOD)",
        },
        no: "01",
        sampleName: `LOD (${primaryLod.concUgMl} mcg/ml)`,
        sampleId: "LOD-01",
        rt: isLodCalcOnly ? null : lodRtInfo.rt,
        renderRt: lodRtInfo.renderRt,
        area: isLodCalcOnly ? null : lodAreaVal,
        height: isLodCalcOnly ? null : hLod.height,
        renderHalfWidthSec: isLodCalcOnly ? undefined : hLod.renderHalfWidthSec,
        tailing: isLodCalcOnly ? null : baseTailing,
        plates: isLodCalcOnly ? null : basePlates,
        areaPct: isLodCalcOnly ? null : 100.0,
        resolution: "--",
        rrt: isLodCalcOnly ? "--" : "1.000",
        concUgMl: primaryLod.concUgMl,
        snRatio: primaryLod.snRatio ?? null,
        isNoPeak: isLodCalcOnly,
        peaks: lodPeaks,
        _trace:
          isLodCalcOnly || lodPeaks || lodAreaVal <= 0
            ? undefined
            : generatePeakTrace(
                lodRtInfo.renderRt,
                hLod.height ?? Math.round(peakHeight(lodAreaVal, lodRtInfo.renderRt, basePlates || 5500)),
                0,
                baseTailing || 1.08
              ),
      },
    ];
    groups.push({
      id: "grp_lod",
      name: isLodCalcOnly ? "Limit of Detection (LOD — Slope/SD)" : "Limit of Detection (LOD)",
      kind: "LOD",
      sectionType: "lod",
      isCalculationOnly: isLodCalcOnly,
      analyteMeta: sectionAnalyteMeta,
      injections: lodInjections,
    });
  }

  // 10. Limit of Quantitation (LOQ)
  const primaryLoq = source.loq || analyteMetas.find((m) => m.config.loq)?.config.loq;
  if (primaryLoq) {
    const hasLoqInjections = Boolean(primaryLoq.injections && primaryLoq.injections.length > 0);
    const hasLoqArea =
      hasLoqInjections ||
      (primaryLoq.area !== undefined && primaryLoq.area !== null && primaryLoq.area > 0) ||
      analyteMetas.some((m) => (m.config.loq?.area && m.config.loq.area > 0) || (m.config.loq?.injections && m.config.loq.injections.length > 0));

    const fallbackLoqArea =
      primaryLoq.area && primaryLoq.area > 0
        ? primaryLoq.area
        : primaryLoq.concUgMl && source.regression?.slope
        ? Math.round(Math.max(100, source.regression.slope * primaryLoq.concUgMl + (source.regression.intercept || 0)))
        : 0;

    const isLoqCalcOnly =
      !hasLoqArea ||
      /slope|sd|sigma|calc/i.test(primaryLoq.method || "");

    const loqAreas = isLoqCalcOnly
      ? [0]
      : hasLoqInjections
      ? primaryLoq.injections!.map((inj) => inj.area)
      : fallbackLoqArea > 0
      ? generateAreasForRsd(6, fallbackLoqArea, primaryLoq.precisionRsdPct || 1.5)
      : [0];

    const analyteLoqAreaArrays = analyteMetas.map((meta) => {
      const mLoq = meta.config.loq;
      if (!mLoq) return null;
      if (isLoqCalcOnly) {
        return [{ area: 0, recoveryPct: mLoq.recoveryPct ?? null, height: null, rt: null }];
      }
      if (mLoq.injections && mLoq.injections.length > 0) {
        return mLoq.injections;
      }
      const mBaseArea =
        mLoq.area && mLoq.area > 0
          ? mLoq.area
          : mLoq.concUgMl && meta.config.regression?.slope
          ? Math.round(Math.max(100, meta.config.regression.slope * mLoq.concUgMl + (meta.config.regression.intercept || 0)))
          : 0;
      if (mBaseArea <= 0) {
        return Array.from({ length: loqAreas.length }, () => ({
          area: 0,
          recoveryPct: mLoq.recoveryPct ?? null,
          height: mLoq.height ?? null,
          rt: mLoq.rt ?? null,
        }));
      }
      const areas = generateAreasForRsd(
        loqAreas.length,
        mBaseArea,
        mLoq.precisionRsdPct || 1.5
      );
      return areas.map((a) => ({
        area: a,
        recoveryPct: mLoq.recoveryPct ?? null,
        height: mLoq.height ?? null,
        rt: mLoq.rt ?? null,
      }));
    });

    const loqInjections: InjectionData[] = loqAreas.map((area, i) => {
      const repMeta = primaryLoq.injections?.[i];
      const rtInfo = resolveRtPair(
        repMeta?.rt ?? primaryLoq.rt,
        primaryPrintedRt,
        primaryRenderRt,
        `loq_${i}`,
        "fixed"
      );
      const hLoq =
        area > 0
          ? resolveSingleHeight(area, rtInfo.rt, rtInfo.renderRt, basePlates, repMeta?.height ?? primaryLoq.height)
          : { height: null };

      const peaks =
        !isLoqCalcOnly && area > 0
          ? makeMultiPeaks(
              stdArea > 0 ? area / stdArea : 0.01,
              `loq_${i}`,
              (meta) => {
                const mLoq = meta.config.loq;
                const reps = analyteLoqAreaArrays[meta.index];
                if (!mLoq || !reps || !reps[i] || reps[i].area <= 0) return null;
                return {
                  sampleName: `LOQ Rep ${i + 1} (${mLoq.concUgMl} mcg/ml)`,
                  rt: reps[i].rt ?? null,
                  area: reps[i].area,
                  height: reps[i].height ?? null,
                  tailing: meta.baseTailing,
                  plates: meta.basePlates,
                  concUgMl: mLoq.concUgMl,
                  snRatio: mLoq.snRatio ?? null,
                  recoveryPct: reps[i].recoveryPct ?? mLoq.recoveryPct ?? null,
                };
              },
              "fixed"
            )
          : undefined;

      return {
        id: `loq_${i}`,
        _traceability: {
          rule: "R1",
          sourceSection: isLoqCalcOnly
            ? "LOD & LOQ (Slope / SD Calculation)"
            : "Limit of Quantitation (LOQ)",
        },
        no: String(i + 1).padStart(2, "0"),
        sampleName: isLoqCalcOnly
          ? `LOQ (${primaryLoq.concUgMl} mcg/ml)`
          : `LOQ Replicate ${i + 1} (${primaryLoq.concUgMl} mcg/ml)`,
        sampleId: `LOQ-${String(i + 1).padStart(2, "0")}`,
        rt: isLoqCalcOnly ? null : rtInfo.rt,
        renderRt: rtInfo.renderRt,
        area: isLoqCalcOnly ? null : area,
        height: isLoqCalcOnly ? null : hLoq.height,
        renderHalfWidthSec: isLoqCalcOnly ? undefined : hLoq.renderHalfWidthSec,
        tailing: isLoqCalcOnly ? null : baseTailing,
        plates: isLoqCalcOnly ? null : basePlates,
        areaPct: isLoqCalcOnly ? null : 100.0,
        resolution: "--",
        rrt: isLoqCalcOnly ? "--" : "1.000",
        concUgMl: primaryLoq.concUgMl,
        snRatio: primaryLoq.snRatio ?? null,
        recoveryPct: repMeta?.recoveryPct ?? primaryLoq.recoveryPct ?? null,
        isNoPeak: isLoqCalcOnly,
        peaks,
        _trace:
          isLoqCalcOnly || peaks || area <= 0
            ? undefined
            : generatePeakTrace(
                rtInfo.renderRt,
                hLoq.height ?? Math.round(peakHeight(area, rtInfo.renderRt, basePlates || 5500)),
                0,
                baseTailing || 1.08
              ),
      };
    });
    groups.push({
      id: "grp_loq",
      name: isLoqCalcOnly
        ? "Limit of Quantitation (LOQ — Slope/SD)"
        : "Limit of Quantitation (LOQ)",
      kind: "LOQ",
      sectionType: "loq",
      isCalculationOnly: isLoqCalcOnly,
      analyteMeta: sectionAnalyteMeta,
      injections: loqInjections,
    });
  }

  // 11. Content of Uniformity (CU)
  if (source.contentOfUniformity && source.contentOfUniformity.length > 0) {
    const cuInjections: InjectionData[] = source.contentOfUniformity.map((cu, i) => {
      const rtInfo = resolveRtPair(cu.rt, primaryPrintedRt, primaryRenderRt, `cu_${i}`, "fixed");
      const hCu = resolveSingleHeight(cu.area, rtInfo.rt, rtInfo.renderRt, basePlates, cu.height);
      const peaks = makeMultiPeaks((cu.contentPct || 100) / 100, `cu_${i}`, undefined, "fixed");
      return {
        id: `cu_${i}`,
        _traceability: { rule: "R1", sourceSection: "Content of Uniformity" },
        no: String(i + 1).padStart(2, "0"),
        sampleName: cu.sampleName || `CU-${String(i + 1).padStart(2, "0")}`,
        sampleId: `CU-${String(i + 1).padStart(2, "0")}`,
        rt: rtInfo.rt,
        renderRt: rtInfo.renderRt,
        area: cu.area,
        height: hCu.height,
        renderHalfWidthSec: hCu.renderHalfWidthSec,
        tailing: baseTailing,
        plates: basePlates,
        areaPct: 100.0,
        resolution: "--",
        rrt: "1.000",
        assayPct: cu.contentPct,
        peaks,
        _trace: peaks
          ? undefined
          : generatePeakTrace(
              rtInfo.renderRt,
              hCu.height ?? Math.round(peakHeight(cu.area, rtInfo.renderRt, basePlates || 5500)),
              0,
              baseTailing || 1.08
            ),
      };
    });
    groups.push({
      id: "grp_cu",
      name: "Content of Uniformity (CU, n=10)",
      sectionType: "cu",
      analyteMeta: sectionAnalyteMeta,
      injections: cuInjections,
    });
  }

  return groups;
}

export function fmt(val: number | null | undefined, dec: number = 0): string {
  if (val === null || val === undefined || isNaN(val)) return "--";
  return val.toFixed(dec);
}

export function num(val: any): number {
  const n = parseFloat(val);
  return isNaN(n) ? 0 : n;
}

export function stats(arr: any[], _fullOutput?: boolean): StatsResult {
  const valid = arr
    .map((x) => (x === null || x === undefined || x === "--" ? NaN : parseFloat(x)))
    .filter((x) => !isNaN(x) && x > 0);

  const n = valid.length;
  if (n === 0) return { n: 0, avg: null, rsd: null, max: null, min: null, sd: null };

  const sum = valid.reduce((a, b) => a + b, 0);
  const avg = sum / n;

  const max = Math.max(...valid);
  const min = Math.min(...valid);

  if (n === 1) return { n, avg, rsd: null, max, min, sd: null };

  const sumSq = valid.reduce((acc, val) => acc + Math.pow(val - avg, 2), 0);
  const sd = Math.sqrt(sumSq / (n - 1));
  const rsd = avg !== 0 ? (sd / avg) * 100 : null;

  return { n, avg, rsd, max, min, sd };
}

export function getResolvedPeaks(inj: InjectionData): PeakData[] {
  // If explicitly flagged as no peak, return empty
  if (inj.isNoPeak === true) return [];

  const sampleNameClean = (inj.sampleName || "").trim().toLowerCase();
  const isBlankOrPlacebo = /^(blank|placebo|diluent|no[ _-]?peak|control\s*blank)/i.test(sampleNameClean);
  const hasArea = typeof inj.area === "number" && !isNaN(inj.area) && inj.area > 0;
  const isZeroArea = inj.area !== null && inj.area !== undefined && Number(inj.area) === 0;

  // If table row area is 0 or sample is blank/placebo without positive area: NEVER draw peaks
  if (isZeroArea || (isBlankOrPlacebo && !hasArea)) {
    if (inj.peaks && inj.peaks.length > 0) {
      const positivePeaks = inj.peaks.filter((p) => p.area > 0 && !p.isNoPeak);
      if (positivePeaks.length === 0) return [];
    } else {
      return [];
    }
  }

  // If injection already has multi-analyte peaks attached
  if (inj.peaks && inj.peaks.length > 0) {
    const valid = inj.peaks
      .filter(
        (p) =>
          p.area > 0 &&
          !p.isNoPeak &&
          ((p.rt !== null && p.rt > 0.1) || (p.renderRt !== undefined && p.renderRt > 0.1))
      )
      .map((p, idx) => ({
        ...p,
        renderRt:
          p.renderRt && p.renderRt > 0.5
            ? p.renderRt
            : p.rt !== null && p.rt > 0.5
            ? p.rt
            : 5.0 + idx * 2.0,
      }))
      .sort((a, b) => (a.renderRt ?? 0) - (b.renderRt ?? 0));
    // If peaks were provided, return valid peaks (or empty array if none had area > 0)
    return valid;
  }

  if (isBlankOrPlacebo) return [];

  const compStr = inj.compoundName || "";
  const isThreeApi =
    /hctz|hydrochlorothiazide/i.test(compStr) ||
    /valsartan/i.test(compStr) ||
    /olmesartan/i.test(compStr) ||
    (compStr.match(/\+/g) || []).length >= 2;
  const isTwoApi = !isThreeApi && ((compStr.match(/\+/g) || []).length === 1 || /amlodipine/i.test(compStr));

  const baseArea = hasArea ? (inj.area as number) : 100000;
  const basePlates = inj.plates || 5500;
  const baseTailing = inj.tailing || 1.05;

  if (isThreeApi) {
    const rts = [5.0, 7.0, 9.0];
    const isVal = /valsartan/i.test(compStr);
    const names = isVal
      ? ["Amlodipine", "Valsartan", "Hydrochlorothiazide"]
      : ["Hydrochlorothiazide", "Amlodipine Besylate", "Olmesartan Medoxomil"];
    const fractions = [0.33, 0.33, 0.34];
    return rts.map((r, idx) => {
      const a = Math.round(baseArea * fractions[idx]);
      return {
        compoundName: names[idx],
        shortName: names[idx].split(" ")[0],
        rt: null,
        renderRt: r,
        area: a,
        height: Math.round(peakHeight(a, r, basePlates)),
        tailing: baseTailing,
        plates: basePlates,
        areaPct: Number((fractions[idx] * 100).toFixed(3)),
        resolution: idx > 0 ? "2.150" : "--",
        rrt: idx === 0 ? "1.000" : Number((r / rts[0]).toFixed(3)).toString(),
      };
    });
  }

  if (isTwoApi) {
    const rts = [5.0, 7.5];
    const isVal = /valsartan/i.test(compStr);
    const names = isVal
      ? ["Amlodipine", "Valsartan"]
      : ["Amlodipine Besylate", "Olmesartan Medoxomil"];
    const fractions = [0.45, 0.55];
    return rts.map((r, idx) => {
      const a = Math.round(baseArea * fractions[idx]);
      return {
        compoundName: names[idx],
        shortName: names[idx].split(" ")[0],
        rt: null,
        renderRt: r,
        area: a,
        height: Math.round(peakHeight(a, r, basePlates)),
        tailing: baseTailing,
        plates: basePlates,
        areaPct: Number((fractions[idx] * 100).toFixed(3)),
        resolution: idx > 0 ? "2.350" : "--",
        rrt: idx === 0 ? "1.000" : Number((r / rts[0]).toFixed(3)).toString(),
      };
    });
  }

  const hasPrintedRt = typeof inj.rt === "number" && !isNaN(inj.rt) && inj.rt > 0.5;
  const safeRenderRt = hasPrintedRt
    ? (inj.rt as number)
    : inj.renderRt && inj.renderRt > 0.5
    ? inj.renderRt
    : 5.0;
  const safeArea = hasArea ? (inj.area as number) : 50000;

  return [
    {
      compoundName: inj.compoundName || "Analyte",
      rt: hasPrintedRt ? (inj.rt as number) : null,
      renderRt: safeRenderRt,
      area: safeArea,
      height: inj.height ?? null,
      tailing: inj.tailing ?? null,
      plates: inj.plates ?? null,
      areaPct: inj.areaPct ?? 100.0,
      resolution: inj.resolution || "--",
      rrt: inj.rrt || "1.000",
      renderHalfWidthSec: inj.renderHalfWidthSec,
    },
  ];
}

export function getFixedTrace(inj: InjectionData, maxX: number = 30): [number, number][] {
  const numMaxX = typeof maxX === "number" && !isNaN(maxX) && maxX > 0 ? maxX : 30;
  const activePeaks = getResolvedPeaks(inj);

  if (activePeaks.length === 0) {
    const basePts: [number, number][] = [];
    const dt = 0.05;
    for (let t = 0; t <= numMaxX; t += dt) {
      const noise =
        Math.sin(t * 11.2) * 1.5 + Math.cos(t * 24.3) * 1.2 + Math.sin(t * 53.7) * 0.8;
      basePts.push([parseFloat(t.toFixed(2)), parseFloat(noise.toFixed(2))]);
    }
    return basePts;
  }

  const maxPeakRt = activePeaks.reduce(
    (mx, p) =>
      Math.max(
        mx,
        p.renderRt && p.renderRt > 0.5 ? p.renderRt : p.rt && p.rt > 0.5 ? p.rt : 5.0
      ),
    0
  );
  const safeMaxX = Math.max(numMaxX, Math.ceil(maxPeakRt * 1.25), 12);

  const points: [number, number][] = [];
  const deg = inj.degradantInfo;

  // Precompute Gaussian parameters per peak using shared getPeakRenderHeight
  const peakModels = activePeaks.map((pk) => {
    const pkRtPos =
      pk.renderRt && pk.renderRt > 0.5
        ? pk.renderRt
        : pk.rt && pk.rt > 0.5
        ? pk.rt
        : 5.0;
    const pPlates =
      pk.plates && pk.plates > 0
        ? pk.plates
        : inj.plates && inj.plates > 0
        ? inj.plates
        : 5500;
    const pTailing =
      pk.tailing && pk.tailing > 0
        ? pk.tailing
        : inj.tailing && inj.tailing > 0
        ? inj.tailing
        : 1.12;
    const pHeight = getPeakRenderHeight(pk, inj);
    const wHalfMin = pkRtPos * Math.sqrt(5.54 / pPlates);
    const sigma = wHalfMin / 2.35482;
    return {
      rt: pkRtPos,
      height: pHeight,
      tailing: pTailing,
      sigma,
      window: Math.max(1.2, sigma * 10),
    };
  });

  const maxPeakHeight = peakModels.reduce((mx, pm) => Math.max(mx, pm.height), 0);

  // Adaptive sampling: high-density (0.004 min) near ANY peak for crisp multi-peak curves
  let t = 0;
  while (t <= safeMaxX) {
    const inPeakRegion =
      peakModels.some((pm) => Math.abs(t - pm.rt) <= pm.window) ||
      Boolean(deg && deg.degradantRt && Math.abs(t - deg.degradantRt) <= 1.2);
    const dt = inPeakRegion ? 0.004 : 0.04;

    let y = 0;
    for (const pm of peakModels) {
      const dtPeak = t - pm.rt;
      const effectiveSigma = dtPeak > 0 ? pm.sigma * pm.tailing : pm.sigma;
      const val = pm.height * Math.exp(-0.5 * Math.pow(dtPeak / effectiveSigma, 2));
      if (val > 0.05) y += val;
    }

    if (deg && deg.degradantRt && deg.degradantHeight > 0) {
      const degPlates = deg.degradantPlates || 5500;
      const degWHalf = deg.degradantRt * Math.sqrt(5.54 / degPlates);
      const degSigma = degWHalf / 2.35482;
      const dtDeg = t - deg.degradantRt;
      const effectiveDegSigma =
        dtDeg > 0 ? degSigma * (deg.degradantTailing || 1.08) : degSigma;
      const degPeak =
        deg.degradantHeight * Math.exp(-0.5 * Math.pow(dtDeg / effectiveDegSigma, 2));
      if (degPeak > 0.05) y += degPeak;
    }

    const noiseAmp = Math.min(18, Math.max(1, maxPeakHeight * 0.00015));
    const noise =
      Math.sin(t * 9.2) * (noiseAmp * 0.4) +
      Math.cos(t * 23.5) * (noiseAmp * 0.35) +
      Math.sin(t * 51.1) * (noiseAmp * 0.25);

    points.push([parseFloat(t.toFixed(3)), parseFloat((y + noise).toFixed(2))]);
    t += dt;
  }

  for (const pm of peakModels) {
    let yAtApex = pm.height;
    for (const other of peakModels) {
      if (other === pm) continue;
      const dtOther = pm.rt - other.rt;
      const effSig = dtOther > 0 ? other.sigma * other.tailing : other.sigma;
      yAtApex += other.height * Math.exp(-0.5 * Math.pow(dtOther / effSig, 2));
    }
    const apexIdx = points.findIndex((p) => Math.abs(p[0] - pm.rt) < 0.0025);
    if (apexIdx >= 0) {
      points[apexIdx] = [pm.rt, parseFloat(yAtApex.toFixed(2))];
    } else {
      points.push([pm.rt, parseFloat(yAtApex.toFixed(2))]);
    }
  }
  points.sort((a, b) => a[0] - b[0]);

  return points;
}

export function calculateRRT(injections: InjectionData[], refRt: number) {
  injections.forEach((inj) => {
    if (inj.rt) inj.rrt = (inj.rt / refRt).toFixed(3);
  });
}

export function calculateResolution(_injections: InjectionData[]) {
  // Handled dynamically in normalizePeaks for multi-component injections
}

export function autoFillAllGroups(groups: GroupData[]) {
  return groups.map((g) => autoFillGroup(g));
}

export function autoFillGroup(group: GroupData) {
  return group;
}

export function calculateTraceMetrics(pts: [number, number][]) {
  return { rt: 0, area: 0, height: 0, plates: 60000, tailing: 1.0, trace: pts };
}
