import {
  ICON_URL,
  DEFAULT_MAX_CONCURRENCY,
  MAX_SESSION_HEADER_LENGTH,
  NPM,
  PROXY_BASE,
  PROVIDER,
  PROVIDER_NAME,
  REFRESH_LEAD_MS,
  SERVER_BASE,
} from "./lib/constants.mjs";
import {
  accountFromAccess,
  beginBrowserLogin,
  beginManualBrowserLogin,
  enterpriseFromPayload,
  exchangeCode,
  parseCallbackInput,
  refreshTokens,
  tokenExpiry,
} from "./lib/auth.mjs";
import { readAuth } from "./lib/auth-state.mjs";
import { SIGN_IN, signedOut } from "./lib/errors.mjs";
import { debug } from "./lib/log.mjs";
import {
  infoFromServerModel,
  magpieModel,
  rememberServerModels,
  staticConfigModels,
  SUBSCRIPTION_ONLY_MODELS,
} from "./lib/catalog.mjs";
import { authorizedFetch, requestHeaders, withClientIdentity } from "./lib/request.mjs";
import { claimDailyCheckIn } from "./lib/checkin.mjs";
import { isExpiredCode, normalizeQuota } from "./lib/usage.mjs";
import { firstString, parseJson } from "./lib/util.mjs";
import { appendAttribution } from "./lib/attribution.mjs";
import { wreqFetch as wreqImpl } from "./lib/wreq.mjs";

const MODELS_PATH = "/api/models/available";
const QUOTA_PATH = "/api/user/quota";
const PROFILE_PATH = "/api/user/profile-summary";
const VIRTUAL_MODELS = new Set(["yd-fast", "yd-ultra"]);

// 归属字段的落点按 9.4 的 appendKeyfromQuery 调用点分：模型清单（main.ts:5408）
// 与档案摘要（main.ts:7308）带，额度（main.ts:7203/7275 直接 fetchWithAuth）、
// 活动接口和聊天都不带。
function withQuery(path, auth) {
  return appendAttribution(`${SERVER_BASE}${path}`, { userId: auth?.uid });
}

function endpoint(path) {
  return `${SERVER_BASE}${path}`;
}

function sessionHeader(value) {
  const raw = firstString(value);
  if (!raw) return "";
  return raw.replace(/[^a-zA-Z0-9_.:-]/g, "_").slice(0, MAX_SESSION_HEADER_LENGTH);
}

async function responseJson(response) {
  return parseJson(await response.text());
}

// Campaign credits (daily check-in, new-user gift) live in profile-summary's
// creditItems; /api/user/quota only carries the plan's own pool.
async function readCreditProfile(ctx, auth) {
  try {
    const response = await authorizedFetch(
      withQuery(PROFILE_PATH, auth),
      { method: "GET", headers: { accept: "application/json" } },
      ctx,
    );
    const body = await responseJson(response);
    if (!response.ok || !body || body.code !== 0 || !body.data) {
      debug("usage.profile.fallback", { status: response.status, code: body?.code });
      return null;
    }
    return body.data;
  } catch (error) {
    debug("usage.profile.failed", { message: error?.message });
    return null;
  }
}

function paidPlan(data) {
  const status = String(data?.subscriptionStatus ?? "").toLowerCase();
  return status === "active"
    || status === "enterprise"
    || status === "trialing"
    || (typeof data?.monthlyCreditsLimit === "number" && data.monthlyCreditsLimit > 0);
}

// The live catalog marks subscription-only models accessible:false for free
// accounts, but the static fallback has no per-account flags. Ask the quota
// endpoint which plan this account is on; unknown or failed reads count as free.
async function usesSubscriptionModels(ctx, auth) {
  try {
    const response = await authorizedFetch(
      endpoint(QUOTA_PATH),
      { method: "GET", headers: { accept: "application/json" } },
      ctx,
    );
    const body = await responseJson(response);
    if (!response.ok || !body || body.code !== 0 || !body.data) return false;
    return paidPlan(body.data);
  } catch (error) {
    debug("models.plan.failed", { message: error?.message });
    return false;
  }
}

function visibleModels(models, subscription) {
  if (subscription) return models;
  return Object.fromEntries(
    Object.entries(models).filter(([id]) => !SUBSCRIPTION_ONLY_MODELS.has(id)),
  );
}

function accountLabel(account, enterprise) {
  if (!enterprise?.enterpriseId) return account.accountId;
  return `${account.accountId} · ${enterprise.enterpriseName || enterprise.enterpriseId}`;
}

