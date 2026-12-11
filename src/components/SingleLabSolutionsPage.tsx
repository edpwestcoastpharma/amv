import React from "react";
import { InjectionData, ReportHeader } from "../types";
import { ChromatogramSvg } from "./ChromatogramSvg";

interface SingleLabSolutionsPageProps {
  injection: InjectionData;
  injectionIndex?: number;
  groupName: string;
  sectionCode?: string;
  fixedSampleId?: string;
  header: ReportHeader;
  runTimeMin?: number;
  pageNum?: number;
  totalPages?: number;
  scannedLook?: boolean;
}

// Generate realistic LabSolutions acquisition and processing timestamps matching uploaded image format: DD-MM-YYYY HH:mm:ss
export const getInjectionTimestamps = (dateBase?: string, injIndex: number = 0) => {
  const baseDate = "19-11-2025";
  const procDate = "20-11-2025";

  // Base acquired time from image: 17:38:22
  const startHour = 17;
  const startMin = 38;
  const startSec = 22;
  const totalMin = startHour * 60 + startMin + injIndex * 26;
  const hour = Math.floor(totalMin / 60) % 24;
  const min = totalMin % 60;
  const sec = (startSec + injIndex * 13) % 60;

  const pad = (n: number) => n.toString().padStart(2, "0");
  const acquired = `${baseDate} ${pad(hour)}:${pad(min)}:${pad(sec)}`;

  // Base processed time from image: 11:58:22 next day
  const procTotalMin = 11 * 60 + 58 + injIndex * 4;
  const procHour = Math.floor(procTotalMin / 60) % 24;
  const procMin = procTotalMin % 60;
  const procSec = (22 + injIndex * 7) % 60;
  const processed = `${procDate} ${pad(procHour)}:${pad(procMin)}:${pad(procSec)}`;

  return { acquired, processed };
};

export const checkIsDegradation = (name?: string) => {
  const n = (name || "").toLowerCase();
  return (
    n.includes("degrad") ||
    n.includes("acid") ||
    n.includes("base") ||
    n.includes("peroxide") ||
    n.includes("thermal") ||
    n.includes("photolytic") ||
    n.includes("hydrolysis") ||
    n.includes("oxidation")
  );
};

