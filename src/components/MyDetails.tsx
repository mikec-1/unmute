"use client";

import { useEffect, useState } from "react";
import { Check, Eye, EyeOff, ShieldCheck, X } from "lucide-react";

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
type Field = (typeof DETAIL_FIELDS)[number];

/** A made-up account so the demo works out of the box. None of this is real. */
const DEMO_USER: MyDetails = {
  full_name: "Alex Morgan",
  date_of_birth: "12 May 1994",
  address: "Lindengasse 7, 1070 Vienna",
  phone: "+43 660 123 4567",
  email: "alex.morgan@example.com",
  insurance_number: "4821 120594",
};

// v2: earlier test entries are ignored, so every demo starts from the same example user.
const STORAGE_KEY = "unmute.myDetails.v2";

/** Details live only in this browser; nothing is sent until the user taps Say it. */
export function useMyDetails() {
  const [details, setDetails] = useState<MyDetails>(DEMO_USER);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) setDetails(JSON.parse(saved));
    } catch {}
  }, []);
  const update = (key: keyof MyDetails, value: string) =>
    setDetails((prev) => {
      const next = { ...prev, [key]: value };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  const reset = () => {
    localStorage.removeItem(STORAGE_KEY);
    setDetails(DEMO_USER);
  };
  return { details, update, reset };
}

const mask = (v: string) => (v.length > 4 ? "•••• " + v.slice(-4) : v);
const isSecret = (f: Field) => "secret" in f;
const initials = (name = "") =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

export function ProfileButton({ details, onClick }: { details: MyDetails; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-2.5 border-l border-[var(--hairline)] pl-3 text-left"
      aria-label="Open your account"
    >
      <span className="grid h-9 w-9 place-items-center bg-[var(--ink)] text-sm font-semibold text-white">
        {initials(details.full_name)}
      </span>
      <span className="hidden leading-tight md:block">
        <span className="block text-sm font-semibold text-[var(--ink)]">{details.full_name || "Your account"}</span>
        <span className="block text-[11px] text-[var(--ink-muted)]">Demo account</span>
      </span>
    </button>
  );
}

/** Account drawer: the user's details card, always visible, editable in place. */
export function ProfileSheet({
  details,
  onChange,
  onReset,
  onClose,
}: {
  details: MyDetails;
  onChange: (key: keyof MyDetails, value: string) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [reveal, setReveal] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onClick={onClose}>
      <aside
        role="dialog"
        aria-label="Your account"
        className="flex h-full w-full max-w-md flex-col overflow-y-auto bg-[var(--panel)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--hairline)] px-6 py-4">
          <p className="text-sm font-semibold text-[var(--ink)]">Account</p>
          <button type="button" onClick={onClose} aria-label="Close" className="text-[var(--ink-muted)] hover:text-[var(--ink)]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-4 px-6 py-6">
          <span className="grid h-16 w-16 shrink-0 place-items-center bg-[var(--ink)] text-2xl font-semibold text-white">
            {initials(details.full_name)}
          </span>
          <div className="min-w-0">
            <p className="truncate text-xl font-semibold text-[var(--ink)]">{details.full_name || "Your name"}</p>
            <p className="truncate text-sm text-[var(--ink-muted)]">{details.email || "No email saved"}</p>
            <p className="mt-1 font-mono text-[10px] uppercase tracking-wide text-[var(--ink-muted)]">Demo account · ASL</p>
          </div>
        </div>

        <section className="mx-6 border border-[var(--hairline)] bg-[var(--canvas)]">
          <div className="flex items-center justify-between border-b border-[var(--hairline)] px-4 py-3">
            <p className="text-sm font-semibold text-[var(--ink)]">My details card</p>
            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--ink)] hover:opacity-70"
            >
              {editing ? <><Check className="h-3.5 w-3.5" /> Done</> : "Edit"}
            </button>
          </div>
          <dl className="divide-y divide-[var(--hairline)]">
            {DETAIL_FIELDS.map((f) => (
              <div key={f.key} className="px-4 py-3">
                <dt className="font-mono text-[10px] uppercase tracking-wide text-[var(--ink-muted)]">{f.label}</dt>
                {editing ? (
                  <input
                    autoComplete="off"
                    aria-label={f.label}
                    value={details[f.key] ?? ""}
                    onChange={(e) => onChange(f.key, e.target.value)}
                    className="mt-1 w-full border border-[var(--hairline)] bg-[var(--panel)] px-2.5 py-1.5 text-sm text-[var(--ink)] focus:outline-none focus:ring-1 focus:ring-[var(--ink)]"
                  />
                ) : (
                  <dd className="mt-0.5 flex items-center justify-between gap-2 text-sm text-[var(--ink)]">
                    <span className="truncate">
                      {details[f.key]
                        ? isSecret(f) && !reveal ? mask(details[f.key]!) : details[f.key]
                        : <span className="text-[var(--ink-muted)]">Not set</span>}
                    </span>
                    {isSecret(f) && details[f.key] && (
                      <button
                        type="button"
                        onClick={() => setReveal((v) => !v)}
                        aria-label={reveal ? "Hide" : "Show"}
                        className="text-[var(--ink-muted)] hover:text-[var(--ink)]"
                      >
                        {reveal ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    )}
                  </dd>
                )}
              </div>
            ))}
          </dl>
        </section>

        <p className="mx-6 mt-4 flex gap-2 text-xs leading-relaxed text-[var(--ink-muted)]">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Saved on this device only. When a caller asks for a detail, Unmute shows it on your camera and says it only when you tap.
        </p>
        <button
          type="button"
          onClick={onReset}
          className="mx-6 mt-4 mb-6 self-start text-xs text-[var(--ink-muted)] underline hover:text-[var(--ink)]"
        >
          Reset to demo user
        </button>
      </aside>
    </div>
  );
}

