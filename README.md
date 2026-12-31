# @aiwayds/dsh-model-favor

DeepSeek Harness（Web / Desktop）的模型选择增强插件：

- **双栏模型选择器**：左栏 provider 列表，右栏当前 provider 的模型列表；输入框模型按钮和 `/model` 命令都会打开同一个选择器。
- **醒目的 Think Level**：右栏底部固定显示当前档位的大号高亮 Tag 与可切换的档位 chips；当前选定档位同时以 `模型名 · 档位` 的形式显示在输入框触发器、选中模型行和面板标题中（例如 `DeepSeek V4 · High`）。
- **收藏模型**：模型行右侧常驻星标按钮，或直接**右键**模型行即可收藏 / 取消收藏；收藏的模型显示在面板顶部「已收藏模型」区，左栏也有独立的「收藏」页可直接取消收藏。收藏持久化到 `localStorage`，刷新或重启后保留。

## 交互速览

| 操作 | 行为 |
| --- | --- |
| 点击输入框模型按钮 | 打开双栏选择器（popover，锚定在输入框上方） |
| 输入 `/model` | 打开同一双栏选择器（居中模态） |
| 左栏「收藏」/ 各 provider | 切换右栏显示的全部收藏 / 该 provider 的模型列表 |
| 右栏顶部「已收藏模型」 | 折叠的快捷收藏区；每个 chip 可直接选中模型，或点其星标取消收藏 |
| 模型行右侧 ☆ / ★ | 收藏 / 取消收藏；不触发模型切换 |
| 右键模型行 | 收藏 / 取消收藏，并弹出简短提示 |
| 点击模型行 | 立即选择该模型（沿用该模型上次记住的档位或目录默认档位） |
| 点击右底 Think Level chip | 立即切换当前模型的档位；顶部大号 Tag 同步高亮 |
| 搜索框 | 按模型显示名或 ID 过滤当前 provider 列表（前缀匹配优先） |
| 「完成」/ `×` / `Esc` / 点击外部 | 关闭选择器；选择本身已即时生效 |

## 持久化

| `localStorage` 键 | 内容 |
| --- | --- |
| `dsh.model-favor:favorites:v1` | 收藏列表：`[{ "provider": "...", "model": "..." }]`（按收藏顺序） |
| `dsh.model-favor:model-efforts:v1` | 每个模型最近选择的档位：`{ "[\"provider\",\"model\"]": "high" \| null }`，`null` 表示显式选择了 provider 默认档位 |

收藏数据按当前浏览器 origin 存储（Web 与 Desktop 各自的 origin 不同，互不影响）。`storage` 事件会在同一 browsing context group 的其他标签页之间同步收藏。

## 安装到 profile

### 方式 A：从已构建的 tarball 安装（推荐）

工作区已构建并打包好 `aiwayds-dsh-model-favor-0.1.0.tgz`（`npm pack` 产物，内含构建后的 `lib/`、`cordis.patch.yml`、`icon.svg`、`README.md`）。先取得 tarball 的绝对路径：

```bash
TGZ="/absolute/path/to/aiwayds-dsh-model-favor-0.1.0.tgz"
```

**Web profile**（非 Electron 托管，可直接用 `dsh plugin`）：

```bash
dsh plugin --profile web add "$TGZ"
# 重新启动（或重启已运行的）Web 服务；如果页面已经打开，刷新页面即可加载新客户端 bundle
dsh --profile web
```

`dsh plugin add` 会把包写进 `~/.dsh/profiles/web/package.json` 的 `dependencies` 和 `dsh.profile.bundles`。若插件管理器没有自动追加 `bundles`（例如首次安装因 pnpm 报错中断后残留了依赖），请先 `dsh plugin --profile web remove @aiwayds/dsh-model-favor` 再重新 `add`，或在 `package.json` 中手动确认两项都包含 `@aiwayds/dsh-model-favor`。本包**没有** `postinstall` / `prepare` 脚本，不会触发 pnpm 的 `ERR_PNPM_IGNORED_BUILDS`。

