import React from "react";
import { InjectionData } from "../types";
import { fmt, getFixedTrace, getPeakRenderHeight, getResolvedPeaks } from "../utils/calculations";

interface ChromatogramSvgProps {
  injection: InjectionData;
  compound?: string;
  detector?: string;
  width?: number;
  height?: number;
  small?: boolean;
  runTimeMin?: number;
  boxBorder?: boolean;
  sectionYMax?: number;
}

function formatPeakLabel(raw: string | undefined, fallbackCompound: string): string {
  const stripSuffix = (s: string) =>
    s
      .trim()
      .replace(
        /\s*(?:(?:prolonged|sustained|extended|modified|delayed)[-\s]*release|oral\s+solution|tablets?|capsules?|injection|suspension|syrup|cream|ointment|gel|besylate|medoxomil|\bbp\b|\busp\b|\bep\b|\bip\b|\bpm\b).*$/i,
        ""
      )
      .trim();

  if (raw && raw.trim()) {
    const cleaned = stripSuffix(raw);
    return cleaned || raw.trim();
  }
  const src = fallbackCompound || "COMPOUND";
  const cleaned = stripSuffix(src);
  return cleaned || src;
}

function getNiceXTicks(x1: number, small: boolean): number[] {
  if (x1 <= 12) {
    const step = small ? 2 : 1;
    const ticks: number[] = [];
    for (let v = 0; v <= x1 + 1e-6; v += step) ticks.push(Number(v.toFixed(1)));
    if (ticks[ticks.length - 1] < x1) ticks.push(Math.round(x1));
    return ticks;
  }
  if (x1 <= 20) {
    const step = 2.5;
    const ticks: number[] = [];
    for (let v = 0; v <= x1 + 1e-6; v += step) ticks.push(Number(v.toFixed(1)));
    return ticks;
  }
  if (x1 <= 35) {
    const step = 5;
    const ticks: number[] = [];
    for (let v = 0; v <= x1 + 1e-6; v += step) ticks.push(Math.round(v));
    if (ticks[ticks.length - 1] < x1) ticks.push(Math.round(x1));
    return ticks;
  }
  const numIntervals = 6;
  const step = x1 / numIntervals;
  return Array.from({ length: numIntervals + 1 }, (_, i) => {
    const raw = i * step;
    return Number(raw.toFixed(1)) % 1 === 0 ? Math.round(raw) : Number(raw.toFixed(1));
  });
}

