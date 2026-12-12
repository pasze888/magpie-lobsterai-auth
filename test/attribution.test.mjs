import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  appendAttribution,
  buildAttribution,
  installationId,
  resolveMagpieConfigDir,
  resolveStorePath,
} from "../lib/attribution.mjs";
import { CLIENT_VERSION } from "../lib/constants.mjs";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function tempDir() {
  return mkdtempSync(join(tmpdir(), "lobai-attribution-"));
}

function cleanup(...dirs) {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
}

function markMagpie(dir) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "plugins.json"), "{}");
}

test("resolveMagpieConfigDir prefers MAGPIE_CONFIG_DIR", () => {
  const dir = tempDir();
  try {
    assert.equal(
      resolveMagpieConfigDir({ env: { MAGPIE_CONFIG_DIR: dir }, home: dir, anchor: "" }),
      dir,
    );
  } finally {
    cleanup(dir);
  }
});

test("resolveMagpieConfigDir accepts a parent containing magpie/", () => {
  const parent = tempDir();
  try {
    markMagpie(join(parent, "magpie"));
    assert.equal(
      resolveMagpieConfigDir({ env: { MAGPIE_CONFIG_DIR: parent }, home: parent, anchor: "" }),
      join(parent, "magpie"),
    );
  } finally {
    cleanup(parent);
  }
});

test("resolveMagpieConfigDir walks up from the plugin folder", () => {
  const root = tempDir();
  try {
    markMagpie(root);
    const anchor = join(root, "plugins", "pkg", "lib");
    mkdirSync(anchor, { recursive: true });
    assert.equal(
      resolveMagpieConfigDir({ env: {}, home: root, anchor }),
      root,
    );
  } finally {
    cleanup(root);
  }
});

test("resolveMagpieConfigDir falls back to XDG or home", () => {
  const xdg = tempDir();
  const home = tempDir();
  try {
    assert.equal(
      resolveMagpieConfigDir({ env: { XDG_CONFIG_HOME: xdg }, home, anchor: "" }),
      null,
    );
    mkdirSync(join(xdg, "magpie"));
    assert.equal(
      resolveMagpieConfigDir({ env: { XDG_CONFIG_HOME: xdg }, home, anchor: "" }),
      join(xdg, "magpie"),
    );
    markMagpie(join(home, ".config", "magpie"));
    assert.equal(
      resolveMagpieConfigDir({ env: {}, home, anchor: "" }),
      join(home, ".config", "magpie"),
    );
  } finally {
    cleanup(xdg, home);
  }
});

test("resolveStorePath uses plugin-data only with Magpie", () => {
  const magpie = tempDir();
  const home = tempDir();
  try {
    const withMagpie = resolveStorePath({ env: { MAGPIE_CONFIG_DIR: magpie }, home, anchor: "" });
    assert.equal(
      withMagpie.path,
      join(magpie, "plugin-data", "lobai-bridge", "installation.json"),
    );
    const without = resolveStorePath({ env: {}, home, anchor: "" });
    assert.equal(
      without.path,
      join(home, ".config", "lobai-bridge", "installation.json"),
    );
  } finally {
    cleanup(magpie, home);
  }
});

test("installationId prefers LOBSTERAI_INSTALLATION_UUID", () => {
  const id = installationId(
    { id: "" },
    {
      env: { LOBSTERAI_INSTALLATION_UUID: "  override-id  " },
      home: "/nonexistent",
      anchor: "",
    },
  );
  assert.equal(id, "override-id");
});

test("installationId stores a uuid under Magpie's plugin-data", () => {
  const magpie = tempDir();
  const home = tempDir();
  try {
    const options = { env: { MAGPIE_CONFIG_DIR: magpie }, home, anchor: "" };
    const id = installationId({ id: "" }, options);
    assert.match(id, UUID_V4);

    const dir = join(magpie, "plugin-data", "lobai-bridge");
    const file = join(dir, "installation.json");
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { installationUuid: id });
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.equal(statSync(dir).mode & 0o777, 0o700);
    assert.equal(installationId({ id: "" }, options), id);
  } finally {
    cleanup(magpie, home);
  }
});

test("installationId migrates the legacy file without changing the id", () => {
  const magpie = tempDir();
  const xdg = tempDir();
  const home = tempDir();
  try {
    const legacyDir = join(xdg, "lobai-bridge");
    mkdirSync(legacyDir, { recursive: true });
    const legacyFile = join(legacyDir, "installation.json");
    writeFileSync(legacyFile, JSON.stringify({ installationUuid: "legacy-id" }));

    const options = {
      env: { MAGPIE_CONFIG_DIR: magpie, XDG_CONFIG_HOME: xdg },
      home,
      anchor: "",
    };
    assert.equal(installationId({ id: "" }, options), "legacy-id");

    const file = join(magpie, "plugin-data", "lobai-bridge", "installation.json");
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), {
      installationUuid: "legacy-id",
    });
    assert.ok(existsSync(legacyFile), "legacy file is kept");
  } finally {
    cleanup(magpie, xdg, home);
  }
});

test("installationId falls back to the legacy path without Magpie", () => {
  const xdg = tempDir();
  const home = tempDir();
  try {
    const id = installationId({ id: "" }, { env: { XDG_CONFIG_HOME: xdg }, home, anchor: "" });
    const file = join(xdg, "lobai-bridge", "installation.json");
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { installationUuid: id });
    assert.equal(existsSync(join(xdg, "plugin-data")), false);
  } finally {
    cleanup(xdg, home);
  }
});

test("installationId replaces a malformed file", () => {
  const magpie = tempDir();
  const home = tempDir();
  try {
    const dir = join(magpie, "plugin-data", "lobai-bridge");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "installation.json");
    writeFileSync(file, "{not json");

    const id = installationId({ id: "" }, { env: { MAGPIE_CONFIG_DIR: magpie }, home, anchor: "" });
    assert.match(id, UUID_V4);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { installationUuid: id });
  } finally {
    cleanup(magpie, home);
  }
});

test("installationId falls back to memory when the file cannot be written", () => {
  const base = tempDir();
  const home = tempDir();
  try {
    const notDir = join(base, "not-a-dir");
    writeFileSync(notDir, "");
    const id = installationId(
      { id: "" },
      { env: { MAGPIE_CONFIG_DIR: notDir }, home, anchor: "" },
    );
    assert.match(id, UUID_V4);
  } finally {
    cleanup(base, home);
  }
});

test("installationId returns a cached id without touching the filesystem", () => {
  const id = installationId(
    { id: "cached-id" },
    { env: {}, home: "/nonexistent", anchor: "" },
  );
  assert.equal(id, "cached-id");
});

test("buildAttribution and appendAttribution carry the install uuid", () => {
  const cache = { id: "fixed-uuid" };
  assert.deepEqual(buildAttribution({ userId: "u1" }, cache), {
    firstKeyfrom: "official",
    latestKeyfrom: "official",
    version: CLIENT_VERSION,
    uuid: "fixed-uuid",
    userId: "u1",
  });
  assert.equal("userId" in buildAttribution({}, cache), false);

  const parsed = new URL(
    appendAttribution("https://example.com/api?x=1#frag", { userId: "u1" }, cache),
  );
  assert.equal(parsed.searchParams.get("x"), "1");
  assert.equal(parsed.searchParams.get("firstKeyfrom"), "official");
  assert.equal(parsed.searchParams.get("latestKeyfrom"), "official");
  assert.equal(parsed.searchParams.get("uuid"), "fixed-uuid");
  assert.equal(parsed.searchParams.get("userId"), "u1");
  assert.equal(parsed.hash, "#frag");
});
