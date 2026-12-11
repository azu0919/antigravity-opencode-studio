---
name: delegate
description: >-
  Antigravity local master-controller workflow: plan a coding task, isolate it on a
  Git branch, dispatch implementation to local OpenCode (Google AI Ultra), then run
  tests and /ponytail-review before handing back for merge. Use for "/delegate",
  "派给 opencode", "让 opencode 写", "交给工人写代码", or explicit delegation tweaks.
---

# Local Master-Controller Delegation (`/delegate`)

Use this detailed procedure whenever dispatching coding work to OpenCode (automatically via `opencode-master` rules or manually via `/delegate`).

## 1. Scope & Task Brief

- Inspect the target repo first (`agy-fast` `batch_search` / `read_file`).
- Write a concise brief to `/tmp/delegate-task-<slug>.md` (keep it out of the repo):
  1. **Goal**: concrete behavior to implement or fix.
  2. **In scope**: exact files/directories to touch.
  3. **Out of scope**: files/APIs not to touch, no unrequested refactors or new dependencies.
  4. **Verification**: exact build/typecheck/test commands the worker must pass.

## 2. Isolate in Git

- Run `git status --short` inside the target repo. If unrelated uncommitted changes overlap the task, ask before proceeding.
- When clean, isolate on a dedicated branch (`git checkout -b delegate/<slug>`) or `git worktree`.

## 3. Dispatch to OpenCode

- First check the per-conversation auto-dispatch switch using your Conversation ID (`export AGY_CONVERSATION_ID="<your Conversation ID>"` -> `node ~/.gemini/config/plugins/opencode-master/scripts/opencode-state.mjs enabled`). If `off` (unless the user explicitly invoked `/delegate` to force dispatch), edit directly in Antigravity.
- Verify `which opencode` and `opencode auth list` if unsure; if unauthenticated, ask the user to run `opencode auth login` (official **Google AI Ultra**).
- Read this conversation's selected Google AI Ultra model & reasoning effort dynamically via `MODEL=$(node "$HOME/.gemini/config/plugins/opencode-master/scripts/opencode-state.mjs" model)` (falls back to global default **`google-ai-plan/gemini-4-neon#xhigh`**). Never downgrade unless explicitly requested.
- **Parallel fan-out (2+ independent repos/modules)**: Write per-job briefs + a manifest `/tmp/delegate-batch-<slug>.json` (`{ "task", "concurrency": 3, "jobs": [{ "name", "cwd", "brief", "worktree": false }] }`) and execute with `AGY_CONVERSATION_ID` set so Obsidian Prism isolates this conversation's switch, robots, and task list:
  ```bash
  AGY_CONVERSATION_ID="<your Conversation ID>" node "$HOME/.gemini/config/plugins/opencode-master/scripts/opencode-parallel.mjs" --manifest /tmp/delegate-batch-<slug>.json
  ```
  (The dispatcher automatically tags each worker's `--title` with `[cid:<first-8>]` and writes `sessions/<cid>/state.json`.)
- Run single jobs inside the target repo directory (`NotificationTimeoutSeconds: 180`+), reusing warm `opencode service` and tagging `--title` with `$TAG`:
  ```bash
  export AGY_CONVERSATION_ID="<your Conversation ID>"
  STATE_JS="$HOME/.gemini/config/plugins/opencode-master/scripts/opencode-state.mjs"
  MODEL=$(node "$STATE_JS" model)
  TAG=$(node "$STATE_JS" tag)
  node "$STATE_JS" start "<short task>" "$MODEL" "<branch>" $$
  opencode run --auto -m "$MODEL" --title "<short task> $TAG" \
    --file /tmp/delegate-task-<slug>.md \
    "Implement the attached task brief strictly within scope. Do not re-read sections already inlined in the brief; batch edits/checks via execute + tools['agy-fast'] and run the verification commands."
  RC=$?; node "$STATE_JS" done $([ $RC -eq 0 ] && echo "" || echo "exit_$RC"); exit $RC
  ```
- Review follow-up fixes (same repo directory, marking `node "$STATE_JS" collab ...` / `node "$STATE_JS" done`):
  ```bash
  opencode run --auto -m "$MODEL" -c "<numbered concrete fixes>"
  ```
- If the user explicitly asks for Hermes Agent instead: `hermes chat --query-file /tmp/delegate-task-<slug>.md`.
- Never include secrets/credentials or destructive deploy/prod DB actions.

## 4. Verify & Review

- Check `git status --short` and `git diff` against the brief; flag out-of-scope edits.
- Run build/lint/test checks (batch 2+ checks via `agy-fast` `run_checks`).
- Review with `/ponytail-review` rigor: correctness, edge cases, security/data loss, missing tests on risky logic, bloat.
- At most **2** revision rounds via `-c`; if still failing, stop and report to the user.

## 5. Hand Back

- Remove `/tmp/delegate-task-<slug>.md`.
- Never auto-merge into main or push without user approval.
- Report concisely: branch name, `git diff --stat`, check results, review verdict, and next action.
