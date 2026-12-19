# lobai-bridge

[![npm](https://img.shields.io/npm/v/@pasze888/lobai-bridge)](https://www.npmjs.com/package/@pasze888/lobai-bridge)
[![CI](https://github.com/pasze888/magpie-lobsterai-auth/actions/workflows/test.yml/badge.svg)](https://github.com/pasze888/magpie-lobsterai-auth/actions/workflows/test.yml)
[![license](https://img.shields.io/npm/l/@pasze888/lobai-bridge)](LICENSE)

An **unofficial** Magpie / OpenCode provider plugin for **NetEase Youdao LobsterAI** (有道龙虾).

[中文](README.md) · [Changelog](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/CHANGELOG.md) · [Contributing](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/CONTRIBUTING.md) · [Issues](https://github.com/pasze888/magpie-lobsterai-auth/issues)

Provider id: `lobsterai`. After sign-in, models appear as `lobsterai/<model>`.

> Unofficial, not affiliated with NetEase Youdao. LobsterAI's account restriction notice
> expressly warns against routing account credits through third-party plugins. Using this
> plugin can result in account restrictions.

## Features

- Browser sign-in, callback-URL paste (Docker / remote), and manual tokens.
- Live account model catalog from `GET /api/models/available`.
- Thinking levels: `lobsterai_options` where a profile exists; measured per-model
  `reasoning_effort` passthrough otherwise; full Kimi-family request contract.
- JWT-aware token renewal through `auth.refresh`.
- Credit usage from the plan pool plus campaign credits.
- Daily check-in through `auth.checkin`.
- Multiple accounts and enterprise context headers.
- Closer to the desktop client: full desktop UA + client hints, trace headers, official
  attribution fields, and Chrome TLS + HTTP/2 via wreq-js.

## Requirements

- Magpie (desktop or `magpie web`). Daily check-in needs Magpie 0.1.1083+.
- A LobsterAI account; the free plan is enough. The desktop app is not required.
- The plugin runs in **Magpie's Bun**. Outbound requests use **`wreq-js`** (a regular
  dependency: napi prebuilt binding, no install scripts) and there is **no runtime
  fallback**. Supported: mac x64/arm64, linux x64/arm64 (gnu/musl), win x64/arm64, android arm64.
- Node.js 20.3+ only for development/tests.

See [Known limitations](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/known-limitations.md)
and [Development](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/development.md).

## Install

Make sure the account works on [LobsterAI](https://lobsterai.youdao.com/) first, then install
this fork:

```bash
magpie plugin add github:pasze888/magpie-lobsterai-auth
```

(Or `magpie plugin add @pasze888/lobai-bridge` once published to npm. Note that
`magpie plugin add ./dir` loads a local folder in place and installs **no** dependencies.)

```bash
magpie plugin login lobsterai
magpie provider test lobsterai
magpie quota
```

## Sign-in

Browser sign-in, callback-URL paste, or manual tokens; all use LobsterAI's own login page and
support automatic renewal. Details (Chinese):
[docs/login.md](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/login.md).

## Models, usage, check-in

- Models & thinking levels: [docs/models.md](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/models.md)
- Credit usage: [docs/usage.md](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/usage.md)
- Daily check-in: [docs/checkin.md](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/checkin.md)

## Requests & fingerprint

The plugin talks to `https://lobsterai-server.youdao.com/api/proxy/v1`, sending the official
client headers, trace context and attribution fields, over wreq-js (Chrome TLS + HTTP/2).
Upstream always answers with SSE (even for `stream:false`); the plugin reassembles non-stream
requests and turns in-stream errors into real status codes.

- Pipeline, headers, env vars, SSE/errors:
  [docs/request-pipeline.md](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/request-pipeline.md)
- Official Electron/Chrome version history:
  [docs/client-version-history.md](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/client-version-history.md)
- Item-by-item comparison against the official 2026.9.4 client (matching / differing / unverified):
  [docs/official-9.4-parity.md](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/official-9.4-parity.md)
- Transport/proxy/unverified:
  [docs/known-limitations.md](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/known-limitations.md)

## Documentation

All detailed docs are in `docs/` (Chinese):
[index](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/README.md),
[login](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/login.md),
[models](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/models.md),
[usage](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/usage.md),
[check-in](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/checkin.md),
[request pipeline](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/request-pipeline.md),
[parity with official 9.4](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/official-9.4-parity.md),
[privacy](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/security-privacy.md),
[FAQ](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/faq.md),
[client version history](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/client-version-history.md),
[fork changes](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/fork-changes.md),
[known limitations](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/known-limitations.md),
[development](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/development.md).

## Development

```bash
git clone https://github.com/pasze888/magpie-lobsterai-auth.git
cd magpie-lobsterai-auth
bun install
magpie plugin add ./
npm test
npm run check
npm run lint
npm run verify     # test + check + lint
```

> The runtime needs Node ≥20.3; `npm run lint` / `npm run verify` need Node `^20.19 || ^22.13 || >=24` (ESLint 10).

See [docs/development.md](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/docs/development.md);
release process in [CONTRIBUTING.md](https://github.com/pasze888/magpie-lobsterai-auth/blob/main/CONTRIBUTING.md).

## Third-party code

`lib/sse.mjs`, `lib/assemble.mjs` and `lib/stream-error.mjs` are adapted from
[Jasery/opencode-lobster-auth](https://github.com/Jasery/opencode-lobster-auth)
(MIT, Copyright (c) 2026 Jasery). See [NOTICE](NOTICE) for the full license.

## License

MIT. LobsterAI name and icon belong to NetEase Youdao; this project only names the service it connects to.