/** Pops up big over the camera when the caller asks for personal details. */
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
  const [said, setSaid] = useState<string[]>([]);
  const value = (k: keyof MyDetails) => (details[k] || typed[k] || "").trim();
  const sentence = (f: Field) => `${f.say} ${value(f.key)}.`;
  const share = (list: Field[]) => {
    const nextSaid = [...said, ...list.map((f) => f.key)];
    onShare(list.map(sentence).join(" "));
    setSaid(nextSaid);
    if (asked.every((f) => nextSaid.includes(f.key))) {
      setTimeout(onDismiss, 450);
    }
  };
  const ready = asked.filter((f) => value(f.key) && !said.includes(f.key));
  if (!asked.length) return null;

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-28 z-20 flex justify-center px-6">
      <div
        role="dialog"
        aria-label="They asked for your details"
        className="pointer-events-auto w-full max-w-2xl border border-[var(--ink)] bg-[var(--panel)] shadow-2xl"
      >
        <div className="flex items-center justify-between bg-[var(--ink)] px-5 py-3 text-white">
          <p className="text-base font-semibold">
            They asked for your {asked.map((f) => f.label.toLowerCase()).join(" and ")}
          </p>
          <button type="button" onClick={onDismiss} aria-label="Close" className="opacity-70 hover:opacity-100">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="divide-y divide-[var(--hairline)]">
          {asked.map((f) => {
            const done = said.includes(f.key);
            return (
              <div key={f.key} className="flex items-center gap-4 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <p className="font-mono text-[11px] uppercase tracking-wide text-[var(--ink-muted)]">{f.label}</p>
                  {details[f.key] ? (
                    <p className="truncate text-2xl font-semibold text-[var(--ink)]">
                      {isSecret(f) ? mask(details[f.key]!) : details[f.key]}
                    </p>
                  ) : (
                    <input
                      placeholder="Not saved, type it"
                      aria-label={f.label}
                      value={typed[f.key] ?? ""}
                      onChange={(e) => setTyped((p) => ({ ...p, [f.key]: e.target.value }))}
                      className="mt-1 w-full border border-[var(--hairline)] bg-white px-3 py-2 text-lg text-[var(--ink)] focus:outline-none focus:ring-1 focus:ring-[var(--ink)]"
                    />
                  )}
                </div>
                <button
                  type="button"
                  disabled={busy || !value(f.key) || done}
                  onClick={() => share([f])}
                  className="inline-flex shrink-0 items-center gap-1.5 border border-[var(--ink)] px-5 py-3 text-base font-semibold text-[var(--ink)] hover:bg-[var(--ink)] hover:text-white disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-[var(--ink)]"
                >
                  {done ? <><Check className="h-4 w-4" /> Said</> : "Say it"}
                </button>
              </div>
            );
          })}
        </div>
        {ready.length > 1 && (
          <button
            type="button"
            disabled={busy}
            onClick={() => share(ready)}
            className="w-full bg-[var(--ink)] py-4 text-lg font-semibold text-white hover:opacity-90 disabled:opacity-45"
          >
            Say all {ready.length}
          </button>
        )}
      </div>
    </div>
  );
}
