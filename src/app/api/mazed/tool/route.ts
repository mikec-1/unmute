import { NextResponse } from "next/server";
import { getTodayISO } from "@/lib/presets";
import { addToolTrace, getSessionState, popPendingUserSigns } from "@/lib/store";
import { executeAgentTool } from "@/lib/tools";

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const tool = String(body.tool || body.name || "").trim();
    const args = (
      typeof body.args === "object" && body.args !== null
        ? body.args
        : typeof body.arguments === "object" && body.arguments !== null
          ? body.arguments
          : body
    ) as Record<string, unknown>;

    if (!tool) {
      return NextResponse.json(
        {
          error: "Missing 'tool' name",
          supportedTools: [
            "get_latest_user_sign",
            "lookup_business",
            "check_calendar",
            "book_calendar_event",
            "send_confirmation_email",
          ],
        },
        { status: 400 }
      );
    }

    if (tool === "get_latest_user_sign") {
      const started = Date.now();
      const pending = popPendingUserSigns();
      const state = getSessionState();
      const result = {
        hasNewSigns: pending.length > 0,
        signs: pending,
        latestGuidance: state.lastGuidance,
      };
      addToolTrace({
        toolName: "mazed:get_latest_user_sign",
        args,
        result,
        status: "success",
        durationMs: Date.now() - started,
      });
      return NextResponse.json({ ok: true, tool, result });
    }

    if (tool === "check_calendar" && !args.date) {
      args.date = getTodayISO();
    }

    const result = await executeAgentTool(tool, args);
    return NextResponse.json({ ok: !("error" in result), tool, result });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Mazed tool error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
