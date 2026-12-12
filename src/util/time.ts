import type { DateWindow } from "../pipeline/types.js";

const DURATION_RE = /^(\d+)([dhms])$/i;

export function parseSince(since: string, now: Date = new Date()): DateWindow {
  const trimmed = since.trim().toLowerCase();
  const match = DURATION_RE.exec(trimmed);
  if (!match) {
    const absolute = new Date(since);
    if (Number.isNaN(absolute.getTime())) {
      throw new Error(`Invalid --since value: ${since}. Use forms like 7d, 24h, or an ISO date.`);
    }
    return { since: absolute, until: now };
  }

  const amount = Number(match[1]);
  const unit = match[2]?.toLowerCase();
  const ms =
    unit === "d"
      ? amount * 24 * 60 * 60 * 1000
      : unit === "h"
        ? amount * 60 * 60 * 1000
        : unit === "m"
          ? amount * 60 * 1000
          : amount * 1000;

  return {
    since: new Date(now.getTime() - ms),
    until: now,
  };
}

export function toDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * xAI `x_search` treats `to_date` as an exclusive upper bound.
 * Return the next UTC calendar day so posts from `until`'s date remain included.
 */
export function exclusiveToDateString(until: Date): string {
  const next = new Date(
    Date.UTC(until.getUTCFullYear(), until.getUTCMonth(), until.getUTCDate() + 1),
  );
  return toDateString(next);
}