**Desktop profile**（Electron 托管，不能用 Homebrew 的 `dsh plugin`，否则会报 `profile "desktop" is managed exclusively by the Electron application`）：

先**完全退出** DeepSeek Harness Desktop，再用应用自带的载体 CLI 安装：

```bash
ELECTRON_RUN_AS_NODE=1 \
  '/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness' \
  --expose-internals \
  '/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js' \
  plugin --profile desktop add "$TGZ"
```

安装后重新启动 DeepSeek Harness Desktop 才会加载新插件。卸载：

```bash
ELECTRON_RUN_AS_NODE=1 \
  '/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness' \
  --expose-internals \
  '/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js' \
  plugin --profile desktop remove @aiwayds/dsh-model-favor
```

> 安装 / 卸载 Desktop profile 前请自行确认没有正在运行的长任务会话。本仓库的验证过程**没有**改动或重启运行中的 Desktop profile，也没有发布 npm。

### 方式 B：从源码直接链接（开发调试）

```bash
git clone <repo> && cd dsh-dsh-model-favor
npm install
npm run build

# Web profile 直接 link 本地目录
dsh plugin --profile web add "$PWD"
```

## 开发与验证

```bash
npm install          # 仅 devDependencies: typescript 与 @types/node
npm run build        # tsc(Host) + tsc(Client CJS) + 包装成 __ModuleLoader__ classic script
npm test             # 构建 + node --test（纯逻辑 / /model 覆盖 / 插件契约）
npm run verify:web   # 在临时 DSH_HOME + 非 desktop profile 上启动真实 Web GUI，
                     # 用 Playwright 驱动真实 Chromium 完成 13 项断言并截图
```

`npm run build` 产出：

- `lib/index.js`、`lib/index.d.ts`：Host 挂载空壳（让 Loader 能发现本包并生成浏览器 bundle 行）。
- `lib/core.js` / `lib/core.d.ts`：纯逻辑（收藏、档位、过滤、`/model` 覆盖），Host 与 Client 共用。
- `lib/client.js`：`window.__ModuleLoader__.load({ id: '@aiwayds/dsh-model-favor', factory(require) { ... } })` 经典脚本。外部 `require` 仅限 `react` 与 `react-dom`（由宿主 `@deepseek-ai/dsh-client-ui-react` 提供），`../core` 在构建时已内联。

`npm run verify:web` 说明：

- 在系统临时目录创建独立 `DSH_HOME` 与合成 `llm-pi-ai` provider 配置（无需真实凭据、不发起推理请求）。
- 全程不写入 `~/.dsh/profiles/desktop`；结束时校验该 profile 的 `package.json` 与 `cordis.patch.yml` 的 SHA-256 未变。
- 证据（报告 + 9 张截图 + 原始日志）写入：
  - 本仓库 `.proof/T-11-dsh-model-favor/`
  - `~/.dsh/proof/dsh-dsh-model-favor-2/T-11-dsh-model-favor/`

### 目录结构

```
.
├── package.json           # dsh.bundle.patch + dsh.client (platform: web) + exports["./client"]
├── cordis.patch.yml       # 插入 dsh-model-favor Loader 行
├── icon.svg
├── src/
│   ├── index.ts           # Host 空壳
│   ├── core.ts            # 纯逻辑 + `/model` CommandsUi 覆盖
│   └── client-src/client.ts  # React UI（createElement，无 JSX）+ slots + 样式
├── scripts/
│   ├── build-client.mjs   # 内联 core + 包装 __ModuleLoader__ + 自检
│   └── verify-web.mjs     # 真实 Web 浏览器 E2E
├── test/
│   ├── core.test.mjs
│   └── plugin.test.mjs
└── .proof/T-11-dsh-model-favor/  # report.md、screenshots/、logs/
```

## 挂载与覆盖原理

