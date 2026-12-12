import { compactNumber, firstString } from "./util.mjs";
import { SIGN_IN } from "./errors.mjs";
import { parseLobsterTime, quotaIso } from "./time.mjs";

/**
 * @typedef {Object} UsageWindow
 * @property {string} name
 * @property {number} [used] Percentage of the plan pool used.
 * @property {number} [amount] Absolute credits used (plan windows).
 * @property {number} [limit] Plan pool size (plan windows).
 * @property {number} [balance] Remaining credits (campaign items).
 * @property {string} unit
 * @property {string} display
 * @property {string} [resetsAt]
 */

/**
 * @typedef {Object} UsageResult
 * @property {string} plan
 * @property {string} [user]
 * @property {string} [until]
 * @property {UsageWindow[]} windows
 * @property {string} [balance]
 * @property {string} signIn
 * @property {string} [error]
 */

function windowFrom(name, usedValue, limitValue, unit = "credits", resetsAt) {
  const used = Number(usedValue);
  const limit = Number(limitValue);
  if (!Number.isFinite(limit) || limit <= 0) return null;
  const safeUsed = Number.isFinite(used) ? used : 0;
  return {
    name,
    used: (safeUsed / limit) * 100,
    amount: safeUsed,
    limit,
    unit,
    display: `${compactNumber(safeUsed)} / ${compactNumber(limit)} ${unit}`,
    ...(resetsAt ? { resetsAt } : {}),
  };
}

function localDay(date) {
  if (!date) return undefined;
  try {
    const text = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
    return text.slice(5);
  } catch {
    return undefined;
  }
}

// An item only says what is left, so it is a balance-shaped window: no used or
// limit, which would otherwise read as "0 used of <remaining>".
function creditItemWindow(item) {
  const credits = Number(item?.creditsRemaining);
  if (!Number.isFinite(credits) || credits <= 0) return null;
  const label = firstString(item.label, item.labelEn, item.type, "Credits");
  const expires = parseLobsterTime(item.expiresAt);
  const day = localDay(expires);
  return {
    name: day ? `${label} · ${day} 到期` : label,
    balance: credits,
    unit: "credits",
    display: `${compactNumber(credits)} credits`,
    ...(expires ? { resetsAt: expires.toISOString() } : {}),
  };
}

/** @returns {UsageResult} */
export function normalizeQuota(raw, auth = {}, profile = null) {
  const data = raw && typeof raw === "object" ? raw : {};
  const resetsAt = quotaIso(
    data.periodEndExclusive ??
      data.periodEnd ??
      data.nextResetAt ??
      data.resetAt ??
      data.expireAt,
  );
  const until = quotaIso(
    data.subscriptionEndAt ??
      data.subscriptionExpireAt ??
      data.periodEndExclusive ??
      data.expireAt,
  );
  const windows = [];

  const candidates = [
    ["Team credits", data.limit, data.used],
    ["Free credits", data.freeCreditsTotal, data.freeCreditsUsed],
    ["Monthly credits", data.monthlyCreditsLimit, data.monthlyCreditsUsed],
    ["Daily credits", data.dailyCreditsLimit, data.dailyCreditsUsed],
    ["Credits", data.creditsLimit, data.creditsUsed],
  ];
  for (const [name, limit, used] of candidates) {
    const window = windowFrom(name, used, limit, "credits", resetsAt);
    if (window) windows.push(window);
  }

  const items = Array.isArray(profile?.creditItems) ? profile.creditItems : [];
  const itemWindows = items.map(creditItemWindow).filter(Boolean);
  const allWindows = itemWindows.length > 0 ? itemWindows : windows;

  const limit = allWindows[0]?.limit ?? 0;
  const used = allWindows[0]?.amount ?? 0;
  const profileTotal = Number(profile?.totalCreditsRemaining);
  const remaining =
    Number.isFinite(profileTotal) && profileTotal >= 0
      ? profileTotal
      : Number.isFinite(data.creditsRemaining) && data.creditsRemaining >= 0
        ? data.creditsRemaining
        : limit > 0
          ? Math.max(0, limit - used)
          : undefined;

  const plan = firstString(
    data.planName,
    data.plan,
    data.subscriptionStatus === "enterprise"
      ? "Team"
      : data.subscriptionStatus === "active"
        ? "Standard"
        : "Free",
  );

  return {
    plan,
    user: firstString(data.userName, data.user, auth.email, auth.accountId),
    until,
    windows: allWindows,
    ...(remaining !== undefined
      ? { balance: `${compactNumber(remaining)} credits` }
      : {}),
    signIn: SIGN_IN.kept,
  };
}

export function isExpiredCode(code) {
  const value = Number(code);
  return value === 40100 || value === 40101;
}
