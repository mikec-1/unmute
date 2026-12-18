// Copyright (c) 2026 Unmute team. Written at Grok Build Hackathon Vienna on 18 December 2026.
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { FRAME_DIM, SAMPLE_FRAMES } from "@/lib/signMatcher";

export const dynamic = "force-dynamic";

const run = promisify(execFile); // no shell: arguments are never parsed as commands
const MAX_TAKES = 10; // newest takes kept per phrase and signer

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

const git = (...args: string[]) => run("git", args, { cwd: process.cwd(), timeout: 60_000 });

/**
 * Shares the sign data through the repo: commits the signer's file if one is given, fetches
 * everyone else's takes and pushes. Touches no other file. Returns what happened, in words.
 */
async function syncWithRepo(name?: string): Promise<string> {
  try {
    const branch = (await git("rev-parse", "--abbrev-ref", "HEAD")).stdout.trim();
    if (name) {
      const path = `data/signs/${name}/${name}.json`;
      await git("add", "--", path);
      // --only: other staged work of the developer stays out of this commit.
      await git("commit", "-m", `data: ${name}'s sign takes`, "--only", "--", path).catch(() => null);
    }
    await git("pull", "--rebase", "--autostash", "origin", branch);
    if (name) await git("push", "origin", `HEAD:${branch}`);
    return name ? `pushed to ${branch}` : `up to date with ${branch}`;
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    // Only the first line: git output can hold a remote address.
    return `not synced: ${text.split("\n").find((l) => /error|fatal|rejected|conflict/i.test(l))?.slice(0, 120) ?? "git failed"}`;
  }
}

/**
 * Adds new takes to data/signs/<name>/<name>.json and shares them through git.
 * With no takes it only fetches everyone else's.
 */
export async function POST(request: Request) {
  // Writing into the repo folder is for training on a laptop, never on a deployed site.
  if (process.env.NODE_ENV === "production") return Response.json({ error: "read-only" }, { status: 403 });
  const body = await request.json().catch(() => null);
  if (body?.sync === true) return Response.json({ git: await syncWithRepo() });
  const name: unknown = body?.name;
  if (typeof name !== "string" || !/^[a-z0-9-]{1,30}$/.test(name)) {
    return Response.json({ error: "name must be letters, digits or dashes" }, { status: 400 });
  }
  const share = () => (body?.share === false ? "kept on this laptop" : syncWithRepo(name));
  // remove: the signer takes a phrase out of their own file, for example after a bad recording.
  if (typeof body?.remove === "string") {
    const own = join(dir, name, `${name}.json`);
    const kept = goodTakes(await readFile(own, "utf8").then(JSON.parse).catch(() => null));
    if (!(body.remove in kept)) return Response.json({ removed: 0, git: "nothing of yours to delete" });
    delete kept[body.remove];
    await writeFile(own, JSON.stringify(kept));
    return Response.json({ removed: 1, git: await share() });
  }
  const takes = goodTakes(body?.takes);
  if (Object.keys(takes).some((phrase) => phrase.length > 40)) {
    return Response.json({ error: "phrase too long" }, { status: 400 });
  }
  if (!Object.keys(takes).length) return Response.json({ error: "no valid takes" }, { status: 400 });
  await mkdir(join(dir, name), { recursive: true });
  const file = join(dir, name, `${name}.json`);
  // New takes are added to the ones already in the file, so a phrase can be trained again and again.
  const all = goodTakes(await readFile(file, "utf8").then(JSON.parse).catch(() => null));
  for (const [phrase, fresh] of Object.entries(takes)) {
    all[phrase] = [...(all[phrase] ?? []), ...fresh].slice(-MAX_TAKES);
  }
  await writeFile(file, JSON.stringify(all));
  // share: false keeps the takes on this laptop only (used by the self-test).
  return Response.json({ saved: Object.keys(takes).length, git: await share() });
}
