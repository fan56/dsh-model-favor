# Configuration and data

This plugin needs no configuration entries beyond the host's model catalog and model selection services; choices made in the UI take effect immediately. This document records the local data formats, Think Level rules, compatibility limits and development checks.

## Local data (localStorage)

Data is stored in the current browser origin's `localStorage` and is isolated per origin (Web and Desktop do not share it). Other tabs in the same browsing context group receive favorites updates through `storage` events.

### Favorites: `dsh.model-favor:favorites:v1`

A JSON array of `{ provider, model }` in favorite order:

```json
[
  { "provider": "beta-cloud", "model": "glm-5-3" },
  { "provider": "alpha-cloud", "model": "deepseek-v4-flash" }
]
```

Read rules:

- Invalid JSON, a non-array value, or unavailable storage is treated as an empty favorites list without throwing.
- Non-object entries and entries whose `provider` or `model` is not a non-empty string are dropped.
- Entries are deduplicated by `provider` + `model`, keeping first occurrence order.
- Favorites that are no longer in the catalog stay on the Favor Models page marked "Unavailable": they cannot be selected, but they can be unstarred.

### Remembered efforts: `dsh.model-favor:model-efforts:v1`

A JSON object keyed by `JSON.stringify([provider, model])`, with either an effort id string or `null` as the value:

```json
{
  "[\"alpha-cloud\",\"deepseek-v4\"]": "max",
  "[\"beta-cloud\",\"glm-5-3\"]": null
}
```

- A string stores the last effort id chosen for that model.
- `null` means the provider default effort was explicitly chosen.
- On read, non-object values/arrays/invalid JSON become `{}` and entries whose value is neither a string nor `null` are dropped.
- If writing fails (for example storage is full), the current in-memory selection still works for this page; only persistence is lost.

### Usage counts: `dsh.model-favor:usage:v1`

A JSON object keyed by `JSON.stringify([provider, model])`, with `{ count, lastUsedAt }` as the value:

```json
{
  "[\"alpha-cloud\",\"deepseek-v4\"]": { "count": 12, "lastUsedAt": 1767225600500 }
}
```

- `count`: number of successful switches to that model (non-negative integer); +1 after every successful switch.
- `lastUsedAt`: timestamp (ms) of the most recent successful switch.
- On read, non-object values/arrays/invalid JSON become `{}`; entries whose `count` is not a non-negative integer or whose `lastUsedAt` is not a non-negative finite number are dropped.
- **Favor Models ordering**: opening the Favor Models popover snapshots the order once: `count` desc → `lastUsedAt` desc → original favorite order. Switching models keeps the order stable during that open session; the next open re-sorts by the latest usage.

## Think Level rules

- **Models without reasoning**: no effort choices are shown; the Think Level area indicates the model offers no Think Level.
- **Provider default**: when `reasoning.defaultEffort` is undefined, an extra "Default" choice appears, meaning follow the provider default.
- **Hiding `off`**: the `off` effort is not shown for the `deepseek-account` and `deepseek-official` providers; if a model declares `off` as its default effort, that `off` entry is kept.
- **Label format**: `Model · Level` (for example `DeepSeek V4 · High`). The composer trigger, selected model row and panel title use the same format; without an effort label only the model name is shown.
- **Restoring memory**: selecting a model prefers the remembered effort for that model; otherwise it follows the catalog default.

## Other behavior

- **Popover position and auto-save**: both the model picker and the Favor Models popover compute `position: fixed` coordinates from the model button's `getBoundingClientRect()`, with the bottom edge 8px above the trigger top (flipping below only when there is not enough room above). Every change writes to `localStorage` immediately and flashes "Auto-saved" in the header. In the model picker (both the composer popover and the `/model` modal), clicking a model row does not close the window—you can keep picking models or changing Think Level, and only "Done" in the top-right header, ×, Esc, or clicking outside closes it. The Favor Models popover still closes automatically after switching via a row body and re-sorts on the next open.
- **Favor entry**: the Keycap-F button sits inside this plugin's `conversation.input.model` entry, 4px right of the model trigger, so it lands between the model button and the host's voice-input button (`conversation.input.activity`) without occupying the voice slot.
- **Changing Think Level in Favor Models**: the row's `THINK` pill opens the effort menu (using `effortChoicesFor`'s `off` hiding rules). Choosing an effort updates that model's remembered effort and, when the row is the current session model, also submits the switch; the Favor popover stays open.
- **Provider order**: `deepseek-account` first, then `deepseek-official`, then catalog order; the account provider's display name uses the localized account label.
- **Search**: case-insensitive substring matching over model name or id, with prefix hits first. A blank query returns every model; when the active provider has no match the right pane shows "No matching models" and renders zero model rows.
- **Selectable addresses**: matching the host, a model is selectable only when `address` is absent or `mode === 'continuable'`; one-shot subagent addresses cannot select a model.
- **`/model` override**: replaces the official `popupSelect` contribution's `ui` with `action` to open this plugin's modal, keeping the original object's other fields; on unload it restores the original `register` and contribution. Relies on the host 0.4.x `commandUi.contributions` Map.
- **Host mount**: `package.json` `dsh.bundle.patch` points to `cordis.patch.yml`, which inserts the `dsh-model-favor` row; `dsh.client.platform = "web"` with `exports["./client"]` pointing to `lib/client.js` lets the host discover the client bundle.
- **Browser dependencies**: the client only `require`s `react` and `react-dom` from the host; everything else is bundled into `lib/client.js`.

## Compatibility and known limits

- Verified on DSH `0.4.0-rc.1`; `package.json` sets `engines.node` to `^24.22.3 || >=26.13.1`.
- The plugin replaces the `conversation.input.model` slot at lower priority, so other plugins injecting into the official child slots do not render while it is enabled.
- Data lives in browser `localStorage`; clearing site data or switching profile/origin loses it.

## Build and verify from source

```bash
npm ci
npm run check      # tsc --noEmit for both host and client tsconfigs
npm test           # build + 33 unit/component/contract tests
npm run build      # tsc + bundle lib/client.js
npm run smoke      # isolated DSH_HOME: pack tarball, dsh plugin add, --dump-config, boot dsh web and fetch the page
```

- `npm run smoke` uses `dsh` from PATH by default or `DSH_BIN=/path/to/dsh`; it only creates a temporary `DSH_HOME` and never touches a real profile.
- `scripts/proof-t33-verify.mjs` is the v0.2.0 local real-browser acceptance probe (isolated temporary `DSH_HOME` profile; the desktop profile is never touched); `npm run verify:web`, `scripts/proof-t11-probe.mjs` and `scripts/proof-t11-guards.mjs` remain the v0.1.0 probes. Browser probes load `playwright-core` from the development machine's installed Playwright cache; CI does not run them and runs `npm run smoke` instead.
