"use client";

import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { Check, ChevronDown, ChevronUp, Copy, ExternalLink, QrCode } from "lucide-react";

const PUBLIC_BASE_URL_KEY = "unmute.publicBaseUrl";

interface CallInviteCardProps {
  roomName: string;
  callerName: string;
  targetName: string;
  calleeJoined: boolean;
}

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

export function CallInviteCard({
  roomName,
  callerName,
  targetName,
  calleeJoined,
}: CallInviteCardProps) {
  const [origin, setOrigin] = useState("");
  const [customBaseUrl, setCustomBaseUrl] = useState("");
  const [expanded, setExpanded] = useState(true);
  const [tunnelOpen, setTunnelOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setOrigin(window.location.origin);
    try {
      const saved = window.localStorage.getItem(PUBLIC_BASE_URL_KEY) || "";
      setCustomBaseUrl(normalizeBaseUrl(saved));
    } catch {
      // ignore storage access issues
    }
  }, []);

  // Collapse automatically when the callee answers, while letting the user re-open it.
  useEffect(() => {
    setExpanded(!calleeJoined);
  }, [calleeJoined]);

  const effectiveBaseUrl = normalizeBaseUrl(customBaseUrl) || origin;
  const relativePath = `/phone/${encodeURIComponent(roomName)}?caller=${encodeURIComponent(
    callerName
  )}&target=${encodeURIComponent(targetName)}`;
  const joinUrl = effectiveBaseUrl ? `${effectiveBaseUrl}${relativePath}` : relativePath;

  const isLocalhost =
    effectiveBaseUrl.includes("localhost") || effectiveBaseUrl.includes("127.0.0.1");

  const qrMatrix = useMemo(() => {
    if (!effectiveBaseUrl) return null;
    try {
      const qr = QRCode.create(joinUrl, { errorCorrectionLevel: "M" });
      const size = qr.modules.size;
      const margin = 2;
      const viewBoxSize = size + margin * 2;
      const parts: string[] = [];
      for (let row = 0; row < size; row += 1) {
        for (let col = 0; col < size; col += 1) {
          if (qr.modules.get(row, col)) {
            parts.push(`M${col + margin} ${row + margin}h1v1h-1z`);
          }
        }
      }
      return { viewBoxSize, path: parts.join("") };
    } catch {
      return null;
    }
  }, [effectiveBaseUrl, joinUrl]);

  const handleBaseUrlChange = (value: string) => {
    const cleaned = value.trim();
    setCustomBaseUrl(cleaned);
    try {
      const normalized = normalizeBaseUrl(cleaned);
      if (normalized) {
        window.localStorage.setItem(PUBLIC_BASE_URL_KEY, normalized);
      } else {
        window.localStorage.removeItem(PUBLIC_BASE_URL_KEY);
      }
    } catch {
      // ignore storage issues
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  if (calleeJoined && !expanded) {
    return (
      <div className="flex items-center justify-between border-b border-[var(--hairline)] bg-[var(--canvas)] px-4 py-2 text-xs">
        <span className="inline-flex items-center gap-2 font-medium text-[var(--ink)]">
          <span className="h-2 w-2 bg-[var(--ink)]" />
          Phone connected
        </span>
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="inline-flex items-center gap-1 border border-[var(--hairline)] bg-[var(--panel)] px-2 py-1 text-[11px] font-medium text-[var(--ink)] transition hover:bg-white"
        >
          <QrCode className="h-3 w-3" />
          Show QR
        </button>
      </div>
    );
  }

  return (
    <div className="border-b border-[var(--hairline)] bg-[var(--canvas)] px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ink)]">
          <span
            className={`h-2 w-2 ${
              calleeJoined ? "bg-[var(--ink)]" : "tally-live bg-[var(--ink)]"
            }`}
          />
          <span>
            {calleeJoined ? "Phone connected" : "Waiting for them to answer"}
          </span>
        </div>
        {calleeJoined && (
          <button
            type="button"
            onClick={() => setExpanded(false)}
            className="text-[11px] font-medium text-[var(--ink-muted)] underline underline-offset-4 hover:text-[var(--ink)]"
          >
            Hide
          </button>
        )}
      </div>

      <div className="mt-2.5 flex items-start gap-3">
        <div className="shrink-0 border border-[var(--hairline)] bg-white p-1.5">
          {qrMatrix ? (
            <svg
              viewBox={`0 0 ${qrMatrix.viewBoxSize} ${qrMatrix.viewBoxSize}`}
              className="h-[136px] w-[136px] block"
              role="img"
              aria-label={`QR code to answer call in room ${roomName}`}
              shapeRendering="crispEdges"
            >
              <rect width={qrMatrix.viewBoxSize} height={qrMatrix.viewBoxSize} fill="#ffffff" />
              <path d={qrMatrix.path} fill="#0a0a0a" />
            </svg>
          ) : (
            <div className="flex h-[136px] w-[136px] items-center justify-center bg-white text-[11px] text-[var(--ink-muted)]">
              Preparing QR…
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <a
            href={joinUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 bg-[var(--ink)] px-3 py-2 text-xs font-semibold text-white transition hover:opacity-90"
          >
            <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.9} />
            Open phone tab
          </a>

          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center justify-center gap-1.5 border border-[var(--hairline)] bg-[var(--panel)] px-3 py-2 text-xs font-medium text-[var(--ink)] transition hover:bg-white"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5" strokeWidth={2} />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" strokeWidth={1.8} />
                Copy link
              </>
            )}
          </button>

          <p
            title={joinUrl}
            className="truncate border border-[var(--hairline)] bg-[var(--panel)] px-2 py-1 font-mono text-[10px] text-[var(--ink-muted)]"
          >
            {joinUrl}
          </p>
        </div>
      </div>

      {isLocalhost && (
        <div className="mt-2.5 border-t border-[var(--hairline)] pt-2">
          <button
            type="button"
            onClick={() => setTunnelOpen((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
          >
            {tunnelOpen ? (
              <ChevronUp className="h-3 w-3" />
            ) : (
              <ChevronDown className="h-3 w-3" />
            )}
            Scan from a real phone?
          </button>
          {tunnelOpen && (
            <div className="mt-1.5 flex items-center gap-1.5">
              <input
                type="url"
                value={customBaseUrl}
                onChange={(e) => handleBaseUrlChange(e.target.value)}
                placeholder="https://xxxx.ngrok-free.app"
                className="min-w-0 flex-1 border border-[var(--hairline)] bg-[var(--panel)] px-2 py-1 text-[11px] text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--ink)]"
              />
              {customBaseUrl && (
                <button
                  type="button"
                  onClick={() => handleBaseUrlChange("")}
                  className="border border-[var(--hairline)] bg-[var(--panel)] px-2 py-1 text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
                >
                  Clear
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
