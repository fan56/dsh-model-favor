# Changelog

## Unreleased

模型选择弹窗交互跟进（按用户反馈调整）：

- **点击模型不再关闭窗口**：在「选择模型」窗口（模型按钮正上方弹层与 `/model` 居中模态）点击模型行立即切换模型，但窗口保持打开，方便连续挑选对比；勾选高亮、底部 Think Level 与输入框触发器同步更新。
- **右上角新增「完成」按钮**：头部「已自动保存」旁新增「完成」按钮，点击「完成」才退出窗口（`×`、`Esc`、点击外部仍可关闭）；底部提示更新为「点击立即生效并自动保存 · 点完成或 Esc 关闭」。
- **立即自动保存不变**：点击模型与点击底部 Think Level 档位都立即生效并写入本地记忆（档位记忆按模型持久化），无需再点保存。
- **范围说明**：Favor Models 独立弹层保持既有「点行主体切换后自动关闭、重开按最新频率重排」不变。

## 0.2.0 - 2027-01-02

交互与 UI 重设计（经 HTML 原型审核确认）。

- **弹层位置**：模型选择弹层不再使用 CSS anchor positioning 偏移到右侧，改为按模型按钮 `getBoundingClientRect()` 计算 `position: fixed` 坐标，紧贴出现在模型按钮正上方（空间不足时才翻转）。
- **自动保存**：移除「完成」按钮；点击模型、切换 Think Level、收藏 / 取消收藏、修改档位全部即时生效并写入 `localStorage`，头部显示绿色「已自动保存」反馈。
- **Favor 入口**：在模型选择按钮与语音输入麦克风之间新增一个 Keycap F（F 方块按键）图标按钮；图标放在本插件自己的 `conversation.input.model` entry 内，不占用宿主的语音输入 slot。
- **独立 Favor Models 页**：点击 Favor 图标打开与「选择模型」完全分开的 Favor Models 弹层，同样锚定在模型按钮正上方；每行直观展示排名、模型名与 ID、Provider 全名胶囊、Think Level 胶囊（点开档位菜单即改即存、不关弹层）与使用次数热度，按使用频率排序；点行主体切换模型后自动关闭弹层，下次打开按最新频率重排。
- **搜索与添加**：Favor 页支持按模型名 / Provider 搜索；「+ 添加收藏模型」进入全部模型视图，点星标即可添加 / 取消收藏并立即持久化；空收藏与不可用收藏均有明确提示。
- **使用次数持久化**：新增 `dsh.model-favor:usage:v1`（`{ "[\"provider\",\"model\"]": { count, lastUsedAt } }`），同时新增纯函数 `selectionForModel` / `selectionEffortFor` / `providerDotColor` 与相应测试。

## 0.1.0 - 2026-12-31

首个正式版本。

- 双栏模型选择器：左栏「收藏」与各 provider，右栏当前 provider 的模型列表；输入框模型按钮与 `/model` 命令打开同一选择器（锚定 popover / 居中模态）。
- 醒目的 Think Level：右栏底部固定显示大号高亮 Tag 与档位 chips；档位以 `模型名 · 档位` 同步显示在触发器、选中行与面板标题。
- 按模型记忆档位（含显式 provider 默认档位 `null`）；`deepseek-account` / `deepseek-official` 隐藏 `off` 档位；无 reasoning 的模型不显示档位。
- 收藏模型：星标或右键收藏 / 取消收藏；顶部收藏区、左栏收藏页与 `localStorage` 持久化；跨标签页同步。
- 搜索过滤按模型名或 ID 匹配，前缀优先；非空查询无匹配时显示空态且不渲染任何模型行。
- 安全处理损坏/脏 localStorage 数据；不可用收藏标记「不可用」且不可选中、可直接取消收藏。
- 暗色主题、520px 与 360px 窄屏布局；与宿主一致的 one-shot 子代理不可选模型规则。
- 仓库工程化：中英 README、配置文档、插件页 detail/locale 与截图、Apache-2.0-NC LICENSE、CI（测试 + 真实 DSH boot smoke）与 tag 触发的 npm provenance 发布流程。
