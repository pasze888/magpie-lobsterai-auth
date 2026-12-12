// 与官方客户端 buildKeyfromPayload 对齐的请求归属字段。
//
// 官方每个请求都带：firstKeyfrom / latestKeyfrom（构建渠道，默认 official）、
// uuid（安装标识 installation_uuid）、userId（账号 id）、version（客户端版本）。
// 这些是服务端做归因/风控时真正能机器校验的东西——用户改不了。插件必须补齐，
// 否则「没有安装身份、渠道写错」本身就是可疑信号。
//
// uuid 只用于稳定标识这台安装，不携带任何账号信息；写不进磁盘时退回进程内
// 一次性 UUID（本次会话内稳定），不阻断请求。
//
// 存储位置跟随 Magpie 的插件约定：<magpie-config-dir>/plugin-data/lobai-bridge/
// installation.json（目录 0700、文件 0600）。没有 Magpie 配置目录（纯 OpenCode）
// 时退回 $XDG_CONFIG_HOME/lobai-bridge/ 或 ~/.config/lobai-bridge/；旧路径的文件
// 在首次读取时迁移到新位置，安装标识不变。

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

import { CLIENT_VERSION } from "./constants.mjs";
import { debug } from "./log.mjs";

const OFFICIAL = "official";
const PLUGIN_DIR = dirname(fileURLToPath(import.meta.url));
// Files Magpie itself writes at the root of its config dir; finding one while
// walking up from this module locates the config dir for portable installs.
const MARKERS = ["usage.jsonl", "quotas.json", "providers.json", "plugins.json"];
const defaultCache = { id: "" };

function hasMarker(dir) {
  return MARKERS.some((name) => existsSync(join(dir, name)));
}

function anchoredDir(anchor) {
  if (typeof anchor !== "string" || !anchor) return null;
  let dir = anchor;
  for (let i = 0; i < 32; i += 1) {
    if (hasMarker(dir)) return dir;
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

/**
 * Resolves Magpie's config directory the way its plugins do: an explicit
 * MAGPIE_CONFIG_DIR, then the nearest parent holding Magpie's own files, then
 * $XDG_CONFIG_HOME/magpie or ~/.config/magpie. Returns null when Magpie is not
 * present (e.g. the plugin runs in plain OpenCode).
 */
export function resolveMagpieConfigDir({
  env = process.env,
  home = homedir(),
  anchor = PLUGIN_DIR,
} = {}) {
  const override = String(env.MAGPIE_CONFIG_DIR ?? "").trim();
  if (override) {
    if (hasMarker(override)) return override;
    // Some community plugins pass the parent (like XDG_CONFIG_HOME); accept it.
    const nested = join(override, "magpie");
    if (existsSync(nested)) return nested;
    return override;
  }
  const anchored = anchoredDir(anchor);
  if (anchored) return anchored;
  const xdg = env.XDG_CONFIG_HOME;
  if (typeof xdg === "string" && isAbsolute(xdg)) {
    const dir = join(xdg, "magpie");
    return existsSync(dir) ? dir : null;
  }
  const dir = join(home, ".config", "magpie");
  return existsSync(dir) ? dir : null;
}

function legacyStorePath({ env = process.env, home = homedir() } = {}) {
  const xdg = env.XDG_CONFIG_HOME;
  const base = typeof xdg === "string" && isAbsolute(xdg) ? xdg : join(home, ".config");
  return join(base, "lobai-bridge", "installation.json");
}

/** Resolves the write target and the pre-0.5.2 location for migration. */
export function resolveStorePath(options = {}) {
  const magpieDir = resolveMagpieConfigDir(options);
  const legacyPath = legacyStorePath(options);
  return {
    magpieDir,
    legacyPath,
    path: magpieDir
      ? join(magpieDir, "plugin-data", "lobai-bridge", "installation.json")
      : legacyPath,
  };
}

function readInstallationId(path) {
  try {
    if (!existsSync(path)) return "";
    const saved = JSON.parse(readFileSync(path, "utf8"));
    const value = saved?.installationUuid ?? saved?.installation_uuid;
    return typeof value === "string" ? value.trim() : "";
  } catch (error) {
    debug("installation.read.failed", { message: error?.message });
    return "";
  }
}

function writeInstallationId(path, id) {
  try {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(path, JSON.stringify({ installationUuid: id }), { mode: 0o600 });
    return true;
  } catch (error) {
    // read-only home: the in-memory id still keeps this process consistent
    debug("installation.write.failed", { message: error?.message });
    return false;
  }
}

/**
 * Returns the installation uuid, creating and persisting it when needed.
 * The optional cache makes the state injectable for tests; the default is
 * process-wide, matching the plugin's single-account-per-process usage.
 */
export function installationId(cache = defaultCache, options = {}) {
  if (cache.id) return cache.id;
  const env = options.env ?? process.env;
  const override = env.LOBSTERAI_INSTALLATION_UUID;
  if (typeof override === "string" && override.trim()) {
    cache.id = override.trim();
    return cache.id;
  }
  const { path, legacyPath } = resolveStorePath(options);
  const existing = readInstallationId(path);
  if (existing) {
    cache.id = existing;
    return cache.id;
  }
  if (legacyPath !== path) {
    const legacy = readInstallationId(legacyPath);
    if (legacy) {
      writeInstallationId(path, legacy);
      debug("installation.migrated");
      cache.id = legacy;
      return cache.id;
    }
  }
  const id = randomUUID();
  writeInstallationId(path, id);
  cache.id = id;
  return cache.id;
}

export function buildAttribution({ userId } = {}, cache = defaultCache, options = {}) {
  const id = userId === undefined || userId === null ? "" : String(userId).trim();
  return {
    firstKeyfrom: OFFICIAL,
    latestKeyfrom: OFFICIAL,
    version: CLIENT_VERSION,
    uuid: installationId(cache, options),
    ...(id ? { userId: id } : {}),
  };
}

export function appendAttribution(url, { userId } = {}, cache = defaultCache, options = {}) {
  const parsed = new URL(url);
  for (const [key, value] of Object.entries(buildAttribution({ userId }, cache, options))) {
    if (value !== undefined && value !== null && value !== "") {
      parsed.searchParams.set(key, String(value));
    }
  }
  return parsed.toString();
}
