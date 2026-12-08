import { createHmac, timingSafeEqual } from 'node:crypto';

const SESSION_TTL_MS = 2 * 60 * 60 * 1000;
const DEV_FALLBACK_SECRET = 'dev-sandbox-event-session-secret';

export interface DemoSessionPayload {
  channelName: string;
  requesterId: string;
  issuedAt: number;
}

export type VerifyDemoSessionResult =
  | { ok: true; session: DemoSessionPayload }
  | { ok: false; error: string };

/**
 * Resolves the HMAC secret used to sign and verify `X-Demo-Session` headers.
 */
export function resolveSessionSecret(explicitSecret?: string): string {
  return (
    explicitSecret?.trim() ||
    process.env.NEXT_AGORA_APP_CERTIFICATE?.trim() ||
    DEV_FALLBACK_SECRET
  );
}

function signPayload(encodedPayload: string, secret: string): string {
  return createHmac('sha256', secret).update(encodedPayload).digest('base64url');
}

/**
 * Signs a session header binding `channelName` and `requesterId` so HTTP tools
 * cannot spoof another participant's identity.
 */
export function signDemoSession(params: {
  channelName: string;
  requesterId: string;
  secret?: string;
  issuedAt?: number;
}): string {
  const payload: DemoSessionPayload = {
    channelName: params.channelName,
    requesterId: params.requesterId,
    issuedAt: params.issuedAt ?? Date.now(),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = signPayload(encoded, resolveSessionSecret(params.secret));
  return `${encoded}.${signature}`;
}

/**
 * Verifies an HMAC-SHA256 signed `X-Demo-Session` header value.
 */
export function verifyDemoSession(
  headerValue: string | null | undefined,
  explicitSecret?: string,
): VerifyDemoSessionResult {
  if (!headerValue) {
    return { ok: false, error: 'Missing X-Demo-Session header' };
  }
  const parts = headerValue.split('.');
  if (parts.length !== 2) {
    return { ok: false, error: 'Malformed X-Demo-Session header' };
  }
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) {
    return { ok: false, error: 'Malformed X-Demo-Session header' };
  }

  const expectedSig = signPayload(encoded, resolveSessionSecret(explicitSecret));
  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (
    providedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return { ok: false, error: 'Invalid X-Demo-Session signature' };
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as Partial<DemoSessionPayload>;
    if (
      typeof parsed.channelName !== 'string' ||
      !parsed.channelName.trim() ||
      typeof parsed.requesterId !== 'string' ||
      !parsed.requesterId.trim() ||
      typeof parsed.issuedAt !== 'number'
    ) {
      return { ok: false, error: 'Invalid X-Demo-Session payload' };
    }
    if (Date.now() - parsed.issuedAt > SESSION_TTL_MS) {
      return { ok: false, error: 'Expired X-Demo-Session token' };
    }
    return {
      ok: true,
      session: {
        channelName: parsed.channelName,
        requesterId: parsed.requesterId,
        issuedAt: parsed.issuedAt,
      },
    };
  } catch {
    return { ok: false, error: 'Invalid X-Demo-Session JSON payload' };
  }
}
