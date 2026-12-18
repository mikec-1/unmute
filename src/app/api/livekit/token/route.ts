import { RoomAgentDispatch, RoomConfiguration } from "@livekit/protocol";
import { AccessToken } from "livekit-server-sdk";
import { NextResponse } from "next/server";

export async function GET() {
  const livekitUrl = process.env.LIVEKIT_URL?.trim() || "";
  const apiKey = process.env.LIVEKIT_API_KEY?.trim() || "";
  const apiSecret = process.env.LIVEKIT_API_SECRET?.trim() || "";

  return NextResponse.json({
    configured: Boolean(livekitUrl && apiKey && apiSecret),
    serverUrlConfigured: Boolean(livekitUrl),
    mazedConfigured: Boolean(process.env.MAZED_API_KEY?.trim()),
  });
}

export async function POST(request: Request) {
  try {
    const livekitUrl = process.env.LIVEKIT_URL?.trim();
    const apiKey = process.env.LIVEKIT_API_KEY?.trim();
    const apiSecret = process.env.LIVEKIT_API_SECRET?.trim();

    if (!livekitUrl || !apiKey || !apiSecret) {
      return NextResponse.json(
        {
          error:
            "Missing LIVEKIT_URL, LIVEKIT_API_KEY, or LIVEKIT_API_SECRET in .env.local",
        },
        { status: 400 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      mode?: "call" | "vision";
      targetBusiness?: string;
      goal?: string;
      userName?: string;
      userEmail?: string;
      roomName?: string;
      listenIdentity?: string;
      callKind?: "live" | "demo";
    };

    const roomName =
      body.roomName?.trim() ||
      `unmute-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const identity = `unmute-user-${Math.random().toString(36).slice(2, 7)}`;

    const dispatchMetadata = JSON.stringify({
      mode: body.mode || "call",
      targetBusiness: body.targetBusiness || "Ordination Dr. Huber",
      goal:
        body.goal ||
        "Book a checkup appointment today without calendar conflicts.",
      userName: body.userName || "Mike",
      userEmail:
        body.userEmail ||
        process.env.DEMO_USER_EMAIL?.trim() ||
        "mike@example.com",
      listenIdentity: body.listenIdentity?.trim() || "",
      callKind: body.callKind === "live" ? "live" : "demo",
    });

    const token = new AccessToken(apiKey, apiSecret, {
      identity,
      name: body.userName || "Mike",
      ttl: "1h",
    });

    token.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });

    token.roomConfig = new RoomConfiguration({
      agents: [
        new RoomAgentDispatch({
          agentName: "unmute-agent",
          metadata: dispatchMetadata,
        }),
      ],
    });

    const jwt = await token.toJwt();

    return NextResponse.json({
      token: jwt,
      serverUrl: livekitUrl,
      roomName,
      identity,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to generate LiveKit token";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
