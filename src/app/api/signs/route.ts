// Copyright (c) 2026 Unmute team. Written at Grok Build Hackathon Vienna on 18 December 2026.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { FRAME_DIM, SAMPLE_FRAMES } from "@/lib/signMatcher";

export const dynamic = "force-dynamic";

/** Every signer's exported takes from data/signs/<signer>/*.json, merged per phrase. Read-only. */
export async function GET() {
  const dir = join(process.cwd(), "data", "signs");
  const merged: Record<string, number[][]> = {};
  const files = await readdir(dir, { recursive: true }).catch(() => [] as string[]);
  for (const file of files.filter((f) => f.endsWith(".json")).sort()) {
    try {
      const takes: unknown = JSON.parse(await readFile(join(dir, file), "utf8"));
      if (!takes || typeof takes !== "object") continue;
      for (const [phrase, list] of Object.entries(takes)) {
        if (!Array.isArray(list)) continue;
        // A take with the wrong length would never match, so it is dropped here.
        const good = list.filter((t): t is number[] =>
          Array.isArray(t) && t.length === SAMPLE_FRAMES * FRAME_DIM && t.every((v) => typeof v === "number"));
        if (good.length) merged[phrase] = [...(merged[phrase] ?? []), ...good];
      }
    } catch {
      // An unreadable file is skipped, the other signers still load.
    }
  }
  return Response.json(merged);
}
