import React, { useRef, useState } from "react";
import { Upload, Loader2, Sparkles, CheckCircle2, Key, AlertTriangle, FileSpreadsheet, ExternalLink } from "lucide-react";
import { AmvSource } from "../types";

interface AiExtractionCardProps {
  onExtractionSuccess: (data: AmvSource) => void;
  onFlash: (msg: string, type: "success" | "err" | "warn") => void;
  onDirectPdfDownload?: () => void;
  onLoadSample?: () => void;
}

export const AiExtractionCard: React.FC<AiExtractionCardProps> = ({
  onExtractionSuccess,
  onFlash,
  onDirectPdfDownload,
  onLoadSample,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [showKeyInput, setShowKeyInput] = useState<boolean>(() => {
    return Boolean(localStorage.getItem("AMV_CUSTOM_GEMINI_KEY"));
  });
  const [customKey, setCustomKey] = useState<string>(() => {
    return localStorage.getItem("AMV_CUSTOM_GEMINI_KEY") || "";
  });
  const [lastError, setLastError] = useState<string | null>(null);

  const handleKeyChange = (val: string) => {
    setCustomKey(val);
    if (val.trim()) {
      localStorage.setItem("AMV_CUSTOM_GEMINI_KEY", val.trim());
    } else {
      localStorage.removeItem("AMV_CUSTOM_GEMINI_KEY");
    }
  };

  const handleFileSelection = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    processFile(file);
  };

  const cleanErrorMessage = (raw: string): string => {
    if (!raw) return "An unexpected error occurred during processing.";
    let str = String(raw).trim();
    try {
      if (str.includes('{"error"') || (str.startsWith("{") && str.endsWith("}"))) {
        const match = str.match(/\{[\s\S]*\}/);
        if (match) {
          const parsed = JSON.parse(match[0]);
          if (parsed?.error?.message) {
            str = parsed.error.message;
          }
        }
      }
    } catch (_) {}

    if (
      str.includes("RESOURCE_EXHAUSTED") ||
      str.includes("429") ||
      str.includes("Quota exceeded") ||
      str.includes("limit: 20") ||
      str.includes("per day limit exceeded")
    ) {
      return "Gemini Free-Tier daily limit reached (20 requests/day). To extract without limits, paste your free Gemini API key below, or click 'Load Sample Report' to test immediately.";
    }
    if (
      str.includes("503") ||
      str.includes("UNAVAILABLE") ||
      str.includes("high demand") ||
      str.includes("spikes in demand")
    ) {
      return "Google Gemini is currently experiencing high demand. Please try again in 10-30 seconds or provide your own Gemini API key.";
    }
    return str.length > 250 ? str.slice(0, 250) + "..." : str;
  };

  const processFile = async (file: File) => {
    if (file.size > 20 * 1024 * 1024) {
      const mb = (file.size / (1024 * 1024)).toFixed(1);
      const msg = `File is too large (${mb} MB). Please upload a PDF or image under 20 MB.`;
      setLastError(msg);
      onFlash(msg, "err");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    setIsProcessing(true);
    setLastError(null);
    setStatusMessage(`Reading ${file.name}...`);

    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const res = reader.result as string;
          resolve(res.split(",")[1]);
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      let mimeType = file.type || "application/pdf";
      if (/\.pdf$/i.test(file.name)) mimeType = "application/pdf";
      else if (/\.png$/i.test(file.name)) mimeType = "image/png";
      else if (/\.jpe?g$/i.test(file.name)) mimeType = "image/jpeg";
      else if (/\.webp$/i.test(file.name)) mimeType = "image/webp";

      setStatusMessage("Extracting all validation tables with multi-model fallback...");

      const payloadBody = JSON.stringify({
        base64Data,
        mimeType,
        fileName: file.name,
        customKey: customKey.trim() || undefined,
      });

      let response!: Response;
      let responseText = "";
      let json: any = null;

      for (let netAttempt = 0; netAttempt < 2; netAttempt++) {
        response = await fetch("/api/extract-amv", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payloadBody,
        });
        responseText = await response.text();
        try {
          json = JSON.parse(responseText);
          break;
        } catch {
          const trimmed = responseText.trim();
          const isWarmupHtml = trimmed.startsWith("<");
          if (isWarmupHtml && netAttempt === 0) {
            setStatusMessage("Server warming up, retrying extraction...");
            await new Promise((r) => setTimeout(r, 2000));
            continue;
          }
          console.warn("Non-JSON /api/extract-amv response:", {
            status: response.status,
            contentType: response.headers.get("content-type"),
            preview: trimmed.slice(0, 200),
          });
          if (!response.ok) {
            throw new Error(
              `Server returned HTTP ${response.status}. The uploaded file might be too large or timed out.`
            );
          }
          if (!trimmed) {
            throw new Error(`Server returned an empty response (HTTP ${response.status}). Please try again.`);
          }
          if (isWarmupHtml) {
            throw new Error("The backend server was temporarily unavailable or restarting. Please try uploading again.");
          }
          throw new Error(`Server returned invalid JSON (HTTP ${response.status}). Please try again.`);
        }
      }

      if (!response.ok || !json?.success) {
        const rawErr = json?.error || json?.detail || "Failed to process document with AI";
        const isQuota =
          json?.errorType === "QUOTA_EXHAUSTED" ||
          String(rawErr).includes("RESOURCE_EXHAUSTED") ||
          String(rawErr).includes("429");
        if (isQuota) {
          setShowKeyInput(true);
        }
        throw new Error(cleanErrorMessage(rawErr));
      }

      const extractedData = json.data;
      if (!extractedData || typeof extractedData !== "object") {
        throw new Error("Extracted AMV payload was empty or malformed. Please try again.");
      }
      onExtractionSuccess(extractedData);
      onFlash(
        `Successfully extracted AMV report for ${extractedData.product?.name || "analyte"}!`,
        "success"
      );
    } catch (err: any) {
      console.error(err);
      const clean = cleanErrorMessage(err?.message || "Failed to process document");
      setLastError(clean);
      if (clean.includes("Gemini") || clean.includes("quota")) {
        setShowKeyInput(true);
      }
      onFlash(`Extraction failed: ${clean}`, "err");
    } finally {
      setIsProcessing(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <div className="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 rounded-lg text-white p-4 shadow-sm border border-indigo-900/50 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-md bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <h3 className="font-semibold text-xs uppercase tracking-wider text-indigo-200">
              AMV Generator &amp; Auto-Extractor
            </h3>
            <p className="text-[11px] text-slate-300">
              Upload your lab AMV PDF/images to extract all 8 validation parameters
            </p>
          </div>
        </div>

        {onLoadSample && (
          <button
            onClick={onLoadSample}
            type="button"
            className="text-[11px] px-2.5 py-1 rounded bg-indigo-800/60 hover:bg-indigo-700/80 border border-indigo-600/50 text-indigo-200 hover:text-white transition flex items-center gap-1.5"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-indigo-300" />
            <span>Load Sample Data</span>
          </button>
        )}
      </div>

      {lastError && (
        <div className="p-3 rounded bg-amber-950/70 border border-amber-600/60 text-amber-200 text-xs flex items-start gap-2.5 animate-fadeIn">
          <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="space-y-1.5 flex-1">
            <p className="font-medium text-amber-100">{lastError}</p>
            <div className="flex items-center gap-3 pt-1 text-[11px]">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="underline hover:text-white font-semibold text-amber-300"
              >
                Try upload again
              </button>
              {onLoadSample && (
                <button
                  type="button"
                  onClick={onLoadSample}
                  className="underline hover:text-white font-semibold text-emerald-300"
                >
                  Load full sample AMV report
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <div
        onClick={() => fileInputRef.current?.click()}
        className={`border-2 border-dashed rounded-lg p-3 text-center cursor-pointer transition-all ${
          isProcessing
            ? "border-indigo-400 bg-indigo-950/40 pointer-events-none"
            : "border-indigo-700/60 hover:border-indigo-400 bg-indigo-950/20 hover:bg-indigo-900/30"
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.png,.jpg,.jpeg,.webp"
          onChange={handleFileSelection}
          className="hidden"
        />
        {isProcessing ? (
          <div className="py-1.5 flex flex-col items-center justify-center gap-1.5 text-indigo-300">
            <Loader2 className="w-5 h-5 animate-spin text-indigo-400" />
            <p className="text-xs font-medium">{statusMessage}</p>
          </div>
        ) : (
          <div className="py-1 flex flex-col items-center justify-center gap-1">
            <div className="flex items-center gap-1.5">
              <Upload className="w-4 h-4 text-indigo-300" />
              <span className="text-xs font-semibold text-white">
                Upload AMV Report Document (PDF, Images)
              </span>
            </div>
            <p className="text-[10px] text-indigo-300/80">
              Extracts all validation tables &amp; plots authentic Shimadzu chromatograms automatically
            </p>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between text-[10px] text-indigo-300/80">
        <span className="flex items-center gap-1">
          <CheckCircle2 className="w-3 h-3 text-emerald-400" />
          Traceable generation • Multi-model AI fallback active
        </span>
        <button
          onClick={() => setShowKeyInput(!showKeyInput)}
          className="underline hover:text-white transition-colors flex items-center gap-1"
        >
          <Key className="w-3 h-3" />
          {showKeyInput ? "Hide API Key settings" : (customKey ? "Custom Key (Saved)" : "Custom Gemini Key")}
        </button>
      </div>

      {showKeyInput && (
        <div className="pt-2 border-t border-indigo-900/60 space-y-2">
          <div className="flex items-center justify-between">
            <label className="block text-[10px] text-indigo-300 uppercase font-semibold">
              Optional Custom Gemini API Key (Bypasses Free Quota):
            </label>
            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noreferrer"
              className="text-[10px] text-indigo-400 hover:text-indigo-200 underline flex items-center gap-0.5"
            >
              Get free key at Google AI Studio <ExternalLink className="w-2.5 h-2.5 inline" />
            </a>
          </div>
          <input
            type="password"
            value={customKey}
            onChange={(e) => handleKeyChange(e.target.value)}
            placeholder="AIzaSy... (Saved in browser, overrides server free-tier quota)"
            className="w-full px-2.5 py-1.5 text-xs bg-indigo-950/80 border border-indigo-700/60 rounded text-white placeholder-slate-500 focus:outline-none focus:border-indigo-400 font-mono"
          />
          <p className="text-[10px] text-indigo-300/70">
            Tip: Your key is securely stored in your local browser and sent directly to the server for processing.
          </p>
        </div>
      )}
    </div>
  );
};
