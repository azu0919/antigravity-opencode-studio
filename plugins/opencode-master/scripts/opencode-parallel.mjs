#!/usr/bin/env node
// Lightweight local parallel dispatcher for OpenCode (Google AI Ultra pool)
// Zero dependencies: enforces concurrency cap (1..4), Google AI Ultra model guard,
// 429 circuit breaker, per-job log files, and live Obsidian Prism state.json sync.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_STATE_DIR = path.join(os.homedir(), '.gemini', 'cache', 'opencode-master');
export const DEFAULT_MODEL = 'google-ai-plan/gemini-4-neon#xhigh';
export const DEFAULT_IDLE_TIMEOUT_MS = 240_000;
export const DEFAULT_MAX_WALL_MS = 1_800_000;
const RATE_LIMIT_RE = /\b429\b|rate[\s_-]*limit|quota[\s_-]*exceed|resource[\s_-]*exhausted/i;
const SESSION_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;
const TIER_TO_EFFORT = {
  fast: 'medium',
  high: 'high',
  xhigh: 'xhigh',
};
const VALID_EFFORTS = new Set(['low', 'medium', 'high', 'xhigh']);
const EFFORT_CAPABLE_ULTRA_MODEL_RE = /^(google-ai-plan\/gemini-4-(?:neon|hydrogen|carbon))(?:#.*)?$/;

export function sanitizeSessionId(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return SESSION_ID_RE.test(s) ? s : '';
}

function resolveSessionStateDir(stateDir, sessionId) {
  const sid = sanitizeSessionId(sessionId);
  return sid ? path.join(stateDir, 'sessions', sid) : stateDir;
}

function writeAtomic(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, file);
}

export function readEnabled(stateDir = DEFAULT_STATE_DIR, sessionId = '') {
  const sid = sanitizeSessionId(sessionId);
  const candidates = sid
    ? [path.join(stateDir, 'sessions', sid, 'enabled'), path.join(stateDir, 'enabled')]
    : [path.join(stateDir, 'enabled')];
  for (const file of candidates) {
    try {
      const raw = fs.readFileSync(file, 'utf8').trim().toLowerCase();
      if (raw === 'off' || raw === 'false' || raw === '0') return false;
      if (raw === 'on' || raw === 'true' || raw === '1') return true;
    } catch {}
  }
  return true;
}

export function readSelectedModel(stateDir = DEFAULT_STATE_DIR, sessionId = '') {
  const sid = sanitizeSessionId(sessionId);
  const candidates = sid
    ? [path.join(stateDir, 'sessions', sid, 'model'), path.join(stateDir, 'model')]
    : [path.join(stateDir, 'model')];
  for (const file of candidates) {
    try {
      const raw = fs.readFileSync(file, 'utf8').trim();
      if (isAllowedUltraModel(raw)) return raw;
    } catch {}
  }
  return DEFAULT_MODEL;
}

export function resolveOpenCodeBin({ existsSync = fs.existsSync, homedir = os.homedir } = {}) {
  for (const bin of [
    path.join(homedir(), '.local', 'bin', 'opencode'),
    '/opt/homebrew/bin/opencode',
    '/usr/local/bin/opencode',
    'opencode',
  ]) {
    if (!path.isAbsolute(bin) || existsSync(bin)) return bin;
  }
  return 'opencode';
}

export function isAllowedUltraModel(model) {
  return typeof model === 'string' && model.startsWith('google-ai-plan/') && model.length > 'google-ai-plan/'.length;
}

export function resolveJobModel(job, defaultModel = DEFAULT_MODEL) {
  const j = job && typeof job === 'object' ? job : {};
  if (typeof j.model === 'string' && j.model.trim()) {
    return j.model.trim();
  }
  const rawTier = typeof j.tier === 'string' ? j.tier.trim().toLowerCase() : '';
  const rawEffort = typeof j.effort === 'string' ? j.effort.trim().toLowerCase() : '';
  const effort = Object.hasOwn(TIER_TO_EFFORT, rawTier)
    ? TIER_TO_EFFORT[rawTier]
    : VALID_EFFORTS.has(rawEffort)
      ? rawEffort
      : '';
  if (effort && typeof defaultModel === 'string') {
    const match = EFFORT_CAPABLE_ULTRA_MODEL_RE.exec(defaultModel.trim());
    if (match) return `${match[1]}#${effort}`;
  }
  return defaultModel;
}

