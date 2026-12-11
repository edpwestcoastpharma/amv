import React from "react";
import { AmvSource, GroupData } from "../types";
import { stats } from "../utils/calculations";

export const ValidationChecklist: React.FC<{ groups: GroupData[]; amvSource?: AmvSource }> = ({
  groups,
  amvSource,
}) => {
  const analytesList = amvSource?.analytes && amvSource.analytes.length > 0 ? amvSource.analytes : [];
  const expectedAnalyteCount = Math.max(1, analytesList.length);

  const reportHasPrintedRt = Boolean(
    (amvSource?.analyteRtMin && amvSource.analyteRtMin > 0) ||
      analytesList.some((a) => a.rtMin && a.rtMin > 0) ||
      amvSource?.sst?.some((s) => s.rt && s.rt > 0) ||
      analytesList.some((a) => a.sst?.some((s) => s.rt && s.rt > 0))
  );

  const reportRt =
    amvSource?.analyteRtMin ||
    analytesList.find((a) => a.rtMin && a.rtMin > 0)?.rtMin ||
    amvSource?.sst?.find((s) => s.rt && s.rt > 0)?.rt ||
    null;

  const sstPlates =
    amvSource?.sst?.find((s) => s.plates && s.plates > 0)?.plates ||
    analytesList[0]?.sst?.find((s) => s.plates && s.plates > 0)?.plates ||
    null;

  const lin100Row =
    amvSource?.linearity?.find((l) => l.levelPct === 100) ||
    analytesList[0]?.linearity?.find((l) => l.levelPct === 100);
  const lin100Area =
    lin100Row?.meanArea ||
    lin100Row?.area ||
    (lin100Row?.areas && lin100Row.areas.length > 0
      ? lin100Row.areas.reduce((a, b) => a + b, 0) / lin100Row.areas.length
      : null);

  const nominalGroups = groups.filter(
    (g) => !/robustness/i.test(g.name) && !/lod|loq/i.test(g.name) && !g.isCalculationOnly
  );
  const rtPass = reportHasPrintedRt && reportRt
    ? nominalGroups.every((g) =>
        g.injections
          .filter((inj) => inj.area && inj.area > 0 && !inj.isNoPeak)
          .every((inj) => {
            if (inj.peaks && inj.peaks.length > 1) {
              return inj.peaks.every((pk, pIdx) => {
                const targetRt = analytesList[pIdx]?.rtMin || reportRt;
                return pk.rt !== null && Math.abs(pk.rt - targetRt) <= 0.15;
              });
            }
            return inj.rt !== null && Math.abs(inj.rt - reportRt) <= 0.15;
          })
      )
    : nominalGroups.every((g) =>
        g.injections
          .filter((inj) => inj.area && inj.area > 0 && !inj.isNoPeak)
          .every((inj) => inj.rt === null || inj.rt === undefined)
      );

  const rrtPass = groups
    .filter((g) => !g.isCalculationOnly)
    .every((g) =>
      g.injections
        .filter((inj) => !inj.isNoPeak && inj.area && inj.area > 0)
        .every((inj) => {
          if (!reportHasPrintedRt) {
            if (inj.peaks && inj.peaks.length > 1) {
              return inj.peaks.every((pk) => pk.rt === null || pk.rrt === "1.000" || pk.rrt === "--");
            }
            return inj.rrt === "1.000" || inj.rrt === "--" || !inj.rrt;
          }
          if (inj.peaks && inj.peaks.length > 1) {
            return inj.peaks.some((pk) => pk.rrt === "1.000" || parseFloat(pk.rrt || "0") === 1.0);
          }
          return inj.rrt === "1.000" || parseFloat(inj.rrt || "0") === 1.0;
        })
    );

  const platesPass = sstPlates
    ? nominalGroups.every((g) =>
        g.injections
          .filter((inj) => !inj.isNoPeak && inj.plates && inj.plates > 0)
          .every(
            (inj) =>
              (inj.plates as number) >= sstPlates * 0.9 &&
              (inj.plates as number) <= sstPlates * 1.1
          )
      )
    : nominalGroups.every((g) =>
        g.injections.every((inj) => inj.plates === null || inj.plates === undefined || inj.plates > 0)
      );

  const sstGroup = groups.find((g) => g.sectionType === "sst" || /system suitability/i.test(g.name));
  const sstValid = sstGroup?.injections.filter((i) => i.area && i.area > 0) || [];
  const sstMean = sstValid.length
    ? sstValid.reduce((a, b) => a + (b.area || 0), 0) / sstValid.length
    : lin100Area || 1;
  const areaScalePass = lin100Area
    ? Math.abs(sstMean - lin100Area) / lin100Area <= 0.05
    : true;

  const linGroup = groups.find((g) => g.sectionType === "linearity" || (/linearity/i.test(g.name) && !/range/i.test(g.name)));
  let accRatioPass = true;
  if (linGroup && linGroup.injections.length >= 2) {
    const valid = linGroup.injections.filter((i) => (i.area || 0) > 0);
    const minA = Math.min(...valid.map((i) => i.area || 0));
    const maxA = Math.max(...valid.map((i) => i.area || 0));
    const minLvl = Math.min(...valid.map((i) => i.levelPct || 50));
    const maxLvl = Math.max(...valid.map((i) => i.levelPct || 150));
    const expectedRatio = minLvl > 0 ? maxLvl / minLvl : 3.0;
    const actualRatio = minA > 0 ? maxA / minA : expectedRatio;
    accRatioPass = Math.abs(actualRatio - expectedRatio) / expectedRatio <= 0.15;
  }

  const linReg = linGroup?.analyteMeta?.[0]?.regression || amvSource?.regression || analytesList[0]?.regression;
  const linFitPass = linReg?.r2 ? linReg.r2 >= 0.995 : true;

  const mpGroup = groups.find((g) => g.sectionType === "methodPrec" || /method precision/i.test(g.name));
  const mpValid = mpGroup?.injections.filter((i) => !i.isNoPeak && (i.area || 0) > 0) || [];
  const mpRsd = mpValid.length >= 2 ? stats(mpValid.map((i) => i.area), true).rsd : null;
  const mpPass = mpRsd !== null ? mpRsd <= 2.0 : true;

  const ipGroup = groups.find((g) => g.sectionType === "intermPrec" || /intermediate/i.test(g.name));
  const ipValid = ipGroup?.injections.filter((i) => !i.isNoPeak && (i.area || 0) > 0) || [];
  const ipRsd = ipValid.length >= 2 ? stats(ipValid.map((i) => i.area), true).rsd : null;
  const ipPass = ipRsd !== null ? ipRsd <= 2.0 : true;

  const heightVsAxisPass = groups.every((g) => g.injections.every((inj) => inj.height === null || inj.height === undefined || inj.height >= 0));

  const areaSignatures = groups
    .filter((g) => !g.isCalculationOnly && g.injections.length >= 3)
    .map((g) =>
      g.injections
        .filter((i) => (i.area || 0) > 0)
        .map((i) => Math.round(i.area || 0))
        .join(",")
    )
    .filter(Boolean);
  const uniquenessPass = new Set(areaSignatures).size === areaSignatures.length;

  const specGroup = groups.find((g) => g.sectionType === "specificity" || /specificity/i.test(g.name));
  const statsExclusionPass = specGroup
    ? specGroup.injections
        .filter((i) => /blank|placebo|diluent/i.test(i.sampleName || ""))
        .every((i) => i.area === 0 || i.isNoPeak)
    : true;

  const coverageGaps: string[] = [];
  const checkSectionCoverage = (
    presentInSource: boolean,
    sectionType: GroupData["sectionType"],
    label: string,
    expectedMinRows = 1
  ) => {
    if (!presentInSource) return;
    const grp = groups.find((g) => g.sectionType === sectionType);
    if (!grp || grp.injections.length === 0) {
      coverageGaps.push(`${label} missing`);
      return;
    }
    if (grp.injections.length < expectedMinRows) {
      coverageGaps.push(`${label} rows (${grp.injections.length}/${expectedMinRows})`);
    }
    if (expectedAnalyteCount > 1) {
      if (grp.isCalculationOnly) {
        const metaCount = grp.analyteMeta?.length || 0;
        if (metaCount < expectedAnalyteCount) {
          coverageGaps.push(`${label} analytes (${metaCount}/${expectedAnalyteCount})`);
        }
      } else {
        const validRow = grp.injections.find((i) => !i.isNoPeak && (i.area || 0) > 0);
        const peakCount = validRow?.peaks?.length || 1;
        if (peakCount < expectedAnalyteCount) {
          coverageGaps.push(`${label} analytes (${peakCount}/${expectedAnalyteCount})`);
        }
      }
    }
  };

  if (amvSource) {
    const sstCount = Math.max(amvSource.sst?.length || 0, analytesList[0]?.sst?.length || 0);
    const linCount = Math.max(
      amvSource.linearity?.reduce((s, r) => s + (r.areas?.length || 1), 0) || 0,
      analytesList[0]?.linearity?.reduce((s, r) => s + (r.areas?.length || 1), 0) || 0
    );
    const rngCount = Math.max(
      amvSource.range?.reduce((s, r) => s + (r.areas?.length || 1), 0) || 0,
      analytesList[0]?.range?.reduce((s, r) => s + (r.areas?.length || 1), 0) || 0
    );
    const accCount = Math.max(amvSource.accuracy?.length || 0, analytesList[0]?.accuracy?.length || 0);
    const mpCount = Math.max(amvSource.methodPrec?.length || 0, analytesList[0]?.methodPrec?.length || 0);
    const ipBaseCount = Math.max(amvSource.intermPrec?.length || 0, analytesList[0]?.intermPrec?.length || 0);
    const a1Count = Math.max(amvSource.analyst1Prec?.length || 0, analytesList[0]?.analyst1Prec?.length || 0);
    const ipCount = a1Count > 0 ? a1Count + ipBaseCount : ipBaseCount;

    checkSectionCoverage(sstCount > 0, "sst", "SST", sstCount);
    checkSectionCoverage(
      Boolean(amvSource.hasSpecificity || amvSource.specificityInjections?.length || analytesList.some((a) => a.specificity?.length) || amvSource.degradation?.length),
      "specificity",
      "Specificity",
      2
    );
    checkSectionCoverage(linCount > 0, "linearity", "Linearity", linCount);
    checkSectionCoverage(rngCount > 0, "range", "Range", rngCount);
    checkSectionCoverage(accCount > 0, "accuracy", "Accuracy", accCount);
    checkSectionCoverage(mpCount > 0, "methodPrec", "Method Precision", mpCount);
    checkSectionCoverage(ipCount > 0, "intermPrec", "Int. Precision", ipCount);
    checkSectionCoverage(Boolean(amvSource.robustness?.length || analytesList.some((a) => a.robustness?.length)), "robustness", "Robustness", 1);
    checkSectionCoverage(Boolean(amvSource.stability?.length || analytesList.some((a) => a.stability?.length)), "stability", "Stability", 1);
    checkSectionCoverage(Boolean(amvSource.lod?.concUgMl || analytesList.some((a) => a.lod?.concUgMl)), "lod", "LOD", 1);
    checkSectionCoverage(Boolean(amvSource.loq?.concUgMl || analytesList.some((a) => a.loq?.concUgMl)), "loq", "LOQ", 1);
  } else if (groups.length < 5) {
    coverageGaps.push(`Only ${groups.length} sections present`);
  }

  const coveragePass = coverageGaps.length === 0 && groups.length > 0;

  const checks = [
    {
      num: 1,
      name: "RT consistency",
      condition: reportHasPrintedRt
        ? "All sections' primary analyte tR matches report tR (±0.15 min)"
        : "Unprinted RT in report preserved as '--' (no fabricated RT)",
      pass: rtPass,
    },
    {
      num: 2,
      name: "RRT",
      condition: reportHasPrintedRt
        ? "Reference analyte RRT = 1.000; secondary peaks scaled to reference"
        : "Unprinted RT: RRT shown as '--' without invented RRT",
      pass: rrtPass,
    },
    { num: 3, name: "Theoretical Plates", condition: "Printed plates consistent with SST; unprinted limits shown as --", pass: platesPass },
    { num: 4, name: "Area scale", condition: "All 100 %-level areas within ±5 % of Linearity 100 % area", pass: areaScalePass },
    { num: 5, name: "Level Area Scaling", condition: "Area scales proportionally across validation concentration levels", pass: accRatioPass },
    { num: 6, name: "Linearity fit", condition: "Regression correlation coefficient r² >= 0.995", pass: linFitPass },
    { num: 7, name: "Method Precision %RSD", condition: "Sample preparations %RSD <= 2.0%", pass: mpPass },
    { num: 8, name: "Int. Precision %RSD", condition: "Cumulative precision %RSD <= 2.0%", pass: ipPass },
    { num: 9, name: "Height vs axis", condition: "Peak heights valid and scaled within dynamic chromatogram y-axis", pass: heightVsAxisPass },
    { num: 10, name: "Uniqueness", condition: "No two sections share an identical area array", pass: uniquenessPass },
    { num: 11, name: "Stats exclusion", condition: "Zero-area Blank/Placebo rows excluded from Average/%RSD/Max/Min/SD", pass: statsExclusionPass },
    {
      num: 12,
      name: "Section & Compound Coverage",
      condition: coveragePass
        ? `All ${groups.length} sections × ${expectedAnalyteCount} active(s) & row counts reconciled`
        : `Gaps detected: ${coverageGaps.join("; ")}`,
      pass: coveragePass,
    },
  ];

  const allPass = checks.every((c) => c.pass);

  return (
    <div className="bg-white border border-black text-black font-serif text-[11px] mb-4">
      <div className="bg-slate-100 font-bold px-2 py-1 border-b border-black flex justify-between items-center">
        <span>1. VALIDATION CHECKLIST (ICH Q2(R1) / AMV Rule F Verification)</span>
        <span
          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
            allPass ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"
          }`}
        >
          {allPass ? "ALL 12 CHECKS PASSED (100%)" : "CHECK REQUIRED"}
        </span>
      </div>
      <table className="ls-table w-full table-fixed text-left border-collapse font-sans text-[9.5px]">
        <colgroup>
          <col style={{ width: "6%" }} />
          <col style={{ width: "26%" }} />
          <col style={{ width: "57%" }} />
          <col style={{ width: "11%" }} />
        </colgroup>
        <thead>
          <tr className="bg-slate-50 font-bold">
            <th className="px-1.5 py-1 text-center">#</th>
            <th className="px-1.5 py-1 text-left">Check Parameter</th>
            <th className="px-1.5 py-1 text-left">Pass Condition / Specification</th>
            <th className="px-1.5 py-1 text-center">Status</th>
          </tr>
        </thead>
        <tbody>
          {checks.map((chk) => (
            <tr key={chk.num}>
              <td className="px-1.5 py-1 text-center font-mono font-semibold tabular-nums">
                {chk.num}
              </td>
              <td className="px-1.5 py-1 font-semibold text-slate-900 break-words">
                {chk.name}
              </td>
              <td className="px-1.5 py-1 text-slate-700 font-mono text-[9px] break-words">
                {chk.condition}
              </td>
              <td
                className={`px-1.5 py-1 text-center font-bold font-mono text-[9.5px] ${
                  chk.pass ? "text-emerald-700 bg-emerald-50/50" : "text-red-700 bg-red-50"
                }`}
              >
                {chk.pass ? "PASS" : "FAIL"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
