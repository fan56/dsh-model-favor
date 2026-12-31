# CI 与发布

两个流程都在 `.github/workflows/` 下，运行在 `ubuntu-latest`，使用 Node 24.22.3（`package.json` 的 `engines.node` 为 `^24.22.3 || >=26.13.1`）。

## CI — `.github/workflows/ci.yml`

在 push 到 `main` 与每个 pull request 时运行，只有一个 `Build, Test & Smoke` job：

1. `actions/checkout@v4`、`pnpm/action-setup@v6`（pnpm 10，`dsh plugin` 内部会转调 pnpm）、`actions/setup-node@v4`（Node 24.22.3，npm registry 指向官方 `https://registry.npmjs.org`）。
2. `npm ci --no-audit --no-fund`（lockfile 已提交且 resolved URL 全部是官方 registry）。
3. `npm run check` 与 `npm test`（类型检查、构建与 21 个单元/契约测试）。
4. 把 DSH CLI 固定安装到临时前缀：`SUPPORTED='0.4.0-rc.1'`，按 `@deepseek-ai/dsh@0.4.0-rc.1` 声明的依赖闭包写 npm `overrides`（`dsh` 与 `dsh-*` 固定在所选版本，其余 `@deepseek-ai/*` 的 `~`/`^` 范围去掉前缀取基准版本），再 `npm install`。CLI 的 `bin` 加入 `GITHUB_PATH`，`DSH_CLOSURE_DIR` 写入环境变量，并断言实际安装的 `dsh` 版本等于 `0.4.0-rc.1`。
5. `npm run smoke`：在临时 `DSH_HOME` 建隔离 profile `mf-smoke`，`npm pack` 生成 tarball 后用 `dsh plugin add` 安装，检查该 profile 的 `dependencies` 与 `dsh.profile.bundles`，检查 `--dump-config` 含 `- id: dsh-model-favor`，然后启动 `dsh --profile mf-smoke --no-open --port <free>`，请求登录 URL 并断言 HTTP 200，最后清理进程与临时目录。

## Release — `.github/workflows/release.yml`

由推送 `v*` tag 触发（例如 `git push origin v0.1.0`）；只有 `fan56/dsh-model-favor` 本身会发布，fork 跳过。

`publish` job（`id-token: write` 用于 npm provenance）：

1. 与 CI 相同的门禁：checkout、pnpm 10、Node 24.22.3、`npm ci`、`npm run check`、`npm test`、固定 DSH `0.4.0-rc.1` 闭包安装与版本断言、`npm run smoke`。
2. 把 `package.json` 的版本打成 tag 版本（`npm version "${TAG_VERSION}" --no-git-tag-version --allow-same-version`，随后 `npm run build`），tag 是实际发布版本的唯一来源。
3. 幂等发布：若官方 registry 上该版本已存在则跳过；否则执行 `npm publish --access public --provenance --tag "$NPM_TAG"`。`NPM_TOKEN` 来自仓库 secret；dist-tag 规则为 `vX.Y.Z` → `latest`、`vX.Y.Z-alpha.N` → `alpha`、其余带 `-` 的 tag → `next`。遇到 npm 的已知「写入已落地但响应 403/404」形态会降级为警告，由下一步验证决定。
4. 发布落地校验：用官方 registry 轮询 `npm view "@aiwayds/dsh-model-favor@${TAG_VERSION}" version`，最多 30 次、每次间隔 10 秒；看到该版本才通过。

`release` job（`needs: publish`，`contents: write`）：

- 用 `git tag -l --format='%(contents:subject)%0a%0a%(contents:body)' "$TAG"` 读取 annotated tag 消息写入 `$GITHUB_OUTPUT`。
- 若该 tag 的 GitHub Release 已存在则跳过（保留已有正文）；否则用 `gh release create "$TAG" --title "$TAG" --notes "$BODY"` 创建 Release，tag 含 `-` 时追加 `--prerelease`。

## 发版纪律

- 版本变更走 `PR → CI 绿 → merge commit 合入 main → annotated tag → release.yml`；不要本地 `npm publish`，也不要用强推覆盖已有 tag。
- 写有意义的 annotated tag 消息：它会成为 GitHub Release 的正文（也可附上 CHANGELOG 摘要与安装命令）。
- 更新 `SUPPORTED`（宿主版本）必须与适配该宿主源码的改动在同一个 PR 里完成；不要直接追 npm `latest`/`next` dist-tag 飘动。
- `NPM_TOKEN` 是发布所需 secret；若它失效，release.yml 的 publish 会失败而不是静默成功。轮换后需同步更新本仓库 secret。
- 标签一旦发布，npm 版本不可变：修复问题请发新版本号。

## 本地预检

```bash
npm ci
npm run check && npm test
node scripts/smoke-boot.mjs
```

`scripts/smoke-boot.mjs` 与 CI 中的 `npm run smoke` 是同一个脚本；需要 PATH 上有 `dsh`，或设置 `DSH_BIN` 指向本机 DSH CLI。
