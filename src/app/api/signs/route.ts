// Copyright (c) 2026 Unmute team. Written at Grok Build Hackathon Vienna on 18 December 2026.
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { FRAME_DIM, SAMPLE_FRAMES } from "@/lib/signMatcher";

export const dynamic = "force-dynamic";

const dir = join(process.cwd(), "data", "signs");
type Taught = Record<string, number[][]>;

/** Keeps the takes with the right shape. A take with the wrong length would never match. */
function goodTakes(takes: unknown): Taught {
  const clean: Taught = {};
  if (!takes || typeof takes !== "object") return clean;
  for (const [phrase, list] of Object.entries(takes)) {
    if (!Array.isArray(list)) continue;
    const good = list.filter((t): t is number[] =>
      Array.isArray(t) && t.length === SAMPLE_FRAMES * FRAME_DIM && t.every((v) => typeof v === "number"));
    if (good.length) clean[phrase] = good;
  }
  return clean;
}

/** Every signer's takes from data/signs/<signer>/*.json, merged per phrase. The recogniser uses only these. */
export async function GET() {
  const merged: Taught = {};
  const files = await readdir(dir, { recursive: true }).catch(() => [] as string[]);
  for (const file of files.filter((f) => f.endsWith(".json")).sort()) {
    try {
      const takes = goodTakes(JSON.parse(await readFile(join(dir, file), "utf8")));
      for (const [phrase, good] of Object.entries(takes)) merged[phrase] = [...(merged[phrase] ?? []), ...good];
    } catch {
      // An unreadable file is skipped, the other signers still load.
    }
  }
  return Response.json(merged);
}

/** Saves one signer's takes as data/signs/<name>/<name>.json, ready to commit. */
export async function POST(request: Request) {
  // Writing into the repo folder is for training on a laptop, never on a deployed site.
  if (process.env.NODE_ENV === "production") return Response.json({ error: "read-only" }, { status: 403 });
  const body = await request.json().catch(() => null);
  const name: unknown = body?.name;
  if (typeof name !== "string" || !/^[a-z0-9-]{1,30}$/.test(name)) {
    return Response.json({ error: "name must be letters, digits or dashes" }, { status: 400 });
  }
  const takes = goodTakes(body?.takes);
  if (Object.keys(takes).some((phrase) => phrase.length > 40)) {
    return Response.json({ error: "phrase too long" }, { status: 400 });
  }
  if (!Object.keys(takes).length) return Response.json({ error: "no valid takes" }, { status: 400 });
  await mkdir(join(dir, name), { recursive: true });
  const file = join(dir, name, `${name}.json`);
  // Phrases already in the file stay unless this browser has its own takes of them: no silent loss.
  const before = goodTakes(await readFile(file, "utf8").then(JSON.parse).catch(() => null));
  await writeFile(file, JSON.stringify({ ...before, ...takes }));
  return Response.json({ saved: Object.keys(takes).length });
}
