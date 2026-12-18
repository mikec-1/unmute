import { AccessToken } from "livekit-server-sdk";
import { NextResponse } from "next/server";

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
      roomName?: string;
      callerName?: string;
    };

    const roomName = body.roomName?.trim() || "";
    if (!roomName) {
      return NextResponse.json({ error: "roomName is required" }, { status: 400 });
    }

    const callerName = body.callerName?.trim() || "Receptionist";

    const token = new AccessToken(apiKey, apiSecret, {
      identity: "receptionist",
      name: callerName,
      ttl: "1h",
    });

    token.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });

    const jwt = await token.toJwt();

    return NextResponse.json({
      token: jwt,
      serverUrl: livekitUrl,
      roomName,
      identity: "receptionist",
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to generate LiveKit token";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
