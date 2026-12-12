// Shared error shape for the plugin. LobsterAI failures are not all the same:
// `signIn` tells Magpie whether the account is expired, `code`/`status` carry
// the vendor's business code and HTTP status, and `invalidGrant` marks a
// terminal refresh rejection.

export const SIGN_IN = Object.freeze({
  expired: "expired",
  kept: "kept",
  renewed: "renewed",
});

/**
 * @typedef {Object} LobsterErrorOptions
 * @property {number} [code] Vendor business code.
 * @property {number} [status] HTTP status.
 * @property {string} [signIn] One of SIGN_IN.
 * @property {boolean} [invalidGrant] Terminal refresh rejection.
 */

export class LobsterError extends Error {
  /** @param {string} message @param {LobsterErrorOptions} [options] */
  constructor(message, options = {}) {
    super(message);
    this.name = "LobsterError";
    if (options.code !== undefined) this.code = options.code;
    if (options.status !== undefined) this.status = options.status;
    if (options.signIn !== undefined) this.signIn = options.signIn;
    if (options.invalidGrant !== undefined) this.invalidGrant = options.invalidGrant;
  }
}

/** A terminal sign-in failure: Magpie should mark the account expired. */
export function signedOut(message) {
  return new LobsterError(message, { signIn: SIGN_IN.expired });
}
