<div align="center">
  <img src="icon.svg" width="96" height="96" alt="Model Favor icon" />
  <h1>@aiwayds/dsh-model-favor</h1>
  <p>A two-pane model picker for DeepSeek Harness (Web / Desktop): providers on the left, models and favorites on the right, and a prominent Think Level control at the bottom.</p>
  <p>
    <a href="https://github.com/fan56/dsh-model-favor/actions/workflows/ci.yml"><img src="https://github.com/fan56/dsh-model-favor/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
    <a href="https://www.npmjs.com/package/@aiwayds/dsh-model-favor"><img src="https://img.shields.io/npm/v/@aiwayds/dsh-model-favor" alt="npm" /></a>
  </p>
  <p><a href="https://github.com/fan56/dsh-model-favor/blob/main/README.md">中文</a> · <strong>English</strong></p>
</div>

If this plugin helps you, please [give the repository a Star](https://github.com/fan56/dsh-model-favor/stargazers), and follow the author on [Xiaohongshu](https://xhslink.cn/o/Qf1iWPJZiM).

## Highlights

- **Two-pane model picker**: Favorites and providers on the left, models on the right. The composer model button and the `/model` command open the same picker.
- **Prominent Think Level**: a large highlighted Tag and effort chips stay at the bottom of the right pane. The chosen effort is mirrored as `Model · Level` (e.g. `DeepSeek V4 · High`) in the composer trigger, the selected model row and the panel title.
- **Favorites**: click ☆ on a model row or right-click the row to favorite / unfavorite. A collapsible "Favorited models" section sits at the top and a Favorites page on the left. Favorites persist in `localStorage` across reloads and restarts.
- **Remembered effort per model**: the chosen effort is remembered for each model and restored when you pick it again; "Default" follows the provider default.
- **Search and edge cases**: search by model name or id, with an explicit empty state on no match. Corrupt local data is sanitized; unavailable favorites (removed models) are marked and cannot be selected by accident.
- **Dark theme and narrow screens**: follows the host dark theme, keeps the layout inside 520px / 360px viewports, and keeps Think Level visible.

## Demo

<p align="center">
  <a href="https://raw.githubusercontent.com/fan56/dsh-model-favor/main/detail/screenshots/two-pane-light.png"><img src="detail/screenshots/two-pane-light.png" width="640" alt="Two-pane model picker with Think Level at the bottom" /></a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/fan56/dsh-model-favor/main/detail/screenshots/think-level-max.png"><img src="detail/screenshots/think-level-max.png" width="640" alt="Think Level set to Max, label shows DeepSeek V4 · Max" /></a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/fan56/dsh-model-favor/main/detail/screenshots/slash-model-modal.png"><img src="detail/screenshots/slash-model-modal.png" width="640" alt="/model opens the two-pane modal" /></a>
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/fan56/dsh-model-favor/main/detail/screenshots/two-pane-dark.png"><img src="detail/screenshots/two-pane-dark.png" width="640" alt="Two-pane picker in the dark theme" /></a>
</p>

## Install

**Web**

```bash
dsh plugin --profile web add @aiwayds/dsh-model-favor
```

**Desktop**

```bash
dsh plugin --profile desktop add @aiwayds/dsh-model-favor
```

Restart the app after installing. The `desktop` profile is managed exclusively by the Electron app; if the command says it can only be managed by the app, install from the Desktop plugin page, fully quit Desktop first, or install in the desktop profile directory with the app's bundled pnpm.

## Quick reference

| Action | Result |
|---|---|
| Click the composer model button or type `/model` | Opens the two-pane picker (popover / centered modal) |
| Click a provider or Favorites on the left | Switches the right pane to that provider's models or the favorites page |
| Click ☆ on a row or right-click the row | Favorites / unfavorites without selecting the model |
| Click a bottom Think Level chip | Switches the current model's effort immediately; the Tag follows |
| Done / × / `Esc` / click outside | Closes the picker (selection already took effect) |

## Build from source

```bash
git clone https://github.com/fan56/dsh-model-favor.git
cd dsh-model-favor
npm ci
npm run check && npm test
npm run build
```

Requires Node `^24.22.3 || >=26.13.1`; verified on DSH `0.4.0-rc.1`.

## More docs

- [Configuration and data](https://github.com/fan56/dsh-model-favor/blob/main/docs/configuration.en.md) ([中文](https://github.com/fan56/dsh-model-favor/blob/main/docs/configuration.md))
- [CI and release](https://github.com/fan56/dsh-model-favor/blob/main/docs/ci-release.md)
- [Changelog](https://github.com/fan56/dsh-model-favor/blob/main/CHANGELOG.md)
- [Plugin detail](https://github.com/fan56/dsh-model-favor/blob/main/detail/DETAIL.en.md) ([中文](https://github.com/fan56/dsh-model-favor/blob/main/detail/DETAIL.md))

## Known limits

- **Shadows the official model seat**: the plugin replaces the `conversation.input.model` slot at a lower priority, so other plugins that inject into the official child slots do not render while this plugin is enabled.
- **`/model` override**: relies on the host 0.4.x `commandUi.contributions` Map; disabling or uninstalling the plugin restores the original `/model`.
- **Local data is per origin**: favorites and remembered efforts live in browser `localStorage`; Web and Desktop origins are separate, and favorites sync across tabs in the same browsing context group.
- **Unselectable addresses**: matching the host, one-shot (non-continuable) subagent addresses cannot select a model.
- **License**: Apache-2.0-NC, see [LICENSE](https://github.com/fan56/dsh-model-favor/blob/main/LICENSE).
