# 积分用量

LobsterAI 把积分分成两块，插件两个接口都读：

- `GET /api/user/quota` —— 套餐自己的池子（免费版就是 `freeCreditsTotal` 300）。
- `GET /api/user/profile-summary` —— `creditItems` 列出每一笔来源（新用户赠送、每日登录奖励……）
  和各自到期日，`totalCreditsRemaining` 是合计数。

所以账号卡片会按来源分别显示，余额取 `totalCreditsRemaining`：300 的赠送 + 每天签到 100，
签到两天就是 500。只读 `/api/user/quota` 会少算签到和活动发的部分。

每行显示的是服务端给的剩余额度，插件不自己折算「已用 / 总额」。窗口里能给出最早到期的一批
（`runsOut` / `runsOutAt`），Magpie 的路由因此可以优先用完快过期的账号。

`auth.usage` 上报的是 `kept`：插件自己不续期（续期交给 Magpie 的 `auth.refresh`），所以不声称
做过一次没做的续期。
