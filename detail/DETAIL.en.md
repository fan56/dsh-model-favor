### Found it useful? [Give it a Star on GitHub](https://github.com/fan56/dsh-model-favor/stargazers), and follow the author on [Xiaohongshu](https://xhslink.cn/o/Qf1iWPJZiM).

Replaces the dsh Web / Desktop model picker with a two-pane panel: providers on the left, models on the right, a prominent Think Level control at the bottom, and favorites via star or right-click.

## Highlights

- **Two-pane picker**: the left pane lists Favorites and every provider; the right pane lists that provider's models. The composer model button and `/model` command open the same panel (anchored popover / centered modal).
- **Prominent Think Level**: a large highlighted Tag and effort chips stay visible at the bottom of the right pane. The chosen effort is also shown as `Model · Level` (e.g. `DeepSeek V4 · High`) in the composer trigger, the selected model row, and the panel title.
- **Remembered efforts**: each model remembers its last chosen effort across reloads and restarts; choosing "Default" returns it to the provider default.
- **Favorites**: click the ☆ at the end of a model row or right-click the row to favorite/unfavorite. Favorites appear in the collapsible "Favorited models" section at the top and in the left-pane Favorites page; clicking a chip selects that model.
- **Search**: filters the current provider by model display name or id. When nothing matches it shows "No matching models" instead of falling back to an unrelated list.
- **Safe local data**: corrupt or malformed `localStorage` values are sanitized without crashing. Unavailable favorites (models removed from the catalog) are marked "Unavailable", cannot be selected by accident, and can still be unstarred.
- **Themes and narrow screens**: respects the dark theme; narrow viewports (520px and 360px wide) tighten the layout so the panel and Think Level stay inside the viewport.
- **Selectable-address rules**: matching the host, one-shot (non-continuable) subagent addresses cannot select a model; other addresses work as usual.

## Demo

Two-pane panel, favorites and bottom Think Level:

![Two-pane model picker](screenshots/two-pane-light.png)

After choosing Max, the model label shows `DeepSeek V4 · Max`:

![Think Level Max](screenshots/think-level-max.png)

`/model` opens the same two-pane modal:

![`/model` modal](screenshots/slash-model-modal.png)

Dark theme:

![Dark theme](screenshots/two-pane-dark.png)

## Install

**Web**

```bash
dsh plugin --profile web add @aiwayds/dsh-model-favor
```

**Desktop**

```bash
dsh plugin --profile desktop add @aiwayds/dsh-model-favor
```

> The `desktop` profile is managed exclusively by the Electron app. If the CLI says `profile "desktop" is managed exclusively by the Electron application`, install from the Desktop plugin page, or fully quit Desktop before running the command; alternatively install in the desktop profile directory with the app's bundled pnpm. Restart the app after installing.

## Use it

| Action | Result |
|---|---|
| Click the composer model button or type `/model` | Opens the two-pane picker |
| Click a provider or Favorites on the left | Shows that provider's models or the favorites list |
| Click ☆ on a row or right-click the row | Favorites / unfavorites without selecting the model |
| Click a bottom Think Level chip | Switches the current model's effort immediately and updates the Tag |
| Done / × / `Esc` / click outside | Closes the picker (selection already took effect) |

For storage keys and edge cases, read [Configuration and data](https://github.com/fan56/dsh-model-favor/blob/main/docs/configuration.en.md). 中文文档: [README.md](https://github.com/fan56/dsh-model-favor/blob/main/README.md) / [configuration.md](https://github.com/fan56/dsh-model-favor/blob/main/docs/configuration.md).
