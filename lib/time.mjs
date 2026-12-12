// Time helpers shared by usage and check-in. LobsterAI writes timestamps
// without a zone, in Beijing time; parse them with that assumption instead of
// the host's local zone.

import { firstString } from "./util.mjs";

export const FALLBACK_TIMEZONE = "Asia/Shanghai";

export function toIso(value) {
  if (value === null || value === undefined || value === "") return undefined;
  if (typeof value === "number" && Number.isFinite(value)) {
    const ms = value > 10_000_000_000 ? value : value * 1000;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return undefined;
    if (/^\d+$/.test(text)) return toIso(Number(text));
    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }
  return undefined;
}

/** Parses a LobsterAI timestamp (zone-less means Beijing time). */
export function parseLobsterTime(value) {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (!text) return undefined;
  const zoned = /^\d{4}-\d{2}-\d{2}$/.test(text)
    ? `${text}T00:00:00+08:00`
    : /(Z|[+-]\d{2}:?\d{2})$/.test(text)
      ? text
      : `${text}+08:00`;
  const date = new Date(zoned);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Quota timestamps follow the same Beijing-time convention as credit items. */
export function quotaIso(value) {
  if (typeof value === "string") {
    const date = parseLobsterTime(value);
    if (date) return date.toISOString();
  }
  return toIso(value);
}

/**
 * The instant the vendor's day turns, as RFC 3339. LobsterAI's activity reports
 * its own timezone; the daily reward is granted per local calendar day.
 */
export function nextLocalMidnight(timezone = FALLBACK_TIMEZONE, now = Date.now()) {
  const zone = firstString(timezone) || FALLBACK_TIMEZONE;
  const date = new Date(now);
  try {
    const dayParts = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(date)
      .filter((part) => part.type !== "literal");
    const parts = Object.fromEntries(dayParts.map((part) => [part.type, part.value]));
    const utcMidnight = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day) + 1,
    );
    if (!Number.isFinite(utcMidnight)) throw new Error("invalid local date");
    // The offset can change between now and the target midnight (DST), so
    // resolve it at the candidate instant and refine once.
    let midnight = utcMidnight;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      midnight = utcMidnight - zoneOffsetMinutes(new Date(midnight), zone) * 60_000;
    }
    return new Date(midnight).toISOString();
  } catch {
    // An unknown zone falls through to plain UTC midnight.
  }
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1),
  ).toISOString();
}

function zoneOffsetMinutes(date, zone) {
  const name =
    new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" })
      .formatToParts(date)
      .find((part) => part.type === "timeZoneName")?.value ?? "";
  const match = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(name);
  if (!match) return 0;
  return (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3] ?? 0));
}
