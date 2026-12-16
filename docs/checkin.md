# 每日签到

插件提供 Magpie 的 `auth.checkin` 钩子，走 LobsterAI 自己的活动接口：

- 手动：`magpie accounts checkin`（或账号卡片上的签到按钮），立刻执行一次。
- 自动：在 `设置 → 用量 → 插件` 里打开每日签到，Magpie 每天为每个账号调用一次。

流程是 `GET /api/client-activities/slot` 找当前活动，`GET …/context` 看今天是否已领，
没领就 `POST …/actions/check_in`。结果映射：

- 领取成功 → `claimed`，带上本次到账积分和连续天数。
- 今天已经领过 → `done`，不会再发请求。
- 活动没开、已结束或不是每日签到 → `inactive`，当天不再重试。
- 登录过期 → `failed`，并标记 `signIn: "expired"`。

返回里的 `until` 是活动时区（LobsterAI 用 `Asia/Shanghai`）的次日 0 点，Magpie 到那个
时间再问，而不是按本机时区猜。LobsterAI 的「登录送积分」一次性活动不在签到钩子里处理。

签到三发只带活动接口自己的参数（slot 的 `placement`/`clientVersion`/`containerApiVersion`/
`platform`、context 与 actions 的 `configRevision`），**不带**归属字段（keyfrom）也不带客户端标识头
——9.4 的 `activityClient.ts` 就是这么发的。平台按 [请求管线与指纹](request-pipeline.md) 里的
“声称平台”发送。