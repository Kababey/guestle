// API shapes shared by the Worker and the web app.

import type { FormField, Locale, Settings } from './settings';

export type Role = 'owner' | 'admin' | 'staff';
export type UserStatus = 'pending' | 'approved' | 'rejected';
export type TicketStatus = 'pending' | 'queued' | 'sent' | 'failed';
export type CertificateStatus = TicketStatus;
export type GuestSource = 'form' | 'webhook' | 'import' | 'manual';

export interface SessionUser {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  role: Role;
  status: UserStatus;
}

export interface AuthProviders {
  google: boolean;
  email: boolean;
  dev: boolean;
}

export interface SessionResponse {
  user: SessionUser | null;
  providers: AuthProviders;
  /** False until OWNER_EMAILS is configured — the login page explains how. */
  ownersConfigured: boolean;
}

/** Public, unauthenticated view of the event used by the landing page. */
export interface PublicEvent {
  configured: boolean;
  locale: Locale;
  primaryColor: string;
  logoUrl: string | null;
  event: Settings['event'];
  registration: {
    state: 'open' | 'closed' | 'full' | 'not_configured';
    fields: FormField[];
    dedupBy: string;
    successMessage: string;
    consentText: string;
  };
  turnstileSiteKey: string | null;
}

export interface RegisterRequest {
  firstName: string;
  lastName: string;
  email: string;
  answers: Record<string, string>;
  turnstileToken?: string;
}

export interface PublicTicket {
  firstName: string;
  lastName: string;
  code: string;
  checkedInAt: string | null;
  event: Pick<Settings['event'], 'name' | 'startsAt' | 'endsAt' | 'timezone' | 'venueName' | 'venueAddress' | 'mapUrl'>;
  locale: Locale;
  primaryColor: string;
  logoUrl: string | null;
}

export interface PublicCertificate {
  id: string;
  fullName: string;
  issuedAt: string;
  eventName: string;
  eventDate: string;
  timezone: string;
  organizer: string;
  locale: Locale;
  primaryColor: string;
  template: {
    imageUrl: string | null;
    nameX: number;
    nameY: number;
    nameSize: number;
    nameColor: string;
    font: Settings['certificates']['font'];
    title: string;
  };
}

export interface Guest {
  id: string;
  code: string;
  firstName: string;
  lastName: string;
  email: string;
  /** Sensitive answers are replaced by "••••" unless the caller is an admin requesting them. */
  answers: Record<string, string>;
  source: GuestSource;
  checkedInAt: string | null;
  checkedInBy: string | null;
  checkedInByName: string | null;
  ticketStatus: TicketStatus;
  ticketSentAt: string | null;
  createdAt: string;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export type GuestFilter = 'all' | 'checked_in' | 'not_checked_in' | 'ticket_pending' | 'ticket_failed';

export type ScanStatus = 'checked_in' | 'already_checked_in' | 'revoked' | 'not_found';

export interface ScanResult {
  status: ScanStatus;
  guest?: {
    id: string;
    firstName: string;
    lastName: string;
    /** Answers to fields marked "show to staff", keyed by label. */
    details: { label: string; value: string }[];
  };
  checkedInAt?: string;
  checkedInByName?: string | null;
}

export interface Stats {
  guests: number;
  checkedIn: number;
  tickets: Record<TicketStatus, number>;
  certificates: Record<CertificateStatus, number> & { total: number };
  pendingStaff: number;
  outbox: { queued: number; failed: number; sentToday: number };
  registrationsByDay: { day: string; count: number }[];
  checkinsByInterval: { at: string; count: number }[];
  recentCheckins: { guestId: string | null; name: string; at: string; by: string | null; action: string }[];
}

export interface TeamMember {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  role: Role;
  status: UserStatus;
  createdAt: string;
  lastSeenAt: string | null;
  /** Listed in OWNER_EMAILS — role can't be changed from the panel. */
  locked: boolean;
}

export interface Certificate {
  id: string;
  guestId: string | null;
  fullName: string;
  email: string;
  status: CertificateStatus;
  sentAt: string | null;
  createdAt: string;
}

export interface OutboxItem {
  id: number;
  kind: 'ticket' | 'certificate';
  toEmail: string;
  status: 'queued' | 'sending' | 'sent' | 'failed';
  attempts: number;
  lastError: string | null;
  createdAt: string;
  sentAt: string | null;
}

export interface EmailOverview {
  provider: string;
  from: string;
  configured: boolean;
  dailyLimit: number;
  sentToday: number;
  queued: number;
  failed: number;
  recent: OutboxItem[];
}

export interface ImportRow {
  firstName: string;
  lastName: string;
  email: string;
  answers: Record<string, string>;
}

export interface ImportResult {
  created: number;
  duplicates: number;
  invalid: number;
}

export interface ApiError {
  error: string;
  /** Machine-readable reason, used by the UI to show a translated message. */
  code?: string;
}
