process.env.LOBSTERAI_INSTALLATION_UUID ||= "test-install-uuid";
import test from "node:test";
import assert from "node:assert/strict";

import { LobsterAIAuthPlugin } from "../index.mjs";
import { NPM, PROXY_BASE, PROVIDER } from "../lib/constants.mjs";

const enc = new TextEncoder();
const now = () => Math.floor(Date.now() / 1000);
const jwt = (payload) =>
  `x.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.y`;

const access = jwt({ sub: "u1", email: "a@b.c", exp: now() + 3600 });
const auth = {
  type: "oauth",
  access,
  refresh: "r1",
  expires: Date.now() + 3_600_000,
  uid: "u1",
  email: "a@b.c",
};

function noNetwork() {
  throw new Error("network disabled");
}

test("config fills the provider and preserves user overrides", async () => {
  const plugin = await LobsterAIAuthPlugin({ client: null }, { fetchImpl: noNetwork });
  const cfg = {};
  await plugin.config(cfg);
  const provider = cfg.provider[PROVIDER];
  assert.equal(provider.name, "LobsterAI");
  assert.equal(provider.api, PROXY_BASE);
  assert.equal(provider.npm, NPM);
  assert.ok(provider.models["deepseek-flash"]);

  const custom = {
    provider: { [PROVIDER]: { name: "Mine", models: { custom: { name: "X" } } } },
  };
  await plugin.config(custom);
  assert.equal(custom.provider[PROVIDER].name, "Mine");
  assert.ok(custom.provider[PROVIDER].models.custom);
  assert.ok(custom.provider[PROVIDER].models["deepseek-flash"]);
});

test("maxConcurrency defaults to 4 and follows plugin options", async () => {
  const base = await LobsterAIAuthPlugin({ client: null }, { fetchImpl: noNetwork });
  assert.equal(base.auth.maxConcurrency, 4);

  const raised = await LobsterAIAuthPlugin(
    { client: null },
    { fetchImpl: noNetwork, maxConcurrency: 9 },
  );
  assert.equal(raised.auth.maxConcurrency, 9);

  const invalid = await LobsterAIAuthPlugin(
    { client: null },
    { fetchImpl: noNetwork, maxConcurrency: 0 },
  );
  assert.equal(invalid.auth.maxConcurrency, 4);
});

