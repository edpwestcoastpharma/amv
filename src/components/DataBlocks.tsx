import React from "react";
import { AmvSource, GroupData } from "../types";

export const ConflictsDetected: React.FC<{ amvSource?: AmvSource }> = ({ amvSource }) => {
  const conflicts = amvSource?.conflicts || [];
  return (
    <div className="bg-white border border-black text-black font-serif text-[11px] mb-4">
      <div className="bg-slate-100 font-bold px-2 py-1 border-b border-black">
        2. CONFLICTS DETECTED
      </div>
      {conflicts.length === 0 ? (
        <div className="p-2 font-mono text-[10px] text-slate-700">None</div>
      ) : (
        <table className="ls-table w-full table-fixed text-left border-collapse font-sans text-[9.5px]">
          <colgroup>
            <col style={{ width: "24%" }} />
            <col style={{ width: "44%" }} />
            <col style={{ width: "32%" }} />
          </colgroup>
          <thead>
            <tr className="bg-slate-50 font-bold">
              <th className="px-1.5 py-1 text-left">Field / Parameter</th>
              <th className="px-1.5 py-1 text-left">Conflicting Values in Report</th>
              <th className="px-1.5 py-1 text-left">Value Used (Table Preferred)</th>
            </tr>
          </thead>
          <tbody>
            {conflicts.map((c, i) => (
              <tr key={i}>
                <td className="px-1.5 py-1 font-semibold break-words">{c.field}</td>
                <td className="px-1.5 py-1 font-mono text-amber-800 break-words">{c.values.join(" vs ")}</td>
                <td className="px-1.5 py-1 font-mono font-semibold text-emerald-800 break-words">{c.used}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
};

export const MissingData: React.FC<{ amvSource?: AmvSource }> = ({ amvSource }) => {
  const missing = amvSource?.missing || [];
  return (
    <div className="bg-white border border-black text-black font-serif text-[11px] mb-4">
      <div className="bg-slate-100 font-bold px-2 py-1 border-b border-black">
        3. MISSING DATA
      </div>
      {missing.length === 0 ? (
        <div className="p-2 font-mono text-[10px] text-slate-700">None</div>
      ) : (
        <ul className="list-disc ml-6 p-2 space-y-1 font-sans text-[10px] text-slate-800">
          {missing.map((m, i) => (
            <li key={i}>{m}</li>
          ))}
        </ul>
      )}
    </div>
  );
};

export const TraceabilityTable: React.FC<{ groups: GroupData[] }> = ({ groups }) => {
  // Aggregate by section to state EXTRACTED or DERIVED and source section per Rule G5
  const sectionTrace = groups.map((g) => {
    const isDerived =
      !g.isCalculationOnly &&
      g.injections.some(
        (inj) =>
          inj._traceability?.rule === "R2" ||
          inj._traceability?.rule === "R3" ||
          inj._traceability?.rule === "R4" ||
          inj._traceability?.rule === "R5" ||
          inj._traceability?.rule === "R6" ||
          inj._traceability?.rule === "R8" ||
          inj._traceability?.rule === "R9"
      );
    const sourceSection =
      g.injections[0]?._traceability?.sourceSection ||
      (g.isCalculationOnly ? "LOD / LOQ Slope & SD Table" : g.name);
    const rule =
      g.isCalculationOnly
        ? "R1"
        : g.injections[0]?._traceability?.rule || (isDerived ? "DERIVED" : "EXTRACTED");
    const countLabel =
      g.isCalculationOnly && g.analyteMeta && g.analyteMeta.length > 0
        ? `${g.analyteMeta.length} API(s)`
        : `${g.injections.length}`;
    return {
      name: g.name,
      injectionsCount: countLabel,
      mode: isDerived ? "DERIVED (Formulas C1–C5)" : "EXTRACTED VERBATIM (Table)",
      sourceSection,
      rule,
    };
  });

  return (
    <div className="bg-white border border-black text-black font-serif text-[11px] mt-4">
      <div className="bg-slate-100 font-bold px-2 py-1 border-b border-black">
        5. TRACEABILITY TABLE (Principle 0 Numerical Reconcile)
      </div>
      <table className="ls-table w-full table-fixed text-left border-collapse font-sans text-[9.5px]">
        <colgroup>
          <col style={{ width: "26%" }} />
          <col style={{ width: "10%" }} />
          <col style={{ width: "25%" }} />
          <col style={{ width: "28%" }} />
          <col style={{ width: "11%" }} />
        </colgroup>
        <thead>
          <tr className="bg-slate-50 font-bold">
            <th className="px-1.5 py-1 text-left">Validation Section</th>
            <th className="px-1.5 py-1 text-center">Inj. (n)</th>
            <th className="px-1.5 py-1 text-left">Methodology</th>
            <th className="px-1.5 py-1 text-left">Source Section in AMV Report</th>
            <th className="px-1.5 py-1 text-center">Rule</th>
          </tr>
        </thead>
        <tbody>
          {sectionTrace.map((st, i) => (
            <tr key={i}>
              <td className="px-1.5 py-1 font-semibold break-words">{st.name}</td>
              <td className="px-1.5 py-1 text-center font-mono tabular-nums">{st.injectionsCount}</td>
              <td className="px-1.5 py-1 font-mono text-[8.5px] break-words">
                <span className={st.mode.includes("EXTRACTED") ? "text-blue-800 font-semibold" : "text-purple-800 font-semibold"}>
                  {st.mode}
                </span>
              </td>
              <td className="px-1.5 py-1 break-words">{st.sourceSection}</td>
              <td className="px-1.5 py-1 text-center font-mono font-bold text-slate-800">{st.rule}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
