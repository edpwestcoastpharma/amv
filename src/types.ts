export interface DegradantInfo {
  condition: string;
  remainingPct: number;
  degradantRrt: number;
  degradantRt: number;
  degradantArea: number;
  degradantHeight: number;
  degradantPlates: number;
  degradantTailing: number;
  resolution: string;
}

export interface PeakData {
  compoundName: string;
  shortName?: string;
  sampleName?: string;
  rt: number | null;
  renderRt?: number;
  area: number;
  height?: number | null;
  tailing?: number | null;
  plates?: number | null;
  areaPct?: number | null;
  resolution?: string | null;
  rrt?: string | null;
  concUgMl?: number | null;
  levelPct?: number | null;
  addedMg?: number | null;
  recoveredMg?: number | null;
  recoveryPct?: number | null;
  weightMg?: number | null;
  assayPct?: number | null;
  snRatio?: number | null;
  analystLabel?: string;
  blockLabel?: string;
  statusText?: string;
  renderHalfWidthSec?: number;
  isNoPeak?: boolean;
}

export interface InjectionData {
  id: string;
  no: string;
  sampleName: string;
  sampleId: string;
  compoundName?: string;
  rt: number | null;
  renderRt?: number;
  area: number | null;
  height: number | null;
  tailing: number | null;
  plates: number | null;
  areaPct: number | null;
  resolution: string | null;
  rrt: string | null;
  concUgMl?: number | null;
  levelPct?: number | null;
  addedMg?: number | null;
  recoveredMg?: number | null;
  recoveryPct?: number | null;
  weightMg?: number | null;
  assayPct?: number | null;
  snRatio?: number | null;
  analystLabel?: string;
  blockLabel?: string;
  statusText?: string;
  renderHalfWidthSec?: number;
  peaks?: PeakData[];
  _trace?: [number, number][];
  _traceability?: { rule: string; sourceSection: string; };
  degradantInfo?: DegradantInfo;
  isNoPeak?: boolean;
}

export interface AnalyteSectionMeta {
  compoundName: string;
  shortName?: string;
  concUgMl?: number | null;
  rtMin?: number | null;
  hasPrintedRt?: boolean;
  regression?: {
    slope: number;
    intercept: number;
    r: number;
    r2: number;
    residualSd?: number | null;
  } | null;
  lod?: {
    method?: string | null;
    slope?: number | null;
    sdResponse?: number | null;
    concUgMl?: number | null;
    pctOfWorkingConc?: number | null;
    snRatio?: number | null;
    area?: number | null;
  } | null;
  loq?: {
    method?: string | null;
    slope?: number | null;
    sdResponse?: number | null;
    concUgMl?: number | null;
    pctOfWorkingConc?: number | null;
    snRatio?: number | null;
    area?: number | null;
    recoveryPct?: number | null;
    precisionRsdPct?: number | null;
  } | null;
}

export interface GroupData {
  id: string;
  name: string;
  kind?: string;
  sectionType?:
    | "sst"
    | "specificity"
    | "linearity"
    | "range"
    | "accuracy"
    | "methodPrec"
    | "intermPrec"
    | "robustness"
    | "stability"
    | "lod"
    | "loq"
    | "cu";
  isCalculationOnly?: boolean;
  fixedSampleId?: string;
  compound?: string;
  analyteMeta?: AnalyteSectionMeta[];
  injections: InjectionData[];
}

export interface ReportHeader {
  company: string;
  address: string;
  compound: string;
  detector: string;
  analyst: string;
  date: string;
  baseName: string;
  batchNo?: string;
  reportNo?: string;
  strength?: string;
}

export interface StatsResult {
  n: number;
  avg: number | null;
  rsd: number | null;
  max: number | null;
  min: number | null;
  sd: number | null;
}

export interface AnalyteConfig {
  name: string;
  shortName?: string;
  strength?: string;
  workingConcUgMl?: number;
  rtMin?: number | null;
  sst?: { area: number; weightMg?: number | null; tailing?: number | null; plates?: number | null; rt?: number | null; height?: number | null; sampleName?: string }[];
  specificity?: { sampleName: string; rt?: number | null; area?: number | null; height?: number | null; tailing?: number | null; plates?: number | null; isNoPeak?: boolean; statusText?: string }[];
  linearity?: { levelPct: number; concUgMl: number; meanArea?: number; area?: number; areas?: number[]; replicateNo?: number; rt?: number | null; height?: number | null; tailing?: number | null; plates?: number | null; sampleName?: string }[];
  regression?: { slope: number; intercept: number; r: number; r2: number; residualSd?: number | null };
  range?: { levelPct?: number; concUgMl?: number; levelPpm?: number; setNo?: number; replicateNo?: number; sampleId?: string; sampleName?: string; area?: number | null; areas?: number[]; rt?: number | null; height?: number | null; tailing?: number | null; plates?: number | null }[];
  accuracy?: { levelPct: number; addedMg: number; recoveredMg: number; recoveryPct: number; area?: number | null; rt?: number | null; height?: number | null; tailing?: number | null; plates?: number | null; sampleName?: string }[];
  methodPrec?: { weightMg?: number | null; assayPct: number; area?: number | null; rt?: number | null; height?: number | null; tailing?: number | null; plates?: number | null; sampleName?: string }[];
  analyst1Prec?: { weightMg?: number | null; assayPct: number; area?: number | null; rt?: number | null; height?: number | null; tailing?: number | null; plates?: number | null; sampleName?: string }[];
  intermPrec?: { weightMg?: number | null; assayPct: number; area?: number | null; rt?: number | null; height?: number | null; tailing?: number | null; plates?: number | null; sampleName?: string }[];
  robustness?: { condition: string; rsdPct?: number; tailing?: number | null; plates?: number | null; n: number; meanArea?: number; rt?: number | null; injections?: { area: number; rt?: number | null; height?: number | null; tailing?: number | null; plates?: number | null; sampleName?: string }[] }[];
  stability?: { hours: number; stdArea: number; splArea: number; diffPct: number; stdRt?: number | null; splRt?: number | null; tailing?: number | null; plates?: number | null }[];
  lod?: { method?: string | null; slope?: number | null; sdResponse?: number | null; concUgMl: number; pctOfWorkingConc?: number | null; snRatio?: number | null; area?: number | null; height?: number | null; rt?: number | null };
  loq?: { method?: string | null; slope?: number | null; sdResponse?: number | null; concUgMl: number; pctOfWorkingConc?: number | null; snRatio?: number | null; area?: number | null; recoveryPct?: number | null; precisionRsdPct?: number | null; height?: number | null; rt?: number | null; injections?: { area: number; recoveryPct?: number | null; height?: number | null; rt?: number | null }[] };
}

