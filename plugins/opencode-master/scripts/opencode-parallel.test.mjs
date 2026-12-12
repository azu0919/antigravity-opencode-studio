import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  runBatch,
  buildOpenCodeArgs,
  resolveJobModel,
  defaultSpawnRunner,
  parseCliArgs,
  DEFAULT_IDLE_TIMEOUT_MS,
  DEFAULT_MAX_WALL_MS,
} from './opencode-parallel.mjs';

function makeTmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'opencode-parallel-test-'));
}

test('enforces concurrency cap, runs truly in parallel, and resets state.json to idle', async () => {
  const dir = makeTmpDir();
  const logDir = path.join(dir, 'logs');
  try {
    let inFlight = 0;
    let maxInFlight = 0;
    let sawCollabState = false;
    let sawLiveJobsSnapshot = false;

    const summary = await runBatch(
      {
        task: 'Multi-repo test',
        concurrency: 3,
        model: 'google-ai-plan/gemini-4-neon#low',
        jobs: Array.from({ length: 6 }, (_, i) => ({ name: `repo-${i + 1}`, cwd: dir })),
      },
      {
        stateDir: dir,
        logDir,
        registerSignals: false,
        runner: async () => {
          inFlight += 1;
          if (inFlight > maxInFlight) maxInFlight = inFlight;
          const st = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
          if (st.status === 'collab') sawCollabState = true;
          if (Array.isArray(st.jobs) && st.jobs.length === 6 && st.jobs.some((j) => j.status === 'running') && st.jobs.some((j) => j.status === 'queued')) {
            sawLiveJobsSnapshot = true;
          }
          await new Promise((r) => setTimeout(r, 35));
          inFlight -= 1;
          return { code: 0, durationMs: 35, rateLimited: false, timedOut: false, tail: 'ok' };
        },
      }
    );

    assert.equal(summary.ok, true);
    assert.equal(summary.passed, 6);
    assert.equal(maxInFlight, 3);
    assert.equal(sawCollabState, true);
    assert.equal(sawLiveJobsSnapshot, true);
    const finalState = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
    assert.equal(finalState.status, 'idle');
    assert.equal(finalState.lastError, null);
    assert.equal(finalState.jobs.every((j) => j.status === 'ok'), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('trips 429 circuit breaker, skips queued jobs, and records quota_429 in state.json', async () => {
  const dir = makeTmpDir();
  const logDir = path.join(dir, 'logs');
  try {
    let executed = 0;
    const summary = await runBatch(
      {
        concurrency: 1,
        jobs: [{ name: 'a', cwd: dir }, { name: 'b', cwd: dir }, { name: 'c', cwd: dir }],
      },
      {
        stateDir: dir,
        logDir,
        registerSignals: false,
        runner: async () => {
          executed += 1;
          return { code: 1, durationMs: 10, rateLimited: true, timedOut: false, tail: 'HTTP 429 Too Many Requests' };
        },
      }
    );

    assert.equal(summary.ok, false);
    assert.equal(summary.rateLimitTripped, true);
    assert.equal(executed, 1);
    assert.equal(summary.results[0].status, 'quota_429');
    assert.equal(summary.results[1].status, 'skipped_quota_429');
    assert.equal(summary.results[2].status, 'skipped_quota_429');
    const finalState = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
    assert.equal(finalState.lastError, 'quota_429');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('respects enabled=off toggle and blocks non-google-ai-plan models', async () => {
  const dir = makeTmpDir();
  try {
    fs.writeFileSync(path.join(dir, 'enabled'), 'off\n', 'utf8');
    const blocked = await runBatch({ jobs: [{ name: 'x', cwd: dir }] }, { stateDir: dir, registerSignals: false });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.blocked, 'disabled');

    await assert.rejects(
      () =>
        runBatch(
          { jobs: [{ name: 'bad', cwd: dir, model: 'opencode/deepseek-v4.1-flash-free' }] },
          { stateDir: dir, force: true, registerSignals: false }
        ),
      /non-Ultra model/
    );

    const args = buildOpenCodeArgs({ brief: '/tmp/b.md', worktree: 'feat-1', archived: true, prompt: 'Do X' });
    assert.ok(args.includes('--worktree=feat-1'));
    assert.ok(args.includes('--archived'));
    assert.ok(!args.includes('--standalone'));

    // Reads ~/.gemini/cache/opencode-master/model dynamically when manifest omits model
    fs.writeFileSync(path.join(dir, 'enabled'), 'on\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'model'), 'google-ai-plan/gemini-4-carbon#high\n', 'utf8');
    let seenArgs = null;
    const dynRes = await runBatch(
      { jobs: [{ name: 'dyn', cwd: dir }] },
      {
        stateDir: dir,
        logDir: path.join(dir, 'logs-dyn'),
        registerSignals: false,
        runner: async ({ args: a }) => {
          seenArgs = a;
          return { code: 0, durationMs: 5, rateLimited: false, timedOut: false, tail: 'ok' };
        },
      }
    );
    assert.equal(dynRes.ok, true);
    assert.ok(seenArgs.includes('google-ai-plan/gemini-4-carbon#high'));

    // Per-conversation session isolation: enabled, model, state.json, and [cid:...] title tag
    const cidA = 'aaaaaaaa-1111-2222-3333-444444444444';
    const cidB = 'bbbbbbbb-1111-2222-3333-444444444444';
    fs.mkdirSync(path.join(dir, 'sessions', cidA), { recursive: true });
    fs.mkdirSync(path.join(dir, 'sessions', cidB), { recursive: true });
    fs.writeFileSync(path.join(dir, 'sessions', cidA, 'enabled'), 'off\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'sessions', cidB, 'enabled'), 'on\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'sessions', cidB, 'model'), 'google-ai-plan/gemini-4-hydrogen#medium\n', 'utf8');

    const blockedA = await runBatch({ jobs: [{ name: 'only-a', cwd: dir }] }, { stateDir: dir, sessionId: cidA, registerSignals: false });
    assert.equal(blockedA.ok, false);
    assert.equal(blockedA.blocked, 'disabled');

    let argsB = null;
    const okB = await runBatch(
      { jobs: [{ name: 'game-b', cwd: dir, title: 'Fix B' }] },
      {
        stateDir: dir,
        sessionId: cidB,
        logDir: path.join(dir, 'logs-b'),
        registerSignals: false,
        runner: async ({ args: a }) => {
          argsB = a;
          return { code: 0, durationMs: 5, rateLimited: false, timedOut: false, tail: 'ok' };
        },
      }
    );
    assert.equal(okB.ok, true);
    assert.ok(argsB.includes('google-ai-plan/gemini-4-hydrogen#medium'));
    const titleIdx = argsB.indexOf('--title');
    assert.ok(titleIdx >= 0 && argsB[titleIdx + 1].includes('[cid:bbbbbbbb]'));
    const stB = JSON.parse(fs.readFileSync(path.join(dir, 'sessions', cidB, 'state.json'), 'utf8'));
    assert.equal(stB.conversationId, cidB);
    assert.equal(stB.status, 'idle');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('idle timeout keeps active stdout workers alive past idleTimeoutMs and terminates silent stalls', async () => {
  assert.equal(DEFAULT_IDLE_TIMEOUT_MS, 240_000);
  assert.equal(DEFAULT_MAX_WALL_MS, 1_800_000);
  const cli = parseCliArgs(['--manifest', 'b.json', '--idle-timeout-sec', '180', '--max-wall-sec=900', '--timeout-sec', '600']);
  assert.equal(cli.idleTimeoutMs, 180_000);
  assert.equal(cli.maxWallMs, 900_000);
  assert.equal(cli.timeoutMs, 600_000);

  const dir = makeTmpDir();
  try {
    // 1. Active periodic stdout chunks exceed idleTimeoutMs (180ms) and still succeed
    const activeScript = 'let n = 0; const t = setInterval(() => { console.log("tick-" + (++n)); if (n >= 6) { clearInterval(t); process.exit(0); } }, 50);';
    const activeRes = await runBatch(
      { jobs: [{ name: 'active-job', cwd: dir }] },
      {
        stateDir: dir,
        logDir: path.join(dir, 'logs-active'),
        idleTimeoutMs: 180,
        maxWallMs: 5000,
        registerSignals: false,
        runner: (ctx) =>
          defaultSpawnRunner({
            ...ctx,
            bin: process.execPath,
            args: ['-e', activeScript],
          }),
      }
    );
    assert.equal(activeRes.ok, true);
    assert.equal(activeRes.results[0].status, 'ok');
    assert.equal(activeRes.results[0].code, 0);
    assert.equal(activeRes.results[0].error, '');
    assert.ok(activeRes.results[0].durationMs >= 220, `expected durationMs >= 220, got ${activeRes.results[0].durationMs}`);

    // 2. Silent stall exceeding idleTimeoutMs terminates with error: 'idle_timeout'
    let stallOutcome = null;
    const stallRes = await runBatch(
      { jobs: [{ name: 'stalled-job', cwd: dir }] },
      {
        stateDir: dir,
        logDir: path.join(dir, 'logs-stall'),
        idleTimeoutMs: 120,
        maxWallMs: 5000,
        registerSignals: false,
        runner: async (ctx) => {
          stallOutcome = await defaultSpawnRunner({
            ...ctx,
            bin: process.execPath,
            args: ['-e', 'setTimeout(() => {}, 5000)'],
          });
          return stallOutcome;
        },
      }
    );
    assert.equal(stallRes.ok, false);
    assert.equal(stallOutcome.idleTimedOut, true);
    assert.equal(stallOutcome.error, 'idle_timeout');
    assert.equal(stallRes.results[0].status, 'idle_timeout');
    assert.equal(stallRes.results[0].error, 'idle_timeout');
    assert.equal(stallRes.results[0].code, 124);
    assert.ok(stallRes.results[0].durationMs < 2000, `expected quick idle cutoff, got ${stallRes.results[0].durationMs}ms`);

    // 3. Safety wall ceiling terminates even when output is active
    let wallOutcome = null;
    const wallRes = await runBatch(
      { jobs: [{ name: 'wall-job', cwd: dir }] },
      {
        stateDir: dir,
        logDir: path.join(dir, 'logs-wall'),
        idleTimeoutMs: 2000,
        maxWallMs: 160,
        registerSignals: false,
        runner: async (ctx) => {
          wallOutcome = await defaultSpawnRunner({
            ...ctx,
            bin: process.execPath,
            args: ['-e', 'setInterval(() => console.log("alive"), 30);'],
          });
          return wallOutcome;
        },
      }
    );
    assert.equal(wallRes.ok, false);
    assert.equal(wallOutcome.idleTimedOut, false);
    assert.equal(wallOutcome.timedOut, true);
    assert.equal(wallOutcome.error, 'timeout');
    assert.equal(wallRes.results[0].status, 'timeout');
    assert.equal(wallRes.results[0].error, 'timeout');
    assert.equal(wallRes.results[0].code, 124);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('resolveJobModel derives effort tiers, preserves explicit model, and rejects non-Ultra models', async () => {
  assert.equal(resolveJobModel({ tier: 'fast' }, 'google-ai-plan/gemini-4-neon#xhigh'), 'google-ai-plan/gemini-4-neon#medium');
  assert.equal(resolveJobModel({ tier: 'high' }, 'google-ai-plan/gemini-4-neon#xhigh'), 'google-ai-plan/gemini-4-neon#high');
  assert.equal(resolveJobModel({ tier: 'xhigh' }, 'google-ai-plan/gemini-4-hydrogen#low'), 'google-ai-plan/gemini-4-hydrogen#xhigh');
  assert.equal(resolveJobModel({ tier: 'high' }, 'google-ai-plan/gemini-4-carbon'), 'google-ai-plan/gemini-4-carbon#high');
  assert.equal(resolveJobModel({ effort: 'low' }, 'google-ai-plan/gemini-4-neon#xhigh'), 'google-ai-plan/gemini-4-neon#low');
  assert.equal(
    resolveJobModel({ model: ' google-ai-plan/gemini-4-carbon#low ', tier: 'fast' }, 'google-ai-plan/gemini-4-neon#xhigh'),
    'google-ai-plan/gemini-4-carbon#low'
  );
  assert.equal(resolveJobModel({ tier: 'high' }, 'google-ai-plan/gemini-3-flash'), 'google-ai-plan/gemini-3-flash');
  assert.equal(resolveJobModel({}, 'google-ai-plan/gemini-4-neon#xhigh'), 'google-ai-plan/gemini-4-neon#xhigh');

  const tieredArgs = buildOpenCodeArgs({ tier: 'high', prompt: 'Do UI' }, 'google-ai-plan/gemini-4-neon#xhigh');
  assert.equal(tieredArgs[tieredArgs.indexOf('-m') + 1], 'google-ai-plan/gemini-4-neon#high');

  const dir = makeTmpDir();
  try {
    const seenModels = {};
    const summary = await runBatch(
      {
        model: 'google-ai-plan/gemini-4-neon#xhigh',
        jobs: [
          { name: 'ui', cwd: dir, tier: 'high' },
          { name: 'docs', cwd: dir, tier: 'fast' },
          { name: 'core', cwd: dir, tier: 'xhigh' },
          { name: 'custom', cwd: dir, tier: 'fast', model: 'google-ai-plan/gemini-4-carbon#low' },
        ],
      },
      {
        stateDir: dir,
        logDir: path.join(dir, 'logs-tier'),
        registerSignals: false,
        runner: async ({ job, args }) => {
          seenModels[job.name] = args[args.indexOf('-m') + 1];
          return { code: 0, durationMs: 5, rateLimited: false, timedOut: false, tail: 'ok' };
        },
      }
    );
    assert.equal(summary.ok, true);
    assert.deepEqual(seenModels, {
      ui: 'google-ai-plan/gemini-4-neon#high',
      docs: 'google-ai-plan/gemini-4-neon#medium',
      core: 'google-ai-plan/gemini-4-neon#xhigh',
      custom: 'google-ai-plan/gemini-4-carbon#low',
    });

    await assert.rejects(
      () =>
        runBatch(
          { jobs: [{ name: 'bad-explicit', cwd: dir, tier: 'high', model: 'openai/gpt-5' }] },
          { stateDir: dir, force: true, registerSignals: false }
        ),
      /non-Ultra model/
    );

    await assert.rejects(
      () =>
        runBatch(
          { model: 'openai/gpt-5', jobs: [{ name: 'bad-default', cwd: dir, tier: 'high' }] },
          { stateDir: dir, force: true, registerSignals: false }
        ),
      /non-Ultra model/
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('writes running job pid into state.json jobs[] and clears it on completion', async () => {
  const dir = makeTmpDir();
  const statePath = path.join(dir, 'state.json');
  try {
    let spawnedPid = null;
    let recordedPidWhileRunning = null;
    let recordedStatusWhileRunning = null;

    const summary = await runBatch(
      { jobs: [{ name: 'pid-job', cwd: dir }] },
      {
        stateDir: dir,
        logDir: path.join(dir, 'logs-pid'),
        registerSignals: false,
        runner: (ctx) =>
          defaultSpawnRunner({
            ...ctx,
            bin: process.execPath,
            args: ['-e', 'setTimeout(() => process.exit(0), 80);'],
            onChild: (child) => {
              ctx.onChild(child);
              spawnedPid = child.pid;
              const liveState = JSON.parse(fs.readFileSync(statePath, 'utf8'));
              recordedPidWhileRunning = liveState.jobs?.[0]?.pid ?? null;
              recordedStatusWhileRunning = liveState.jobs?.[0]?.status ?? null;
            },
          }),
      }
    );

    assert.equal(summary.ok, true);
    assert.ok(Number.isSafeInteger(spawnedPid) && spawnedPid > 0);
    assert.equal(recordedStatusWhileRunning, 'running');
    assert.equal(recordedPidWhileRunning, spawnedPid);

    const finalState = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    assert.equal(finalState.status, 'idle');
    assert.equal(finalState.pid, null);
    assert.equal(finalState.jobs[0].status, 'ok');
    assert.equal(finalState.jobs[0].pid, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