export function buildOpenCodeArgs(job, defaultModel = DEFAULT_MODEL, sessionId = '') {
  const model = resolveJobModel(job, defaultModel);
  const args = ['run', '--auto', '-m', model];
  if (job.standalone) args.push('--standalone');
  if (job.archived) args.push('--archived');
  if (job.brief) args.push('--file', job.brief);
  if (job.worktree === true) args.push('--worktree');
  else if (typeof job.worktree === 'string' && job.worktree.trim()) args.push(`--worktree=${job.worktree.trim()}`);
  const sid = sanitizeSessionId(sessionId);
  const cidTag = sid ? `[cid:${sid.slice(0, 8)}]` : '';
  const baseTitle = typeof job.title === 'string' && job.title.trim() ? job.title.trim() : (job.name || '');
  const taggedTitle = cidTag
    ? (baseTitle.includes(cidTag) ? baseTitle : `${baseTitle || 'OpenCode'} ${cidTag}`.trim())
    : (typeof job.title === 'string' && job.title.trim() ? job.title.trim() : '');
  if (taggedTitle) args.push('--title', taggedTitle);
  args.push(
    job.prompt ||
      'Implement the attached task brief strictly within scope, batch edits/checks via agy-fast MCP, and run the verification commands.'
  );
  return args;
}

function resolveDurationMs(raw, fallback) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function defaultSpawnRunner({
  bin,
  args,
  cwd,
  logPath,
  idleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MS,
  maxWallMs,
  timeoutMs,
  onChild,
}) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const logStream = fs.createWriteStream(logPath, { flags: 'w' });
    let tail = '';
    let timedOut = false;
    let idleTimedOut = false;
    let settled = false;
    let idleTimer = null;

    const child = spawn(bin, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    if (typeof onChild === 'function') onChild(child);

    const effectiveMaxWallMs = maxWallMs ?? timeoutMs;
    const wallTimer =
      effectiveMaxWallMs > 0
        ? setTimeout(() => {
            if (settled || idleTimedOut) return;
            timedOut = true;
            try { child.kill('SIGTERM'); } catch {}
          }, effectiveMaxWallMs)
        : null;
    if (wallTimer?.unref) wallTimer.unref();

    const resetIdleTimer = () => {
      if (settled || timedOut || idleTimedOut || !(idleTimeoutMs > 0)) return;
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        if (settled || timedOut) return;
        idleTimedOut = true;
        try { child.kill('SIGTERM'); } catch {}
      }, idleTimeoutMs);
      if (idleTimer?.unref) idleTimer.unref();
    };
    resetIdleTimer();

    const clearTimers = () => {
      if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
      if (wallTimer) {
        clearTimeout(wallTimer);
      }
    };

    const appendTail = (chunk) => {
      resetIdleTimer();
      const s = chunk.toString('utf8');
      logStream.write(s);
      tail = (tail + s).slice(-4096);
    };

    child.stdout?.on('data', appendTail);
    child.stderr?.on('data', appendTail);

    const finish = (code, errMsg = '') => {
      if (settled) return;
      settled = true;
      clearTimers();
      const error = errMsg || (idleTimedOut ? 'idle_timeout' : timedOut ? 'timeout' : '');
      if (error) logStream.write(`\n[dispatcher error] ${error}\n`);
      logStream.end();
      const durationMs = Date.now() - startedAt;
      const rateLimited = RATE_LIMIT_RE.test(tail) || RATE_LIMIT_RE.test(errMsg);
      const anyTimeout = idleTimedOut || timedOut;
      resolve({
        code: anyTimeout ? 124 : code ?? 1,
        durationMs,
        rateLimited,
        timedOut: anyTimeout,
        idleTimedOut,
        tail: tail.trim(),
        error,
      });
    };

    child.on('error', (err) => finish(1, err?.message || String(err)));
    child.on('close', (code) => finish(code));
  });
}

