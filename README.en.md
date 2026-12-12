# Antigravity OpenCode Studio

[简体中文](./README.md) · **English** · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md)

An out-of-the-box local dual-agent toolchain: **Google Antigravity** acts as the local orchestrator (planning, exploration, review, and testing), automatically dispatching medium-to-large and multi-repo coding tasks in parallel to local **OpenCode (Google AI Ultra standalone monthly pool)**, paired with a **borderless dual-robot animation + live task monitor + per-conversation toggle + desktop pet terrain avoidance** anchored to the top-left of the input box (built as an Obsidian Prism Ch27 extension).

![Antigravity OpenCode Studio borderless dual robots, live task strips, and pet terrain avoidance](./docs/assets/hero-studio.png)

---

## Easiest Install: Send Directly to Your AI

Copy and send the prompt below directly to your Antigravity (replace the repository URL if you forked it):

> Clone `https://github.com/azu0919/antigravity-opencode-studio` and strictly follow `AI_INSTALL.md` in the repository to install, configure, run diagnostics, and hot-reload it on my machine. Only prompt me if manual Google AI Ultra sign-in or confirmation is needed.

Your AI will automatically read [`AI_INSTALL.md`](./AI_INSTALL.md) (English) or [`AI_INSTALL.zh-CN.md`](./AI_INSTALL.zh-CN.md) (简体中文), inspect missing prerequisites, run the idempotent installer, and verify all unit tests and channel size budgets.

---

## Key Features

1. **Antigravity Master + OpenCode Auto-Dispatch (`plugins/opencode-master`)**
   - Small edits (`<= 2` files and `<= 40` lines) are completed directly by Antigravity with zero handoff overhead; medium-to-large refactors and multi-repo changes are dispatched automatically to local OpenCode.
   - Zero-dependency parallel scheduler `opencode-parallel.mjs`: supports `1..4` concurrent workers (default 3), automatic HTTP `429` circuit-breaking, `git worktree` isolation for same-repo tasks, and live `jobs[]` queue updates.
2. **Zero-Loss OpenCode Speed Config (`opencode-config/AGENTS.md` + `opencode.json`)**
   - Mounts the local `agy-fast` MCP server in OpenCode and loads `@tarquinen/opencode-dcp` to automatically compact long contexts.
   - Global `AGENTS.md` inlines the exact JS parameter signatures for all 5 `tools["agy-fast"]` tools, skipping first-turn `search()` tool discovery (measured ~25–50 seconds saved per run on `gemini-4-neon#xhigh`).
3. **Borderless Dual-Robot Live Monitor + Pet Terrain + Smooth Page-Switch Performance (`obsidian-prism-addon/`)**
   - **Borderless Floating Dual Robots**: Anchored cleanly to the top-left edge of the input box, automatically avoiding queued message cards and the right-side overview bar.
   - **Zero-Click Live Task View**: Takes zero space when idle; while running, automatically floats up to 3 ultra-thin translucent task strips to the right of the robots showing `task name + live phase (Deep Thinking / Batch Editing / Code Search / Running Verification / Queued) + ticking timer`.
   - **Two-Tab Frosted Popover**:
     - **`Tasks`**: Live queue + last 5 completed jobs; click any row to expand its working directory and latest progress summary in place.
     - **`Model & Quota`**: Switch between `Gemini 4 Neon / Hydrogen / Carbon / 3.5 Flash-Lite` and 4 reasoning levels (`Low / Medium / High / Extreme`) on the fly, and inspect local token usage for today and the past 30 days.
   - **Strict Per-Conversation Isolation**: Isolates toggles, models, dual-robot status, and task queues per Antigravity conversation ID (`sessions/<cid>/` + `[cid:...]` job tags) so parallel windows never cross-talk.
   - **Desktop Pet Roof Terrain Avoidance**: Syncs the right boundary of the dual robots, pill badge, and task strips to Obsidian Prism's native `leftReserveWidth`, so pixel pets and crabs automatically step aside instead of hiding behind controls.
   - **Smooth Page & Session Switching**: Ch27 borderless dual-robot UI combines `rAF`-coalesced layout measurement, zero-sync-reflow pet avoidance (cached via `__agPrismOcStudioGeom`), incremental DOM/SVG updates, and in-memory session snapshots for flicker-free, stutter-free conversation switching; RPC supports non-blocking `fast` cached responses.
4. **WallpaperMachine Scheme 2 Sandboxed Web Wallpapers & Auto-Follow**
   - **Auto-Discovery of Local Wallpaper Library**: On macOS, automatically discovers `~/Library/Application Support/WallpaperMachine/Library` (compatible with standard Steam Workshop `431960` directory layout).
   - **Read-Only Offline Loopback Sandbox**: Safely renders dynamic `web` wallpapers using `sandbox="allow-scripts"` (without `allow-same-origin`), zero-egress CSP, single-fd path confinement, auto-mute, automatic `wallpaperPropertyListener` default parameter injection, and blur/visibility suspension.
   - **Zero-Overhead Soft Pause on Switch**: Sandboxed `web` wallpapers add zero-overhead `rAF` soft pause—instantly yielding frames when switching conversations and releasing GPU memory only after 15–20 seconds off-screen, avoiding repeated WebGL/Spine bundle reloads during brief switches.
   - **Desktop Auto-Follow**: Polls `WallpaperMachine/status.json` to automatically mirror the active desktop wallpaper (native dynamic rendering for `video` / `web`, automatic cover-image fallback for `scene` when DLC is absent).
   - **Native Prism Dock Gallery Integration**: Unlocks the `Web` filter pill and one-click `Sync Library / Follow Desktop` controls.
