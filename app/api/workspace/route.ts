import { NextRequest, NextResponse } from 'next/server';
import { getWorkspaceSession } from '@/lib/workspace-session';
import {
  buildCalendarIcs,
  DEFAULT_EVENT_ID,
  DEMO_INVITATION_PRESETS,
  getAttendeeRsvp,
  getEventDetails,
  SANDBOX_LABEL,
  setAttendeeRsvp,
} from '@/lib/event-store';

export function HEAD(request: NextRequest) {
  return getWorkspaceSession(request).apply(new NextResponse(null, { status: 204 }));
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const eventId = searchParams.get('eventId') || DEFAULT_EVENT_ID;
  const format = searchParams.get('format');

  if (format === 'ics') {
    try {
      const ics = buildCalendarIcs({ eventId });
      return new NextResponse(ics, {
        status: 200,
        headers: {
          'Content-Type': 'text/calendar; charset=utf-8',
          'Content-Disposition': `attachment; filename="${eventId}.ics"`,
          'Cache-Control': 'no-store',
        },
      });
    } catch {
      return NextResponse.json(
        { ok: false, error: 'Event not found' },
        { status: 404 },
      );
    }
  }

  const attendeeTimeZone = searchParams.get('attendeeTimeZone') || undefined;
  const session = getWorkspaceSession(request);
  const { participantId } = session;
  const inviteToken = searchParams.get('inviteToken') || undefined;

  const eventResult = getEventDetails({ eventId, attendeeTimeZone });
  if (!eventResult.ok) {
    return NextResponse.json(eventResult, { status: eventResult.httpStatus });
  }

  const rsvpResult = getAttendeeRsvp({
    participantId,
    inviteToken,
    eventId,
    attendeeTimeZone,
  });

  return session.apply(NextResponse.json({
    ok: true,
    source: 'sandbox',
    sandboxLabel: SANDBOX_LABEL,
    updatedAt: new Date().toISOString(),
    event: eventResult.event,
    rsvp: rsvpResult,
    presets: DEMO_INVITATION_PRESETS,
  }));
}

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    body =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON request body' },
      { status: 400 },
    );
  }

  const action = typeof body.action === 'string' ? body.action.trim() : '';
  const eventId =
    typeof body.eventId === 'string' && body.eventId.trim()
      ? body.eventId.trim()
      : DEFAULT_EVENT_ID;
  const session = getWorkspaceSession(request);
  if (!session.hasCookie) {
    return NextResponse.json({ error: 'Load the workspace before sending an update.' }, { status: 401 });
  }
  const { participantId } = session;
  const inviteToken =
    typeof body.inviteToken === 'string' ? body.inviteToken.trim() : undefined;
  const attendeeTimeZone =
    typeof body.attendeeTimeZone === 'string'
      ? body.attendeeTimeZone.trim()
      : undefined;

  if (action === 'set_rsvp') {
    const response =
      typeof body.response === 'string' ? body.response.trim() : '';
    const confirmationId =
      typeof body.confirmationId === 'string' ? body.confirmationId.trim() : '';

    const rsvpResult = setAttendeeRsvp({
      participantId,
      inviteToken,
      eventId,
      response,
      attendeeTimeZone,
      confirmationId,
    });

    if (!rsvpResult.ok) {
      return NextResponse.json(rsvpResult, { status: rsvpResult.httpStatus });
    }

    const eventResult = getEventDetails({ eventId, attendeeTimeZone });
    return NextResponse.json({
      ...rsvpResult,
      action: 'set_rsvp',
      event: eventResult.ok ? eventResult.event : null,
    });
  }

  return NextResponse.json(
    { ok: false, error: 'Unsupported workspace action' },
    { status: 400 },
  );
}