export const SingleLabSolutionsPage: React.FC<SingleLabSolutionsPageProps> = ({
  injection,
  groupName,
  sectionCode = "GEN",
  header,
  runTimeMin = 30,
  scannedLook = false,
}) => {
  const inj = injection;

  const hasArea = typeof inj.area === "number" && !isNaN(inj.area) && inj.area > 0;
  const isZero =
    inj.isNoPeak === true ||
    (inj.area !== null && inj.area === 0) ||
    (!hasArea && /^(blank|placebo|diluent|no[ _-]?peak)$/i.test((inj.sampleName || "").trim()));

  const currentInj: InjectionData = React.useMemo(() => {
    if (isZero) {
      return { ...inj, isNoPeak: true, area: 0, height: 0, rt: null };
    }
    return { ...inj, isNoPeak: false };
  }, [inj, isZero]);

  const compoundName = header.compound || "Analyte";
  const detectorName = header.detector && !/205\s*nm/i.test(header.detector) ? header.detector : "";
  const baseName = header.baseName || "AMV";

  const cleanBase = (baseName || "AMV")
    .replace(/^AMV_Report_/i, "")
    .replace(/_HPLC$/i, "")
    .replace(/[^a-zA-Z0-9-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 18) || "AMV";
  const dataFileName = `${cleanBase}_${sectionCode}_${inj.no}.lcd`;
  const methodFileName = `${(compoundName || "Analyte").slice(0, 28)}_Assay.lcm`;
  const batchFileName = `${cleanBase}_${sectionCode}.lcb`;

  // Vial number: if inj.no is string like "01" parse it as integer
  const vialNum = inj.no ? parseInt(inj.no, 10) || 1 : 1;
  const sampleId = inj.sampleId || inj.sampleName;

  return (
    <div
      data-page-type="single-chrom-report"
      data-injection-id={inj.id}
      className={`report-page w-full max-w-[210mm] min-h-[296mm] mx-auto p-[10mm_12mm_16mm_12mm] bg-white text-black shadow-md border border-slate-300 relative select-none font-serif ${
        scannedLook ? "scanned-paper" : ""
      }`}
      style={{
        fontFamily: "'Times New Roman', Times, Georgia, serif",
        pageBreakAfter: "always",
        breakAfter: "page",
      }}
    >
      <div className="space-y-3.5 text-black">
        {/* TOP HEADER */}
        <div className="text-center border-b border-black pb-2 mb-3">
          <div className="text-[16px] font-bold tracking-tight text-black font-serif uppercase">
            {header.company || "WESTCOAST PHARMACEUTICAL WORKS LTD."}
          </div>
        </div>

        {/* SECTION 1: Sample Information */}
        <div>
          <div className="text-center font-bold text-[13.5px] mb-2 text-black">
            Sample Information — {groupName}
          </div>

          <div className="text-[11.5px] leading-[1.65] text-black pl-1">
            <div className="flex">
              <span className="w-36 flex-shrink-0 text-black">Sample Name</span>
              <span className="text-black">: {inj.sampleName}</span>
            </div>
            <div className="flex">
              <span className="w-36 flex-shrink-0 text-black">Sample ID</span>
              <span className="text-black">: {sampleId}</span>
            </div>
            <div className="flex">
              <span className="w-36 flex-shrink-0 text-black">Data File</span>
              <span className="text-black font-mono text-[11px]">: {dataFileName}</span>
            </div>
            <div className="flex">
              <span className="w-36 flex-shrink-0 text-black">Tray# / Vial#</span>
              <span className="text-black">: 1 / {vialNum}</span>
            </div>
            <div className="flex">
              <span className="w-36 flex-shrink-0 text-black">Method File</span>
              <span className="text-black">: {methodFileName}</span>
            </div>
            <div className="flex">
              <span className="w-36 flex-shrink-0 text-black">Batch File</span>
              <span className="text-black">: {batchFileName}</span>
            </div>
          </div>
        </div>

        {/* SECTION 2: Chromatogram - Centered Title */}
        <div className="pt-1 relative">
          <div className="text-center font-bold text-[14px] mb-2 text-black">
            Chromatogram
          </div>

          <div className="w-full bg-white flex justify-center py-0.5">
            <ChromatogramSvg
              runTimeMin={runTimeMin}
              injection={currentInj}
              compound={compoundName}
              detector={detectorName}
              width={680}
              height={180}
              boxBorder={true}
            />
          </div>
        </div>

        {/* SECTION 3: Peak Table - Pure Black & White, Crisp Alignment */}
        <div className="pt-2 text-[11px]">
          <div className="text-center font-bold text-[14px] mb-2 text-black">
            Peak Table
          </div>

          <div className="text-[11px] font-bold text-black mb-1.5 flex justify-between items-center px-1">
            <span>&lt;&lt; Detector A &gt;&gt;</span>
            {detectorName ? <span className="font-normal text-[10.5px]">{detectorName}</span> : null}
          </div>

          <table className="ls-table w-full table-fixed border-collapse text-[9.5px] bg-white text-black font-sans">
            <colgroup>
              <col style={{ width: "6%" }} />
              <col style={{ width: "9%" }} />
              <col style={{ width: "10%" }} />
              <col style={{ width: "9%" }} />
              <col style={{ width: "8%" }} />
              <col style={{ width: "10%" }} />
              <col style={{ width: "9%" }} />
              <col style={{ width: "9%" }} />
              <col style={{ width: "8%" }} />
              <col style={{ width: "22%" }} />
            </colgroup>
            <thead>
              <tr className="bg-slate-50 text-black font-bold">
                <th className="px-1 py-1 text-center">Peak#</th>
                <th className="px-1 py-1 text-right">Ret.<br/>Time</th>
                <th className="px-1 py-1 text-right">Area</th>
                <th className="px-1 py-1 text-right">Height</th>
                <th className="px-1 py-1 text-right">Area %</th>
                <th className="px-1 py-1 text-right">Theoretical<br/>Plate</th>
                <th className="px-1 py-1 text-right">Tailing<br/>Factor</th>
                <th className="px-1 py-1 text-center">Res.<br/>(USP)</th>
                <th className="px-1 py-1 text-center">RRT</th>
                <th className="px-1.5 py-1 text-left">Compound Name</th>
              </tr>
            </thead>
            <tbody className="bg-white text-black font-mono tabular-nums">
              {isZero ? (
                <tr className="bg-white">
                  <td className="text-center px-1 py-1">1</td>
                  <td className="text-right px-1 py-1">--</td>
                  <td className="text-right px-1 py-1">0</td>
                  <td className="text-right px-1 py-1">0</td>
                  <td className="text-right px-1 py-1">0.000</td>
                  <td className="text-right px-1 py-1">--</td>
                  <td className="text-right px-1 py-1">--</td>
                  <td className="text-center px-1 py-1">--</td>
                  <td className="text-center px-1 py-1">--</td>
                  <td className="text-left px-1.5 py-1 font-sans font-medium break-words">{inj.statusText || "Not detected at analyte RT"}</td>
                </tr>
              ) : inj.peaks && inj.peaks.length > 1 ? (
                inj.peaks.map((pk, pkIdx) => (
                  <tr key={`pk-row-${pkIdx}`} className="bg-white">
                    <td className="text-center px-1 py-1">{pkIdx + 1}</td>
                    <td className="text-right px-1 py-1">{pk.rt !== null && pk.rt !== undefined && pk.rt > 0 ? pk.rt.toFixed(3) : "--"}</td>
                    <td className="text-right px-1 py-1 font-semibold">{Math.round(pk.area)}</td>
                    <td className="text-right px-1 py-1">{pk.height !== null && pk.height !== undefined ? Math.round(pk.height) : "--"}</td>
                    <td className="text-right px-1 py-1">{pk.areaPct !== null && pk.areaPct !== undefined ? pk.areaPct.toFixed(3) : "--"}</td>
                    <td className="text-right px-1 py-1">{pk.plates ?? "--"}</td>
                    <td className="text-right px-1 py-1">{pk.tailing !== null && pk.tailing !== undefined ? pk.tailing.toFixed(3) : "--"}</td>
                    <td className="text-center px-1 py-1">{pk.resolution || "--"}</td>
                    <td className="text-center px-1 py-1">{pk.rrt || (pk.rt && pk.rt > 0 ? "1.000" : "--")}</td>
                    <td className="text-left px-1.5 py-1 font-sans break-words">{pk.compoundName || compoundName}</td>
                  </tr>
                ))
              ) : inj.degradantInfo ? (
                <>
                  <tr className="bg-white">
                    <td className="text-center px-1 py-1">1</td>
                    <td className="text-right px-1 py-1">{inj.degradantInfo.degradantRt.toFixed(3)}</td>
                    <td className="text-right px-1 py-1 font-semibold">{Math.round(inj.degradantInfo.degradantArea)}</td>
                    <td className="text-right px-1 py-1">{Math.round(inj.degradantInfo.degradantHeight)}</td>
                    <td className="text-right px-1 py-1">{(100 - inj.degradantInfo.remainingPct).toFixed(3)}</td>
                    <td className="text-right px-1 py-1">{inj.degradantInfo.degradantPlates || "--"}</td>
                    <td className="text-right px-1 py-1">{inj.degradantInfo.degradantTailing ? inj.degradantInfo.degradantTailing.toFixed(3) : "--"}</td>
                    <td className="text-center px-1 py-1">{inj.degradantInfo.resolution || "--"}</td>
                    <td className="text-center px-1 py-1">{inj.degradantInfo.degradantRrt.toFixed(3)}</td>
                    <td className="text-left px-1.5 py-1 font-sans break-words">Degradant (RRT {inj.degradantInfo.degradantRrt.toFixed(3)})</td>
                  </tr>
                  <tr className="bg-white">
                    <td className="text-center px-1 py-1">2</td>
                    <td className="text-right px-1 py-1">{inj.rt ? inj.rt.toFixed(3) : "--"}</td>
                    <td className="text-right px-1 py-1 font-semibold">{inj.area !== null ? Math.round(inj.area) : "--"}</td>
                    <td className="text-right px-1 py-1">{inj.height !== null && inj.height !== undefined ? Math.round(inj.height) : "--"}</td>
                    <td className="text-right px-1 py-1">{inj.degradantInfo.remainingPct.toFixed(3)}</td>
                    <td className="text-right px-1 py-1">{inj.plates ?? "--"}</td>
                    <td className="text-right px-1 py-1">{inj.tailing !== null && inj.tailing !== undefined ? inj.tailing.toFixed(3) : "--"}</td>
                    <td className="text-center px-1 py-1">--</td>
                    <td className="text-center px-1 py-1">1.000</td>
                    <td className="text-left px-1.5 py-1 font-sans break-words">{compoundName}</td>
                  </tr>
                </>
              ) : (
                <tr className="bg-white">
                  <td className="text-center px-1 py-1">1</td>
                  <td className="text-right px-1 py-1">{inj.rt && inj.rt > 0 ? inj.rt.toFixed(3) : "--"}</td>
                  <td className="text-right px-1 py-1 font-semibold">{inj.area !== null ? Math.round(inj.area) : "--"}</td>
                  <td className="text-right px-1 py-1">{inj.height !== null && inj.height !== undefined ? Math.round(inj.height) : "--"}</td>
                  <td className="text-right px-1 py-1">{inj.areaPct !== undefined && inj.areaPct !== null ? inj.areaPct.toFixed(3) : "100.000"}</td>
                  <td className="text-right px-1 py-1">{inj.plates ?? "--"}</td>
                  <td className="text-right px-1 py-1">{inj.tailing !== null && inj.tailing !== undefined ? inj.tailing.toFixed(3) : "--"}</td>
                  <td className="text-center px-1 py-1">{inj.resolution || "--"}</td>
                  <td className="text-center px-1 py-1">{inj.rrt || (inj.rt && inj.rt > 0 ? "1.000" : "--")}</td>
                  <td className="text-left px-1.5 py-1 font-sans break-words">{compoundName}</td>
                </tr>
              )}
            </tbody>
            <tfoot className="bg-slate-50/70 font-mono tabular-nums">
              <tr className="font-bold text-black">
                <td className="text-center px-1 py-1 font-sans font-bold">Total</td>
                <td className="text-right px-1 py-1"></td>
                <td className="text-right px-1 py-1 font-bold">
                  {isZero
                    ? 0
                    : inj.peaks && inj.peaks.length > 1
                    ? Math.round(inj.peaks.reduce((s, p) => s + (p.area || 0), 0))
                    : inj.degradantInfo
                    ? Math.round(inj.degradantInfo.degradantArea + (inj.area || 0))
                    : inj.area !== null
                    ? Math.round(inj.area)
                    : "--"}
                </td>
                <td className="text-right px-1 py-1 font-bold">
                  {isZero
                    ? 0
                    : inj.peaks && inj.peaks.length > 1
                    ? inj.peaks.some((p) => p.height !== null && p.height !== undefined)
                      ? Math.round(inj.peaks.reduce((s, p) => s + (p.height || 0), 0))
                      : "--"
                    : inj.degradantInfo
                    ? Math.round(inj.degradantInfo.degradantHeight + (inj.height || 0))
                    : inj.height !== null && inj.height !== undefined
                    ? Math.round(inj.height)
                    : "--"}
                </td>
                <td className="text-right px-1 py-1 font-bold">{isZero ? "0.000" : "100.000"}</td>
                <td className="text-right px-1 py-1" colSpan={5}></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Page Footer */}
      <div className="absolute bottom-[8mm] left-[15mm] right-[15mm] flex justify-start items-center border-t border-black pt-1.5">
        <span className="text-[7.5px] font-mono text-slate-500 tracking-wider">
          DRAFT, not instrument raw data
        </span>
      </div>
    </div>
  );
};
