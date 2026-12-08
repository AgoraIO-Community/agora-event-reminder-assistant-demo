import type { DatabaseSync } from 'node:sqlite';
import { getSandboxDb, withSandboxTransaction } from './sandbox-db';
import { getScenarioKnowledge } from './scenario-knowledge';

export const DEFAULT_EVENT_ID = 'evt-voice-ai-walkthrough';
export const SANDBOX_LABEL = 'Sandbox — simulated record';
export const JOIN_LINK_POLICY = 'rsvp_yes_or_maybe' as const;

export type RsvpResponse = 'pending' | 'yes' | 'no' | 'maybe';
export type MutableRsvpResponse = 'yes' | 'no' | 'maybe';

export interface AgendaItem {
  minutes: number;
  topic: string;
}

export interface FormattedTimeWindow {
  timeZone: string;
  dateFormatted: string;
  startTimeFormatted: string;
  endTimeFormatted: string;
  rangeFormatted: string;
  utcOffset: string;
  fullFormatted: string;
}

export interface PublicEventDetails {
  eventId: string;
  title: string;
  organizer: string;
  location: string;
  description: string;
  durationMinutes: number;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  agenda: AgendaItem[];
  joinLinkPolicy: typeof JOIN_LINK_POLICY;
  joinLinkPolicySummary: string;
  eventLocalTime: FormattedTimeWindow;
  attendeeLocalTime: FormattedTimeWindow & { differsFromEventZone: boolean };
}

export interface DemoInvitationPreset {
  id: 'valid-alex' | 'valid-jordan' | 'expired-taylor' | 'invalid-token';
  label: string;
  token: string;
  kind: 'valid' | 'expired' | 'invalid';
}

export const DEMO_INVITATION_PRESETS: readonly DemoInvitationPreset[] = [
  {
    id: 'valid-alex',
    label: 'Valid invite: Alex Rivera',
    token: 'inv-valid-alex',
    kind: 'valid',
  },
  {
    id: 'valid-jordan',
    label: 'Valid invite: Jordan Chen',
    token: 'inv-valid-jordan',
    kind: 'valid',
  },
  {
    id: 'expired-taylor',
    label: 'Expired invite: Taylor',
    token: 'inv-expired-taylor',
    kind: 'expired',
  },
  {
    id: 'invalid-token',
    label: 'Wrong/Invalid token',
    token: 'inv-bogus-999',
    kind: 'invalid',
  },
] as const;

export interface EventDetailsResult {
  ok: true;
  httpStatus: 200;
  source: 'sandbox';
  sandboxLabel: string;
  updatedAt: string;
  event: PublicEventDetails;
}

export interface VerifiedRsvpResult {
  ok: true;
  httpStatus: 200;
  status: 'verified';
  source: 'sandbox';
  sandboxLabel: string;
  updatedAt: string;
  eventId: string;
  idempotentReplay?: boolean;
  attendee: {
    invitationId: string;
    displayName: string;
  };
  rsvp: {
    response: RsvpResponse;
    updatedAt: string | null;
    attendeeTimeZone: string;
    lastConfirmationId: string | null;
  };
  joinLinkPolicy: typeof JOIN_LINK_POLICY;
  joinLinkDisclosed: boolean;
  joinUrl: string | null;
}

export interface RejectedRsvpResult {
  ok: false;
  httpStatus: 400 | 403 | 404 | 409;
  status:
    | 'invalid_or_expired_invitation'
    | 'invalid_rsvp_response'
    | 'missing_confirmation_id'
    | 'confirmation_id_conflict'
    | 'event_not_found';
  message: string;
  source: 'sandbox';
  sandboxLabel: string;
  updatedAt: string;
}

export type AttendeeRsvpResult = VerifiedRsvpResult | RejectedRsvpResult;

interface EventRow {
  event_id: string;
  title: string;
  organizer: string;
  location: string;
  description: string;
  time_zone: string;
  starts_at: string;
  ends_at: string;
  duration_minutes: number;
  agenda_json: string;
  join_link_policy: string;
}

interface InvitationRow {
  invitation_id: string;
  invite_token: string;
  event_id: string;
  attendee_name: string;
  attendee_email: string;
  join_url: string;
  expires_at: string;
  revoked: number;
}