function authResultFromExchange(data) {
  const account = accountFromAccess(data.access, data.user);
  const enterprise =
    data.enterprise ??
    (account.enterpriseId
      ? { enterpriseId: account.enterpriseId, accountMode: "enterprise" }
      : null);
  return {
    type: "success",
    access: data.access,
    refresh: data.refresh,
    expires: account.expires || tokenExpiry(data.access),
    accountId: accountLabel(account, enterprise),
    ...(account.uid ? { uid: account.uid } : {}),
    ...(account.email ? { email: account.email } : {}),
    ...(account.name ? { name: account.name } : {}),
    ...(enterprise ?? {}),
    quota: data.quota,
  };
}

async function validatePastedTokens(access, refresh, fetchImpl = wreqImpl) {
  let nextAccess = access;
  let nextRefresh = refresh;
  let modelResponse = await fetchImpl(
    withQuery(MODELS_PATH, { uid: accountFromAccess(nextAccess).uid }),
    {
      headers: withClientIdentity(requestHeaders(nextAccess)),
      signal: AbortSignal.timeout(30_000),
    },
  );
  if (modelResponse.status === 401 && nextRefresh) {
    const rotated = await refreshTokens(nextRefresh, fetchImpl);
    nextAccess = rotated.access;
    nextRefresh = rotated.refresh;
    modelResponse = await fetchImpl(
      withQuery(MODELS_PATH, { uid: accountFromAccess(nextAccess).uid }),
      {
        headers: withClientIdentity(requestHeaders(nextAccess)),
        signal: AbortSignal.timeout(30_000),
      },
    );
  }
  const body = await responseJson(modelResponse);
  if (!modelResponse.ok || !body || body.code !== 0) {
    throw new Error(
      firstString(body?.message, `LobsterAI Token 验证失败（HTTP ${modelResponse.status}）`),
    );
  }
  let profile = null;
  try {
    const profileResponse = await fetchImpl(
      withQuery(PROFILE_PATH, { uid: accountFromAccess(nextAccess).uid }),
      {
        headers: requestHeaders(nextAccess),
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (profileResponse.ok) {
      const profileBody = await responseJson(profileResponse);
      if (profileBody?.code === 0) profile = profileBody.data ?? null;
    }
  } catch {
    // The account can still be used without the optional profile read.
  }
  const account = accountFromAccess(
    nextAccess,
    profile && typeof profile === "object" && profile.user && typeof profile.user === "object"
      ? profile.user
      : {},
  );
  const enterprise =
    enterpriseFromPayload(profile) ??
    (account.enterpriseId
      ? { enterpriseId: account.enterpriseId, accountMode: "enterprise" }
      : null);
  return {
    type: "success",
    access: nextAccess,
    refresh: nextRefresh,
    expires: account.expires || tokenExpiry(nextAccess),
    accountId: accountLabel(account, enterprise),
    ...(account.uid ? { uid: account.uid } : {}),
    ...(account.email ? { email: account.email } : {}),
    ...(account.name ? { name: account.name } : {}),
    ...(enterprise ?? {}),
  };
}

export async function LobsterAIAuthPlugin({ client } = {}, options = {}) {
  const settings = options && typeof options === "object" ? options : {};
  const httpFetch = typeof settings.fetchImpl === "function" ? settings.fetchImpl : wreqImpl;
  const maxConcurrency =
    Number.isInteger(settings.maxConcurrency) && settings.maxConcurrency > 0
      ? settings.maxConcurrency
      : DEFAULT_MAX_CONCURRENCY;
  // Magpie 的会话 id 由 chat.params 传进来；9.4 要把它放进请求体的 session_id，
  // 所以挂到每次 getAuth 的结果上带进请求管线。
  let sessionId = "";
  const withSession = async (getAuth) => {
    const auth = await getAuth();
    return auth && typeof auth === "object" ? { ...auth, sessionId } : auth;
  };
  return {
    config: async (cfg) => {
      cfg.provider ??= {};
      const was = cfg.provider[PROVIDER] ?? {};
      cfg.provider[PROVIDER] = {
        name: PROVIDER_NAME,
        npm: NPM,
        api: PROXY_BASE,
        ...was,
        models: {
          ...staticConfigModels(),
          ...(was.models ?? {}),
        },
      };
    },

    auth: {
      provider: PROVIDER,
      icon: ICON_URL,
      maxConcurrency,
      refreshLead: REFRESH_LEAD_MS,
      rotating: true,

      methods: [
        {
          type: "oauth",
          label: "LobsterAI 账号（浏览器登录）",
          async authorize(_inputs, { signal } = {}) {
            try {
              const flow = await beginBrowserLogin({ signal, fetchImpl: httpFetch });
              return {
                url: flow.url,
                instructions: "请在浏览器中登录 LobsterAI；完成后会自动返回 Magpie。",
                method: "auto",
                async callback(_code, callbackOptions = {}) {
                  try {
                    const code = await flow.waitForCode(callbackOptions.signal);
                    const data = await exchangeCode(code, httpFetch);
                    return authResultFromExchange(data);
                  } catch (error) {
                    return {
                      type: "failed",
                      error: error instanceof Error ? error.message : String(error),
                    };
                  } finally {
                    await flow.close();
                  }
                },
              };
            } catch (error) {
              return {
                type: "failed",
                error: error instanceof Error ? error.message : String(error),
              };
            }
          },
        },
        {
          type: "oauth",
          label: "LobsterAI 账号（粘贴回调地址）",
          labels: { en: "LobsterAI Account (Paste Callback URL)" },
          async authorize(_inputs, { signal } = {}) {
            try {
              const flow = await beginManualBrowserLogin({ signal, fetchImpl: httpFetch });
              return {
                url: flow.url,
                instructions:
                  "请在浏览器中完成 LobsterAI 登录；跳转后若页面无法访问（如服务器或 Docker 环境），请复制浏览器地址栏的完整回调地址（或其中的 code）粘贴到下方。",
                method: "code",
                async callback(input) {
                  try {
                    const code = parseCallbackInput(input, flow.state);
                    const data = await exchangeCode(code, httpFetch);
                    return authResultFromExchange(data);
                  } catch (error) {
                    return {
                      type: "failed",
                      error: error instanceof Error ? error.message : String(error),
                    };
                  }
                },
              };
            } catch (error) {
              return {
                type: "failed",
                error: error instanceof Error ? error.message : String(error),
              };
            }
          },
        },
        {
          type: "oauth",
          label: "LobsterAI Token（高级）",
          prompts: [
            {
              type: "password",
              key: "access",
              message: "Access Token",
              placeholder: "eyJ...",
              validate: (value) => (firstString(value) ? undefined : "请输入 Access Token"),
            },
            {
              type: "password",
              key: "refresh",
              message: "Refresh Token（可选）",
              placeholder: "没有可留空",
            },
          ],
          async authorize(inputs = {}) {
            const access = firstString(inputs.access);
            const refresh = firstString(inputs.refresh);
            if (!access) {
              return { type: "failed", error: "请输入 Access Token" };
            }
            let validated;
            try {
              validated = await validatePastedTokens(access, refresh, httpFetch);
            } catch (error) {
              return {
                type: "failed",
                error: error instanceof Error ? error.message : String(error),
              };
            }
            return {
              url: "",
              instructions: "Token 已验证，确认后完成登录。",
              method: "auto",
              async callback() {
                return validated;
              },
            };
          },
        },
      ],

      async loader(getAuth) {
        const auth = await readAuth(getAuth);
        if (!auth?.access && !auth?.refresh) return {};
        // 聊天是 9.4 带客户端标识头的两条通路之一（另一条是模型清单 GET）。
        const ctx = {
          getAuth: () => withSession(getAuth),
          client,
          fetchImpl: httpFetch,
          clientHeaders: true,
        };
        return {
          baseURL: PROXY_BASE,
          apiKey: PROVIDER,
          async fetch(input, init = {}) {
            return authorizedFetch(input, init, ctx);
          },
        };
      },

      async refresh(auth) {
        if (auth?.type !== "oauth" || !auth.refresh) return undefined;
        const next = await refreshTokens(auth.refresh, httpFetch);
        return {
          access: next.access,
          refresh: next.refresh,
          expires: tokenExpiry(next.access),
        };
      },

      // magpie's own hook: claims LobsterAI's daily check-in credits, once a day
      // per account while Settings › Usage › Plugins has it on.
      async checkin(getAuth) {
        const auth = await readAuth(getAuth);
        if (!auth?.access && !auth?.refresh) {
          return { outcome: "failed", message: "LobsterAI 未登录", signIn: SIGN_IN.expired };
        }
        try {
          return await claimDailyCheckIn({ getAuth, client, fetchImpl: httpFetch });
        } catch (error) {
          debug("checkin.failed", { message: error?.message, signIn: error?.signIn });
          return {
            outcome: "failed",
            message: error instanceof Error ? error.message : String(error),
            ...(error?.signIn === SIGN_IN.expired ? { signIn: SIGN_IN.expired } : {}),
          };
        }
      },

      async usage(getAuth) {
        const auth = await readAuth(getAuth);
        if (!auth?.access && !auth?.refresh) {
          return { error: "LobsterAI 未登录", windows: [], signIn: SIGN_IN.kept };
        }
        try {
          // The quota URL no longer carries the userId, so the auth read at the
          // top of this hook is the one that matters; read it again afterwards
          // to detect a refresh.
          const response = await authorizedFetch(
            endpoint(QUOTA_PATH),
            { method: "GET", headers: { accept: "application/json" } },
            { getAuth, client, fetchImpl: httpFetch },
          );
          const latest = await readAuth(getAuth);
          const renewed = Boolean(latest?.access && latest.access !== auth.access);
          const body = await responseJson(response);
          const kept = response.headers.get("X-Magpie-Sign-In") === "kept";
          const profile = await readCreditProfile({ getAuth, client, fetchImpl: httpFetch }, latest ?? auth);
          if (!kept && (response.status === 401 || isExpiredCode(body?.code))) {
            return {
              error: firstString(body?.message, "LobsterAI 登录已过期，请重新登录"),
              windows: [],
              signIn: renewed ? SIGN_IN.renewed : SIGN_IN.expired,
            };
          }
          if (!response.ok || !body || body.code !== 0 || !body.data) {
            return {
              error: firstString(body?.message, `LobsterAI 额度读取失败（HTTP ${response.status}）`),
              windows: [],
              signIn: renewed ? SIGN_IN.renewed : SIGN_IN.kept,
            };
          }
          return {
            ...normalizeQuota(body.data, latest ?? auth, profile),
            signIn: renewed ? SIGN_IN.renewed : SIGN_IN.kept,
          };
        } catch (error) {
          debug("usage.failed", { message: error?.message, signIn: error?.signIn });
          return {
            error: error instanceof Error ? error.message : String(error),
            windows: [],
            ...(error?.signIn === SIGN_IN.expired
              ? { signIn: SIGN_IN.expired }
              : { signIn: SIGN_IN.kept }),
          };
        }
      },
    },

    provider: {
      id: PROVIDER,
      async models(provider, { auth } = {}) {
        const have = provider?.models ?? {};
        if (!auth?.access && !auth?.refresh) return visibleModels(have, false);
        const fallback = async () => {
          const subscription = await usesSubscriptionModels(
            { getAuth: async () => auth, client, fetchImpl: httpFetch },
            auth,
          );
          const subscribed = subscription
            ? Object.fromEntries(
                Object.entries(staticConfigModels({ includeSubscriptionOnly: true }))
                  .filter(([id]) => SUBSCRIPTION_ONLY_MODELS.has(id)),
              )
            : {};
          return visibleModels({ ...subscribed, ...have }, subscription);
        };
        try {
          const response = await authorizedFetch(
            withQuery(MODELS_PATH, auth),
            { method: "GET", headers: { accept: "application/json" } },
            { getAuth: async () => auth, client, fetchImpl: httpFetch, clientHeaders: true },
          );
          const body = await responseJson(response);
          const kept = response.headers.get("X-Magpie-Sign-In") === "kept";
          if (!kept && (response.status === 401 || isExpiredCode(body?.code))) {
            throw signedOut(
              firstString(body?.message, "LobsterAI 登录已过期，请重新登录"),
            );
          }
          if (!response.ok || !body || body.code !== 0 || !Array.isArray(body.data)) {
            debug("models.fallback", { status: response.status, code: body?.code });
            return await fallback();
          }
          const accessible = body.data.filter(
            (model) =>
              model?.accessible !== false &&
              !VIRTUAL_MODELS.has(String(model?.modelId ?? model?.id ?? "")),
          );
          if (accessible.length === 0) {
            debug("models.empty", { status: response.status });
            return await fallback();
          }
          rememberServerModels(accessible);
          const out = {};
          for (const raw of accessible) {
            const info = infoFromServerModel(raw);
            if (!info) continue;
            out[info.id] = magpieModel(info, have[info.id]);
          }
          return Object.keys(out).length > 0 ? out : await fallback();
        } catch (error) {
          if (error?.signIn === SIGN_IN.expired) throw error;
          debug("models.error", { message: error?.message });
          return await fallback();
        }
      },
    },

    // 9.4 把会话 id 放在请求体（session_id），不是请求头。这里只是把 Magpie 的
    // 会话 id 交给 lib/request.mjs 注入 body；头一个都不加。
    "chat.params": async (input, output) => {
      const providerId = input?.model?.providerID ?? input?.provider?.info?.id;
      if (providerId !== PROVIDER && providerId !== `${PROVIDER}-plugin`) return;
      const id = sessionHeader(input?.sessionID);
      if (id) sessionId = id;
    },
  };
}
