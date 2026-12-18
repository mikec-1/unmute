"use client";

import { useEffect, useState } from "react";

/** Keys match PERSONAL_DETAILS in agent/agent.py. */
export const DETAIL_FIELDS = [
  { key: "full_name", label: "Full name", say: "My full name is" },
  { key: "date_of_birth", label: "Date of birth", say: "My date of birth is" },
  { key: "address", label: "Address", say: "My address is" },
  { key: "phone", label: "Phone", say: "My phone number is" },
  { key: "email", label: "Email", say: "My email is" },
  { key: "insurance_number", label: "Social security no.", say: "My social security number is", secret: true },
] as const;

export type MyDetails = Partial<Record<(typeof DETAIL_FIELDS)[number]["key"], string>>;

const STORAGE_KEY = "unmute.myDetails";

/** Details live only in this browser; nothing is sent until the user taps Share. */
export function useMyDetails() {
  const [details, setDetails] = useState<MyDetails>({});
  useEffect(() => {
    try {
      setDetails(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}"));
    } catch {}
  }, []);
  const update = (key: keyof MyDetails, value: string) =>
    setDetails((prev) => {
      const next = { ...prev, [key]: value };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  return [details, update] as const;
}

const mask = (v: string) => (v.length > 4 ? "•••• " + v.slice(-4) : v);

const inputClass =
  "mt-1 min-h-11 w-full border border-[var(--hairline)] bg-[var(--panel)] px-2.5 py-1.5 text-base text-[var(--ink)] focus:outline-none focus:ring-1 focus:ring-[var(--ink)] sm:min-h-0 sm:text-xs";

export function MyDetailsEditor({ details, onChange }: { details: MyDetails; onChange: (key: keyof MyDetails, value: string) => void }) {
  return (
    <details className="mt-3 border-t border-[var(--hairline)] pt-3">
      <summary className="flex min-h-11 cursor-pointer items-center text-[11px] sm:min-h-0 sm:block font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
        My details (stay on this device)
      </summary>
      <div className="mt-2 space-y-2">
        {DETAIL_FIELDS.map((f) => (
          <label key={f.key} className="block text-[11px] text-[var(--ink-muted)]">
            {f.label}
            <input
              type={"secret" in f ? "password" : "text"}
              autoComplete="off"
              value={details[f.key] ?? ""}
              onChange={(e) => onChange(f.key, e.target.value)}
              className={inputClass}
            />
          </label>
        ))}
      </div>
    </details>
  );
}

/** Pops up when the caller asks for personal details; the user taps to say them. */
export function DetailsRequestCard({
  fields,
  details,
  busy,
  onShare,
  onDismiss,
}: {
  fields: string[];
  details: MyDetails;
  busy: boolean;
  onShare: (sentence: string) => void;
  onDismiss: () => void;
}) {
  const asked = DETAIL_FIELDS.filter((f) => fields.includes(f.key));
  const [typed, setTyped] = useState<MyDetails>({});
  const value = (k: keyof MyDetails) => (details[k] || typed[k] || "").trim();
  const sentence = (f: (typeof asked)[number]) => `${f.say} ${value(f.key)}.`;
  const ready = asked.filter((f) => value(f.key));
  if (!asked.length) return null;

  return (
    <div className="border-t border-[var(--hairline)] px-4 pt-2" role="dialog" aria-label="They asked for your details">
      <div className="flex items-center justify-between">
        <p className="font-mono text-[10px] text-[var(--ink-muted)]">They asked for your details</p>
        <button type="button" onClick={onDismiss} className="min-h-11 px-2 text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)] sm:min-h-0 sm:px-0">
          Close
        </button>
      </div>
      <div className="mt-1.5 space-y-1.5">
        {asked.map((f) => (
          <div key={f.key} className="flex items-center gap-2">
            <span className="w-24 shrink-0 text-[11px] sm:w-28 text-[var(--ink-muted)]">{f.label}</span>
            {details[f.key] ? (
              <span className="min-w-0 flex-1 truncate text-xs text-[var(--ink)]">
                {"secret" in f ? mask(details[f.key]!) : details[f.key]}
              </span>
            ) : (
              <input
                placeholder="Not saved, type it"
                value={typed[f.key] ?? ""}
                onChange={(e) => setTyped((p) => ({ ...p, [f.key]: e.target.value }))}
                className={`${inputClass} mt-0 min-w-0 flex-1`}
              />
            )}
            <button
              type="button"
              disabled={busy || !value(f.key)}
              onClick={() => onShare(sentence(f))}
              className="min-h-11 shrink-0 border border-[var(--hairline)] px-3 py-1 text-xs text-[var(--ink)] hover:border-[var(--ink)] disabled:opacity-30 sm:min-h-0 sm:px-2"
            >
              Say it
            </button>
          </div>
        ))}
      </div>
      {ready.length > 1 && (
        <button
          type="button"
          disabled={busy}
          onClick={() => onShare(ready.map(sentence).join(" "))}
          className="mt-2 min-h-11 w-full bg-[var(--ink)] px-3 py-1.5 text-xs font-semibold sm:min-h-0 text-white hover:opacity-90 disabled:opacity-45"
        >
          Say all {ready.length}
        </button>
      )}
    </div>
  );
}
