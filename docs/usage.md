# 积分用量

LobsterAI 把积分分成两块，插件两个接口都读：

- `GET /api/user/quota` —— 套餐自己的池子（免费版就是 `freeCreditsTotal` 300）。
- `GET /api/user/profile-summary` —— `creditItems` 列出每一笔来源（新用户赠送、每日登录奖励……）
  和各自到期日，`totalCreditsRemaining` 是合计数。

所以账号卡片会按来源分别显示，余额取 `totalCreditsRemaining`：300 的赠送 + 每天签到 100，
签到两天就是 500。只读 `/api/user/quota` 会少算签到和活动发的部分。

每行显示的是服务端给的额度：套餐窗口带 `used` / `limit`，活动积分项带 `balance`；到期时间统一在
`resetsAt` 里，Magpie 的路由可以据此优先用完快过期的账号。

`auth.usage` 走请求管线：access token 过期时会在读取前续期，此时上报 `signIn: "renewed"`；没有
续期则上报 `kept`。续期失败但不是终态时仍报 `kept`，不会把账号误标为失效。