export async function runBatch(manifest, opts = {}) {
  const stateDir = opts.stateDir || DEFAULT_STATE_DIR;
  const sessionId = sanitizeSessionId(
    opts.sessionId || manifest?.sessionId || manifest?.conversationId || manifest?.session || process.env.AGY_CONVERSATION_ID || ''
  );
  const force = Boolean(opts.force || manifest.force);
  const runner = opts.runner || defaultSpawnRunner;
  const bin = opts.bin || resolveOpenCodeBin();
  const logDir =
    opts.logDir || path.join(os.tmpdir(), `opencode-parallel-${Date.now()}-${process.pid}`);
  const idleTimeoutMs = resolveDurationMs(
    opts.idleTimeoutMs ?? manifest.idleTimeoutMs,
    DEFAULT_IDLE_TIMEOUT_MS
  );
  const maxWallMs = resolveDurationMs(
    opts.maxWallMs ?? manifest.maxWallMs ?? opts.timeoutMs ?? manifest.timeoutMs,
    DEFAULT_MAX_WALL_MS
  );

  if (!manifest || !Array.isArray(manifest.jobs) || manifest.jobs.length === 0) {
    throw new Error('Manifest must contain a non-empty "jobs" array.');
  }
  if (!force && !readEnabled(stateDir, sessionId)) {
    return {
      ok: false,
      blocked: 'disabled',
      message: sessionId
        ? `Auto-dispatch is OFF for conversation ${sessionId}. Pass --force to override.`
        : 'Auto-dispatch is OFF (~/.gemini/cache/opencode-master/enabled=off). Pass --force to override.',
      results: [],
    };
  }

  const defaultModel = manifest.model || readSelectedModel(stateDir, sessionId);
  const concurrency = Math.max(1, Math.min(4, Math.floor(Number(opts.concurrency ?? manifest.concurrency ?? 3) || 3)));
  const jobs = manifest.jobs.map((raw, i) => {
    const model = resolveJobModel(raw, defaultModel);
    if (!isAllowedUltraModel(model)) {
      throw new Error(`Job #${i + 1} (${raw.name || i}) uses non-Ultra model "${model}". Only google-ai-plan/* is allowed.`);
    }
    const name = String(raw.name || `job-${i + 1}`).trim() || `job-${i + 1}`;
    const safeFile = name.replace(/[^A-Za-z0-9._-]+/g, '_');
    const cwd = path.resolve(raw.cwd || manifest.cwd || process.cwd());
    return {
      ...raw,
      index: i,
      name,
      model,
      cwd,
      archived: raw.archived ?? manifest.archived ?? false,
      standalone: raw.standalone ?? manifest.standalone ?? false,
      logPath: path.join(logDir, `${String(i + 1).padStart(2, '0')}-${safeFile}.log`),
    };
  });

  fs.mkdirSync(logDir, { recursive: true });
  const stateFile = path.join(resolveSessionStateDir(stateDir, sessionId), 'state.json');
  const batchStartedAt = Date.now();
  const activeNames = new Set();
  const activeChildren = new Set();
  const results = new Array(jobs.length);
  const jobStates = jobs.map((j) => ({
    name: j.name,
    cwd: j.cwd,
    branch: j.worktree && typeof j.worktree === 'string' ? j.worktree : (manifest.branch || ''),
    model: j.model,
    status: 'queued',
    pid: null,
    startedAt: null,
    durationMs: 0,
  }));
  let doneCount = 0;
  let rateLimitTripped = false;
  let cancelled = false;

  const syncState = (finalErr = null, finished = false) => {
    const now = Date.now();
    const jobSnapshot = jobStates.slice(0, 20).map((js) => ({ ...js }));
    if (finished) {
      writeAtomic(
        stateFile,
        JSON.stringify({
          conversationId: sessionId || '',
          status: 'idle',
          task: '',
          model: '',
          branch: '',
          startedAt: null,
          pid: null,
          jobs: jobSnapshot,
          lastError: finalErr,
          lastErrorAt: finalErr ? now : null,
          updatedAt: now,
        })
      );
      return;
    }
    const activeList = [...activeNames].slice(0, 3).join(', ');
    const label = manifest.task
      ? `${manifest.task} (${doneCount}/${jobs.length} · 并行 ${activeNames.size})`
      : `并行 ${activeNames.size} 路 (${doneCount}/${jobs.length}) · ${activeList}`;
    writeAtomic(
      stateFile,
      JSON.stringify({
        conversationId: sessionId || '',
        status: activeNames.size > 1 ? 'collab' : 'running',
        task: label.slice(0, 140),
        model: defaultModel,
        branch: manifest.branch || '',
        startedAt: batchStartedAt,
        pid: process.pid,
        jobs: jobSnapshot,
        lastError: null,
        updatedAt: now,
      })
    );
  };

  const onSignal = () => {
    cancelled = true;
    for (const child of activeChildren) {
      try { child.kill('SIGTERM'); } catch {}
    }
  };
  if (opts.registerSignals !== false) {
    process.on('SIGINT', onSignal);
    process.on('SIGTERM', onSignal);
  }

  let cursor = 0;
  const worker = async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= jobs.length) return;
      const job = jobs[idx];
      if (rateLimitTripped || cancelled) {
        const skippedStatus = rateLimitTripped ? 'skipped_quota_429' : 'cancelled';
        jobStates[idx].status = skippedStatus;
        results[idx] = {
          name: job.name,
          cwd: job.cwd,
          model: job.model,
          status: skippedStatus,
          code: 1,
          durationMs: 0,
          logPath: job.logPath,
        };
        doneCount += 1;
        syncState();
        continue;
      }

      activeNames.add(job.name);
      jobStates[idx].status = 'running';
      jobStates[idx].pid = null;
      jobStates[idx].startedAt = Date.now();
      syncState();
      const args = buildOpenCodeArgs(job, defaultModel, sessionId);
      let childRef = null;
      let outcome;
      try {
        outcome = await runner({
          bin,
          args,
          cwd: job.cwd,
          logPath: job.logPath,
          idleTimeoutMs,
          maxWallMs,
          timeoutMs: maxWallMs,
          job,
          onChild: (c) => {
            childRef = c;
            if (c) activeChildren.add(c);
            if (Number.isSafeInteger(c?.pid) && c.pid > 0) {
              jobStates[idx].pid = c.pid;
              syncState();
            }
          },
        });
      } finally {
        if (childRef) activeChildren.delete(childRef);
        activeNames.delete(job.name);
        jobStates[idx].pid = null;
      }
      doneCount += 1;

      if (outcome.rateLimited) rateLimitTripped = true;
      const finalStatus = outcome.rateLimited
        ? 'quota_429'
        : outcome.code === 0
          ? 'ok'
          : outcome.idleTimedOut || outcome.error === 'idle_timeout'
            ? 'idle_timeout'
            : outcome.timedOut
              ? 'timeout'
              : 'failed';
      jobStates[idx].status = finalStatus;
      jobStates[idx].durationMs = outcome.durationMs;
      results[idx] = {
        name: job.name,
        cwd: job.cwd,
        model: job.model,
        status: finalStatus,
        code: outcome.code,
        durationMs: outcome.durationMs,
        logPath: job.logPath,
        error: outcome.error || '',
      };
      syncState();
    }
  };

  try {
    syncState();
    const workers = Array.from({ length: Math.min(concurrency, jobs.length) }, () => worker());
    await Promise.all(workers);
  } finally {
    if (opts.registerSignals !== false) {
      process.off('SIGINT', onSignal);
      process.off('SIGTERM', onSignal);
    }
    const failed = results.filter((r) => !r || r.status !== 'ok').length;
    const finalErr = rateLimitTripped ? 'quota_429' : failed > 0 ? `batch_${failed}_failed` : null;
    syncState(finalErr, true);
  }

  const wallMs = Date.now() - batchStartedAt;
  const passed = results.filter((r) => r && r.status === 'ok').length;
  return {
    ok: passed === jobs.length && !rateLimitTripped && !cancelled,
    concurrency,
    wallMs,
    passed,
    total: jobs.length,
    rateLimitTripped,
    logDir,
    results,
  };
}