test("the session id is carried in the body, sanitized, for this provider only", async () => {
  const seen = [];
  const access = `x.${Buffer.from(JSON.stringify({ sub: "u1", exp: 2_000_000_000 })).toString("base64url")}.y`;
  const auth = { access, refresh: "r1", expires: Date.now() + 3_600_000, uid: "u1" };
  const plugin = await LobsterAIAuthPlugin({ client: null }, {
    fetchImpl: async (url, init) => {
      seen.push({ url: String(url), headers: new Headers(init?.headers), body: init?.body });
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  const loader = await plugin.auth.loader(async () => auth);

  const out = {};
  await plugin["chat.params"](
    { model: { providerID: PROVIDER }, sessionID: "sess/with spaces" },
    out,
  );
  assert.equal(out.sessionId, undefined, "chat.params never adds a header");
  assert.equal(out.headers, undefined);

  await loader.fetch("https://example.invalid/api/proxy/v1/chat/completions", {
    method: "POST",
    body: JSON.stringify({ model: "deepseek-flash", messages: [{ role: "user", content: "hi" }] }),
  });
  const { headers, body } = seen.at(-1);
  assert.equal(headers.get("x-lobster-session-id"), null);
  assert.equal(JSON.parse(body).session_id, "sess_with_spaces");

  await plugin["chat.params"]({ model: { providerID: "other" }, sessionID: "s" }, {});
  await plugin["chat.params"](
    { model: { providerID: `${PROVIDER}-plugin` }, sessionID: "x".repeat(200) },
    {},
  );
  await loader.fetch("https://example.invalid/api/proxy/v1/chat/completions", {
    method: "POST",
    body: JSON.stringify({ model: "deepseek-flash", messages: [{ role: "user", content: "hi" }] }),
  });
  assert.equal(JSON.parse(seen.at(-1).body).session_id.length, 128);
});

test("auth.refresh rotates oauth tokens and ignores other auth", async () => {
  const exp = now() + 7200;
  const renewed = jwt({ sub: "u1", exp });
  const fetchImpl = async (url) => {
    assert.match(String(url), /\/api\/auth\/refresh$/);
    return Response.json({ code: 0, data: { accessToken: renewed, refreshToken: "r2" } });
  };
  const plugin = await LobsterAIAuthPlugin({ client: null }, { fetchImpl });

  const next = await plugin.auth.refresh({ type: "oauth", refresh: "r1" });
  assert.equal(next.access, renewed);
  assert.equal(next.refresh, "r2");
  assert.equal(next.expires, exp * 1000);
  assert.equal(await plugin.auth.refresh({ type: "api", refresh: "r1" }), undefined);
  assert.equal(await plugin.auth.refresh({ type: "oauth" }), undefined);
});

test("loader returns no context when signed out", async () => {
  const plugin = await LobsterAIAuthPlugin({ client: null }, { fetchImpl: noNetwork });
  assert.deepEqual(await plugin.auth.loader(async () => null), {});
});

test("loader assembles a non-stream SSE reply", async () => {
  const fetchImpl = async (url) => {
    assert.match(String(url), /chat\/completions/);
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(
          enc.encode('data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n'),
        );
        controller.close();
      },
    });
    return new Response(body, {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    });
  };
  const plugin = await LobsterAIAuthPlugin({ client: null }, { fetchImpl });
  const loader = await plugin.auth.loader(async () => auth);
  const response = await loader.fetch(
    "https://example.invalid/api/proxy/v1/chat/completions",
    {
      method: "POST",
      body: JSON.stringify({
        model: "deepseek-flash",
        stream: false,
        messages: [{ role: "user", content: "hi" }],
      }),
    },
  );
  assert.equal(response.headers.get("content-type"), "application/json");
  assert.equal((await response.json()).choices[0].message.content, "hi");
});

test("loader surfaces a terminal refresh failure", async () => {
  const fetchImpl = async (url) => {
    if (String(url).includes("/api/auth/refresh")) {
      return Response.json({ code: 40100, message: "expired" }, { status: 401 });
    }
    return new Response("{}", { status: 401 });
  };
  const expired = {
    ...auth,
    access: jwt({ sub: "u1", exp: now() - 10 }),
    expires: Date.now() - 10_000,
  };
  const plugin = await LobsterAIAuthPlugin({ client: null }, { fetchImpl });
  const loader = await plugin.auth.loader(async () => expired);
  await assert.rejects(
    () =>
      loader.fetch("https://example.invalid/api/proxy/v1/chat/completions", {
        method: "POST",
        body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }),
      }),
    (error) => error?.signIn === "expired",
  );
});

test("token login validates with the injected fetch", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    const target = String(url);
    calls.push(target);
    if (target.includes("/api/models/available")) {
      return Response.json({
        code: 0,
        data: [{ modelId: "deepseek-flash", accessible: true }],
      });
    }
    if (target.includes("/api/user/profile-summary")) {
      return Response.json({ code: 0, data: { user: { email: "a@b.c" } } });
    }
    throw new Error(`unexpected ${target}`);
  };
  const plugin = await LobsterAIAuthPlugin({ client: null }, { fetchImpl });
  const method = plugin.auth.methods.find((entry) => entry.label.includes("Token"));
  assert.ok(method);

  const flow = await method.authorize({ access, refresh: "r1" });
  assert.equal(flow.method, "auto");
  const result = await flow.callback();
  assert.equal(result.type, "success");
  assert.equal(result.access, access);
  assert.equal(result.refresh, "r1");
  assert.equal(result.accountId, "a@b.c");
  assert.ok(calls.length >= 2);
  assert.ok(calls.every((url) => url.includes("lobsterai-server.youdao.com")));
});

