import type { LlmTool } from 'agora-agents';
import { DEFAULT_EVENT_ID } from './event-store';
import { signDemoSession } from './session-auth';

export interface ScenarioToolsOptions {
  baseUrl?: string;
  channelName?: string;
  requesterId?: string;
  secret?: string;
}

/**
 * Builds synchronous HTTP `LlmTool` definitions for Agora Conversational AI
 * when an `https://` base URL and session identity are available.
 * Returns `[]` on local plain-HTTP startups so voice calls still connect.
 */
export function getScenarioTools(options?: ScenarioToolsOptions): LlmTool[] {
  const baseUrl = options?.baseUrl?.trim();
  const channelName = options?.channelName?.trim();
  const requesterId = options?.requesterId?.trim();

  if (!baseUrl || !baseUrl.startsWith('https://') || !channelName || !requesterId) {
    return [];
  }

  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const sessionToken = signDemoSession({
    channelName,
    requesterId,
    secret: options?.secret,
  });

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Demo-Session': sessionToken,
  };

  return [
    {
      type: 'function',
      function: {
        name: 'get_event_details',
        description:
          'Fetch the public sandbox event schedule, 3-item agenda, and dual-timezone formatting (America/New_York and optional attendee IANA time zone). Never discloses attendee records or join links.',
        parameters: {
          type: 'object',
          additionalProperties: false,
          properties: {
            attendeeTimeZone: {
              type: 'string',
              description:
                'Optional IANA time zone for the attendee, such as America/Los_Angeles or Europe/London.',
            },
          },
          required: [],
        },
      },
      server: {
        method: 'POST',
        url: `${normalizedBase}/api/tools/get_event_details`,
        headers,
        timeout_ms: 10000,
        body: {
          toolCallId: '{{tool_call_id}}',
          eventId: DEFAULT_EVENT_ID,
          attendeeTimeZone: '{{args.attendeeTimeZone}}',
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'get_attendee_rsvp',
        description:
          'Verify the bound invitation (or an explicitly provided invitation token) and retrieve the attendee display name, current RSVP status, and policy-gated join link availability.',
        parameters: {
          type: 'object',
          additionalProperties: false,
          properties: {
            attendeeTimeZone: {
              type: 'string',
              description: 'Optional IANA time zone of the attendee.',
            },
          },
          required: [],
        },
      },
      server: {
        method: 'POST',
        url: `${normalizedBase}/api/tools/get_attendee_rsvp`,
        headers,
        timeout_ms: 10000,
        body: {
          toolCallId: '{{tool_call_id}}',
          eventId: DEFAULT_EVENT_ID,
          attendeeTimeZone: '{{args.attendeeTimeZone}}',
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'set_attendee_rsvp',
        description:
          'Save or update the verified attendee RSVP response (yes, no, or maybe) in the sandbox store after the caller explicitly confirms their intention.',
        parameters: {
          type: 'object',
          additionalProperties: false,
          properties: {
            response: {
              type: 'string',
              enum: ['yes', 'no', 'maybe'],
              description: 'Confirmed RSVP intention: yes, no, or maybe.',
            },
            attendeeTimeZone: {
              type: 'string',
              description: 'Optional IANA time zone of the attendee.',
            },
          },
          required: ['response'],
        },
      },
      server: {
        method: 'POST',
        url: `${normalizedBase}/api/tools/set_attendee_rsvp`,
        headers,
        timeout_ms: 10000,
        body: {
          toolCallId: '{{tool_call_id}}',
          eventId: DEFAULT_EVENT_ID,
          response: '{{args.response}}',
          attendeeTimeZone: '{{args.attendeeTimeZone}}',
        },
      },
    },
  ];
}
