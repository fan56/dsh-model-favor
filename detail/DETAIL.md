### 觉得好用？[去 GitHub 点 Star](https://github.com/fan56/dsh-model-favor/stargazers)，欢迎关注作者的 [小红书](https://xhslink.cn/o/Qf1iWPJZiM)。

把 dsh Web / Desktop 的模型选择器换成双栏面板：左栏 provider，右栏模型列表，底部醒目的 Think Level，星标或右键即可收藏模型。

## 功能亮点

- **双栏选择**：左栏列出「收藏」与各 provider；右栏显示当前 provider 的模型列表；输入框模型按钮与 `/model` 命令打开同一面板（锚定输入框 / 居中模态）。
- **醒目的 Think Level**：右栏底部固定显示当前档位的大号高亮 Tag 与档位 chips；选定档位后，输入框触发器、选中模型行和面板标题都显示 `模型名 · 档位`（如 `DeepSeek V4 · High`）。
- **档位记忆**：每个模型上次选择的档位按模型分别记住，刷新或重启后保留；选「Default」表示回到 provider 默认档位。
- **收藏模型**：点模型行右侧 ☆ 或右键模型行即可收藏/取消；收藏的模型出现在右栏顶部可折叠的「已收藏模型」区，左栏「收藏」页可直接管理，点 chip 即可切换。
- **搜索过滤**：按模型显示名或 ID 过滤当前 provider；没有匹配时显示「没有匹配的模型」，不会误展示其它列表。
- **安全处理本地数据**：损坏或格式不合法的 `localStorage` 数据会被清洗而不崩溃；不可用收藏（模型已下线/删除）会标记「不可用」，不能误选，但可直接取消收藏。
- **适配宿主主题与宽度**：支持暗色主题；窄屏（520px 与 360px 宽）下自动收紧布局，面板与 Think Level 不越界。
- **可选模型判定**：与宿主一致，one-shot（非 continuable）子代理地址不可选模型，其余场景正常。

## 演示

双栏面板、收藏区与底部 Think Level：

![双栏模型选择器](screenshots/two-pane-light.png)

切到 Max 档位后，模型名与档位同步为 `DeepSeek V4 · Max`：

![Think Level 选中 Max](screenshots/think-level-max.png)

`/model` 打开同一个双栏模态：

![`/model` 模态](screenshots/slash-model-modal.png)

暗色主题：

![暗色主题](screenshots/two-pane-dark.png)

## 安装

**Web**

```bash
dsh plugin --profile web add @aiwayds/dsh-model-favor
```

**Desktop**

```bash
dsh plugin --profile desktop add @aiwayds/dsh-model-favor
```

> Desktop 的 `desktop` profile 由 Electron 独占管理。若命令行提示 `profile "desktop" is managed exclusively by the Electron application`，请在 Desktop 的插件页安装，或完全退出 Desktop 后再执行；也可以使用宿主自带 pnpm 在桌面 profile 目录内安装。安装后重启应用生效。

## 使用

| 操作 | 行为 |
|---|---|
| 点输入框模型按钮或输入 `/model` | 打开双栏选择器 |
| 点左栏 provider / 「收藏」 | 切换到该 provider 的模型列表 / 收藏页 |
| 点模型行右侧 ☆，或右键模型行 | 收藏 / 取消收藏，不触发模型切换 |
| 点底部 Think Level chip | 立即切换当前模型的档位，顶部 Tag 同步 |
| 「完成」/ × / `Esc` / 点击外部 | 关闭选择器（选择已即时生效） |

存储键与边界行为见 [配置与数据说明](https://github.com/fan56/dsh-model-favor/blob/main/docs/configuration.md)。English docs: [README.en.md](https://github.com/fan56/dsh-model-favor/blob/main/README.en.md) / [configuration.en.md](https://github.com/fan56/dsh-model-favor/blob/main/docs/configuration.en.md).
