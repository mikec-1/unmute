import type { CalendarEvent, CustomSignMap, DemoPreset } from "./types";

export const DEFAULT_CUSTOM_SIGNS: CustomSignMap = {
  Thumb_Up: "Yes, that sounds good",
  Thumb_Down: "No, that doesn't work for me",
  Open_Palm: "Hi / Goodbye",
  Closed_Fist: "Hold on a second, or could you repeat that?",
  Pointing_Up: "Option 1",
  Victory: "Thank you so much",
  ILoveYou: "Thank you, goodbye!",
  Fingers_1: "1",
  Fingers_2: "2",
  Fingers_3: "3",
  Fingers_4: "4",
  Fingers_5: "5",
  Head_Nod: "Yes",
  Head_Shake: "No",
};

export function getTodayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getTomorrowISO(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
}

export function createInitialCalendarEvents(): CalendarEvent[] {
  const today = getTodayISO();
  const tomorrow = getTomorrowISO();

  return [
    {
      id: "cal-1",
      title: "Algorithms & Systems Lecture (TU Wien)",
      date: today,
      startTime: "14:00",
      endTime: "15:30",
      location: "Karlsplatz 13, 1040 Wien",
      notes: "Busy slot. Triggers automatic conflict detection when 2 PM is offered.",
      bookedByAgent: false,
    },
    {
      id: "cal-2",
      title: "Hackathon Demo Prep",
      date: today,
      startTime: "18:00",
      endTime: "19:30",
      location: "WU Library & Learning Center",
      bookedByAgent: false,
    },
    {
      id: "cal-3",
      title: "Team Sync",
      date: tomorrow,
      startTime: "10:00",
      endTime: "11:00",
      location: "Vienna",
      bookedByAgent: false,
    },
  ];
}

export const DEMO_PRESETS: DemoPreset[] = [
  {
    id: "live-relay",
    label: "Live Call Relay",
    targetBusiness: "Live Call",
    goal: "",
    userContext: "User: Mike, non-verbal / deaf, steering live via signs, head nods, and ASL phrases.",
    sampleReceptionistLine:
      "Hello! Thanks for calling — how can I help you today?",
  },
  {
    id: "figlmueller",
    label: "Dinner Table (Figlmüller)",
    targetBusiness: "Figlmüller Wollzeile",
    goal: "Reserve a table for today evening for 2–4 people, avoid schedule conflicts, and confirm via email.",
    userContext: "Guest: Mike, wants indoor seating if available.",
    sampleReceptionistLine:
      "Figlmüller Wollzeile! For how many guests and what time were you thinking, around 14:30 or 19:00?",
  },
  {
    id: "heating-tech",
    label: "Heating Technician",
    targetBusiness: "WienTherm Hausservice",
    goal: "Schedule a radiator inspection tomorrow afternoon without overlapping existing morning meetings.",
    userContext: "Tenant: Mike, Leopoldstadt 1020 Wien, intercom #14.",
    sampleReceptionistLine:
      "WienTherm dispatch here. Our technician can come tomorrow at 10 AM or 3 PM. Which slot should I lock in?",
  },
];

export interface BusinessDirectoryEntry {
  name: string;
  category: string;
  phone: string;
  address: string;
  hours: string;
  notes: string;
}

export const VIENNA_BUSINESS_DIRECTORY: BusinessDirectoryEntry[] = [
  {
    name: "Ordination Dr. Huber",
    category: "General Practice / Arzt",
    phone: "+43 1 555 0142",
    address: "Mariahilfer Straße 48, 1070 Wien",
    hours: "Mon–Fri 08:00–18:00",
    notes: "Accepts ÖGK, SVS, BVAEB. Walk-ins and same-day checkups available.",
  },
  {
    name: "Figlmüller Wollzeile",
    category: "Restaurant",
    phone: "+43 1 512 6177",
    address: "Wollzeile 5, 1010 Wien",
    hours: "Daily 11:30–22:30",
    notes: "Famous schnitzel restaurant; indoor courtyard & main hall seating.",
  },
  {
    name: "WienTherm Hausservice",
    category: "Heating & Plumbing",
    phone: "+43 1 555 0890",
    address: "Praterstraße 31, 1020 Wien",
    hours: "Mon–Sat 07:00–19:00",
    notes: "2-hour arrival windows; SMS/email confirmation supported.",
  },
];