interface RsvpRow {
  invitation_id: string;
  event_id: string;
  response: RsvpResponse;
  attendee_time_zone: string | null;
  last_confirmation_id: string | null;
  updated_at: string;
}

function seedIfNeeded(db: DatabaseSync): void {
  const existing = db
    .prepare('SELECT event_id FROM events WHERE event_id = ?')
    .get(DEFAULT_EVENT_ID) as { event_id: string } | undefined;
  if (existing) {
    return;
  }

  const knowledge = getScenarioKnowledge();
  const endsMs = Date.parse(knowledge.session.endsAt);
  const futureExpiry = new Date(endsMs + 7 * 24 * 60 * 60 * 1000).toISOString();
  const pastExpiry = '2024-01-15T00:00:00.000Z';

  db.prepare(
    `INSERT OR IGNORE INTO events (
      event_id, title, organizer, location, description, time_zone,
      starts_at, ends_at, duration_minutes, agenda_json, join_link_policy
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    DEFAULT_EVENT_ID,
    knowledge.title,
    knowledge.organizer,
    knowledge.location,
    knowledge.description,
    knowledge.timeZone,
    knowledge.session.startsAt,
    knowledge.session.endsAt,
    knowledge.session.durationMinutes,
    JSON.stringify(knowledge.agenda),
    JOIN_LINK_POLICY,
  );

  const insertInvite = db.prepare(
    `INSERT OR IGNORE INTO invitations (
      invitation_id, invite_token, event_id, attendee_name,
      attendee_email, join_url, expires_at, revoked
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
  );

  insertInvite.run(
    'invitation-alex-01',
    'inv-valid-alex',
    DEFAULT_EVENT_ID,
    'Alex Rivera',
    'alex.rivera@example.test',
    'https://sandbox.agora.example/join/evt-voice-ai-walkthrough?ticket=alex-rivera-01',
    futureExpiry,
  );
  insertInvite.run(
    'invitation-jordan-02',
    'inv-valid-jordan',
    DEFAULT_EVENT_ID,
    'Jordan Chen',
    'jordan.chen@example.test',
    'https://sandbox.agora.example/join/evt-voice-ai-walkthrough?ticket=jordan-chen-02',
    futureExpiry,
  );
  insertInvite.run(
    'invitation-taylor-03',
    'inv-expired-taylor',
    DEFAULT_EVENT_ID,
    'Taylor Morgan',
    'taylor.morgan@example.test',
    'https://sandbox.agora.example/join/evt-voice-ai-walkthrough?ticket=taylor-morgan-03',
    pastExpiry,
  );
}

function ensureSeededDb(): DatabaseSync {
  const db = getSandboxDb();
  const existing = db
    .prepare('SELECT event_id FROM events WHERE event_id = ?')
    .get(DEFAULT_EVENT_ID) as { event_id: string } | undefined;
  if (!existing) {
    withSandboxTransaction((txDb) => {
      seedIfNeeded(txDb);
    });
  }
  return db;
}

/**
 * Validates an IANA time zone name using `Intl.DateTimeFormat`, falling back
 * to the event's default time zone if empty or invalid.
 */
export function resolveValidTimeZone(
  timeZone: string | null | undefined,
  fallbackZone = 'America/New_York',
): string {
  const candidate = timeZone?.trim();
  if (!candidate) {
    return fallbackZone;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return fallbackZone;
  }
}

function formatWindowInZone(
  startsAt: string,
  endsAt: string,
  timeZone: string,
): FormattedTimeWindow {
  const start = new Date(startsAt);
  const end = new Date(endsAt);

  const dateFormatted = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(start);

  const startTimeFormatted = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
  }).format(start);

  const endTimeFormatted = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(end);

  const utcOffset =
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'longOffset',
    })
      .formatToParts(start)
      .find((part) => part.type === 'timeZoneName')
      ?.value.replace('GMT', 'UTC') || 'UTC';

  const rangeFormatted = `${startTimeFormatted} – ${endTimeFormatted} (${utcOffset})`;
  const fullFormatted = `${dateFormatted}, ${rangeFormatted}`;

  return {
    timeZone,
    dateFormatted,
    startTimeFormatted,
    endTimeFormatted,
    rangeFormatted,
    utcOffset,
    fullFormatted,
  };
}

