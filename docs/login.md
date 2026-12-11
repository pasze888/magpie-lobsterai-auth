# 登录

插件 id：`lobsterai`。账号保存在 Magpie 的 `plugin-auth.json`（权限 600），见
[登录信息与隐私](security-privacy.md)。登录后 Magpie 里出现 `lobsterai/<模型>`。

三种方式任选其一。都用 LobsterAI 官方登录页 `/api/auth/exchange` 换取 access / refresh
token；token 到期时间从 JWT 的 `exp` 读取。

## 浏览器登录（推荐）

插件会：

1. 从 LobsterAI 的公开配置接口读取当前登录页地址；
2. 在本机 `127.0.0.1` 启动一个一次性回调服务；
3. 打开 `lobsterai.youdao.com/portal#/login`，带上 `source=electron`、`redirect_uri` 和随机 `state`；
4. 收到授权码后调用 `POST /api/auth/exchange`；
5. 把 access / refresh token 交给 Magpie 保存。

关闭浏览器或等待超过 5 分钟会结束本次登录。回调会校验 `state`。

## 粘贴回调地址（服务器 / Docker / 远程浏览器）

如果 Magpie 跑在服务器或 Docker 里，登录完成后浏览器跳转
`http://127.0.0.1:<port>/auth/callback?...` 会提示无法连接。此时选择 **LobsterAI 账号（粘贴回调地址）**：

1. 在任意浏览器打开 Magpie 给出的登录链接并完成登录；
2. 跳转后即使页面报无法访问，直接复制浏览器地址栏里的完整回调地址（或其中的 `code`）；
3. 粘贴到 Magpie 的文本框提交，插件校验 `state` 后完成换取并保存 token。

## Token 登录（高级）

如果你已有一组 LobsterAI token，选择 **LobsterAI Token（高级）**，粘贴：

- Access Token（必填）
- Refresh Token（可选）

插件会先用 Access Token 调用 `/api/models/available` 验证；若 Access Token 已过期但
Refresh Token 有效，会先续期再保存。

## 续期

浏览器登录和 Token 登录得到的账号带 `refresh` 与 `expires`，Magpie 会在到期前（默认 5 分钟）
通过 `auth.refresh` 调 `POST /api/auth/refresh` 续期；refresh token 轮换时插件会同时换新。
