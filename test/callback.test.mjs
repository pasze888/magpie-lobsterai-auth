import test from "node:test";
import assert from "node:assert/strict";

import { startCallbackServer } from "../lib/auth.mjs";

async function withServer(options, fn) {
  const flow = await startCallbackServer(options);
  try {
    await fn(flow);
  } finally {
    await flow.close();
  }
}

test("the callback server resolves the code on a valid callback", async () => {
  await withServer({ timeoutMs: 2000 }, async (flow) => {
    const response = await fetch(
      `${flow.redirectUri}?code=abc&state=${encodeURIComponent(flow.state)}`,
    );
    assert.equal(response.status, 200);
    assert.equal(await flow.code(), "abc");
  });
});

test("the callback server rejects a mismatched state", async () => {
  await withServer({ timeoutMs: 2000 }, async (flow) => {
    const response = await fetch(`${flow.redirectUri}?code=abc&state=wrong`);
    assert.equal(response.status, 400);
    await assert.rejects(flow.code(), /state 不匹配/);
  });
});

test("the callback server rejects a callback without a code", async () => {
  await withServer({ timeoutMs: 2000 }, async (flow) => {
    const response = await fetch(
      `${flow.redirectUri}?state=${encodeURIComponent(flow.state)}`,
    );
    assert.equal(response.status, 400);
    await assert.rejects(flow.code(), /缺少授权码/);
  });
});

test("the callback server answers 404 for another path and 405 for POST", async () => {
  await withServer({ timeoutMs: 2000 }, async (flow) => {
    const notFound = await fetch(`${flow.redirectUri}/extra`);
    assert.equal(notFound.status, 404);
    const wrongMethod = await fetch(flow.redirectUri, { method: "POST" });
    assert.equal(wrongMethod.status, 405);
  });
});

test("the callback server times out", async () => {
  await withServer({ timeoutMs: 40 }, async (flow) => {
    await assert.rejects(flow.code(), /登录超时/);
  });
});

test("the callback server honors an abort signal", async () => {
  const controller = new AbortController();
  await withServer({ timeoutMs: 2000, signal: controller.signal }, async (flow) => {
    controller.abort(new Error("cancelled"));
    await assert.rejects(flow.code(), /cancelled/);
  });
});
