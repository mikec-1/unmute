import type { CalendarEvent, CustomSignMap, DemoPreset } from "./types";

export const DEFAULT_CUSTOM_SIGNS: CustomSignMap = {
  Thumb_Up: "Yes, confirm and book that slot",
  Thumb_Down: "No, that does not work — ask for another option",
  Open_Palm: "Hold on a moment, please wait or repeat",
  Closed_Fist: "Politely decline and end or cancel",
  Pointing_Up: "Select option 1 / Ask for earliest available",
  Victory: "Ask if they accept ÖGK / public insurance",
  ILoveYou: "Thank them warmly and request email confirmation",
  Fingers_1: "Option 1 / 1 PM (or 1 person)",
  Fingers_2: "Option 2 / 2 PM (or 2 people)",
  Fingers_3: "Option 3 / 3 PM (or 3 people)",
  Fingers_4: "Option 4 / 4 PM (or 4 people)",
  Fingers_5: "Option 5 / 5 PM (or 5 people)",
  Head_Nod: "Yes, agreed",
  Head_Shake: "No, not that one",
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
      notes: "Busy slot — triggers automatic conflict detection when 2 PM is offered.",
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
    id: "doctor-huber",
    label: "Book Doctor (Dr. Huber)",
    targetBusiness: "Ordination Dr. Huber",
    goal: "Book a general checkup appointment today if possible, confirm ÖGK insurance acceptance, and send confirmation email.",
    userContext: "Patient: Mike, prefers late afternoon today, insured with ÖGK.",
    sampleReceptionistLine:
      "Ordination Dr. Huber, good afternoon! Yes we accept ÖGK. Today we only have 2 PM or 5 PM free — which works for you?",
  },
  {
    id: "figlmueller",
    label: "Dinner Table (Figlmüller)",
    targetBusiness: "Figlmüller Wollzeile",
    goal: "Reserve a table for today evening for 2–4 people, avoid schedule conflicts, and confirm via email.",
    userContext: "Guest: Mike, wants indoor seating if available.",
    sampleReceptionistLine:
      "Figlmüller Wollzeile! For how many guests and what time were you thinking—around 14:30 or 19:00?",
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