function parseSecToMs(val) {
  if (val === undefined || val === null || val === '') return undefined;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 1000) : undefined;
}

export function parseCliArgs(argv) {
  const out = {
    manifestPath: '',
    stdin: false,
    concurrency: undefined,
    force: false,
    sessionId: '',
    idleTimeoutMs: undefined,
    maxWallMs: undefined,
    timeoutMs: undefined,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--manifest' || a === '-m') out.manifestPath = argv[++i] || '';
    else if (a === '--stdin') out.stdin = true;
    else if (a === '--concurrency' || a === '-c') out.concurrency = Number(argv[++i]);
    else if (a === '--session' || a === '--conversation' || a === '-s') out.sessionId = argv[++i] || '';
    else if (a.startsWith('--session=')) out.sessionId = a.slice('--session='.length);
    else if (a === '--idle-timeout-sec') out.idleTimeoutMs = parseSecToMs(argv[++i]);
    else if (a.startsWith('--idle-timeout-sec=')) out.idleTimeoutMs = parseSecToMs(a.slice('--idle-timeout-sec='.length));
    else if (a === '--max-wall-sec') out.maxWallMs = parseSecToMs(argv[++i]);
    else if (a.startsWith('--max-wall-sec=')) out.maxWallMs = parseSecToMs(a.slice('--max-wall-sec='.length));
    else if (a === '--timeout-sec') out.timeoutMs = parseSecToMs(argv[++i]);
    else if (a.startsWith('--timeout-sec=')) out.timeoutMs = parseSecToMs(a.slice('--timeout-sec='.length));
    else if (a === '--force') out.force = true;
  }
  return out;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const cli = parseCliArgs(process.argv.slice(2));
  let raw = '';
  if (cli.stdin) {
    raw = fs.readFileSync(0, 'utf8');
  } else if (cli.manifestPath) {
    raw = fs.readFileSync(cli.manifestPath, 'utf8');
  } else {
    process.stderr.write(
      'Usage: opencode-parallel.mjs --manifest <batch.json> [--session <cid>] [--concurrency 1..4] [--idle-timeout-sec <n>] [--max-wall-sec <n>] [--force]\n'
    );
    process.exit(2);
  }
  const manifest = JSON.parse(raw);
  const summary = await runBatch(manifest, {
    concurrency: cli.concurrency,
    force: cli.force,
    sessionId: cli.sessionId,
    idleTimeoutMs: cli.idleTimeoutMs,
    maxWallMs: cli.maxWallMs,
    timeoutMs: cli.timeoutMs,
  });
  if (summary.blocked) {
    process.stderr.write(`${summary.message}\n`);
    process.exit(3);
  }
  for (const r of summary.results) {
    process.stdout.write(
      `${r.status.padEnd(18)} ${(r.durationMs / 1000).toFixed(1).padStart(6)}s  ${r.name}  (${r.logPath})\n`
    );
  }
  process.stdout.write(
    `SUMMARY: ${summary.passed}/${summary.total} ok | wall=${(summary.wallMs / 1000).toFixed(1)}s | concurrency=${summary.concurrency}${summary.rateLimitTripped ? ' | QUOTA_429' : ''}\n`
  );
  process.exit(summary.ok ? 0 : 1);
}
