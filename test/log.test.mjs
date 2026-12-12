import test from "node:test";
import assert from "node:assert/strict";

import { debug, debugEnabled } from "../lib/log.mjs";

function capture(fn) {
  const lines = [];
  const original = console.error;
  console.error = (line) => lines.push(String(line));
  try {
    fn();
  } finally {
    console.error = original;
  }
  return lines;
}

function withDebug(value, fn) {
  const saved = process.env.LOBSTERAI_DEBUG;
  if (value === undefined) delete process.env.LOBSTERAI_DEBUG;
  else process.env.LOBSTERAI_DEBUG = value;
  try {
    return fn();
  } finally {
    if (saved === undefined) delete process.env.LOBSTERAI_DEBUG;
    else process.env.LOBSTERAI_DEBUG = saved;
  }
}

test("debug is silent unless LOBSTERAI_DEBUG is set", () => {
  withDebug(undefined, () => {
    assert.equal(debugEnabled(), false);
    assert.deepEqual(capture(() => debug("test.event", { status: 401 })), []);
  });
});

test("debug prints a redacted detail line when enabled", () => {
  withDebug("1", () => {
    const lines = capture(() =>
      debug("auth.failed", {
        access: "secret-access-token",
        refresh: "secret-refresh-token",
        status: 401,
        message: "expired",
      }),
    );
    assert.equal(lines.length, 1);
    assert.match(lines[0], /^\[lobai-bridge\] auth\.failed /);
    assert.match(lines[0], /"status":401/);
    assert.match(lines[0], /"message":"expired"/);
    assert.doesNotMatch(lines[0], /secret-access-token/);
    assert.doesNotMatch(lines[0], /secret-refresh-token/);
    assert.doesNotMatch(lines[0], /"access"/);
    assert.doesNotMatch(lines[0], /"refresh"/);
  });
});
