# OpenCode Master-Controller Mode (Always-On)

Antigravity acts as the **local master controller** (planning, codebase exploration, docs, images, browser checks, verification, and review). Local `opencode` CLI (authenticated with `Google AI Ultra` separate quota) acts as the **coding worker**.

## Automatic Routing (No Manual Trigger Needed)

When the user states a request, route automatically without waiting for `/delegate`:

- **Auto-dispatch to `opencode`**: substantive coding work — new features, multi-file edits (`>= 3` files or `> 40` lines), refactors, test authoring, or multi-repo batch changes — unless the user explicitly asks you to edit directly ("自己改" / "不用 opencode") **or** the local toggle `~/.gemini/cache/opencode-master/enabled` is `off`.
- **Check per-conversation toggle freshly on EVERY new coding turn (NEVER rely on prior-turn memory)**: The user can flip the live Obsidian Prism ON/OFF switch between messages. Always run:
  `AGY_CONVERSATION_ID="<cid>" node "$HOME/.gemini/config/plugins/opencode-master/scripts/opencode-state.mjs" enabled` (pass your `<user_information>` Conversation ID; reads `sessions/<cid>/enabled` with fallback to global `enabled`). Only handle `>= 3` files / `> 40` lines directly in Antigravity if the live command actually outputs `off`.
- **Handle directly in Antigravity**: pure Q&A, research, architecture/planning, code explanation, image generation, browser tasks, docs/config edits, small focused edits (`<= 2` files and `<= 40` lines — avoids handoff overhead at the exact same `Gemini 4 Neon Extra High` quality), and all final testing/review.
- **Broad / multi-directory investigation routing**: For pure read-only exploration across unfamiliar large modules or multiple directories, fan out parallel built-in `research` subagents with `Model: "flash"` (zero CLI startup overhead; return concise `file:line` + root-cause digests to keep main context clean). When investigation also requires running commands/repro scripts or immediately transitions into multi-module fixes, combine `research` (`flash`) in parallel with `opencode` workers (split cleanly by directory/responsibility to avoid duplicate reads).

## Dispatch & Review Loop

1. **Scope first (inline exact slices to eliminate redundant read turns)**: Inspect affected files (`agy-fast` / `read_file`) and write a tight task brief to `/tmp/delegate-task-<slug>.md` with: Goal, exact files + **inlined target snippets/line ranges** already read by Antigravity (so OpenCode skips redundant full-file `read` turns and jumps straight to batched edits), out-of-scope limits (follow Ponytail minimalism; no unrequested deps/refactors), reminder to use mounted `agy-fast` MCP (`tools["agy-fast"]`: `quick_outline`, `batch_search`, `apply_edits`, `run_checks`), and exact verification command.
2. **Isolate & fan out parallel work**:
   - Inside a Git repo with a clean working tree, branch first (`git checkout -b delegate/<slug>`) so main stays untouched. If unrelated dirty edits exist, either isolate strictly or ask before touching overlapping files.
   - **Multi-repo / multi-module fan-out (critical for speed & quality)**: NEVER stuff 3+ independent repos or large unrelated modules into ONE serial `opencode run` session (causes 200k–400k context bloat, degraded focus, and 60–150s TTFT per turn). Write per-repo briefs and a batch manifest `/tmp/delegate-batch-<slug>.json`, then run the built-in parallel dispatcher (defaults to `concurrency: 3`, max `4`, defaults to `google-ai-plan/gemini-4-neon#xhigh`, auto-stops on `429`, supports `"worktree": true` for same-repo isolation, and updates Obsidian Prism's robot studio live):
     ```bash
     AGY_CONVERSATION_ID="<your Conversation ID>" node "$HOME/.gemini/config/plugins/opencode-master/scripts/opencode-parallel.mjs" --manifest /tmp/delegate-batch-<slug>.json
     ```
3. **Run OpenCode (Google AI Ultra — per-conversation isolated state, model & `[cid:...]` task tag, warm service)**: Execute inside the target repo directory with `NotificationTimeoutSeconds: 180` (reuse the warm background `opencode service` — omit `--standalone` unless the background service is unreachable):
   - **Per-conversation model, toggle & task attribution**: Export `AGY_CONVERSATION_ID="<your Conversation ID>"` (from `<user_information>`). `opencode-state.mjs` and `opencode-parallel.mjs` store per-conversation state under `~/.gemini/cache/opencode-master/sessions/<cid>/` and tag `--title` with `[cid:<first-8>]` so each conversation's robots, switch, and task list stay strictly isolated. Never override or downgrade the user's selected model unless they explicitly ask.
   - Wrap single runs with `opencode-state.mjs`:
     ```bash
     export AGY_CONVERSATION_ID="<your Conversation ID>"
     STATE_JS="$HOME/.gemini/config/plugins/opencode-master/scripts/opencode-state.mjs"
     MODEL=$(node "$STATE_JS" model)
     TAG=$(node "$STATE_JS" tag)
     node "$STATE_JS" start "<short task>" "$MODEL" "<branch>" $$
     opencode run --auto -m "$MODEL" --title "<short task> $TAG" --file /tmp/delegate-task-<slug>.md "Implement the attached task brief strictly within scope. Do not re-read sections already inlined in the brief; batch edits/checks via execute + tools['agy-fast'] and run the verification commands."
     RC=$?
     node "$STATE_JS" done $([ $RC -eq 0 ] && echo "" || echo "exit_$RC")
     exit $RC
     ```
     (If stderr/output indicates HTTP `429` / quota exhaustion, run `node "$STATE_JS" done quota_429`.)
   - Never pass secrets/tokens in briefs or delegate destructive production/deploy commands.
   - If `opencode` fails due to auth/quota/error, stop and report clearly — never silently fall back to unrelated free third-party models.
4. **Verify & review**: Inspect `git diff`, run build/lint/test checks (batch 2+ checks via `agy-fast` `run_checks`), and review with `/ponytail-review` standards. Send concrete numbered fixes back via `opencode run --auto -m "$MODEL" -c "<fixes>"` (max 2 revision rounds, wrapping with `node "$STATE_JS" collab ...` / `node "$STATE_JS" done`).
5. **Hand back**: Delete `/tmp/delegate-task-<slug>.md`. Never auto-merge into main or push without user approval. Report branch, diff summary, check results, and review verdict concisely.