5. **Non-Invasive Patcher & 1-Click Rollback**
   - This repository contains **zero** third-party `obsidian-prism` core source code—only our first-party Ch27 addon (4 files), WallpaperMachine Scheme 2 addon (2 files), and idempotent patch scripts.
   - Original files are automatically backed up to `<obsidian-prism>/.opencode-studio-backup/` and `.wallpaper-machine-backup/` before patching. Remove only the wallpaper patch anytime with `npm run uninstall-wallpaper`, or run `node scripts/install.mjs --uninstall-prism --reload-prism` for a byte-exact reverse rollback.

---

## Visual Preview & Architecture

### Two-Tab Frosted Control Center & 4-State Robot Choreography

![Two-tab frosted control popover and 4-state dual-robot choreography](./docs/assets/control-popover.png)

### Dual-Agent Routing & WallpaperMachine Scheme 2 Sandbox Architecture

![Local dual-agent routing and WallpaperMachine Scheme 2 sandbox architecture](./docs/assets/architecture-wallpaper.png)

---

## Repository Structure

```text
├── README.md                             # Primary documentation (Simplified Chinese)
├── README.en.md                          # English documentation
├── README.zh-TW.md                       # Traditional Chinese documentation
├── README.ja.md                          # Japanese documentation
├── AI_INSTALL.md                         # Deterministic AI auto-install playbook (English)
├── AI_INSTALL.zh-CN.md                   # Deterministic AI auto-install playbook (Simplified Chinese)
├── docs/assets/                          # High-DPI README preview & architecture visuals
├── plugins/opencode-master/              # Antigravity master plugin (rules, /delegate skill, session state & parallel scheduler)
├── opencode-config/AGENTS.md             # OpenCode global speed rules (inlined agy-fast exact signatures)
├── obsidian-prism-addon/                 # First-party Obsidian Prism extensions (4 Ch27 files + 2 WallpaperMachine Scheme 2 files)
└── scripts/
    ├── doctor.mjs                        # Environment diagnostics (supports --json for AI parsing)
    ├── install.mjs                       # One-shot idempotent installer (--dry-run / --reload-prism / --skip-wallpaper)
    ├── patch-obsidian-prism.mjs          # Ch27 idempotent safe patcher (supports --uninstall rollback)
    ├── patch-obsidian-prism.test.mjs     # End-to-end Ch27 patcher & rollback unit tests
    ├── patch-wallpaper-machine.mjs       # WallpaperMachine Scheme 2 idempotent safe patcher (supports --uninstall rollback)
    └── patch-wallpaper-machine.test.mjs  # End-to-end WallpaperMachine patcher & rollback unit tests
```

---

## Manual Installation (Without an AI Agent)

### Prerequisites
- Node.js `>= 20`, `sqlite3` (pre-installed on macOS)
- `ripgrep` recommended (`brew install ripgrep`)
- Install [OpenCode CLI](https://opencode.ai) and sign in to your personal Google AI Ultra account: `opencode auth login`
- Install `agy-fast` (strongly recommended), `ponytail` (optional), and `obsidian-prism` (optional, for the dual-robot visual HUD) from Antigravity's Plugins Manager

### Install, Diagnostics & Test Commands
```bash
git clone https://github.com/azu0919/antigravity-opencode-studio.git
cd antigravity-opencode-studio

# 1. Run environment diagnostics
npm run doctor

# 2. Preview planned changes without mutating any files
npm run install:dry-run

# 3. Install everything and hot-reload the Obsidian Prism daemon
npm run install-all

# 4. Run verification unit tests
npm test
```

To uninstall Obsidian Prism patches and restore original files:
```bash
# Uninstall WallpaperMachine Scheme 2 patch only
npm run uninstall-wallpaper

# Uninstall WallpaperMachine Scheme 2 + Ch27 patches in reverse order and reload daemon
node scripts/install.mjs --uninstall-prism --reload-prism
```

---

## Privacy & Quota Notes

- **Google AI Ultra Third-Party Pilot Terms**: Using the standalone Google AI Ultra monthly pool through OpenCode currently falls under Google's non-paid service terms (conversations and code snippets may be used to improve models). **For sensitive production secrets or highly confidential business code, switch that conversation's toggle to `OFF` (keeping it on Antigravity's main pool) or use a paid Gemini API key instead.**
- **Quota Display Accuracy**: Google does not currently expose an official remaining `%` endpoint for the third-party pilot pool. The panel reports real local cumulative token usage from `opencode stats` alongside live HTTP `429` throttle status, and never fabricates remaining percentages.

## License

[MIT](./LICENSE)
