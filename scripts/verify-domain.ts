import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'event-domain-test-'));
const tempDbPath = path.join(tempDir, 'event-test.sqlite');
process.env.SCENARIO_DB_PATH = tempDbPath;
process.env.NEXT_AGORA_APP_CERTIFICATE = 'fedcba9876543210fedcba9876543210';

async function main() {
  const {
    bindInvitationSession,
    buildCalendarIcs,
    DEFAULT_EVENT_ID,
    getAttendeeRsvp,
    getEventDetails,
    setAttendeeRsvp,
  } = await import('../lib/event-store');
  const { getSandboxDb } = await import('../lib/sandbox-db');
  const { signDemoSession } = await import('../lib/session-auth');
  const { GET: workspaceGet, POST: workspacePost } = await import(
    '../app/api/workspace/route'
  );
  const { POST: toolPost } = await import('../app/api/tools/[tool]/route');

  try {
    // 0. Public event details: dual-timezone display, 3-item agenda, no attendee/joinUrl leak
    const publicDetails = getEventDetails({
      eventId: DEFAULT_EVENT_ID,
      attendeeTimeZone: 'America/Los_Angeles',
    });
    assert.equal(publicDetails.ok, true);
    if (!publicDetails.ok) throw new Error('Expected public details');
    assert.equal(publicDetails.event.eventLocalTime.timeZone, 'America/New_York');
    assert.equal(publicDetails.event.attendeeLocalTime.timeZone, 'America/Los_Angeles');
    assert.equal(publicDetails.event.attendeeLocalTime.differsFromEventZone, true);
    assert.equal(publicDetails.event.agenda.length, 3);
    assert.equal('joinUrl' in publicDetails.event, false);

    // 1. Confirm attendance ('yes') with valid invitation -> fresh read persists 'yes' + authorized joinUrl
    const participantId = 'participant-domain-1';
    const bound = bindInvitationSession({
      participantId,
      inviteToken: 'inv-valid-alex',
    });
    assert.equal(bound.ok, true);

    const confirmedYes = setAttendeeRsvp({
      participantId,
      response: 'yes',
      attendeeTimeZone: 'America/Los_Angeles',
      confirmationId: 'conf-yes-1',
    });
    assert.equal(confirmedYes.ok, true);
    if (!confirmedYes.ok) throw new Error('Expected verified RSVP');
    assert.equal(confirmedYes.attendee.displayName, 'Alex Rivera');
    assert.equal(confirmedYes.rsvp.response, 'yes');
    assert.equal(confirmedYes.joinLinkDisclosed, true);
    assert.ok(
      typeof confirmedYes.joinUrl === 'string' &&
        confirmedYes.joinUrl.startsWith('https://'),
      'Expected authorized joinUrl for yes RSVP',
    );

    // Fresh read simulating reload/reconnect
    const reloadedYes = getAttendeeRsvp({ participantId });
    assert.equal(reloadedYes.ok, true);
    if (!reloadedYes.ok) throw new Error('Expected persisted verified RSVP');
    assert.equal(reloadedYes.rsvp.response, 'yes');
    assert.equal(reloadedYes.joinUrl, confirmedYes.joinUrl);

    // 2. Change response from 'yes' to 'no' + idempotent retry -> single SQLite row with 'no' & joinUrl === null
    const changedNo = setAttendeeRsvp({
      participantId,
      response: 'no',
      attendeeTimeZone: 'America/Los_Angeles',
      confirmationId: 'conf-no-2',
    });
    assert.equal(changedNo.ok, true);
    if (!changedNo.ok) throw new Error('Expected updated RSVP');
    assert.equal(changedNo.rsvp.response, 'no');
    assert.equal(changedNo.joinLinkDisclosed, false);
    assert.equal(changedNo.joinUrl, null);

    // Idempotent retry with same confirmationId & response
    const retryNo = setAttendeeRsvp({
      participantId,
      response: 'no',
      attendeeTimeZone: 'America/Los_Angeles',
      confirmationId: 'conf-no-2',
    });
    assert.equal(retryNo.ok, true);
    if (!retryNo.ok) throw new Error('Expected idempotent replay');
    assert.equal(retryNo.idempotentReplay, true);
    assert.equal(retryNo.rsvp.response, 'no');
    assert.equal(retryNo.joinUrl, null);

    // Reusing confirmationId for a different response returns 409 conflict
    const conflict = setAttendeeRsvp({
      participantId,
      response: 'maybe',
      confirmationId: 'conf-no-2',
    });
    assert.equal(conflict.ok, false);
    assert.equal(conflict.httpStatus, 409);

    // Verify SQLite holds strictly one current RSVP row for Alex Rivera
    const db = getSandboxDb();
    const rowCount = db
      .prepare(
        'SELECT COUNT(*) AS cnt, response FROM attendee_rsvps WHERE invitation_id = ?',
      )
      .get(confirmedYes.attendee.invitationId) as { cnt: number; response: string };
    assert.equal(rowCount.cnt, 1);
    assert.equal(rowCount.response, 'no');

    // 3. Expired and wrong invitation tokens return 403 and withhold attendee record & join link
    for (const badToken of ['inv-expired-taylor', 'inv-bogus-999']) {
      const readBad = getAttendeeRsvp({ inviteToken: badToken });
      assert.equal(readBad.ok, false);
      assert.equal(readBad.httpStatus, 403);
      assert.equal(readBad.status, 'invalid_or_expired_invitation');
      assert.equal('attendee' in readBad, false);
      assert.equal('joinUrl' in readBad, false);

      const writeBad = setAttendeeRsvp({
        inviteToken: badToken,
        response: 'yes',
        confirmationId: `conf-bad-${badToken}`,
      });
      assert.equal(writeBad.ok, false);
      assert.equal(writeBad.httpStatus, 403);
      assert.equal(writeBad.status, 'invalid_or_expired_invitation');
      assert.equal('attendee' in writeBad, false);
      assert.equal('joinUrl' in writeBad, false);
    }

    // 4. Verify HTTP tool endpoint auth & execution
    const unauthToolRes = await toolPost(
      new NextRequest('https://tools.example.test/api/tools/get_attendee_rsvp', {
        method: 'POST',
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ tool: 'get_attendee_rsvp' }) },
    );
    assert.equal(unauthToolRes.status, 401);

    const sessionHeader = signDemoSession({
      channelName: 'verify-channel',
      requesterId: 'voice-jordan-uid',
    });
    bindInvitationSession({
      participantId: 'voice-jordan-uid',
      inviteToken: 'inv-valid-jordan',
    });

    const toolSetMaybe = await toolPost(
      new NextRequest('https://tools.example.test/api/tools/set_attendee_rsvp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Demo-Session': sessionHeader,
        },
        body: JSON.stringify({
          toolCallId: 'call-jordan-1',
          eventId: DEFAULT_EVENT_ID,
          response: 'maybe',
          attendeeTimeZone: 'Asia/Tokyo',
          inviteToken: 'inv-valid-alex',
        }),
      }),
      { params: Promise.resolve({ tool: 'set_attendee_rsvp' }) },
    );
    assert.equal(toolSetMaybe.status, 200);
    const toolSetBody = (await toolSetMaybe.json()) as {
      ok: boolean;
      attendee: { displayName: string };
      rsvp: { response: string };
      joinUrl: string | null;
    };
    assert.equal(toolSetBody.ok, true);
    assert.equal(toolSetBody.attendee.displayName, 'Jordan Chen');
    assert.equal(toolSetBody.rsvp.response, 'maybe');
    assert.equal(toolSetBody.joinUrl, null);

    // 5. Verify /api/workspace GET (JSON + .ics) and POST
    const browserStart = await workspaceGet(new NextRequest('http://localhost/api/workspace'));
    const cookie = browserStart.headers.get('set-cookie')!.split(';')[0];
    const wsPostExpired = await workspacePost(
      new NextRequest('http://localhost/api/workspace', {
        method: 'POST',
        headers: { cookie },
        body: JSON.stringify({
          action: 'set_rsvp',
          participantId: 'web-expired',
          inviteToken: 'inv-expired-taylor',
          response: 'yes',
          confirmationId: 'web-conf-expired',
        }),
      }),
    );
    assert.equal(wsPostExpired.status, 403);

    const icsRes = await workspaceGet(
      new NextRequest('http://localhost/api/workspace?format=ics'),
    );
    assert.equal(icsRes.status, 200);
    assert.match(icsRes.headers.get('content-type') ?? '', /text\/calendar/);
    const icsBody = await icsRes.text();
    assert.match(icsBody, /BEGIN:VCALENDAR/);
    assert.match(icsBody, /BEGIN:VEVENT/);
    assert.match(icsBody, /END:VCALENDAR/);
    assert.equal(icsBody, buildCalendarIcs());

    console.log('Domain persistence, invitation verification, idempotency, and policy checks passed.');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
