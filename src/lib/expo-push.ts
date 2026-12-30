import { env } from '../config/env.js';
import { logger } from './logger.js';

/** One push message for the Expo push service. */
export interface PushMessage {
  to: string;
  title: string;
  body: string;
  /** Read by the app when the student taps the notification (e.g. { url: 'lm://lesson/x' }). */
  data?: Record<string, unknown>;
  channelId?: string;
}

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
/** Expo accepts at most 100 messages per request. */
const CHUNK = 100;

interface ExpoTicket {
  status: 'ok' | 'error';
  message?: string;
  details?: { error?: string };
}

export function isExpoPushToken(token: string): boolean {
  return /^Expo(nent)?PushToken\[[^\]]+\]$/.test(token);
}

/**
 * Sends push messages through Expo. Returns the tokens Expo says are no longer
 * registered, so the caller can delete them. Does nothing unless PUSH_ENABLED.
 */
export async function sendExpoPush(
  messages: PushMessage[],
  fetchImpl: typeof fetch = fetch,
): Promise<{ sent: number; invalidTokens: string[] }> {
  if (!env.PUSH_ENABLED || messages.length === 0) return { sent: 0, invalidTokens: [] };
  const invalidTokens: string[] = [];
  let sent = 0;

  for (let i = 0; i < messages.length; i += CHUNK) {
    const chunk = messages.slice(i, i + CHUNK);
    const res = await fetchImpl(EXPO_PUSH_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(env.EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${env.EXPO_ACCESS_TOKEN}` } : {}),
      },
      body: JSON.stringify(chunk),
    });
    if (!res.ok) {
      // Throw so the job is retried with backoff.
      throw new Error(`Expo push request failed with ${String(res.status)}`);
    }
    const body = (await res.json()) as { data?: ExpoTicket[] };
    (body.data ?? []).forEach((ticket, j) => {
      if (ticket.status === 'ok') {
        sent += 1;
      } else if (ticket.details?.error === 'DeviceNotRegistered') {
        const token = chunk[j]?.to;
        if (token) invalidTokens.push(token);
      } else {
        logger.warn({ error: ticket.details?.error, message: ticket.message }, 'Push ticket error');
      }
    });
  }
  return { sent, invalidTokens };
}
