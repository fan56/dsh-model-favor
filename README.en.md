<div align="center">
  <img src="icon.svg" width="96" height="96" alt="Model Favor icon" />
  <h1>@aiwayds/dsh-model-favor</h1>
  <p>A model picker for DeepSeek Harness (Web / Desktop): popovers anchored directly above the model button, a separate Favor Models page sorted by usage, and auto-save for every change.</p>
  <p>
    <a href="https://github.com/fan56/dsh-model-favor/actions/workflows/ci.yml"><img src="https://github.com/fan56/dsh-model-favor/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
    <a href="https://www.npmjs.com/package/@aiwayds/dsh-model-favor"><img src="https://img.shields.io/npm/v/@aiwayds/dsh-model-favor" alt="npm" /></a>
  </p>
  <p><a href="https://github.com/fan56/dsh-model-favor/blob/main/README.md">中文</a> · <strong>English</strong></p>
</div>

If this plugin helps you, please [give the repository a Star](https://github.com/fan56/dsh-model-favor/stargazers), and follow the author on [Xiaohongshu](https://xhslink.cn/o/Qf1iWPJZiM).

## Highlights

- **Popovers above the model button**: both the model picker and the Favor Models popover compute `position: fixed` coordinates from the model trigger's rect and open directly above it (flipping only when there is not enough room), instead of drifting to the right.
- **Auto-save with a Done button**: selecting a model, changing Think Level, favoriting or unfavoriting all apply immediately and persist to `localStorage`; a green "Auto-saved" pill flashes in the header. Clicking a model keeps the model picker open so you can compare or switch again, and the top-right "Done" button exits the window.
- **Keycap F entry**: a Keycap-F (block F key) icon button sits between the model selector button and the voice-input microphone; it opens a separate Favor Models page, independent of the model picker.
- **Separate Favor Models page**: each row shows its rank, model name and id, a Provider pill with the full name, a Think Level pill and a usage bar with the use count; rows are sorted by usage frequency (count, then last-used time). Click the `THINK` pill to open an effort menu: changes save immediately and keep the Favor page open. Clicking a row body switches to that model and closes the popover; the next open re-sorts by the latest usage.
- **Search and favorite management**: the Favor page searches by model name or Provider; "+ Add favorite model" searches the full catalog and toggles favorites with the star, saved immediately; empty and unavailable favorites have explicit states.
- **Prominent Think Level**: the model picker keeps a highlighted Tag and effort chips at the bottom; the chosen effort is mirrored as `Model · Level` (e.g. `DeepSeek V4 · High`) in the composer trigger, the selected model row and the panel title, and remembered per model.
- **Dark theme and narrow screens**: follows the host dark theme; both popovers stay inside 520px / 360px viewports and keep Think Level visible.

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
| Click the composer model button or type `/model` | Opens the model picker (popover directly above the model button / centered modal) |
| Click a provider or All on the left | Switches the right pane to that provider's models |
| Click a model row body | Switches to that model and auto-saves immediately (check mark, bottom effort and trigger update in sync), keeping the window open |
| Click ☆ on a row or right-click the row | Favorites / unfavorites and saves immediately without selecting the model |
| Click a bottom Think Level chip | Switches the current model's effort immediately, auto-saves and updates the Tag, keeping the window open |
| Click the Keycap-F button between the model button and microphone | Opens the separate Favor Models popover (also directly above the model button) |
| Click a row's `THINK` pill in Favor Models | Opens the effort menu; choosing an effort saves and applies immediately, keeping the Favor page open |
| Click a row's model body in Favor Models | Switches to that model with the row's effort and closes the popover; the next open re-sorts by latest usage |
| Click "+ Add favorite model" in Favor Models | Opens the full-catalog view; the star adds / removes favorites and saves immediately; "← Back to favorites" returns to the usage-sorted list |
| Click "Done" / × / `Esc` / click outside | Closes the model picker window (every change was already saved immediately) |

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

- **Shadows the official model seat**: the plugin replaces the `conversation.input.model` slot at a lower priority, so other plugins that inject into the official child slots do not render while this plugin is enabled; the Favor button lives inside this plugin's own entry (right of the model button) and does not occupy the host's voice-input `conversation.input.activity` slot.
- **`/model` override**: relies on the host 0.4.x `commandUi.contributions` Map; disabling or uninstalling the plugin restores the original `/model`.
- **Local data is per origin**: favorites, remembered efforts and usage counts live in browser `localStorage` (`dsh.model-favor:favorites:v1`, `dsh.model-favor:model-efforts:v1`, `dsh.model-favor:usage:v1`); Web and Desktop origins are separate, and tabs in the same browsing context group sync.
- **Unselectable addresses**: matching the host, one-shot (non-continuable) subagent addresses cannot select a model.
- **License**: Apache-2.0-NC, see [LICENSE](https://github.com/fan56/dsh-model-favor/blob/main/LICENSE).
