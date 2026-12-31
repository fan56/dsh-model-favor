# Changelog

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
