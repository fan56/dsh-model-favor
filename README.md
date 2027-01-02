<div align="center">
  <img src="icon.svg" width="96" height="96" alt="Model Favor 图标" />
  <h1>@aiwayds/dsh-model-favor</h1>
  <p>为 DeepSeek Harness（Web / Desktop）打造的模型选择器：弹层紧贴模型按钮正上方，独立的 Favor Models 常用模型页按使用频率排序，所有修改自动保存。</p>
  <p>
    <a href="https://github.com/fan56/dsh-model-favor/actions/workflows/ci.yml"><img src="https://github.com/fan56/dsh-model-favor/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
    <a href="https://www.npmjs.com/package/@aiwayds/dsh-model-favor"><img src="https://img.shields.io/npm/v/@aiwayds/dsh-model-favor" alt="npm" /></a>
  </p>
  <p><strong>中文</strong> · <a href="https://github.com/fan56/dsh-model-favor/blob/main/README.en.md">English</a></p>
</div>

如果这个插件对你有帮助，欢迎 [给仓库点个 Star](https://github.com/fan56/dsh-model-favor/stargazers)，也可以关注作者的 [小红书](https://xhslink.cn/o/Qf1iWPJZiM)。

## 功能亮点

- **弹层位于模型按钮正上方**：模型选择弹层与 Favor Models 弹层都按模型按钮的位置计算 `position: fixed` 坐标，紧贴弹出在按钮正上方（空间不足时才翻转），不再偏到右侧。
- **自动保存 + 完成退出**：切换模型、修改 Think Level、收藏 / 取消收藏全部即时生效并写入 `localStorage`，头部显示绿色「已自动保存」；「选择模型」窗口点击模型不关闭，可连续挑选对比后再点右上角「完成」退出。
- **Keycap F 入口**：在模型选择按钮与语音输入麦克风之间新增一个 F 方块按键（Keycap F）图标按钮，点开即进入与「选择模型」完全分开的 Favor Models 页。
- **独立 Favor Models 页**：每行直观展示排名、模型名与 ID、Provider 全名胶囊、Think Level 胶囊与使用次数热度；按使用频率（次数 → 最近使用时间）排序。点行内 `THINK` 胶囊可展开档位菜单，改完即存且不关闭弹层；点行主体切换模型后自动关闭弹层，下次打开按最新频率重排。
- **搜索与收藏管理**：Favor 页支持按模型名 / Provider 搜索；「+ 添加收藏模型」可搜索全部模型并点星标收藏 / 取消收藏；空收藏与不可用收藏都有明确提示。
- **醒目的 Think Level**：模型选择页底部保留大号高亮 Tag 与档位 chips；档位以 `模型名 · 档位` 同步显示在输入框触发器、选中模型行和面板标题里（例如 `DeepSeek V4 · High`），并按模型记忆。
- **暗色主题与窄屏**：跟随宿主暗色主题，520px / 360px 窄屏下两个弹层均不越界，Think Level 始终可见。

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
| 点输入框模型按钮或输入 `/model` | 打开模型选择器（模型按钮正上方的弹层 / 居中模态） |
| 点左栏 provider 或「全部」 | 切换右栏的模型列表 |
| 点模型行主体 | 立即切换模型并自动保存（勾选、底部档位与触发器同步更新），窗口保持打开 |
| 点模型行右侧 ☆，或右键模型行 | 收藏 / 取消收藏，立即保存，不触发模型切换 |
| 点底部 Think Level chip | 立即切换当前模型档位并保存，顶部 Tag 同步高亮，窗口保持打开 |
| 点模型按钮与麦克风之间的 F 方块按键 | 打开独立的 Favor Models 弹层（同样位于模型按钮正上方） |
| Favor 页点某行 `THINK` 胶囊 | 展开档位菜单；选择档位后立即保存并生效，Favor 页保持打开 |
| Favor 页点某行模型主体 | 按该行显示的档位切换当前模型并自动关闭弹层；下次打开按最新使用频率重排 |
| Favor 页点「+ 添加收藏模型」 | 进入全部模型视图，点星标添加 / 取消收藏并立即保存；「← 返回常用列表」回到频率排序 |
| 点「完成」/ × / `Esc` / 点击外部 | 关闭模型选择窗口（所有修改此前已即时保存） |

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

- **遮蔽官方模型入口**：插件以更低优先级替换 `conversation.input.model` slot，因此其他往官方子 slot 注入内容的插件在启用本插件时不显示；Favor 按钮放在本插件自己的 entry 内（模型按钮右侧），不占用宿主的语音输入 `conversation.input.activity` slot。
- **`/model` 覆盖**：依赖宿主 0.4.x 的 `commandUi.contributions` Map；卸载或禁用插件后自动恢复原 `/model`。
- **本地数据按 origin 隔离**：收藏、档位记忆与使用次数保存在浏览器 `localStorage`（键：`dsh.model-favor:favorites:v1`、`dsh.model-favor:model-efforts:v1`、`dsh.model-favor:usage:v1`），Web 与 Desktop 的 origin 不同，互不影响；同一浏览上下文组的标签页之间会同步。
- **不可选地址**：与宿主一致，one-shot（非 continuable）子代理地址不可选模型。
- **许可证**：Apache-2.0-NC，详见 [LICENSE](https://github.com/fan56/dsh-model-favor/blob/main/LICENSE)。
