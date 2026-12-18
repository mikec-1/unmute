import { NextResponse } from "next/server";
import { getSessionState, resetSessionState, setSessionContext } from "@/lib/store";

export async function GET() {
  return NextResponse.json({ state: getSessionState() });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      action?: string;
      activeMode?: "call" | "vision";
      activeGoal?: string;
      targetBusiness?: string;
      userName?: string;
      userEmail?: string;
      callActive?: boolean;
    };

    if (body.action === "reset") {
      const state = resetSessionState({
        activeMode: body.activeMode,
        activeGoal: body.activeGoal,
        targetBusiness: body.targetBusiness,
        userName: body.userName,
        userEmail: body.userEmail,
      });
      return NextResponse.json({ ok: true, state });
    }

    const state = setSessionContext({
      activeMode: body.activeMode,
      activeGoal: body.activeGoal,
      targetBusiness: body.targetBusiness,
      userName: body.userName,
      userEmail: body.userEmail,
      callActive: body.callActive,
    });
    return NextResponse.json({ ok: true, state });
  } catch (err) {
    const message = err instanceof Error ? err.message : "State update failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
