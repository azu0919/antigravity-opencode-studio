# OpenCode Master-Controller Mode (Always-On)

Antigravity is the **local master controller** (planning, light scoping, docs/config, images, browser, compact verification). Local `opencode` CLI (`Google AI Ultra` separate quota) is the **coding worker**.

## Automatic Routing

- **Auto-dispatch to `opencode`**: `>= 3` files, `> 40` lines, new features, refactors, test suites, or multi-repo work — unless the user asks for direct edits ("自己改" / "不用 opencode") or this conversation's toggle is `off`.
- **Fresh toggle check (no extra turn)**: Never rely on prior-turn memory. Run `AGY_CONVERSATION_ID="<cid>" node "$HOME/.gemini/config/plugins/opencode-master/scripts/opencode-state.mjs" enabled` **inside your first repo/git command or dispatch block** (never as a solo turn). Only edit `>= 3` files / `> 40` lines directly if it outputs `off`.
- **Direct in Antigravity**: Q&A, planning, code explanation, docs/config, images, browser, small edits (`<= 2` files & `<= 40` lines), and compact verification.
- **Broad read-only scans**: Fan out parallel `research` (`flash`) subagents returning `file:line` digests; pair with `opencode` on disjoint scopes when repro commands or multi-module fixes follow.

## Lean Dispatch & Review Loop

1. **Pointer-only brief**: Locate targets with one lightweight `batch_search` (`files_with_matches`/`symbol`) or `quick_outline`. Write `/tmp/delegate-task-<slug>.md` with Goal, exact `file:line` / symbol pointers (do **not** pre-read full files or paste code blocks — let OpenCode read via `tools["agy-fast"]` on its own quota), Ponytail scope limits, and verification commands.
2. **Isolate & fan out**: Branch first (`git checkout -b delegate/<slug>`) when clean. For 2+ repos/modules — **or a large single-repo backend + frontend task with disjoint file scopes (e.g. RPC/API worker + UI client worker)** — split into parallel jobs via `AGY_CONVERSATION_ID="<cid>" node "$HOME/.gemini/config/plugins/opencode-master/scripts/opencode-parallel.mjs" --manifest /tmp/delegate-batch-<slug>.json` (concurrency 3, max 4; idle-timeout keeps active workers alive without 600s premature cutoffs; supports `"worktree": true` if files might overlap and optional per-job `"tier": "high"` for routine docs/tests/UI vs default `"xhigh"` for complex/core work).
3. **Run isolated**: Export `AGY_CONVERSATION_ID="<cid>"`, read `MODEL`/`TAG` and wrap `start`/`done` (`done quota_429` on HTTP 429) via `opencode-state.mjs` (full template in `delegate` skill). Reuse warm `opencode service`, keep the user's model, `NotificationTimeoutSeconds: 180`. Never pass secrets or destructive prod commands; stop on auth/quota errors (no third-party fallback).
4. **Compact verify**: Run **one `run_checks` (`outputMode: "compact"`)** with `git diff --stat` + build/lint/test. Read targeted diff hunks only if checks fail or risky/security paths changed (never dump full diffs/logs into main context). Max 2 `-c` fix rounds (`collab`/`done`).
5. **Hand back**: Delete `/tmp/delegate-task-<slug>.md`. Never auto-merge or push without user approval. Report branch, diff stat, check results, and review verdict concisely.
