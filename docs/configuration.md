# 配置与数据说明

本插件主要依赖 dsh 宿主的模型目录与模型选择能力，不需要额外配置项；用户在界面上的选择会即时生效。这里记录本地数据格式、档位规则、兼容边界与开发验证方式。

## 本地数据（localStorage）

数据保存在当前浏览器 origin 的 `localStorage` 中，按 origin 隔离（Web 与 Desktop 互不影响）。同一个浏览上下文组的其他标签页之间会通过 `storage` 事件同步收藏。

### 收藏：`dsh.model-favor:favorites:v1`

值为 JSON 数组，按收藏顺序保存 `{ provider, model }`：

```json
[
  { "provider": "beta-cloud", "model": "glm-5-3" },
  { "provider": "alpha-cloud", "model": "deepseek-v4-flash" }
]
```

读取规则：

- 不是合法 JSON、不是数组、或存储不可用时，视为空收藏，不抛错。
- 丢弃非对象、`provider`/`model` 不是非空字符串的条目。
- 按 `provider` + `model` 去重，保留第一次出现的顺序。
- 收藏的模型不在当前目录中时仍保留在 Favor Models 页，并以「不可用」标记展示：不可选中，但可以取消收藏。

### 档位记忆：`dsh.model-favor:model-efforts:v1`

值为 JSON 对象，键是 `JSON.stringify([provider, model])`，值是档位 id 字符串或 `null`：

```json
{
  "[\"alpha-cloud\",\"deepseek-v4\"]": "max",
  "[\"beta-cloud\",\"glm-5-3\"]": null
}
```

- 字符串：该模型最近一次选择的档位 id。
- `null`：显式选择了 provider 默认档位。
- 读取时，非对象/数组/非法 JSON 视为空对象；值不是字符串且不是 `null` 的条目会被丢弃。
- 写入失败（如存储已满）时，内存中的当前选择仍然生效，只是本次修改不会持久化。

### 使用次数：`dsh.model-favor:usage:v1`

值为 JSON 对象，键是 `JSON.stringify([provider, model])`，值是 `{ count, lastUsedAt }`：

```json
{
  "[\"alpha-cloud\",\"deepseek-v4\"]": { "count": 12, "lastUsedAt": 1767225600500 }
}
```

- `count`：成功切换到该模型的次数（非负整数）；每次切换成功后 +1。
- `lastUsedAt`：最近一次切换成功的时间戳（毫秒）。
- 读取时，非对象/数组/非法 JSON 视为空对象；`count` 不是非负整数或 `lastUsedAt` 不是非负有限数字的条目会被丢弃。
- **Favor Models 排序**：打开 Favor Models 弹层时快照一次排序：`count` 降序 → `lastUsedAt` 降序 → 原收藏顺序；本次打开期间即使切换模型也不跳动，下次打开按最新频率重排。

## Think Level 规则

- **无 reasoning 的模型**：不显示档位 choices，Think Level 区域提示该模型未提供 Think Level。
- **provider 默认档位**：如果模型的 `reasoning.defaultEffort` 未定义，会额外出现一个「Default」选项，表示跟随 provider 默认档位。
- **`off` 隐藏**：`deepseek-account` 与 `deepseek-official` 两个 provider 的 `off` 档位不展示；如果某模型把 `off` 声明为默认档位，则该 `off` 仍会保留。
- **标签格式**：`模型名 · 档位`（例如 `DeepSeek V4 · High`）。触发器、选中模型行与面板标题使用同一格式；没有档位标签时只显示模型名。
- **记忆恢复**：选中模型时优先恢复该模型记住的档位；没有记忆时跟随目录给出的默认档位。

## 其他行为

- **弹层位置与自动保存**：模型选择弹层与 Favor Models 弹层都按模型按钮的 `getBoundingClientRect()` 计算 `position: fixed` 坐标，底边紧贴按钮顶边上方 8px（上方空间不足时翻转到下方）；所有变更即时写入 `localStorage` 并在头部显示「已自动保存」。在「选择模型」窗口（模型弹层与 `/model` 模态）点击模型行不会关闭窗口，可继续挑选模型或修改底部 Think Level；点击右上角「完成」、`×`、`Esc` 或点击外部才退出窗口。Favor Models 弹层仍保持点行主体切换后自动关闭、下次打开按最新频率重排。
- **Favor 入口**：Keycap F 图标按钮位于本插件的 `conversation.input.model` entry 内、模型触发按钮右侧 4px，因此落在模型按钮与宿主语音输入按钮（`conversation.input.activity`）之间，不占用语音输入 slot。
- **Favor Models 修改档位**：行内 `THINK` 胶囊展开档位菜单（使用 `effortChoicesFor` 的 `off` 隐藏规则）；选择档位只更新该模型的档位记忆，若该行是当前会话模型则同时提交切换，Favor 弹层保持打开。
- **provider 排序**：`deepseek-account` 在前，其次 `deepseek-official`，再按目录顺序；账号 provider 的显示名使用本地化账号标签。
- **搜索**：按模型显示名或 id 做不区分大小写的包含匹配，前缀命中排在前面；空白查询返回全部模型；当前 provider 无匹配时右栏显示「没有匹配的模型」，且不渲染任何模型行。
- **可选地址**：与宿主一致，`address` 为空或 `mode === 'continuable'` 时才允许选模型；one-shot 子代理地址不可选。
- **`/model` 覆盖**：把官方 `popupSelect` contribution 的 `ui` 替换为 `action` 以打开本插件的模态，并保留原对象的其余字段；插件卸载时恢复原 `register` 与 contribution。依赖宿主 0.4.x 的 `commandUi.contributions` `Map`。
- **宿主挂载**：`package.json` 的 `dsh.bundle.patch` 指向 `cordis.patch.yml`，后者插入 `dsh-model-favor` 行；`dsh.client.platform = "web"` 且 `exports["./client"]` 指向 `lib/client.js`，客户端 bundle 才能被宿主扫描加载。
- **浏览器依赖**：客户端只从宿主 `require` `react` 与 `react-dom`，其余代码都打包进 `lib/client.js`。

## 兼容范围与已知边界

- 已在 DSH `0.4.0-rc.1` 上验证；`package.json` 的 `engines.node` 为 `^24.22.3 || >=26.13.1`。
- 本插件以更低优先级替换 `conversation.input.model` slot，因此其他往官方子 slot 注入内容的插件在启用本插件时不显示。
- 数据为浏览器 `localStorage`，清除站点数据或更换 profile/origin 后不会保留。

## 从源码构建与验证

```bash
npm ci
npm run check      # tsc --noEmit（宿主与客户端两个 tsconfig）
npm test           # 构建 + 33 个单元/组件/契约测试
npm run build      # tsc + 打包 lib/client.js
npm run smoke      # 隔离 DSH_HOME：打 tarball、dsh plugin add、--dump-config、启动 dsh web 并请求首页
```

- `npm run smoke` 默认使用 PATH 上的 `dsh`，可用 `DSH_BIN=/path/to/dsh` 指定；它只创建临时 `DSH_HOME`，不会改真实 profile。
- `scripts/proof-t33-verify.mjs` 是 v0.2.0 的本地真实浏览器验收探针（临时 `DSH_HOME` 隔离 profile，不触碰 desktop profile）；`npm run verify:web` 与 `scripts/proof-t11-probe.mjs`、`scripts/proof-t11-guards.mjs` 保留为 v0.1.0 的验收探针。浏览器探针从开发机已安装的 Playwright 缓存路径加载 `playwright-core`，CI 不运行它们，只运行 `npm run smoke`。
