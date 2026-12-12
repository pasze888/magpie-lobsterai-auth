// 与官方客户端 buildKeyfromPayload 对齐的请求归属字段。
//
// 官方每个请求都带：firstKeyfrom / latestKeyfrom（构建渠道，默认 official）、
// uuid（安装标识 installation_uuid）、userId（账号 id）、version（客户端版本）。
// 这些是服务端做归因/风控时真正能机器校验的东西——用户改不了。插件必须补齐，
// 否则「没有安装身份、渠道写错」本身就是可疑信号。
//
// uuid 只用于稳定标识这台安装，不携带任何账号信息；写不进磁盘时退回进程内
// 一次性 UUID（本次会话内稳定），不阻断请求。

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { CLIENT_VERSION } from "./constants.mjs";
import { debug } from "./log.mjs";

const OFFICIAL = "official";
let cachedId = "";

function storePath() {
  const base = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
  return join(base, "lobai-bridge", "installation.json");
}

export function installationId() {
  if (cachedId) return cachedId;
  const override = process.env.LOBSTERAI_INSTALLATION_UUID;
  if (typeof override === "string" && override.trim()) {
    cachedId = override.trim();
    return cachedId;
  }
  const path = storePath();
  try {
    if (existsSync(path)) {
      const saved = JSON.parse(readFileSync(path, "utf8"));
      if (saved && typeof saved.installationUuid === "string" && saved.installationUuid) {
        cachedId = saved.installationUuid;
        return cachedId;
      }
    }
  } catch (error) {
    debug("installation.read.failed", { message: error?.message });
  }
  const id = randomUUID();
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify({ installationUuid: id }), { mode: 0o600 });
  } catch (error) {
    // read-only home: the in-memory id still keeps this process consistent
    debug("installation.write.failed", { message: error?.message });
  }
  cachedId = id;
  return cachedId;
}

export function buildAttribution({ userId } = {}) {
  const id = userId === undefined || userId === null ? "" : String(userId).trim();
  return {
    firstKeyfrom: OFFICIAL,
    latestKeyfrom: OFFICIAL,
    version: CLIENT_VERSION,
    uuid: installationId(),
    ...(id ? { userId: id } : {}),
  };
}

export function appendAttribution(url, { userId } = {}) {
  const parsed = new URL(url);
  for (const [key, value] of Object.entries(buildAttribution({ userId }))) {
    if (value !== undefined && value !== null && value !== "") {
      parsed.searchParams.set(key, String(value));
    }
  }
  return parsed.toString();
}
