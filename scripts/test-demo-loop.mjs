#!/usr/bin/env node

const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function tomorrowISO() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
}

const checks = [];

function check(name, ok, detail = "") {
  checks.push({ ok });
  const suffix = !ok && detail ? ` — ${detail}` : "";
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${suffix}`);
}

async function post(path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`${path} ${res.status} ${JSON.stringify(json)}`);
  }
  return json;
}

async function getState() {
  const res = await fetch(`${BASE}/api/state`);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`GET /api/state ${res.status} ${JSON.stringify(json)}`);
  }
  return json.state;
}

function hasEvent(calendar, { date, startTime, endTime, titleIncludes }) {
  return (calendar ?? []).some(
    (event) =>
      event.date === date &&
      event.startTime === startTime &&
      event.endTime === endTime &&
      String(event.title).includes(titleIncludes)
  );
}

async function resetSession() {
  return post("/api/state", { action: "reset" });
}

async function main() {
  const today = todayISO();
  const tomorrow = tomorrowISO();
  let cleaned = false;

  try {
    const reset = await resetSession();
    const calendar = reset.state?.calendar ?? [];
    const seeded =
      hasEvent(calendar, {
        date: today,
        startTime: "14:00",
        endTime: "15:30",
        titleIncludes: "Lecture",
      }) &&
      hasEvent(calendar, {
        date: tomorrow,
        startTime: "10:00",
        endTime: "11:00",
        titleIncludes: "Team Sync",
      });
    check(
      "1 reset seeds lecture + Team Sync",
      seeded,
      `today=${today} tomorrow=${tomorrow}`
    );

    const lookup = await post("/api/mazed/tool", {
      tool: "lookup_business",
      args: { query: "Dr. Huber" },
    });
    const matches = lookup.result?.matches ?? [];
    const foundHuber =
      lookup.result?.found === true &&
      matches.some((match) => String(match.address ?? "").includes("Mariahilfer"));
    check("2 lookup Dr. Huber", foundHuber, `found=${lookup.result?.found}`);

    const calendarCheck = await post("/api/mazed/tool", {
      tool: "check_calendar",
      args: { date: today },
    });
    const busy = calendarCheck.result?.busySlots ?? [];
    const free = calendarCheck.result?.freeSlots ?? [];
    const afterCheck = await getState();
    const guidance = String(afterCheck.lastGuidance ?? "");
    const calendarOk =
      busy.some((slot) => slot.startTime === "14:00") &&
      free.includes("17:00-18:00") &&
      guidance.includes("Busy") &&
      guidance.includes("5 PM is free");
    check(
      "3 check_calendar conflict and free slot",
      calendarOk,
      `busy=${busy.map((slot) => slot.startTime).join(",")} free=${free.join(",")} guidance=${guidance}`
    );

    const conflict = await post("/api/mazed/tool", {
      tool: "book_calendar_event",
      args: {
        title: "Conflict Test",
        date: today,
        startTime: "14:00",
        endTime: "14:30",
      },
    });
    check(
      "4 refuse 14:00 double-book",
      conflict.result?.booked === false && conflict.result?.conflictDetected === true,
      `booked=${conflict.result?.booked} conflictDetected=${conflict.result?.conflictDetected}`
    );

    const booked = await post("/api/mazed/tool", {
      tool: "book_calendar_event",
      args: {
        title: "Doctor Checkup - Dr. Huber",
        date: today,
        startTime: "17:00",
        endTime: "17:30",
        location: "Mariahilfer Straße 48, 1070 Wien",
      },
    });
    check("5 book 17:00 checkup", booked.result?.booked === true, `booked=${booked.result?.booked}`);

    await post("/api/mazed/tool", {
      tool: "update_user_coaching",
      args: {
        guidance: "Booked for 5 PM today.",
        suggestedSigns: ["ILoveYou"],
        tone: "confirmed",
      },
    });
    const coached = await getState();
    const coachingOk =
      coached.lastGuidance === "Booked for 5 PM today." &&
      Array.isArray(coached.suggestedSigns) &&
      coached.suggestedSigns.includes("ILoveYou");
    check(
      "6 coaching reflected in state",
      coachingOk,
      `guidance=${coached.lastGuidance} signs=${JSON.stringify(coached.suggestedSigns)}`
    );

    await post("/api/mazed/tool", {
      tool: "send_confirmation_email",
      args: {
        subject: "Dr. Huber Confirmed",
        body: "Today at 17:00.",
      },
    });
    const emailed = await getState();
    const emailOk = (emailed.emails ?? []).some(
      (email) => email.subject === "Dr. Huber Confirmed" && email.body === "Today at 17:00."
    );
    check("7 confirmation email artifact", emailOk, `emails=${(emailed.emails ?? []).length}`);

    const tomorrowConflict = await post("/api/mazed/tool", {
      tool: "book_calendar_event",
      args: {
        title: "Tomorrow Curveball",
        date: tomorrow,
        startTime: "10:00",
        endTime: "10:30",
      },
    });
    check(
      "8 tomorrow Team Sync conflict",
      tomorrowConflict.result?.conflictDetected === true,
      `conflictDetected=${tomorrowConflict.result?.conflictDetected}`
    );

    const finalReset = await resetSession();
    cleaned = true;
    const restored = finalReset.state ?? {};
    const restoredCalendar = restored.calendar ?? [];
    const spotless =
      finalReset.ok === true &&
      (restored.emails ?? []).length === 0 &&
      !restoredCalendar.some((event) => String(event.title).includes("Doctor Checkup")) &&
      hasEvent(restoredCalendar, {
        date: today,
        startTime: "14:00",
        endTime: "15:30",
        titleIncludes: "Lecture",
      }) &&
      hasEvent(restoredCalendar, {
        date: tomorrow,
        startTime: "10:00",
        endTime: "11:00",
        titleIncludes: "Team Sync",
      });
    check("9 reset leaves demo spotless", spotless, `emails=${(restored.emails ?? []).length}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    check("unexpected error", false, message);
  } finally {
    if (!cleaned) {
      try {
        await resetSession();
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        check("cleanup reset", false, message);
      }
    }
  }

  const passed = checks.filter((item) => item.ok).length;
  console.log(`\n${passed}/${checks.length} passed`);
  if (passed !== checks.length) process.exit(1);
}

main();
