<div align="center">
  <img src="icon.svg" width="96" height="96" alt="Model Favor 图标" />
  <h1>@aiwayds/dsh-model-favor</h1>
  <p>为 DeepSeek Harness（Web / Desktop）打造的双栏模型选择器：左栏 provider，右栏模型与收藏，底部醒目的 Think Level。</p>
  <p>
    <a href="https://github.com/fan56/dsh-model-favor/actions/workflows/ci.yml"><img src="https://github.com/fan56/dsh-model-favor/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
    <a href="https://www.npmjs.com/package/@aiwayds/dsh-model-favor"><img src="https://img.shields.io/npm/v/@aiwayds/dsh-model-favor" alt="npm" /></a>
  </p>
  <p><strong>中文</strong> · <a href="https://github.com/fan56/dsh-model-favor/blob/main/README.en.md">English</a></p>
</div>

如果这个插件对你有帮助，欢迎 [给仓库点个 Star](https://github.com/fan56/dsh-model-favor/stargazers)，也可以关注作者的 [小红书](https://xhslink.cn/o/Qf1iWPJZiM)。

## 功能亮点

- **双栏模型选择器**：左栏「收藏」与各 provider，右栏模型列表；输入框模型按钮与 `/model` 命令打开同一个选择器。
- **醒目的 Think Level**：右栏底部常驻大号高亮 Tag 与档位 chips；选中档位后以 `模型名 · 档位` 同步显示在输入框触发器、选中模型行和面板标题里（例如 `DeepSeek V4 · High`）。
- **收藏模型**：模型行右侧的 ☆ 或直接右键即可收藏 / 取消收藏；顶部有可折叠的「已收藏模型」区，左栏「收藏」页可直接管理。收藏保存在 `localStorage`，刷新或重启后保留。
- **为每个模型记住档位**：切换档位后按模型记忆，下次选回同一模型自动恢复；「Default」表示跟随 provider 默认档位。
- **搜索与边界**：按模型名或 ID 搜索；无匹配时显示空态；损坏的本地数据会被安全清洗；已下线的不可用收藏会被标记且不可误选。
- **暗色主题与窄屏**：跟随宿主暗色主题，520px / 360px 窄屏下布局不越界，Think Level 始终可见。

## 演示

<p align="center">
  <a href="https://raw.githubusercontent.com/fan56/dsh-model-favor/main/detail/screenshots/two-pane-light.png"><img src="detail/screenshots/two-pane-light.png" width="640" alt="双栏模型选择器与底部 Think Level" /></a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/fan56/dsh-model-favor/main/detail/screenshots/think-level-max.png"><img src="detail/screenshots/think-level-max.png" width="640" alt="Think Level 选中 Max，模型名显示 DeepSeek V4 · Max" /></a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/fan56/dsh-model-favor/main/detail/screenshots/slash-model-modal.png"><img src="detail/screenshots/slash-model-modal.png" width="640" alt="/model 打开双栏模态" /></a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/fan56/dsh-model-favor/main/detail/screenshots/two-pane-dark.png"><img src="detail/screenshots/two-pane-dark.png" width="640" alt="暗色主题下的双栏选择器" /></a>
</p>

## 一键安装

**Web**

```bash
dsh plugin --profile web add @aiwayds/dsh-model-favor
```

**Desktop**

```bash
dsh plugin --profile desktop add @aiwayds/dsh-model-favor
```

安装后重启应用生效。Desktop 的 `desktop` profile 由 Electron 独占管理；如果命令行提示该 profile 只能由应用管理，请在 Desktop 的插件页安装、完全退出 Desktop 后再执行，或使用宿主自带 pnpm 在 desktop profile 目录内安装。

## 交互速览

| 操作 | 行为 |
|---|---|
| 点输入框模型按钮或输入 `/model` | 打开双栏选择器（popover / 居中模态） |
| 点左栏 provider 或「收藏」 | 切换右栏的模型列表 / 收藏页 |
| 点模型行右侧 ☆，或右键模型行 | 收藏 / 取消收藏，不触发模型切换 |
| 点底部 Think Level chip | 立即切换当前模型档位，顶部 Tag 同步高亮 |
| 「完成」/ × / `Esc` / 点击外部 | 关闭选择器（选择本身已即时生效） |

## 从源码构建

```bash
git clone https://github.com/fan56/dsh-model-favor.git
cd dsh-model-favor
npm ci
npm run check && npm test
npm run build
```

要求 Node `^24.22.3 || >=26.13.1`，已在 DSH `0.4.0-rc.1` 上验证。

## 更多文档

- [配置与数据说明](https://github.com/fan56/dsh-model-favor/blob/main/docs/configuration.md)（[English](https://github.com/fan56/dsh-model-favor/blob/main/docs/configuration.en.md)）
- [CI 与发布](https://github.com/fan56/dsh-model-favor/blob/main/docs/ci-release.md)
- [更新日志](https://github.com/fan56/dsh-model-favor/blob/main/CHANGELOG.md)
- [插件页详情](https://github.com/fan56/dsh-model-favor/blob/main/detail/DETAIL.md)（[English](https://github.com/fan56/dsh-model-favor/blob/main/detail/DETAIL.en.md)）

## 已知边界

- **遮蔽官方模型入口**：插件以更低优先级替换 `conversation.input.model` slot，因此其他往官方子 slot 注入内容的插件在启用本插件时不显示。
- **`/model` 覆盖**：依赖宿主 0.4.x 的 `commandUi.contributions` Map；卸载或禁用插件后自动恢复原 `/model`。
- **本地数据按 origin 隔离**：收藏与档位记忆保存在浏览器 `localStorage`，Web 与 Desktop 的 origin 不同，互不影响；同一浏览上下文组的标签页之间会同步收藏。
- **不可选地址**：与宿主一致，one-shot（非 continuable）子代理地址不可选模型。
- **许可证**：Apache-2.0-NC，详见 [LICENSE](https://github.com/fan56/dsh-model-favor/blob/main/LICENSE)。