test("token login reports an invalid access token", async () => {
  const fetchImpl = async () =>
    Response.json({ code: 40100, message: "expired" }, { status: 401 });
  const plugin = await LobsterAIAuthPlugin({ client: null }, { fetchImpl });
  const method = plugin.auth.methods.find((entry) => entry.label.includes("Token"));
  const result = await method.authorize({ access: "bad-token" });
  assert.equal(result.type, "failed");
  assert.match(result.error, /expired|401/);
});

test("models keeps accessible models and drops virtual or blocked ones", async () => {
  const fetchImpl = async () =>
    Response.json({
      code: 0,
      data: [
        { modelId: "deepseek-flash", modelName: "DS", accessible: true },
        { modelId: "yd-fast", accessible: true },
        { modelId: "hidden", accessible: false },
      ],
    });
  const plugin = await LobsterAIAuthPlugin({ client: null }, { fetchImpl });
  const models = await plugin.provider.models({ models: {} }, { auth });
  assert.ok(models["deepseek-flash"]);
  assert.equal(models["yd-fast"], undefined);
  assert.equal(models["hidden"], undefined);
});

test("models falls back to the configured list on errors", async () => {
  const plugin = await LobsterAIAuthPlugin(
    { client: null },
    { fetchImpl: async () => new Response("boom", { status: 500 }) },
  );
  const have = { m: { name: "M" } };
  assert.deepEqual(await plugin.provider.models({ models: have }, { auth }), have);
  assert.deepEqual(await plugin.provider.models({ models: have }, {}), have);
});

test("models hides subscription-only entries on the free plan", async () => {
  const fetchImpl = async (url) => {
    const target = String(url);
    if (target.includes("/api/models/available")) return new Response("boom", { status: 500 });
    if (target.includes("/api/user/quota")) {
      return Response.json({ code: 0, data: { subscriptionStatus: "free" } });
    }
    throw new Error(`unexpected ${target}`);
  };
  const plugin = await LobsterAIAuthPlugin({ client: null }, { fetchImpl });
  const have = {
    "qwen4-max": { name: "Q" },
    "kimi-k3.1-pro-highspeed": { name: "K" },
    "glm-5.4": { name: "G" },
  };
  const models = await plugin.provider.models({ models: have }, { auth });
  assert.equal(models["qwen4-max"], undefined);
  assert.equal(models["kimi-k3.1-pro-highspeed"], undefined);
  assert.equal(models["glm-5.4"], undefined);
});

test("models keeps subscription-only entries on a paid plan", async () => {
  const fetchImpl = async (url) => {
    const target = String(url);
    if (target.includes("/api/models/available")) return new Response("boom", { status: 500 });
    if (target.includes("/api/user/quota")) {
      return Response.json({ code: 0, data: { subscriptionStatus: "active" } });
    }
    throw new Error(`unexpected ${target}`);
  };
  const plugin = await LobsterAIAuthPlugin({ client: null }, { fetchImpl });
  const models = await plugin.provider.models(
    { models: { "glm-5.4": { name: "G" } } },
    { auth },
  );
  assert.ok(models["qwen4-max"]);
  assert.ok(models["kimi-k3.1-pro-highspeed"]);
  assert.ok(models["glm-5.4"]);
});

