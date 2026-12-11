import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runBatch, buildOpenCodeArgs } from './opencode-parallel.mjs';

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
