'use client';

import { ensureWorkspaceSession } from '@/lib/browser-workspace';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from './ui/alert';
import { Button } from './ui/button';

interface FormattedTimeWindow {
  timeZone: string;
  dateFormatted: string;
  startTimeFormatted: string;
  endTimeFormatted: string;
  rangeFormatted: string;
  utcOffset: string;
  fullFormatted: string;
}

interface EventView {
  eventId: string;
  title: string;
  organizer: string;
  location: string;
  description: string;
  durationMinutes: number;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  agenda: Array<{ minutes: number; topic: string }>;
  joinLinkPolicySummary: string;
  eventLocalTime: FormattedTimeWindow;
  attendeeLocalTime: FormattedTimeWindow & { differsFromEventZone: boolean };
}

interface VerifiedRsvpView {
  ok: true;
  status: 'verified';
  sandboxLabel: string;
  updatedAt: string;
  attendee: {
    invitationId: string;
    displayName: string;
  };
  rsvp: {
    response: 'pending' | 'yes' | 'no' | 'maybe';
    updatedAt: string | null;
    attendeeTimeZone: string;
    lastConfirmationId: string | null;
  };
  joinLinkDisclosed: boolean;
  joinUrl: string | null;
}

interface RejectedRsvpView {
  ok: false;
  httpStatus: number;
  status: string;
  message: string;
  sandboxLabel: string;
}

type RsvpView = VerifiedRsvpView | RejectedRsvpView;

interface InvitationPreset {
  id: string;
  label: string;
  token: string;
  kind: 'valid' | 'expired' | 'invalid';
}

interface WorkspacePayload {
  ok: boolean;
  sandboxLabel: string;
  updatedAt: string;
  event: EventView | null;
  rsvp: RsvpView;
  presets?: InvitationPreset[];
}

type MutableChoice = 'yes' | 'no' | 'maybe';

const COMMON_TIME_ZONES = [
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Singapore',
  'Asia/Tokyo',
  'UTC',
];

const CHOICE_LABELS: Record<MutableChoice, string> = {
  yes: 'Yes (Attending)',
  maybe: 'Maybe',
  no: 'No (Not attending)',
};

const STATUS_BADGE_LABELS: Record<'pending' | MutableChoice, string> = {
  pending: 'Pending',
  yes: 'Yes (Attending)',
  maybe: 'Maybe',
  no: 'No (Not attending)',
};

function detectBrowserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York';
  } catch {
    return 'America/New_York';
  }
}

