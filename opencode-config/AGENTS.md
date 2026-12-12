# OpenCode Global Speed & Minimalism Rules

## Speed & Context Hygiene (Cut TTFT & Round-Trips)
- **Use `execute` + `tools["agy-fast"]` directly on Turn 1 — NEVER call `search({ namespace: "agy-fast" })`**: all 5 exact JS signatures are inlined below so you can call `await tools["agy-fast"].<fn>(...)` immediately without a discovery turn:
  - `tools["agy-fast"].apply_edits({ cwd?, edits: [{ path, hunks?: [{ target, replacement, startLine?, endLine?, replaceAll? }], create?: string, overwrite?: boolean }], dryRun?, bestEffort?, diff?, verify?: string, verifyTimeoutSec?, maxVerifyChars? })` (`create` XOR `hunks`; omit `startLine`/`endLine` on unique blocks; `bestEffort: true` for >=3 files; prefer inline `verify` to edit + test in 1 call)
  - `tools["agy-fast"].batch_search({ cwd?, queries: [{ type: "text"|"regex"|"glob"|"fuzzy"|"git"|"symbol"|"related", pattern, path?, glob?, multiline?, outputMode?: "content"|"files_with_matches"|"count", fileType?, sortBy?: "path"|"mtime", caseSensitive?, contextLines?, maxResults?, enclosing? }], maxChars? })`
  - `tools["agy-fast"].quick_outline({ cwd?, paths: string[], mode?: "outline"|"skeleton", maxChars? })`
  - `tools["agy-fast"].read_slices({ cwd?, outlines?: string[], symbols?: string[], slices?: [{ path, ranges: [[start, end], ...] }], lineRanges?: string[], maxChars? })` (`symbols`: `"path::sym1,Cls.m"`; `lineRanges`: `"path:10-40,80-100"`)
  - `tools["agy-fast"].run_checks({ cwd?, commands: [{ name?, command, cwd?, timeoutSec? }], concurrency?, timeoutSec?, outputMode?: "compact"|"full", failFast?, maxChars? })` (defaults `outputMode: "compact"`, `CI=1`)
  - **Hard `maxChars` cap**: NEVER pass `maxChars > 8800` to `batch_search`, `quick_outline`, `read_slices`, or `run_checks` (and keep `maxVerifyChars <= 7500` on `apply_edits`); exceeding `8800` fails validation and wastes turns.
- **Keep context lean (<80k)**:
  - Use `quick_outline` before reading unknown files >300 lines; read only target slices instead of dumping whole large files.
  - Never dump lockfiles, build artifacts, logs, or unrequested files into context.
  - When a session grows past ~80k tokens or finishes a major subtask, call `compress` (`opencode-dcp`) to prune obsolete tool outputs before continuing.
- **Follow task scope strictly (no over-engineering)**: Make the smallest complete change with no unrequested refactors or dependencies. Run the brief's verification commands directly — NEVER invent large custom mock/DOM simulation frameworks or unrelated test harnesses not requested in the brief.
- **Concise output**: Report only changed files, verification results, and blockers.
