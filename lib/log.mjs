// Opt-in diagnostics. Off by default so the plugin stays silent in Magpie;
// `LOBSTERAI_DEBUG=1` prints fallbacks and failures to stderr. Tokens, auth
// headers and the installation uuid never reach the output.

const PREFIX = "[lobai-bridge]";
const SENSITIVE = /token|access|refresh|authorization|secret|password|uuid/i;

function truncate(text) {
  const value = String(text);
  return value.length > 300 ? `${value.slice(0, 300)}…` : value;
}

function sanitize(detail) {
  if (detail === undefined || detail === null) return undefined;
  if (detail instanceof Error) {
    return { name: detail.name, message: truncate(detail.message) };
  }
  if (typeof detail !== "object") return truncate(detail);
  const out = {};
  for (const [key, value] of Object.entries(detail)) {
    if (SENSITIVE.test(key) || value === undefined) continue;
    if (value instanceof Error) {
      out[key] = { name: value.name, message: truncate(value.message) };
    } else if (typeof value === "string") {
      out[key] = truncate(value);
    } else if (
      typeof value === "number" ||
      typeof value === "boolean" ||
      value === null
    ) {
      out[key] = value;
    } else if (Array.isArray(value)) {
      out[key] = value.slice(0, 10).map((item) =>
        typeof item === "string" ? truncate(item) : "[item]",
      );
    } else {
      out[key] = "[object]";
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function debugEnabled() {
  const value = String(process.env.LOBSTERAI_DEBUG ?? "").trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes";
}

/** Prints one diagnostic line when LOBSTERAI_DEBUG is enabled. */
export function debug(event, detail) {
  if (!debugEnabled()) return;
  const safe = sanitize(detail);
  console.error(`${PREFIX} ${event}${safe === undefined ? "" : ` ${JSON.stringify(safe)}`}`);
}
