// Event configuration, stored as one JSON document in the `settings` table and
// edited from the admin panel. Everything that used to be hard-coded for a single
// event (name, venue, agenda, form questions, email copy, branding) lives here.

export type Locale = 'en' | 'tr';

export type FieldType =
  | 'text'
  | 'email'
  | 'tel'
  | 'number'
  | 'date'
  | 'textarea'
  | 'select'
  | 'radio'
  | 'checkbox';

export interface FormField {
  /** Stable key used in storage, exports and webhooks. Lowercase, no spaces. */
  id: string;
  label: string;
  type: FieldType;
  required: boolean;
  /** Choices for select / radio. */
  options?: string[];
  placeholder?: string;
  help?: string;
  /** Encrypted at rest and hidden from staff (e.g. national ID numbers). */
  sensitive?: boolean;
  /** Show this answer to staff on the guest list and scan result. */
  showToStaff?: boolean;
  /** Only ask this question when another field has a given answer. */
  showWhen?: { field: string; equals: string } | null;
}

export interface AgendaItem {
  time: string;
  title: string;
  detail?: string;
}

export interface InfoBlock {
  title: string;
  body: string;
}

export interface LinkItem {
  label: string;
  url: string;
}

export type CertificateFont = 'serif' | 'sans' | 'script';

export interface Settings {
  event: {
    name: string;
    tagline: string;
    organizer: string;
    description: string;
    /** ISO-8601 UTC instant, or '' when not set. */
    startsAt: string;
    endsAt: string;
    /** IANA time zone used to display dates, e.g. "Europe/Istanbul". */
    timezone: string;
    venueName: string;
    venueAddress: string;
    mapUrl: string;
    agenda: AgendaItem[];
    /** Extra sections shown on the event page and in ticket emails (transport, parking…). */
    info: InfoBlock[];
    links: LinkItem[];
    contactEmail: string;
  };
  branding: {
    /** Hex colour used for buttons, links and email accents. */
    primaryColor: string;
    locale: Locale;
    /** Cache-buster that changes whenever a logo is uploaded; '' means no logo. */
    logoVersion: string;
  };
  registration: {
    open: boolean;
    /** ISO instant after which the form closes automatically, or ''. */
    closesAt: string;
    /** Maximum number of guests, 0 for unlimited. */
    capacity: number;
    /** "email" or the id of a custom field (e.g. a national ID) used to detect duplicates. */
    dedupBy: string;
    fields: FormField[];
    successMessage: string;
    /** Text shown under the submit button, e.g. a privacy notice. */
    consentText: string;
  };
  tickets: {
    /**
     * off: tickets wait until an admin sends them.
     * on: every new registration gets its ticket right away.
     * scheduled: like "off" until `autoSendFrom`, then like "on".
     */
    autoSend: 'off' | 'on' | 'scheduled';
    autoSendFrom: string;
    emailSubject: string;
    emailIntro: string;
  };
  certificates: {
    /** Cache-buster for the uploaded background; '' uses the built-in design. */
    templateVersion: string;
    /** Name position as a fraction of the template width / height (0–1). */
    nameX: number;
    nameY: number;
    /** Font size as a fraction of the template width. */
    nameSize: number;
    nameColor: string;
    font: CertificateFont;
    title: string;
    emailSubject: string;
    emailIntro: string;
  };
  email: {
    fromName: string;
    replyTo: string;
  };
}

export const DEFAULT_SETTINGS: Settings = {
  event: {
    name: '',
    tagline: '',
    organizer: '',
    description: '',
    startsAt: '',
    endsAt: '',
    timezone: 'UTC',
    venueName: '',
    venueAddress: '',
    mapUrl: '',
    agenda: [],
    info: [],
    links: [],
    contactEmail: '',
  },
  branding: {
    primaryColor: '#4f46e5',
    locale: 'en',
    logoVersion: '',
  },
  registration: {
    open: false,
    closesAt: '',
    capacity: 0,
    dedupBy: 'email',
    fields: [
      { id: 'phone', label: 'Phone number', type: 'tel', required: false, showToStaff: false },
      { id: 'organization', label: 'Organization', type: 'text', required: false, showToStaff: true },
    ],
    successMessage: '',
    consentText: '',
  },
  tickets: {
    autoSend: 'on',
    autoSendFrom: '',
    emailSubject: '',
    emailIntro: '',
  },
  certificates: {
    templateVersion: '',
    nameX: 0.5,
    nameY: 0.5,
    nameSize: 0.045,
    nameColor: '#111827',
    font: 'serif',
    title: '',
    emailSubject: '',
    emailIntro: '',
  },
  email: {
    fromName: '',
    replyTo: '',
  },
};

/** Deep-merges stored settings over the defaults so new options get sensible values after upgrades. */
export function withDefaults(stored: unknown): Settings {
  return merge(DEFAULT_SETTINGS, stored) as Settings;
}

function merge(base: unknown, patch: unknown): unknown {
  if (patch === undefined || patch === null) return base;
  if (Array.isArray(base)) return Array.isArray(patch) ? patch : base;
  if (isObject(base)) {
    if (!isObject(patch)) return base;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(base)) out[key] = merge(base[key], patch[key]);
    return out;
  }
  return typeof patch === typeof base ? patch : base;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export const FIELD_ID_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;

/** Turns a label into a field id, e.g. "Student ID #" → "student_id". */
export function slugifyFieldId(label: string): string {
  const s = label
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return /^[a-z]/.test(s) ? s : `field_${s}`.slice(0, 40);
}

/** Whether a conditional field should be shown given the current answers. */
export function isFieldVisible(field: FormField, answers: Record<string, string>): boolean {
  if (!field.showWhen?.field) return true;
  return (answers[field.showWhen.field] ?? '') === field.showWhen.equals;
}

export type RegistrationState = 'open' | 'closed' | 'full' | 'not_configured';

export function registrationState(s: Settings, guestCount: number, now = Date.now()): RegistrationState {
  if (!s.event.name) return 'not_configured';
  if (!s.registration.open) return 'closed';
  if (s.registration.closesAt && Date.parse(s.registration.closesAt) <= now) return 'closed';
  if (s.registration.capacity > 0 && guestCount >= s.registration.capacity) return 'full';
  return 'open';
}

export function ticketsAutoSendActive(s: Settings, now = Date.now()): boolean {
  if (s.tickets.autoSend === 'on') return true;
  if (s.tickets.autoSend === 'scheduled' && s.tickets.autoSendFrom) {
    return Date.parse(s.tickets.autoSendFrom) <= now;
  }
  return false;
}
