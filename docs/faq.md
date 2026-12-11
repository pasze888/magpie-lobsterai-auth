# 常见问题

**在 Magpie 里搜不到这个插件？** npm 的搜索索引对新包有延迟；直接从本 fork 安装：
`magpie plugin add github:pasze888/magpie-lobsterai-auth`。

**登录成功但模型是空的？** 可能是账号套餐里没有可访问的模型，或 `/api/models/available`
暂时失败；插件会退回内置快照，稍后重新登录或刷新即可。

**卡片上的积分比 LobsterAI 客户端少？** 0.2.1 之前的版本只读 `/api/user/quota`，会漏掉
签到和活动赠送的积分。更新到最新版即可，见 [更新日志](../CHANGELOG.md)。

**签到没领到？** 活动未开始或已结束时返回 `inactive`，当天不再重试；登录过期会返回
`failed` 并提示重新登录。见 [每日签到](checkin.md)。

**插件加载失败 / 报 `wreq-js` 相关错误？** 出站依赖 wreq-js 的 native binding。确认平台受支持
（mac x64/arm64、linux x64/arm64 gnu/musl、win x64/arm64、android arm64），且是以 npm/git 方式
安装（本地路径安装不会装依赖）。见 [已知限制](known-limitations.md)。

## 与 Providers Hub 的关系

Magpie 插件市场里的 `magpie-providers-hub` 也接了 LobsterAI 渠道（provider id
`hub-lobsterai`），登录方式和模型接口与本插件相同。区别：

- 那个是十一渠道的聚合包，本插件只做 LobsterAI，升级和排错互不影响。
- 本插件发送 `lobsterai_options` 思考档位、遵守 Kimi 家族固定请求契约；聚合包没有。
- 本插件合计套餐池 + 活动赠送积分并显示真实余额；聚合包的 LobsterAI 条目没有用量钩子。
- 本插件提供每日签到（`auth.checkin`）；聚合包没有。
- 本插件识别企业上下文并发 `X-LobsterAI-Account-Mode` / `X-LobsterAI-Enterprise-Id`。

同一个账号在两个插件里登录的是同一条渠道，积分池也是同一个。