1. **Host 挂载**：`cordis.patch.yml` 在 profile 合成配置时插入 `id: dsh-model-favor / name: '@aiwayds/dsh-model-favor'` 一行；`package.json` 的 `dsh.bundle.patch` 让 `dsh plugin add` 能识别为 bundle。`lib/index.js` 是空壳 `apply()`，仅用于让 Loader 行存在。
2. **客户端发现**：`package.json` 声明 `dsh.client.platform: 'web'` 与 `exports["./client"] = "./lib/client.js"`，宿主 `dsh-client-modules` 会为该包生成 boot graph 行并在浏览器加载。`dsh.client.inject` 列出 `ui-model-selection`、`commands`、`locale`、`ui-conversation` 包边，保证官方贡献先到。
3. **替换输入框模型按钮**：宿主 `conversation.input.model` 是 `single` slot，低 `priority` 者渲染。本插件以 `priority: -10` 注册同名 slot（不重复声明子 slot、也不调用 `renderSlot`），因此遮蔽官方 `ModelSelect`；本插件卸载后官方注册自动重新生效。
4. **替换 `/model` 命令**：`/model` 是官方通过 `ctx.commandUi.register({ name: 'model', ui: { kind: 'popupSelect', ... } })` 注册的客户端命令。本插件在 `ctx.effect` 中包装 `commandUi.register`，并把已注册（或后到）的 `/model` contribution 的 `ui` 换成原生支持的 `{ kind: 'action', run(session) }`，点击后打开本插件的居中模态；卸载时恢复原始 contribution 与注册函数。
5. **复用真实选择与持久化**：UI 不自己发 RPC，而是通过 `ctx.modelDirectories.directoryFor(sessionId)`（官方 `ModelDirectoryResolver`）读取同一份 provider/模型目录、通过 `directory.select(selection)` 调用官方 `session.selectModel` / 子代理选择并写入 session 投影；因此档位校验、持久化与官方完全一致。可选择的判定也复用官方规则（普通会话与 `continuable` 子代理）。
6. **客户端状态**：收藏与每模型档位记忆在模块级 store 中，订阅 `localStorage` 并监听 `storage` 事件；`/model` 模态与 composer popover 通过一个共享 overlay store 协调（打开模态时关闭 popover）。
7. **样式**：无外部 CSS 依赖，使用宿主 `--dsw-alias-*` / `--dsw-radius-*` 等 token 并附浅色 fallback；`body[data-ds-dark-theme]` 下使用对应的深色 token；窄屏（≤720px）自动收窄左栏与面板宽度。

## 已知边界

- 仅支持 Web / Desktop 客户端（`platform: web`）；不提供 TUI/OpenTUI 界面。
- 因整体替换了 `conversation.input.model` 的 `single` occupant，其他插件如果向官方的 `conversation.input.model.label` / `.teamIcon` / `.options` / `.pane` 子 slot 贡献内容，在本插件启用时不会显示；卸载本插件即恢复官方选择器及其子 slot 贡献。
- 官方 `/model` 覆盖依赖 `CommandUi` 实例上的 `contributions` Map（`@deepseek-ai/dsh-client-commands` 0.4.x）。若未来宿主改名或改为私有字段，`/model` 会自动退回官方 `popupSelect`，输入框按钮的替换不受影响。
- 收藏与档位记忆是浏览器本地数据，不随 DSH 账号同步、不跨机器迁移；清除站点数据会清空它们。
- 目录中已下架但仍在收藏里的模型会显示为「不可用」，可取消收藏；模型选择仍由官方目录决定。
- 已在本机验证的宿主：Homebrew `@deepseek-ai/dsh@0.4.0-rc.1`（真实 Web 运行）与 Desktop `app.asar` 内 `@deepseek-ai/dsh-client-ui-model-selection@0.4.0-rc.2`（契约标记核对）。不同宿主版本如调整 slot/命令契约，需要重新适配。

## 许可

MIT
