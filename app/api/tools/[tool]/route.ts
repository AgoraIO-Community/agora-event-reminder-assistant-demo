import { NextRequest, NextResponse } from 'next/server';
import {
  DEFAULT_EVENT_ID,
  getAttendeeRsvp,
  getEventDetails,
  setAttendeeRsvp,
} from '@/lib/event-store';
import { verifyDemoSession } from '@/lib/session-auth';

function cleanTemplateArg(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (
    !trimmed ||
    trimmed === 'undefined' ||
    trimmed === 'null' ||
    /^\{\{.*\}\}$/.test(trimmed)
  ) {
    return undefined;
  }
  return trimmed;
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ tool: string }> },
) {
  const verification = verifyDemoSession(request.headers.get('x-demo-session'));
  if (!verification.ok) {
    return NextResponse.json(
      { ok: false, status: 'unauthorized', error: verification.error },
      { status: 401 },
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    body =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
  } catch {
    return NextResponse.json(
      { ok: false, status: 'invalid_json', error: 'Invalid JSON request body' },
      { status: 400 },
    );
  }

  const { tool } = await context.params;
  const eventId = cleanTemplateArg(body.eventId) ?? DEFAULT_EVENT_ID;
  const attendeeTimeZone = cleanTemplateArg(body.attendeeTimeZone);
  const participantId = verification.session.requesterId;

  switch (tool) {
    case 'get_event_details': {
      const result = getEventDetails({ eventId, attendeeTimeZone });
      return NextResponse.json(result, { status: result.httpStatus });
    }
    case 'get_attendee_rsvp': {
      const result = getAttendeeRsvp({
        participantId,
        eventId,
        attendeeTimeZone,
      });
      return NextResponse.json(result.ok ? { ...result, joinUrl: null } : result, {
        status: result.httpStatus,
      });
    }
    case 'set_attendee_rsvp': {
      const response = cleanTemplateArg(body.response) ?? '';
      const confirmationId =
        cleanTemplateArg(body.toolCallId) ??
        cleanTemplateArg(body.confirmationId) ??
        '';
      const result = setAttendeeRsvp({
        participantId,
        eventId,
        response,
        attendeeTimeZone,
        confirmationId,
      });
      return NextResponse.json(result.ok ? { ...result, joinUrl: null } : result, {
        status: result.httpStatus,
      });
    }
    default:
      return NextResponse.json(
        { ok: false, status: 'unknown_tool', error: `Unknown tool: ${tool}` },
        { status: 404 },
      );
  }
}
