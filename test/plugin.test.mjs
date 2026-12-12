process.env.LOBSTERAI_INSTALLATION_UUID ||= "test-install-uuid";
import test from "node:test";
import assert from "node:assert/strict";

import { LobsterAIAuthPlugin } from "../index.mjs";

function jwt(payload) {
  return `x.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.y`;
}

test("usage reads quota and profile with the freshest auth", async () => {
  const calls = [];
  const access = jwt({ sub: "u1", email: "ada@example.com", exp: 2_000_000_000 });
  const fetchImpl = async (url) => {
    const target = String(url);
    calls.push(target);
    if (target.includes("/api/user/quota")) {
      return Response.json({
        code: 0,
        data: {
          planName: "Free",
          subscriptionStatus: "free",
          freeCreditsTotal: 300,
          freeCreditsUsed: 30,
        },
      });
    }
    if (target.includes("/api/user/profile-summary")) {
      return Response.json({
        code: 0,
        data: {
          totalCreditsRemaining: 270,
          creditItems: [
            { creditsRemaining: 270, label: "free", expiresAt: "2026-12-16T00:00:00" },
          ],
        },
      });
    }
    throw new Error(`unexpected request ${target}`);
  };
  const plugin = await LobsterAIAuthPlugin({ client: null }, { fetchImpl });
  const auth = {
    type: "oauth",
    access,
    refresh: "refresh-1",
    expires: Date.now() + 3_600_000,
    uid: "u1",
    email: "ada@example.com",
  };

  const usage = await plugin.auth.usage(async () => auth);

  assert.equal(usage.error, undefined);
  assert.equal(usage.balance, "270 credits");
  assert.equal(usage.signIn, "kept");
  assert.equal(calls.length, 2);
  assert.match(calls[0], /\/api\/user\/quota\?/);
  assert.match(calls[0], /userId=u1/);
});

test("usage reports a renewal when the request refreshed the token", async () => {
  const expired = jwt({ sub: "u1", exp: Math.floor(Date.now() / 1000) - 10 });
  const renewed = jwt({ sub: "u1", exp: Math.floor(Date.now() / 1000) + 7200 });
  let auth = {
    type: "oauth",
    access: expired,
    refresh: "refresh-1",
    expires: Date.now() - 10_000,
    uid: "u1",
  };
  const client = {
    auth: {
      async set({ body }) {
        auth = { ...auth, access: body.access, refresh: body.refresh, expires: body.expires };
      },
    },
  };
  const fetchImpl = async (url) => {
    const target = String(url);
    if (target.includes("/api/auth/refresh")) {
      return Response.json({
        code: 0,
        data: { accessToken: renewed, refreshToken: "refresh-2" },
      });
    }
    if (target.includes("/api/user/quota")) {
      return Response.json({
        code: 0,
        data: {
          planName: "Free",
          subscriptionStatus: "free",
          freeCreditsTotal: 100,
          freeCreditsUsed: 0,
        },
      });
    }
    if (target.includes("/api/user/profile-summary")) {
      return Response.json({ code: 0, data: {} });
    }
    throw new Error(`unexpected request ${target}`);
  };
  const plugin = await LobsterAIAuthPlugin({ client }, { fetchImpl });

  const usage = await plugin.auth.usage(async () => auth);

  assert.equal(usage.error, undefined);
  assert.equal(usage.signIn, "renewed");
  assert.equal(usage.windows.length, 1);
});
