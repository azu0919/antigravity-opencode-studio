# AI Auto-Install Playbook (`AI_INSTALL.md`)

**English** · [简体中文](./AI_INSTALL.zh-CN.md)

> **Audience**: AI coding agents (Google Antigravity, OpenCode, Claude Code, etc.) asked by a user to install and configure `antigravity-opencode-studio` on their local machine.

Follow these steps strictly in order. Stop and ask the human user **only** when an interactive step is required (such as `opencode auth login`, missing Marketplace plugins, or sudo/package-manager approval).

---

## Guardrails (MUST FOLLOW)

1. **Never** hand-edit `~/.gemini/config/config.json` directly to enable plugins — ask the user to enable plugins in Antigravity's Plugins Manager if a newly installed plugin is not yet active.
2. **Never** kill, quit, or relaunch the host Antigravity desktop application. When reloading Obsidian Prism, only `SIGTERM` the verified `obsidian-prism/sidecars/daemon/main.mjs` sidecar process (handled safely by `node scripts/install.mjs --reload-prism`).
3. **Never** print, copy, or commit user tokens, cookies, or OAuth credentials.
4. **Never** bypass login/CAPTCHA gates; ask the user to run `opencode auth login` interactively in their terminal.

---

## Step 1: Run Environment Doctor

Run inside the cloned repository root:

```bash
node scripts/doctor.mjs --json
```

Inspect every item in `checks[]`:
- `node`: Must be `>= 20`. If missing/older, ask the user to upgrade Node.js first.
- `ripgrep`: If `warn`, install via `brew install ripgrep` (macOS) or platform package manager (optional but gives ~10x faster `agy-fast` search).
- `sqlite3`: Required for live OpenCode DB task feed (pre-installed on macOS; on Linux install `sqlite3`).
- `opencode`: If `fail`, guide/help install OpenCode CLI (`https://opencode.ai`) and verify `opencode --version`.
- `plugin-agy-fast`: Strongly recommended. If missing, suggest installing `agy-fast` in Antigravity before continuing so `install.mjs` can mount its MCP into OpenCode automatically.
- `plugin-obsidian-prism`: Optional visual layer. If installed, `install.mjs` will patch Ch27 (`opencodeStudio`) + pet terrain reserve onto it; if not installed, either let the user install `obsidian-prism` first or proceed with `--skip-prism`.
- `wallpaper-machine-addon`: Optional WallpaperMachine Scheme 2 layer. Reports whether `vendor/wallpaper/wallpaper-machine-follow.mjs` is patched into `obsidian-prism`, and on macOS whether `~/Library/Application Support/WallpaperMachine/Library` exists.

---

## Step 2: Dry-Run & Execute One-Shot Installer

First preview all planned changes without mutating anything:

```bash
node scripts/install.mjs --dry-run
```

If dry-run exits `0` cleanly, execute the real installation + safe Obsidian Prism sidecar reload:

```bash
node scripts/install.mjs --reload-prism
```

What this script does idempotently:
1. Installs `plugins/opencode-master` into `~/.gemini/config/plugins/opencode-master` (preserves any existing `~/.gemini/cache/opencode-master/` state).
2. Writes `~/.config/opencode/AGENTS.md` (backs up differing pre-existing file to `AGENTS.md.bak`) and merges `~/.config/opencode/opencode.json` to mount local `agy-fast` MCP (using this machine's actual `process.execPath` and `~/.gemini/config/plugins/agy-fast/dist/mcp-server.mjs`) plus `@tarquinen/opencode-dcp@latest`.
3. If `~/.gemini/config/plugins/obsidian-prism/cdp.js` exists:
   - Backs up original Ch27 hook files to `~/.gemini/config/plugins/obsidian-prism/.opencode-studio-backup/`, copies the 4 Ch27 addon files, applies the 10 idempotent hook patches (including `ui-runtime.js` pet terrain `leftReserveWidth` reserve and per-conversation ID broadcast), clears `.bundle-cache/ch1.json` & `.bundle-cache/ch-opencodeStudio.json`, and runs `node --test src/daemon/opencode-studio-rpc.test.mjs`.
   - Unless `--skip-wallpaper` is passed, also runs WallpaperMachine Scheme 2 patcher (`patch-wallpaper-machine.mjs`): backs up the 21 touched files to `.wallpaper-machine-backup/`, copies `vendor/wallpaper/wallpaper-machine-follow.mjs` & `wallpaper-machine-scheme2.test.mjs`, applies all 21 idempotent hook patches (sandboxed Web wallpapers + macOS WallpaperMachine auto-follow), clears `.bundle-cache/ch-wallpaper.json` & `.bundle-cache/ch-prismDock.json`, and runs `node --test vendor/wallpaper/wallpaper-machine-scheme2.test.mjs`.
   - Sends `SIGTERM` only to the verified `obsidian-prism/sidecars/daemon/main.mjs` sidecar PID (verified by cwd and `ps -o command=` containing `obsidian-prism`) so Antigravity respawns it cleanly with the new bundles.

If `patch-obsidian-prism.mjs` or `patch-wallpaper-machine.mjs` reports an anchor mismatch (upstream `obsidian-prism` changed lines):
- Do **not** force-overwrite; inspect the mismatch in the reported file, adjust the hook minimally, or re-run with `--skip-wallpaper` / `--skip-prism` and report the mismatch to the user.

---

## Step 3: Verify Tests, OpenCode MCP & Auth

Run all verification checks:

```bash
npm test
node scripts/doctor.mjs
```

If `opencode` is installed, verify warm service & mounted plugins:

```bash
opencode mcp list
opencode plugin list
opencode auth list
```

- Confirm `agy-fast` shows connected in `opencode mcp list`.
- Confirm `opencode-dcp` appears in `opencode plugin list`.
- If `obsidian-prism` was patched, verify Ch7 (`wallpaper <= 65,536 B`), Ch20 (`prismDock <= 294,912 B`), and Ch27 (`opencodeStudio <= 65,536 B`) all stay within budget:
  ```bash
  cd ~/.gemini/config/plugins/obsidian-prism && node -e "const cdp = require('./cdp.js'); const cfg = cdp.readConfig(); new Function(cdp.buildOpenCodeStudioChannel(cfg)); const b = cdp.getChannelBudgetReport(); const ids = ['wallpaper', 'prismDock', 'opencodeStudio']; const out = ids.map(id => b.channels.find(c => c.id === id)); console.log(JSON.stringify(out, null, 2)); if (out.some(ch => !ch?.withinBudget)) process.exit(1);"
  ```

---

## Step 4: Final Hand-Off to the User

Report concisely:
1. Which components were installed and verified (`opencode-master`, OpenCode `AGENTS.md` + `opencode.json`, `obsidian-prism` Ch27 + pet terrain + WallpaperMachine Scheme 2).
2. Any remaining manual user steps:
   - If `opencode auth list` does not show Google AI Ultra: ask the user to run `opencode auth login` in their terminal and select **Google AI Ultra** (personal `@gmail.com`).
   - Ask the user to confirm `OpenCode Master` (`opencode-master`) is enabled in Antigravity's **Plugins Manager** (and start a fresh conversation or reload if rules didn't load yet).
3. Remind the user of rollback commands if ever needed:
   ```bash
   # Uninstall WallpaperMachine Scheme 2 patch only
   node scripts/install.mjs --uninstall-wallpaper --reload-prism

   # Uninstall both WallpaperMachine Scheme 2 and Ch27 in reverse order
   node scripts/install.mjs --uninstall-prism --reload-prism
   ```
