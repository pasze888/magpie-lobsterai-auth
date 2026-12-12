// Auth-state helpers shared by the plugin hooks and the request pipeline.

import { tokenExpiry } from "./auth.mjs";
import { debug } from "./log.mjs";

/** Reads the host's current auth without letting a host error escape. */
export async function readAuth(getAuth) {
  if (!getAuth) return null;
  try {
    return await getAuth();
  } catch (error) {
    debug("auth.read.failed", { message: error?.message });
    return null;
  }
}

/** Normalizes an auth object: strings for tokens, milliseconds for expiry. */
export function authState(auth) {
  if (!auth || typeof auth !== "object") return null;
  const access = typeof auth.access === "string" ? auth.access : "";
  const refresh = typeof auth.refresh === "string" ? auth.refresh : "";
  if (!access && !refresh) return null;
  return {
    ...auth,
    access,
    refresh,
    expires: Number(auth.expires) || tokenExpiry(access),
  };
}