function getBoundTokenForParticipant(
  db: DatabaseSync,
  participantId: string | undefined,
  eventId: string,
): string | undefined {
  const normalized = participantId?.trim();
  if (!normalized) return undefined;
  const row = db
    .prepare(
      'SELECT invite_token FROM session_bindings WHERE participant_id = ? AND event_id = ?',
    )
    .get(normalized, eventId) as { invite_token: string } | undefined;
  return row?.invite_token;
}

function findActiveInvitation(
  db: DatabaseSync,
  eventId: string,
  inviteToken: string | undefined,
  nowMs = Date.now(),
): InvitationRow | null {
  const token = inviteToken?.trim();
  if (!token) return null;

  const row = db
    .prepare(
      `SELECT invitation_id, invite_token, event_id, attendee_name,
              attendee_email, join_url, expires_at, revoked
       FROM invitations
       WHERE invite_token = ? AND event_id = ?`,
    )
    .get(token, eventId) as InvitationRow | undefined;

  if (!row || row.revoked === 1) {
    return null;
  }
  const expiresMs = Date.parse(row.expires_at);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    return null;
  }
  return row;
}

function buildRejectedRsvp(
  httpStatus: RejectedRsvpResult['httpStatus'],
  status: RejectedRsvpResult['status'],
  message: string,
): RejectedRsvpResult {
  return {
    ok: false,
    httpStatus,
    status,
    message,
    source: 'sandbox',
    sandboxLabel: SANDBOX_LABEL,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Binds an invitation token to a participant's server session so subsequent
 * voice tool and workspace lookups stay scoped without exposing tokens to the LLM.
 */
export function bindInvitationSession(params: {
  participantId: string;
  inviteToken: string;
  eventId?: string;
}): {
  ok: boolean;
  httpStatus: 200 | 400;
  participantId: string;
  eventId: string;
  bound: boolean;
  source: 'sandbox';
  sandboxLabel: string;
  updatedAt: string;
} {
  const eventId = params.eventId?.trim() || DEFAULT_EVENT_ID;
  const participantId = params.participantId?.trim();
  const inviteToken = params.inviteToken?.trim() ?? '';
  const updatedAt = new Date().toISOString();

  if (!participantId) {
    return {
      ok: false,
      httpStatus: 400,
      participantId: '',
      eventId,
      bound: false,
      source: 'sandbox',
      sandboxLabel: SANDBOX_LABEL,
      updatedAt,
    };
  }

  withSandboxTransaction((db) => {
    seedIfNeeded(db);
    db.prepare(
      `INSERT INTO session_bindings (participant_id, event_id, invite_token, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(participant_id, event_id) DO UPDATE SET
         invite_token = excluded.invite_token,
         updated_at = excluded.updated_at`,
    ).run(participantId, eventId, inviteToken, updatedAt);
  });

  return {
    ok: true,
    httpStatus: 200,
    participantId,
    eventId,
    bound: true,
    source: 'sandbox',
    sandboxLabel: SANDBOX_LABEL,
    updatedAt,
  };
}

/**
 * Returns public event details with both event local time (`America/New_York`)
 * and attendee local time. Never discloses attendee records or personal join links.
 */
export function getEventDetails(params?: {
  eventId?: string;
  attendeeTimeZone?: string;
}): EventDetailsResult | RejectedRsvpResult {
  const db = ensureSeededDb();
  const eventId = params?.eventId?.trim() || DEFAULT_EVENT_ID;
  const row = db
    .prepare(
      `SELECT event_id, title, organizer, location, description, time_zone,
              starts_at, ends_at, duration_minutes, agenda_json, join_link_policy
       FROM events
       WHERE event_id = ?`,
    )
    .get(eventId) as EventRow | undefined;

  if (!row) {
    return buildRejectedRsvp(404, 'event_not_found', 'Event not found.');
  }

  const resolvedAttendeeZone = resolveValidTimeZone(
    params?.attendeeTimeZone,
    row.time_zone,
  );
  const eventLocalTime = formatWindowInZone(row.starts_at, row.ends_at, row.time_zone);
  const attendeeLocalTime = {
    ...formatWindowInZone(row.starts_at, row.ends_at, resolvedAttendeeZone),
    differsFromEventZone: resolvedAttendeeZone !== row.time_zone,
  };
  const agenda = JSON.parse(row.agenda_json) as AgendaItem[];

  return {
    ok: true,
    httpStatus: 200,
    source: 'sandbox',
    sandboxLabel: SANDBOX_LABEL,
    updatedAt: new Date().toISOString(),
    event: {
      eventId: row.event_id,
      title: row.title,
      organizer: row.organizer,
      location: row.location,
      description: row.description,
      durationMinutes: row.duration_minutes,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      timeZone: row.time_zone,
      agenda,
      joinLinkPolicy: JOIN_LINK_POLICY,
      joinLinkPolicySummary:
        'Personal join link is disclosed only to verified invitees whose current RSVP is yes or maybe.',
      eventLocalTime,
      attendeeLocalTime,
    },
  };
}

function formatVerifiedRsvp(params: {
  invitation: InvitationRow;
  response: RsvpResponse;
  attendeeTimeZone: string;
  lastConfirmationId: string | null;
  rsvpUpdatedAt: string | null;
  idempotentReplay?: boolean;
}): VerifiedRsvpResult {
  const { invitation, response, attendeeTimeZone, lastConfirmationId, rsvpUpdatedAt } =
    params;
  const joinLinkDisclosed = response === 'yes' || response === 'maybe';
  return {
    ok: true,
    httpStatus: 200,
    status: 'verified',
    source: 'sandbox',
    sandboxLabel: SANDBOX_LABEL,
    updatedAt: rsvpUpdatedAt ?? new Date().toISOString(),
    eventId: invitation.event_id,
    ...(params.idempotentReplay ? { idempotentReplay: true } : {}),
    attendee: {
      invitationId: invitation.invitation_id,
      displayName: invitation.attendee_name,
    },
    rsvp: {
      response,
      updatedAt: rsvpUpdatedAt,
      attendeeTimeZone,
      lastConfirmationId,
    },
    joinLinkPolicy: JOIN_LINK_POLICY,
    joinLinkDisclosed,
    joinUrl: joinLinkDisclosed ? invitation.join_url : null,
  };
}

/**
 * Verifies the active invitation token (explicit or session-bound) and returns
 * the attendee's current RSVP plus policy-gated join link. Withholds both
 * attendee record and join link with HTTP 403 when missing, invalid, or expired.
 */
export function getAttendeeRsvp(params: {
  participantId?: string;
  inviteToken?: string;
  eventId?: string;
  attendeeTimeZone?: string;
}): AttendeeRsvpResult {
  const db = ensureSeededDb();
  const eventId = params.eventId?.trim() || DEFAULT_EVENT_ID;
  const effectiveToken =
    params.inviteToken?.trim() ||
    getBoundTokenForParticipant(db, params.participantId, eventId);

  const invitation = findActiveInvitation(db, eventId, effectiveToken);
  if (!invitation) {
    return buildRejectedRsvp(
      403,
      'invalid_or_expired_invitation',
      'Invitation token is missing, invalid, or expired.',
    );
  }

  const rsvpRow = db
    .prepare(
      `SELECT invitation_id, event_id, response, attendee_time_zone,
              last_confirmation_id, updated_at
       FROM attendee_rsvps
       WHERE invitation_id = ? AND event_id = ?`,
    )
    .get(invitation.invitation_id, eventId) as RsvpRow | undefined;

  const response: RsvpResponse = rsvpRow?.response ?? 'pending';
  const resolvedZone = resolveValidTimeZone(
    params.attendeeTimeZone || rsvpRow?.attendee_time_zone,
    'America/New_York',
  );

  return formatVerifiedRsvp({
    invitation,
    response,
    attendeeTimeZone: resolvedZone,
    lastConfirmationId: rsvpRow?.last_confirmation_id ?? null,
    rsvpUpdatedAt: rsvpRow?.updated_at ?? null,
  });
}

/**
 * Verifies the active invitation and idempotently upserts the single current
 * RSVP row inside a `BEGIN IMMEDIATE` SQLite transaction.
 */
export function setAttendeeRsvp(params: {
  participantId?: string;
  inviteToken?: string;
  eventId?: string;
  response: string;
  attendeeTimeZone?: string;
  confirmationId: string;
}): AttendeeRsvpResult {
  const eventId = params.eventId?.trim() || DEFAULT_EVENT_ID;
  const normalizedResponse = params.response?.trim().toLowerCase();
  if (
    normalizedResponse !== 'yes' &&
    normalizedResponse !== 'no' &&
    normalizedResponse !== 'maybe'
  ) {
    return buildRejectedRsvp(
      400,
      'invalid_rsvp_response',
      'RSVP response must be yes, no, or maybe.',
    );
  }

  const confirmationId = params.confirmationId?.trim();
  if (!confirmationId) {
    return buildRejectedRsvp(
      400,
      'missing_confirmation_id',
      'A non-empty confirmationId is required for idempotent RSVP updates.',
    );
  }

  return withSandboxTransaction((db) => {
    seedIfNeeded(db);

    const effectiveToken =
      params.inviteToken?.trim() ||
      getBoundTokenForParticipant(db, params.participantId, eventId);

    const invitation = findActiveInvitation(db, eventId, effectiveToken);
    if (!invitation) {
      return buildRejectedRsvp(
        403,
        'invalid_or_expired_invitation',
        'Invitation token is missing, invalid, or expired.',
      );
    }

    const existingReplay = db
      .prepare(
        `SELECT response, payload_json
         FROM rsvp_idempotency
         WHERE invitation_id = ? AND confirmation_id = ?`,
      )
      .get(invitation.invitation_id, confirmationId) as
      | { response: string; payload_json: string }
      | undefined;

    if (existingReplay) {
      if (existingReplay.response !== normalizedResponse) {
        return buildRejectedRsvp(
          409,
          'confirmation_id_conflict',
          'This confirmationId was already used for a different RSVP response.',
        );
      }
      const replayPayload = JSON.parse(existingReplay.payload_json) as VerifiedRsvpResult;
      return {
        ...replayPayload,
        idempotentReplay: true,
      };
    }

    const resolvedZone = resolveValidTimeZone(
      params.attendeeTimeZone,
      'America/New_York',
    );
    const nowIso = new Date().toISOString();

    db.prepare(
      `INSERT INTO attendee_rsvps (
        invitation_id, event_id, response, attendee_time_zone,
        last_confirmation_id, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(invitation_id, event_id) DO UPDATE SET
        response = excluded.response,
        attendee_time_zone = excluded.attendee_time_zone,
        last_confirmation_id = excluded.last_confirmation_id,
        updated_at = excluded.updated_at`,
    ).run(
      invitation.invitation_id,
      eventId,
      normalizedResponse,
      resolvedZone,
      confirmationId,
      nowIso,
    );

    const result = formatVerifiedRsvp({
      invitation,
      response: normalizedResponse as MutableRsvpResponse,
      attendeeTimeZone: resolvedZone,
      lastConfirmationId: confirmationId,
      rsvpUpdatedAt: nowIso,
    });

    db.prepare(
      `INSERT INTO rsvp_idempotency (
        invitation_id, confirmation_id, response, attendee_time_zone,
        payload_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(
      invitation.invitation_id,
      confirmationId,
      normalizedResponse,
      resolvedZone,
      JSON.stringify(result),
      nowIso,
    );

    return result;
  });
}

function toIcsUtc(isoString: string): string {
  return new Date(isoString)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * Generates an RFC 5545 `.ics` calendar entry for the public event schedule.
 * Intentionally omits any personal join link.
 */
export function buildCalendarIcs(params?: { eventId?: string }): string {
  const details = getEventDetails({ eventId: params?.eventId });
  if (!details.ok) {
    throw new Error(details.message);
  }
  const { event } = details;
  const agendaText = event.agenda
    .map((item, idx) => `${idx + 1}. ${item.topic} (${item.minutes} min)`)
    .join('\n');
  const description = `${event.description}\n\nAgenda:\n${agendaText}\n\nSandbox event — personal join links require a verified RSVP of Yes or Maybe.`;

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Agora//Event Reminder Assistant Sandbox//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${event.eventId}@sandbox.agora.example`,
    `DTSTAMP:${toIcsUtc(new Date().toISOString())}`,
    `DTSTART:${toIcsUtc(event.startsAt)}`,
    `DTEND:${toIcsUtc(event.endsAt)}`,
    `SUMMARY:${escapeIcsText(event.title)}`,
    `ORGANIZER;CN=${escapeIcsText(event.organizer)}:MAILTO:events@sandbox.agora.example`,
    `LOCATION:${escapeIcsText(event.location)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return `${lines.join('\r\n')}\r\n`;
}