export interface AmvSource {
  headerInfo?:  { company?: string; reportNo?: string; batchNo?: string; reportDate?: string; analyst?: string; testParameter?: string };
  product:      { name: string; strength: string; labelClaim: string };
  method:       { runTimeMin: number; flowRate: number; columnTempC: number;
                  wavelengthNm: number; injectionVolUl: number;
                  workingConcUgMl: number };
  analyteRtMin: number | null;       // Specificity table, standard solution row (null when unprinted in AMV report)
  analytes?:    AnalyteConfig[];     // Multi-content / multi-API AMV support (2, 3, or more peaks per chromatogram)
  sst:          { area: number; weightMg?: number | null; tailing?: number | null; plates?: number | null; rt?: number | null; height?: number | null; sampleName?: string }[];
  linearity:    { levelPct: number; concUgMl: number; meanArea?: number; area?: number; areas?: number[]; replicateNo?: number; rt?: number | null; height?: number | null; tailing?: number | null; plates?: number | null; sampleName?: string }[];
  range?:       { levelPpm?: number; levelPct?: number; concUgMl?: number; setNo?: number; replicateNo?: number; sampleId?: string; sampleName?: string; area?: number | null; areas?: number[]; rt?: number | null; height?: number | null; tailing?: number | null; plates?: number | null }[];
  regression:   { slope: number; intercept: number; r: number; r2: number; residualSd?: number | null };
  accuracy:     { levelPct: number; addedMg: number; recoveredMg: number;
                  recoveryPct: number; area?: number | null; rt?: number | null; height?: number | null; tailing?: number | null; plates?: number | null; sampleName?: string }[];
  methodPrec:   { weightMg?: number | null; assayPct: number; area?: number | null; rt?: number | null; height?: number | null; tailing?: number | null; plates?: number | null; sampleName?: string }[];
  analyst1Prec?: { weightMg?: number | null; assayPct: number; area?: number | null; rt?: number | null; height?: number | null; tailing?: number | null; plates?: number | null; sampleName?: string }[];
  intermPrec:   { weightMg?: number | null; assayPct: number; area?: number | null; rt?: number | null; height?: number | null; tailing?: number | null; plates?: number | null; sampleName?: string }[];
  robustness:   { condition: string; rsdPct: number;
                  tailing?: number | null; plates?: number | null; n: number; meanArea?: number; rt?: number | null;
                  injections?: { area: number; rt?: number | null; height?: number | null; tailing?: number | null; plates?: number | null; sampleName?: string }[] }[];
  hasSpecificity?: boolean;
  specificityInjections?: { sampleName: string; rt?: number | null; area?: number; height?: number; tailing?: number | null; plates?: number | null; isNoPeak?: boolean; statusText?: string; peaks?: PeakData[] }[];
  stability:    { hours: number; stdArea: number; splArea: number;
                  diffPct: number; stdRt?: number | null; splRt?: number | null; tailing?: number | null; plates?: number | null }[];
  lod?:         { method?: string | null; slope?: number | null; sdResponse?: number | null; concUgMl: number; pctOfWorkingConc?: number | null; snRatio?: number | null; area?: number | null; height?: number | null; rt?: number | null };
  loq?:         { method?: string | null; slope?: number | null; sdResponse?: number | null; concUgMl: number; pctOfWorkingConc?: number | null; snRatio?: number | null; area?: number | null; recoveryPct?: number | null; height?: number | null; rt?: number | null;
                  precisionRsdPct?: number | null; injections?: { area: number; recoveryPct?: number | null; height?: number | null; rt?: number | null }[] };
  degradation:  { condition: string; remainingPct: number;
                  degradantRrt: number; analyteArea?: number; degradantArea?: number; degradantRt?: number }[] | null;
  contentOfUniformity?: { sampleName: string; area: number; contentPct: number; rt?: number; height?: number }[];
  conflicts:    { field: string; values: string[]; used: string }[];
  missing:      string[];
}
