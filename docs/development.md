# 开发

```bash
git clone https://github.com/pasze888/magpie-lobsterai-auth.git
cd magpie-lobsterai-auth
bun install            # 运行时的 wreq-js binding；本地路径安装不会自动装依赖
magpie plugin add ./   # 文件夹就地加载
npm test               # node --test，网络请求全部 mock，不需要 LobsterAI 账号
npm run check          # 全部文件的语法检查（自动遍历 lib/ scripts/ test/）
npm run lint           # ESLint：no-use-before-define / no-unused-vars 等
npm run verify         # 以上全部（test + check + lint）
```

> 运行时 Node ≥20.3；开发工具（ESLint 10）要求 Node `^20.19 || ^22.13 || >=24`。低于该版本仍可
> `npm test` / `npm run check`，但 `npm run lint` / `npm run verify` 会失败。

注意：

- **运行时**是 Magpie 的 Bun；出站请求走 `wreq-js`（native）。如果直接 `magpie plugin add ./`
  一个本地目录，Magpie **不会**替你装依赖，所以要先在仓库里 `bun install`。
- **测试**用 Node 内置的 `node:test`（`npm test`），不需要 LobsterAI 账号，也不需要真实网络。
- 入口只负责装配钩子；逻辑都在 `lib/`，普通函数通过 `_internal` 暴露给测试。**不要从入口导出辅助函数**，
  Magpie/OpenCode 会把每个导出的函数都当成一个插件。

发布流程见 [CONTRIBUTING.md](../CONTRIBUTING.md)；行为变更记入 [CHANGELOG.md](../CHANGELOG.md)。