export function EventWorkspace({
  inviteToken,
  onInviteTokenChange,
  isLive,
  refreshSignal,
}: {
  inviteToken: string;
  onInviteTokenChange: (token: string) => void;
  isLive: boolean;
  refreshSignal: number;
}) {
  const latestRead = useRef(0);
  const [attendeeTimeZone, setAttendeeTimeZone] = useState<string>('America/New_York');
  const [workspace, setWorkspace] = useState<WorkspacePayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [stagedChoice, setStagedChoice] = useState<MutableChoice | null>(null);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    setAttendeeTimeZone(detectBrowserTimeZone());
  }, []);

  const timeZoneOptions = useMemo(() => {
    if (COMMON_TIME_ZONES.includes(attendeeTimeZone)) {
      return COMMON_TIME_ZONES;
    }
    return [attendeeTimeZone, ...COMMON_TIME_ZONES];
  }, [attendeeTimeZone]);

  const loadWorkspace = useCallback(
    async () => {
      const requestId = ++latestRead.current;
      try {
        await ensureWorkspaceSession();
        const params = new URLSearchParams({
                  inviteToken,
          attendeeTimeZone,
        });
        const res = await fetch(`/api/workspace?${params.toString()}`, {
          cache: 'no-store',
        });
        const data = (await res.json()) as WorkspacePayload;
        if (requestId !== latestRead.current) return;
        if (!res.ok) throw new Error('Could not load sandbox event workspace.');
        setWorkspace(data);
        setActionError(null);
      } catch {
        if (requestId === latestRead.current) setActionError('Could not load sandbox event workspace.');
      } finally {
        if (requestId === latestRead.current) setLoading(false);
      }
    },
    [inviteToken, attendeeTimeZone],
  );

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace, refreshSignal]);

  useEffect(() => {
    if (!isLive) return;
    const interval = window.setInterval(() => {
      if (!submitting) void loadWorkspace();
    }, 4000);
    return () => window.clearInterval(interval);
  }, [isLive, loadWorkspace, submitting]);

  const handleSelectInvitation = (nextToken: string) => {
    latestRead.current += 1;
    setWorkspace(null);
    setLoading(true);
    setStagedChoice(null);
    setSavedBanner(null);
    setActionError(null);
    onInviteTokenChange(nextToken);
  };

  const handleConfirmRsvp = async () => {
    if (!stagedChoice || submitting) return;
    latestRead.current += 1;
    setSubmitting(true);
    setActionError(null);
    setSavedBanner(null);
    const confirmationId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `rsvp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    try {
      const res = await fetch('/api/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'set_rsvp',
                  inviteToken,
          response: stagedChoice,
          attendeeTimeZone,
          confirmationId,
        }),
      });
      const data = (await res.json()) as WorkspacePayload & {
        ok: boolean;
        message?: string;
        rsvp?: RsvpView;
      };
      if (!res.ok || !data.ok) {
        setActionError(
          data.message || 'Invitation could not be verified for RSVP update.',
        );
        await loadWorkspace();
        return;
      }

      const verifiedRsvp: VerifiedRsvpView = {
        ok: true,
        status: 'verified',
        sandboxLabel: data.sandboxLabel,
        updatedAt: data.updatedAt,
        attendee: (data as unknown as VerifiedRsvpView).attendee,
        rsvp: (data as unknown as VerifiedRsvpView).rsvp,
        joinLinkDisclosed: (data as unknown as VerifiedRsvpView).joinLinkDisclosed,
        joinUrl: (data as unknown as VerifiedRsvpView).joinUrl,
      };

      setWorkspace((prev) => ({
        ok: true,
        sandboxLabel: data.sandboxLabel,
        updatedAt: data.updatedAt,
        event: data.event ?? prev?.event ?? null,
        rsvp: verifiedRsvp,
        presets: prev?.presets,
      }));
      setSavedBanner(
        `Sandbox — saved registration response: ${CHOICE_LABELS[stagedChoice]}`,
      );
      setStagedChoice(null);
    } catch {
      setActionError('Failed to save RSVP response. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const event = workspace?.event ?? null;
  const rsvp = workspace?.rsvp ?? null;
  const presets = workspace?.presets ?? [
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
  ];

  return (
    <section className="demo-business" aria-label="Event invitation and RSVP">
      <div className="demo-event-shell">
        <div className="demo-event-toolbar">
          <div>
            <span className="demo-sandbox-pill">
              {workspace?.sandboxLabel ?? 'Sandbox — simulated record'}
            </span>
            <h2>Event invitation &amp; RSVP</h2>
            <p className="demo-note">
              Verify an invitation token, compare dual time zones, and confirm
              attendance. Personal join links unlock only for verified Yes or
              Maybe responses.
            </p>
          </div>
          <div className="demo-event-controls">
            <label className="demo-field-group">
              <span className="demo-field-label">Demo invitation</span>
              <select
                className="demo-select"
                aria-label="Demo invitation selector"
                disabled={isLive || submitting || loading}
                value={inviteToken}
                onChange={(e) => handleSelectInvitation(e.target.value)}
              >
                {presets.map((preset) => (
                  <option key={preset.id} value={preset.token}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="demo-field-group">
              <span className="demo-field-label">Attendee time zone</span>
              <select
                className="demo-select"
                aria-label="Attendee time zone selector"
                value={attendeeTimeZone}
                onChange={(e) => {
                  setAttendeeTimeZone(e.target.value);
                }}
              >
                {timeZoneOptions.map((zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {loading && !event ? (
          <div className="demo-event-card">
            <p className="demo-note">Loading event workspace…</p>
          </div>
        ) : event ? (
          <div className="demo-event-grid">
            <article className="demo-event-card" aria-label="Event schedule">
              <header className="demo-event-card-header">
                <div>
                  <p className="demo-event-meta-label">
                    {event.organizer} · {event.location}
                  </p>
                  <h3>{event.title}</h3>
                </div>
                <Button variant="outline" size="sm" asChild>
                  <a
                    href={`/api/workspace?format=ics&eventId=${encodeURIComponent(event.eventId)}`}
                    download={`${event.eventId}.ics`}
                  >
                    <Calendar className="size-4" data-icon="inline-start" />
                    Add to Calendar (.ics)
                  </a>
                </Button>
              </header>

              <p className="demo-event-description">{event.description}</p>

              <div className="demo-timezone-grid">
                <div className="demo-timezone-box">
                  <span className="demo-timezone-label">
                    <Clock className="size-3.5" aria-hidden="true" />
                    Event Local Time ({event.eventLocalTime.timeZone})
                  </span>
                  <strong>{event.eventLocalTime.dateFormatted}</strong>
                  <span>{event.eventLocalTime.rangeFormatted}</span>
                </div>
                <div className="demo-timezone-box">
                  <span className="demo-timezone-label">
                    <Clock className="size-3.5" aria-hidden="true" />
                    Attendee Local Time ({event.attendeeLocalTime.timeZone})
                  </span>
                  <strong>{event.attendeeLocalTime.dateFormatted}</strong>
                  <span>{event.attendeeLocalTime.rangeFormatted}</span>
                </div>
              </div>

              <div className="demo-agenda-block">
                <h4>Agenda ({event.durationMinutes} min total)</h4>
                <ol className="demo-agenda-list">
                  {event.agenda.map((item, idx) => (
                    <li key={`${idx}-${item.topic}`}>
                      <span className="demo-agenda-minutes">
                        {item.minutes} min
                      </span>
                      <span>{item.topic}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </article>

            <article
              className="demo-event-card"
              aria-label="Verified RSVP and join access"
            >
              {!rsvp || !rsvp.ok ? (
                <div className="demo-rsvp-blocked">
                  <Alert variant="destructive">
                    <ShieldAlert />
                    <AlertTitle>Invitation verification failed</AlertTitle>
                    <AlertDescription>
                      {rsvp?.message ??
                        'Invitation token is missing, invalid, or expired.'}{' '}
                      Attendee registration details and personal join links are
                      withheld.
                    </AlertDescription>
                  </Alert>
                  <p className="demo-note">
                    Select a valid invitation above to view registration status
                    and confirm attendance.
                  </p>
                </div>
              ) : (
                <div className="demo-rsvp-verified">
                  <div className="demo-rsvp-header">
                    <div>
                      <span className="demo-verified-badge">
                        <ShieldCheck className="size-3.5" aria-hidden="true" />
                        Verified invitation
                      </span>
                      <h3>{rsvp.attendee.displayName}</h3>
                    </div>
                    <span
                      className="demo-status-pill"
                      data-status={rsvp.rsvp.response}
                    >
                      Current RSVP: {STATUS_BADGE_LABELS[rsvp.rsvp.response]}
                    </span>
                  </div>

                  {savedBanner && (
                    <Alert role="status">
                      <CheckCircle2 />
                      <AlertTitle>{savedBanner}</AlertTitle>
                      <AlertDescription>
                        Single current registration record updated in SQLite.
                      </AlertDescription>
                    </Alert>
                  )}

                  {actionError && (
                    <Alert variant="destructive">
                      <ShieldAlert />
                      <AlertDescription>{actionError}</AlertDescription>
                    </Alert>
                  )}

                  <div className="demo-rsvp-actions-group">
                    <span className="demo-field-label">
                      Choose attendance response
                    </span>
                    <div
                      className="demo-rsvp-buttons"
                      role="group"
                      aria-label="Attendance choices"
                    >
                      {(['yes', 'maybe', 'no'] as const).map((choice) => {
                        const selected =
                          stagedChoice === choice ||
                          (!stagedChoice && rsvp.rsvp.response === choice);
                        return (
                          <Button
                            key={choice}
                            type="button"
                            size="sm"
                            variant={selected ? 'default' : 'outline'}
                            aria-pressed={selected}
                            disabled={submitting}
                            onClick={() => {
                              setStagedChoice(choice);
                              setSavedBanner(null);
                              setActionError(null);
                            }}
                          >
                            {CHOICE_LABELS[choice]}
                          </Button>
                        );
                      })}
                    </div>
                  </div>

                  {stagedChoice && (
                    <div
                      className="demo-rsvp-review"
                      role="region"
                      aria-label="Confirm RSVP change"
                    >
                      <p>
                        Review selection:{' '}
                        <strong>{CHOICE_LABELS[stagedChoice]}</strong>
                      </p>
                      <div className="demo-rsvp-review-buttons">
                        <Button
                          type="button"
                          size="sm"
                          disabled={submitting}
                          onClick={() => void handleConfirmRsvp()}
                        >
                          {submitting
                            ? 'Saving…'
                            : 'Confirm RSVP (Sandbox)'}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={submitting}
                          onClick={() => setStagedChoice(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}

                  <div className="demo-join-box">
                    {rsvp.joinLinkDisclosed && rsvp.joinUrl ? (
                      <>
                        <span className="demo-join-label">
                          Authenticated Personal Join Link
                        </span>
                        <a
                          className="demo-join-link"
                          href={rsvp.joinUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <span>{rsvp.joinUrl}</span>
                          <ExternalLink className="size-3.5" aria-hidden="true" />
                        </a>
                        <p className="demo-note">
                          Disclosed strictly inside this verified event card
                          because your RSVP is {STATUS_BADGE_LABELS[rsvp.rsvp.response]}.
                        </p>
                      </>
                    ) : (
                      <div className="demo-join-withheld">
                        <Lock className="size-4" aria-hidden="true" />
                        <div>
                          <strong>Personal join link withheld</strong>
                          <p className="demo-note">
                            {event.joinLinkPolicySummary}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </article>
          </div>
        ) : (
          <Alert variant="destructive">
            <AlertDescription>
              {actionError ?? 'Event details are currently unavailable.'}
            </AlertDescription>
          </Alert>
        )}
      </div>
    </section>
  );
}