test("keyfrom sits only on the GETs 9.4 appends it to", async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    const target = String(url);
    seen.push(target);
    if (target.includes("/api/models/available")) {
      return Response.json({ code: 0, data: [{ modelId: "deepseek-flash", accessible: true }] });
    }
    if (target.includes("/api/user/quota")) {
      return Response.json({ code: 0, data: { subscriptionStatus: "active" } });
    }
    if (target.includes("/api/user/profile-summary")) {
      return Response.json({ code: 0, data: { subscriptionStatus: "active" } });
    }
    throw new Error(`unexpected ${target}`);
  };
  const plugin = await LobsterAIAuthPlugin({ client: null }, { fetchImpl });
  await plugin.provider.models({ models: {} }, { auth });
  await plugin.auth.usage(async () => auth);

  const attribution = (target) =>
    Object.fromEntries(
      ["firstKeyfrom", "latestKeyfrom", "version", "uuid", "userId"].map((name) => [
        name,
        new URL(target).searchParams.get(name),
      ]),
    );
  const modelsUrl = seen.find((url) => url.includes("/api/models/available"));
  const profileUrl = seen.find((url) => url.includes("/api/user/profile-summary"));
  const quotaUrl = seen.find((url) => url.includes("/api/user/quota"));
  // 9.4：main.ts:5408 与 :7308 用 appendKeyfromQuery，额度（:7203/:7275）不用。
  assert.deepEqual(attribution(modelsUrl), {
    firstKeyfrom: "official",
    latestKeyfrom: "official",
    version: "2026.9.4",
    uuid: "test-install-uuid",
    userId: "u1",
  });
  assert.deepEqual(attribution(profileUrl), attribution(modelsUrl));
  assert.deepEqual(attribution(quotaUrl), {
    firstKeyfrom: null,
    latestKeyfrom: null,
    version: null,
    uuid: null,
    userId: null,
  });
});

test("models marks a terminal 401 as expired", async () => {
  const fetchImpl = async (url) => {
    if (String(url).includes("/api/auth/refresh")) {
      return Response.json({ code: 40100, message: "expired" }, { status: 401 });
    }
    return new Response("{}", { status: 401 });
  };
  const expired = {
    ...auth,
    access: jwt({ sub: "u1", exp: now() - 10 }),
    expires: Date.now() - 10_000,
  };
  const plugin = await LobsterAIAuthPlugin({ client: null }, { fetchImpl });
  await assert.rejects(
    () => plugin.provider.models({ models: {} }, { auth: expired }),
    (error) => error?.signIn === "expired",
  );
});

test("usage maps a terminal quota 401 to expired", async () => {
  const fetchImpl = async (url) => {
    if (String(url).includes("/api/auth/refresh")) {
      return Response.json({ code: 40100, message: "expired" }, { status: 401 });
    }
    return new Response("{}", { status: 401 });
  };
  const expired = {
    ...auth,
    access: jwt({ sub: "u1", exp: now() - 10 }),
    expires: Date.now() - 10_000,
  };
  const plugin = await LobsterAIAuthPlugin({ client: null }, { fetchImpl });
  const usage = await plugin.auth.usage(async () => expired);
  assert.equal(usage.signIn, "expired");
  assert.deepEqual(usage.windows, []);
});

test("checkin reports a signed-out account", async () => {
  const plugin = await LobsterAIAuthPlugin({ client: null }, { fetchImpl: noNetwork });
  const result = await plugin.auth.checkin(async () => null);
  assert.equal(result.outcome, "failed");
  assert.equal(result.signIn, "expired");
});

test("checkin claims the daily reward", async () => {
  const activity = {
    activityCode: "daily",
    configRevision: 1,
    activityType: "daily_check_in",
    timezone: "Asia/Shanghai",
  };
  const fetchImpl = async (url) => {
    const target = String(url);
    if (target.includes("/slot")) {
      return Response.json({
        code: 0,
        data: { slotState: "available", activity },
      });
    }
    if (target.includes("/actions/check_in")) {
      return Response.json({
        code: 0,
        data: {
          result: { creditsGranted: 100, claimedDays: 2 },
          context: { state: { timezone: "Asia/Shanghai" } },
        },
      });
    }
    if (target.includes("/context")) {
      return Response.json({
        code: 0,
        data: {
          lifecycleState: "active",
          authenticated: true,
          state: { claimedToday: false, timezone: "Asia/Shanghai" },
        },
      });
    }
    throw new Error(`unexpected ${target}`);
  };
  const plugin = await LobsterAIAuthPlugin({ client: null }, { fetchImpl });
  const result = await plugin.auth.checkin(async () => auth);
  assert.equal(result.outcome, "claimed");
  assert.equal(result.credit, 100);
  assert.equal(result.streak, 2);
});