export const ChromatogramSvg: React.FC<ChromatogramSvgProps> = ({
  injection,
  compound = "",
  width = 360,
  height = 180,
  small = false,
  runTimeMin = 30,
  boxBorder = true,
  sectionYMax,
}) => {
  const activePeaks = React.useMemo(() => getResolvedPeaks(injection), [injection]);
  const isZeroArea = activePeaks.length === 0;

  const safeRt =
    activePeaks.length > 0
      ? activePeaks[activePeaks.length - 1].renderRt &&
        (activePeaks[activePeaks.length - 1].renderRt as number) > 0.5
        ? (activePeaks[activePeaks.length - 1].renderRt as number)
        : activePeaks[activePeaks.length - 1].rt &&
          (activePeaks[activePeaks.length - 1].rt as number) > 0.5
        ? (activePeaks[activePeaks.length - 1].rt as number)
        : 5.0
      : injection.renderRt && Number(injection.renderRt) > 0.5
      ? Number(injection.renderRt)
      : injection.rt && Number(injection.rt) > 0.5
      ? Number(injection.rt)
      : 5.0;

  // Ensure runTimeMin is a positive number and covers all peaks cleanly with at least 12 min
  const parsedRunTime =
    typeof runTimeMin === "number" && !isNaN(runTimeMin) && runTimeMin > 0
      ? runTimeMin
      : 30;
  const maxPeakRt = activePeaks.reduce(
    (mx, p) =>
      Math.max(
        mx,
        p.renderRt && p.renderRt > 0.5 ? p.renderRt : p.rt && p.rt > 0.5 ? p.rt : safeRt
      ),
    safeRt
  );
  const x1 =
    activePeaks.length > 1
      ? Math.max(parsedRunTime, Math.ceil(maxPeakRt * 1.25), 12)
      : Math.max(parsedRunTime, Math.ceil(maxPeakRt * 1.25));
  const x0 = 0;

  const xt = React.useMemo(() => getNiceXTicks(x1, small), [x1, small]);
  const pts = React.useMemo(() => getFixedTrace(injection, x1), [injection, x1]);

  const m = {
    l: 52, // margin for large numbers including negative e.g. -50,000
    r: 14,
    t: small ? 14 : 16,
    b: 28,
  };
  const pw = Math.max(10, width - m.l - m.r);
  const ph = Math.max(10, height - m.t - m.b);

  // Section unified or per-peak Y-scale calculation
  const maxPt = pts.reduce((max, p) => (p[1] > max[1] ? p : max), [safeRt, 0.1]);
  const peakVal = !isNaN(maxPt[1]) && maxPt[1] > 0 ? maxPt[1] : 100;

  let y1: number;
  let y0: number;
  let yt: number[];

  if (isZeroArea) {
    const zMax = sectionYMax && sectionYMax > 0 ? sectionYMax : 100;
    y1 = zMax;
    y0 = sectionYMax && sectionYMax > 0 ? -0.25 * zMax : 0;
    yt =
      sectionYMax && sectionYMax > 0
        ? [
            -0.25 * zMax,
            0,
            0.25 * zMax,
            0.5 * zMax,
            0.75 * zMax,
            zMax,
          ]
        : [0, 20, 40, 60, 80, 100];
  } else {
    let niceMax: number;
    if (sectionYMax && sectionYMax > 0) {
      niceMax = sectionYMax;
    } else {
      const rawMax = peakVal * 1.25;
      const exponent = Math.floor(Math.log10(Math.max(1, rawMax)));
      const fraction = rawMax / Math.pow(10, exponent);
      let niceFraction = 10;
      if (fraction <= 1.0) niceFraction = 1.0;
      else if (fraction <= 1.2) niceFraction = 1.2;
      else if (fraction <= 1.5) niceFraction = 1.5;
      else if (fraction <= 2.0) niceFraction = 2.0;
      else if (fraction <= 2.5) niceFraction = 2.5;
      else if (fraction <= 3.0) niceFraction = 3.0;
      else if (fraction <= 4.0) niceFraction = 4.0;
      else if (fraction <= 5.0) niceFraction = 5.0;
      else if (fraction <= 6.0) niceFraction = 6.0;
      else if (fraction <= 8.0) niceFraction = 8.0;
      niceMax = Math.max(10, niceFraction * Math.pow(10, exponent));
    }

    y1 = niceMax;
    y0 = -0.25 * niceMax;
    yt = [
      -0.25 * niceMax,
      0,
      0.25 * niceMax,
      0.5 * niceMax,
      0.75 * niceMax,
      niceMax,
    ];
  }

  const X = (t: number): number => {
    const denom = x1 - x0;
    if (denom <= 0 || isNaN(denom)) return m.l;
    const val = m.l + ((t - x0) / denom) * pw;
    return isNaN(val) ? m.l : val;
  };

  const Y = (v: number): number => {
    const denom = y1 - y0;
    if (denom <= 0 || isNaN(denom)) return m.t + ph;
    const val = m.t + ph - ((v - y0) / denom) * ph;
    return isNaN(val) ? m.t + ph : val;
  };

  const fs = small ? 7.8 : 8.5;
  const validPts = pts.filter((pt) => Array.isArray(pt) && !isNaN(pt[0]) && !isNaN(pt[1]));
  const dstr = validPts
    .map((pt, i) => {
      const xVal = X(pt[0]);
      const yVal = Y(pt[1]);
      return `${i === 0 ? "M" : "L"}${xVal.toFixed(2)},${yVal.toFixed(2)}`;
    })
    .join(" ");

  const hasPeak = !isZeroArea && activePeaks.length > 0;

  // Check for secondary degradation peak from degradantInfo or sample name
  const deg = injection.degradantInfo;
  const isDegradation =
    Boolean(deg) ||
    /acid|base|alkali|peroxide|oxid|thermal|photo|degrad/i.test(injection.sampleName || "") ||
    (typeof injection.resolution === "string" &&
      injection.resolution !== "--" &&
      activePeaks.length === 1 &&
      parseFloat(injection.resolution) > 1.0);
  const firstPeak = activePeaks[0];
  const firstPeakRenderRt = firstPeak ? ((firstPeak.rt && firstPeak.rt > 0 ? firstPeak.rt : firstPeak.renderRt) ?? 5.0) : null;
  const degRt = deg ? deg.degradantRt : (isDegradation && firstPeakRenderRt !== null ? firstPeakRenderRt * 0.65 : null);
  const degPx = degRt !== null ? X(degRt) : null;
  const degHeight = deg ? deg.degradantHeight : (isDegradation && firstPeak ? (firstPeak.height || 0) * 0.25 : null);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-auto bg-white block select-none"
      width={width}
      height={height}
      style={{ fontFamily: "'Arial', 'Helvetica', sans-serif" }}
    >
      {/* Pure White Background */}
      <rect width={width} height={height} fill="#ffffff" />

      {/* Plot Axes: Enclosed box */}
      {boxBorder ? (
        <rect
          x={m.l}
          y={m.t}
          width={pw}
          height={ph}
          fill="none"
          stroke="#000000"
          strokeWidth="0.8"
        />
      ) : (
        <>
          <line x1={m.l} y1={m.t} x2={m.l} y2={m.t + ph} stroke="#000000" strokeWidth="0.8" />
          <line x1={m.l} y1={m.t + ph} x2={m.l + pw} y2={m.t + ph} stroke="#000000" strokeWidth="0.8" />
        </>
      )}

      {/* Y-Axis Unit: only show when not in boxBorder mode */}
      {!boxBorder && (
        <text
          x={m.l - 22}
          y={m.t - 4}
          fontSize={fs + 2.5}
          fontWeight="bold"
          fontFamily="sans-serif"
          textAnchor="start"
          fill="#000000"
        >
          uV
        </text>
      )}

      {/* Y Ticks */}
      {yt.map((v, idx) => {
        const yy = Y(v);
        let tickLabel = "";
        if (v === 0) {
          tickLabel = "0.0";
        } else if (isZeroArea) {
          tickLabel = String(v);
        } else {
          tickLabel = Math.round(v).toLocaleString();
        }

        return (
          <g key={`y-tick-${idx}-${v}`}>
            <line x1={m.l - 4} y1={yy} x2={m.l} y2={yy} stroke="#000000" strokeWidth="0.6" />
            {boxBorder && (
              <line x1={m.l + pw - 4} y1={yy} x2={m.l + pw} y2={yy} stroke="#000000" strokeWidth="0.6" />
            )}
            <text x={m.l - 6} y={yy + 3} fontSize={fs} textAnchor="end" fill="#000000">
              {tickLabel}
            </text>
          </g>
        );
      })}

      {/* X Ticks with Inward Tick Marks */}
      {xt.map((v, idx) => {
        const xx = X(v);
        return (
          <g key={`x-tick-${idx}-${v}`}>
            <line x1={xx} y1={m.t + ph} x2={xx} y2={m.t + ph - 3.5} stroke="#000000" strokeWidth="0.6" />
            {boxBorder && (
              <line x1={xx} y1={m.t} x2={xx} y2={m.t + 3.5} stroke="#000000" strokeWidth="0.6" />
            )}
            <text x={xx} y={m.t + ph + 13} fontSize={fs} textAnchor="middle" fill="#000000">
              {v}
            </text>
          </g>
        );
      })}

      {/* X Axis Unit */}
      <text x={m.l + pw} y={m.t + ph + 23} fontSize={fs - 0.5} textAnchor="middle" fill="#000000">
        min
      </text>

      {/* Clean Smooth Chromatogram Signal Curve */}
      {Boolean(dstr) ? (
        <path d={dstr} fill="none" stroke="#000000" strokeWidth="0.85" />
      ) : (
        <line x1={m.l} y1={Y(0.0)} x2={m.l + pw} y2={Y(0.0)} stroke="#000000" strokeWidth="0.85" />
      )}

      {/* Degradant Peak drop line if degradation sample */}
      {hasPeak && degRt !== null && degPx !== null && degHeight !== null && degPx > m.l && degPx < m.l + pw && (
        <g>
          <line
            x1={degPx}
            y1={Y(degHeight)}
            x2={degPx}
            y2={Y(0.0)}
            stroke="#000000"
            strokeWidth="0.5"
            strokeDasharray="1.2 1.8"
          />
          <line x1={degPx} y1={m.t} x2={degPx} y2={Y(degHeight)} stroke="#000000" strokeWidth="0.5" />
          <text
            x={degPx + 5.5}
            y={Math.max(m.t + 8, Y(degHeight) - 5)}
            fontSize={small ? 6.4 : 7}
            fontWeight="600"
            fill="#000000"
            paintOrder="stroke"
            stroke="#ffffff"
            strokeWidth={small ? 2.4 : 2.8}
            strokeLinejoin="round"
            fontFamily="'Arial', 'Helvetica', sans-serif"
            transform={`rotate(-90 ${degPx + 5.5} ${Math.max(m.t + 8, Y(degHeight) - 5)})`}
          >
            {firstPeak?.rt && firstPeak.rt > 0 ? `${fmt(degRt, 3)} / DEGRAD` : "DEGRAD"}
          </text>
        </g>
      )}

      {/* Render Apex Marker & Vertical Tag for EVERY Peak (1, 2, 3, or more) */}
      {hasPeak &&
        activePeaks.map((pk, pkIdx) => {
          const pkRtPos =
            pk.renderRt && pk.renderRt > 0.5
              ? pk.renderRt
              : pk.rt && pk.rt > 0.5
              ? pk.rt
              : 5.0 + pkIdx * 2.0;
          const pkPx = X(pkRtPos);
          if (pkPx <= m.l || pkPx >= m.l + pw) return null;

          const pH = getPeakRenderHeight(pk, injection);
          const rawPkApexY = Y(pH);
          const safePkApexY = isNaN(rawPkApexY) ? m.t + ph : rawPkApexY;

          const peakLabel = formatPeakLabel(
            pk.shortName || pk.compoundName || injection.compoundName,
            compound
          );
          const resolvedRt = pkRtPos;
          const tagText = `${fmt(resolvedRt, 3)} / ${peakLabel}`;
          const tagFs = tagText.length > 20 ? (small ? 5.9 : 6.7) : tagText.length > 14 ? (small ? 6.5 : 7.3) : fs;

          // Check headroom above apex so tall or long-named peaks never clip above m.t or overlap drop lines
          const headroom = safePkApexY - m.t;
          const approxLabelPx = tagText.length * (tagFs * 0.54);
          const fitsAbove = headroom >= approxLabelPx + 8;

          const nearRightEdge = pkPx + 14 > m.l + pw;
          const labelX = nearRightEdge ? pkPx - 4.5 : pkPx + 6.0;
          const labelY = fitsAbove
            ? Math.max(m.t + approxLabelPx + 3, safePkApexY - 5)
            : m.t + 4;
          const textAnchor = fitsAbove ? "start" : "end";

          return (
            <g key={`pk-${pkIdx}-${pkRtPos}-${peakLabel}`}>
              {/* Dotted drop line from apex down to baseline */}
              <line
                x1={pkPx}
                y1={safePkApexY}
                x2={pkPx}
                y2={Y(0.0)}
                stroke="#000000"
                strokeWidth="0.55"
                strokeDasharray="1.2 1.8"
              />
              {/* Solid line from top border down to apex */}
              <line
                x1={pkPx}
                y1={m.t}
                x2={pkPx}
                y2={safePkApexY}
                stroke="#000000"
                strokeWidth="0.55"
              />
              {/* Rotated Vertical Peak Tag with clean offset & white stroke halo */}
              <text
                x={labelX}
                y={labelY}
                fontSize={tagFs}
                fontWeight="600"
                fill="#000000"
                textAnchor={textAnchor}
                paintOrder="stroke"
                stroke="#ffffff"
                strokeWidth={small ? 2.4 : 3.0}
                strokeLinejoin="round"
                fontFamily="'Arial', 'Helvetica', sans-serif"
                transform={`rotate(-90 ${labelX} ${labelY})`}
              >
                {tagText}
              </text>
            </g>
          );
        })}
    </svg>
  );
};
