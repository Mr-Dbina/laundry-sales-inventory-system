import type { Context } from 'hono';
import { getConnInfo } from '@hono/node-server/conninfo';

const WINDOW_MS = 60_000; // SEC-4 / US-1: 5 failed attempts within 1 minute
const MAX_FAILS = 5;
const BLOCK_MS = 60_000; // ...blocks login for 60 seconds

type Entry = { fails: number[]; blockedUntil: number };

// shortcut: in-memory per process; counters reset on restart. Fine for one PC, one process.
export function createLoginLimiter(now: () => number = Date.now) {
  const entries = new Map<string, Entry>();
  return {
    /** Seconds until the IP may try again, or 0 if allowed. */
    retryAfter(ip: string): number {
      const e = entries.get(ip);
      if (!e) return 0;
      const t = now();
      if (e.blockedUntil > t) return Math.ceil((e.blockedUntil - t) / 1000);
      e.fails = e.fails.filter((f) => t - f < WINDOW_MS);
      if (e.fails.length === 0) entries.delete(ip);
      return 0;
    },
    fail(ip: string) {
      const t = now();
      const e = entries.get(ip) ?? { fails: [], blockedUntil: 0 };
      e.fails = [...e.fails.filter((f) => t - f < WINDOW_MS), t];
      if (e.fails.length >= MAX_FAILS) {
        e.blockedUntil = t + BLOCK_MS;
        e.fails = [];
      }
      entries.set(ip, e);
    },
    reset(ip: string) {
      entries.delete(ip);
    },
  };
}

export type LoginLimiter = ReturnType<typeof createLoginLimiter>;

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * Client IP for rate limiting. Behind Cloudflare Tunnel every request arrives from cloudflared
 * on loopback, so CF-Connecting-IP is trusted only when the socket peer is loopback.
 * trustProxy: a hosting proxy (Railway) is the only way in and sets X-Real-IP.
 */
export function clientIp(c: Context, trustProxy = false): string {
  const realIp = trustProxy && c.req.header('x-real-ip');
  if (realIp) return realIp;
  let peer = 'unknown';
  try {
    peer = getConnInfo(c).remote.address ?? 'unknown';
  } catch {
    // No socket (e.g. app.request in tests).
  }
  const cf = c.req.header('cf-connecting-ip');
  return cf && (LOOPBACK.has(peer) || peer === 'unknown') ? cf : peer;
}
