import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  resolveOpenCodeBinary,
  readOpenCodeEnabled,
  writeOpenCodeEnabled,
  readOpenCodeModel,
  writeOpenCodeModel,
  normalizeModelSelection,
  readOpenCodeState,
  parseOpenCodeStatsJson,
  parseLatestPartActivity,
  parseStreamPart,
  mergeOpenCodeTasks,
  createOpenCodeStudioService,
  handleOpenCodeStudioBinding,
} from './opencode-studio-rpc.mjs';

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'prism-oc-studio-test-'));
}

test('readOpenCodeEnabled defaults to true and writeOpenCodeEnabled persists atomically', () => {
  const dir = makeTempDir();
  try {
    const nested = path.join(dir, 'nested-state');
    assert.equal(readOpenCodeEnabled(nested), true);

    assert.equal(writeOpenCodeEnabled(false, nested), false);
    assert.equal(readOpenCodeEnabled(nested), false);
    assert.equal(fs.readFileSync(path.join(nested, 'enabled'), 'utf8').trim(), 'off');

    assert.equal(writeOpenCodeEnabled(true, nested), true);
    assert.equal(readOpenCodeEnabled(nested), true);
    assert.equal(fs.readFileSync(path.join(nested, 'enabled'), 'utf8').trim(), 'on');

    const leftovers = fs.readdirSync(nested).filter((f) => f.endsWith('.tmp'));
    assert.deepEqual(leftovers, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('readOpenCodeState parses valid JSON and ignores invalid or >64KB files', () => {
  const dir = makeTempDir();
  try {
    assert.equal(readOpenCodeState(dir), null);

    fs.writeFileSync(path.join(dir, 'state.json'), '{bad json', 'utf8');
    assert.equal(readOpenCodeState(dir), null);

    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ pad: 'x'.repeat(70000) }), 'utf8');
    assert.equal(readOpenCodeState(dir), null);

    const now = Date.now();
    fs.writeFileSync(
      path.join(dir, 'state.json'),
      JSON.stringify({
        status: 'Collab',
        task: 'Implement Ch27\nwidget',
        model: 'google-ai-plan/gemini-4-neon',
        branch: 'main',
        startedAt: now - 5000,
        pid: 43210,
        lastError: '',
        updatedAt: now,
      }),
      'utf8'
    );
    const st = readOpenCodeState(dir);
    assert.equal(st.status, 'collab');
    assert.equal(st.task, 'Implement Ch27 widget');
    assert.equal(st.model, 'google-ai-plan/gemini-4-neon');
    assert.equal(st.branch, 'main');
    assert.equal(st.pid, 43210);
    assert.equal(st.startedAt, now - 5000);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('resolveOpenCodeBinary checks known paths in priority order', () => {
  const fakeHome = '/Users/tester';
  assert.equal(
    resolveOpenCodeBinary({
      homedir: () => fakeHome,
      existsSync: (p) => p === '/opt/homebrew/bin/opencode',
    }),
    '/opt/homebrew/bin/opencode'
  );
  assert.equal(
    resolveOpenCodeBinary({
      homedir: () => fakeHome,
      existsSync: (p) => p === path.join(fakeHome, '.local', 'bin', 'opencode'),
    }),
    path.join(fakeHome, '.local', 'bin', 'opencode')
  );
  assert.equal(
    resolveOpenCodeBinary({
      homedir: () => fakeHome,
      existsSync: () => false,
    }),
    'opencode'
  );
});

test('parseOpenCodeStatsJson sums google-ai-plan models and falls back to top-level tokens', () => {
  const arrayStats = {
    sessions: 3,
    prompts: 9,
    steps: 24,
    tokens: { input: 999999, output: 1, reasoning: 0, cache: { read: 0, write: 0 } },
    models: [
      {
        model: { id: 'gemini-4-neon', providerID: 'google-ai-plan' },
        tokens: { input: 1000, output: 200, reasoning: 300, cache: { read: 3000, write: 50 } },
      },
      {
        model: { id: 'gemini-3.5-flash-lite', providerID: 'google-ai-plan' },
        tokens: { input: 500, output: 100, reasoning: 0, cache: { read: 500, write: 0 } },
      },
      {
        model: { id: 'other-model', providerID: 'other-provider' },
        tokens: { input: 88888, output: 888, reasoning: 0, cache: { read: 0, write: 0 } },
      },
    ],
  };
  const parsed = parseOpenCodeStatsJson(arrayStats);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.input, 1500);
  assert.equal(parsed.output, 300);
  assert.equal(parsed.reasoning, 300);
  assert.equal(parsed.cacheRead, 3500);
  assert.equal(parsed.cacheWrite, 50);
  assert.equal(parsed.totalTokens, 5650);
  assert.equal(parsed.cacheHitPct, Math.round((3500 / (1500 + 3500)) * 100));

  const fallbackStats = {
    tokens: { input: 200, output: 50, reasoning: 10, cache: { read: 800, write: 0 } },
    models: [{ model: { id: 'other', providerID: 'anthropic' }, tokens: { input: 10 } }],
  };
  const fb = parseOpenCodeStatsJson(JSON.stringify(fallbackStats));
  assert.equal(fb.totalTokens, 1060);
  assert.equal(fb.cacheHitPct, 80);
});

test('fail-safe process liveness handles live PID, dead stale PID, pgrep fallback, and no-PID TTL', async () => {
  const dir = makeTempDir();
  try {
    let clock = 1_700_000_000_000;
    let pgrepStdout = '';
    let pgrepCalls = 0;
    const alivePids = new Set([5555]);

    const svc = createOpenCodeStudioService({
      stateDir: dir,
      now: () => clock,
      currentPid: 9999,
      isPidAlive: (pid) => alivePids.has(pid),
      execFile: async (bin) => {
        if (bin === 'pgrep') {
          pgrepCalls += 1;
          if (!pgrepStdout) {
            const err = new Error('no match');
            err.code = 1;
            throw err;
          }
          return { stdout: pgrepStdout, stderr: '' };
        }
        return {
          stdout: JSON.stringify({
            tokens: { input: 1000, output: 200, reasoning: 0, cache: { read: 3000, write: 0 } },
          }),
          stderr: '',
        };
      },
    });

    // 1. Live PID -> running collab
    fs.writeFileSync(
      path.join(dir, 'state.json'),
      JSON.stringify({ status: 'collab', pid: 5555, task: 'Build UI', startedAt: clock - 4000, updatedAt: clock }),
      'utf8'
    );
    let status = await svc.getStatus();
    assert.equal(status.opencodeRunning, true);
    assert.equal(status.stateStatus, 'collab');
    assert.equal(status.task, 'Build UI');
    assert.equal(status.startedAt, clock - 4000);
    assert.equal(pgrepCalls, 0);

    // 2. Dead PID & no pgrep match -> stale, not running
    alivePids.clear();
    status = await svc.getStatus();
    assert.equal(status.opencodeRunning, false);
    assert.equal(status.stateStatus, '');
    assert.equal(status.task, '');
    assert.equal(pgrepCalls, 1);

    // 3. pgrep cache stays warm within 2s, then refreshes after 2s and ignores currentPid
    pgrepStdout = '9999\n7777\n';
    status = await svc.getStatus();
    assert.equal(status.opencodeRunning, false);
    assert.equal(pgrepCalls, 1);

    clock += 2500;
    status = await svc.getStatus();
    assert.equal(status.opencodeRunning, true);
    assert.equal(status.stateStatus, '');
    assert.equal(pgrepCalls, 2);

    // 4. pgrep returning only currentPid counts as not running
    clock += 2500;
    pgrepStdout = '9999\n';
    fs.unlinkSync(path.join(dir, 'state.json'));
    status = await svc.getStatus();
    assert.equal(status.opencodeRunning, false);

    // 5. No-PID state accepted only within 15s
    pgrepStdout = '';
    clock += 2500;
    fs.writeFileSync(
      path.join(dir, 'state.json'),
      JSON.stringify({ status: 'running', task: 'Quick task', startedAt: clock - 2000, updatedAt: clock - 5000 }),
      'utf8'
    );
    status = await svc.getStatus();
    assert.equal(status.opencodeRunning, true);
    assert.equal(status.task, 'Quick task');

    // Expire beyond 15s
    clock += 12000;
    status = await svc.getStatus();
    assert.equal(status.opencodeRunning, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('quota fetcher respects 20s idle / 5s running TTL, deduplicates concurrent calls, and flags quota_429', async () => {
  const dir = makeTempDir();
  try {
    let clock = 1_700_000_000_000;
    let statsCalls = 0;
    let releaseStats;

    const svc = createOpenCodeStudioService({
      stateDir: dir,
      now: () => clock,
      isPidAlive: () => true,
      execFile: async (bin) => {
        if (bin === 'pgrep') throw new Error('no match');
        statsCalls += 1;
        await new Promise((resolve) => {
          releaseStats = resolve;
          if (statsCalls > 1) resolve();
        });
        return {
          stdout: JSON.stringify({
            models: [
              {
                model: { id: 'gemini-4-neon', providerID: 'google-ai-plan' },
                tokens: { input: 1000 * statsCalls, output: 500, reasoning: 0, cache: { read: 2000, write: 0 } },
              },
            ],
          }),
          stderr: '',
        };
      },
    });

    // Deduplicate concurrent in-flight quota calls
    const p1 = svc.getStatus();
    const p2 = svc.getStatus();
    await new Promise((r) => setImmediate(r));
    releaseStats();
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(statsCalls, 1);
    assert.equal(r1.quota.totalTokens, 3500);
    assert.equal(r2.quota.totalTokens, 3500);

    // Within 20s idle TTL -> cached
    clock += 10000;
    await svc.getStatus();
    assert.equal(statsCalls, 1);

    // Past 20s idle TTL -> refreshed
    clock += 11000;
    const r3 = await svc.getStatus();
    assert.equal(statsCalls, 2);
    assert.equal(r3.quota.totalTokens, 4500);

    // Running uses 5s TTL + quota_429 detection within 30 minutes
    fs.writeFileSync(
      path.join(dir, 'state.json'),
      JSON.stringify({ status: 'running', pid: 1234, lastError: 'quota_429', updatedAt: clock }),
      'utf8'
    );
    clock += 6000;
    const r4 = await svc.getStatus();
    assert.equal(statsCalls, 3);
    assert.equal(r4.quota.quotaLimited, true);

    // After 31 minutes, quota_429 expires
    clock += 31 * 60 * 1000;
    const r5 = await svc.getStatus();
    assert.equal(r5.quota.quotaLimited, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('handleOpenCodeStudioBinding enforces security checks and broadcasts set-enabled to peer windows', async () => {
  const dir = makeTempDir();
  try {
    const svc = createOpenCodeStudioService({
      stateDir: dir,
      isPidAlive: () => false,
      execFile: async (bin) => {
        if (bin === 'pgrep') throw new Error('none');
        return { stdout: JSON.stringify({ tokens: { input: 100, output: 50, cache: { read: 200, write: 0 } } }) };
      },
    });

    const evals = [];
    const sendFireAndForgetEval = async (session, expr, ctxId) => {
      evals.push({ sessionId: session.id, expr, ctxId });
    };
    const entryA = { session: { id: 'A', closed: false }, sidebarDocument: 1 };
    const entryB = { session: { id: 'B', closed: false }, sidebarDocument: 1 };
    const entrySkipped = { session: { id: 'C', closed: false }, opencodeStudioSkipped: true };
    const rpc = {
      getCdp: () => ({ readConfig: () => ({ opencodeStudio: 'on' }), shouldEnableOpenCodeStudio: () => true }),
      sessionRegistry: { sessions: new Map([['A', entryA], ['B', entryB], ['C', entrySkipped]]) },
    };

    // Untrusted context rejected
    const untrusted = await handleOpenCodeStudioBinding(
      rpc,
      entryA,
      JSON.stringify({ id: 1, action: 'get-status' }),
      10,
      { isTrustedHostContext: () => false, sendFireAndForgetEval, service: svc }
    );
    assert.equal(untrusted, undefined);
    assert.equal(evals.length, 0);

    // Oversize payload rejected
    const oversize = await handleOpenCodeStudioBinding(
      rpc,
      entryA,
      JSON.stringify({ id: 2, action: 'get-status', pad: 'a'.repeat(17000) }),
      10,
      { isTrustedHostContext: () => true, sendFireAndForgetEval, service: svc }
    );
    assert.equal(oversize, undefined);

    // Unknown action returns error
    const badAct = await handleOpenCodeStudioBinding(
      rpc,
      entryA,
      JSON.stringify({ id: 3, action: 'delete-everything' }),
      10,
      { isTrustedHostContext: () => true, sendFireAndForgetEval, service: svc }
    );
    assert.equal(badAct.ok, false);
    assert.match(badAct.error, /Unknown opencode studio action/);

    // Valid set-enabled writes file & broadcasts to peer window B only (not A or skipped C)
    evals.length = 0;
    const setRes = await handleOpenCodeStudioBinding(
      rpc,
      entryA,
      JSON.stringify({ id: 4, action: 'set-enabled', payload: { enabled: false } }),
      10,
      {
        isTrustedHostContext: () => true,
        resolveTrustedBroadcastContextId: (other) => ({ ok: true, contextId: other.session.id === 'B' ? 20 : 30 }),
        sendFireAndForgetEval,
        service: svc,
      }
    );
    assert.equal(setRes.ok, true);
    assert.equal(setRes.enabled, false);
    assert.equal(readOpenCodeEnabled(dir), false);

    assert.equal(evals.length, 2);
    assert.equal(evals[0].sessionId, 'A');
    assert.match(evals[0].expr, /__agPrismOpenCodeStudioResolve/);
    assert.equal(evals[1].sessionId, 'B');
    assert.equal(evals[1].ctxId, 20);
    assert.match(evals[1].expr, /__agPrismOpenCodeStudio\?\.applyExternalUpdate\?\.\(\{"enabled":false\}\)/);

    // Valid set-model persists atomically & broadcasts to peer window B
    evals.length = 0;
    const modelRes = await handleOpenCodeStudioBinding(
      rpc,
      entryA,
      JSON.stringify({ id: 5, action: 'set-model', payload: { modelId: 'gemini-4-hydrogen', effort: 'high' } }),
      10,
      {
        isTrustedHostContext: () => true,
        resolveTrustedBroadcastContextId: (other) => ({ ok: true, contextId: other.session.id === 'B' ? 20 : 30 }),
        sendFireAndForgetEval,
        service: svc,
      }
    );
    assert.equal(modelRes.ok, true);
    assert.equal(modelRes.selectedModel.spec, 'google-ai-plan/gemini-4-hydrogen#high');
    assert.equal(readOpenCodeModel(dir).spec, 'google-ai-plan/gemini-4-hydrogen#high');
    assert.equal(evals.length, 2);
    assert.match(evals[1].expr, /gemini-4-hydrogen#high/);

    // Invalid model rejected cleanly
    const badModel = await handleOpenCodeStudioBinding(
      rpc,
      entryA,
      JSON.stringify({ id: 6, action: 'set-model', payload: { modelId: 'deepseek-free', effort: 'low' } }),
      10,
      { isTrustedHostContext: () => true, sendFireAndForgetEval, service: svc }
    );
    assert.equal(badModel.ok, false);
    assert.equal(badModel.error, 'invalid_model_spec');

    // Flash-lite strips effort suffix cleanly
    const flashNorm = normalizeModelSelection({ modelId: 'gemini-3.5-flash-lite', effort: 'xhigh' });
    assert.deepEqual(flashNorm, { modelId: 'gemini-3.5-flash-lite', effort: '', spec: 'google-ai-plan/gemini-3.5-flash-lite' });
    assert.deepEqual(writeOpenCodeModel({ modelId: 'gemini-3.5-flash-lite' }, dir), flashNorm);
    assert.equal(readOpenCodeModel(dir).spec, 'google-ai-plan/gemini-3.5-flash-lite');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test('parseLatestPartActivity parses reasoning, tool variants, text, truncated JSON, secrets, and empty input', () => {
  // Empty / malformed input
  assert.deepEqual(parseLatestPartActivity(null), { phase: '启动中', phaseKind: 'starting', detail: '' });
  assert.deepEqual(parseLatestPartActivity(''), { phase: '启动中', phaseKind: 'starting', detail: '' });
  assert.deepEqual(parseLatestPartActivity('unknown::{}'), { phase: '启动中', phaseKind: 'starting', detail: '' });

  // Reasoning (strips ** markdown markers, grabs first non-empty line)
  const r = parseLatestPartActivity('reasoning::' + JSON.stringify({
    text: '\n**Analyzing OpenCode Studio RPC**\nChecking SQLite schema details',
  }));
  assert.equal(r.phase, '深度思考中');
  assert.equal(r.phaseKind, 'thinking');
  assert.equal(r.detail, 'Analyzing OpenCode Studio RPC');

  // Tool: apply_edits
  const tApply = parseLatestPartActivity('tool::' + JSON.stringify({
    tool: 'execute',
    state: { input: { code: "await tools['agy-fast'].apply_edits({ edits: [{ path: 'src/daemon/opencode-studio-rpc.mjs' }] })" } },
  }));
  assert.equal(tApply.phase, '批量改代码');
  assert.equal(tApply.phaseKind, 'edit');
  assert.equal(tApply.detail, 'src/daemon/opencode-studio-rpc.mjs');

  // Tool: batch_search
  const tSearch = parseLatestPartActivity('tool::' + JSON.stringify({
    name: 'execute',
    input: { code: "await tools['agy-fast'].batch_search({ queries: [{ pattern: 'mergeOpenCodeTasks' }] })" },
  }));
  assert.equal(tSearch.phase, '批量搜代码');
  assert.equal(tSearch.phaseKind, 'read');
  assert.equal(tSearch.detail, 'mergeOpenCodeTasks');

  // Tool: quick_outline / read_slices
  const tSlices = parseLatestPartActivity('tool::' + JSON.stringify({
    name: 'execute',
    input: { code: "await tools['agy-fast'].read_slices({ lineRanges: ['src/app.js:10-40'] })" },
  }));
  assert.equal(tSlices.phase, '读代码结构');
  assert.equal(tSlices.phaseKind, 'read');
  assert.equal(tSlices.detail, 'src/app.js:10-40');

  // Tool: run_checks
  const tChecks = parseLatestPartActivity('tool::' + JSON.stringify({
    name: 'execute',
    input: { code: "await tools['agy-fast'].run_checks({ commands: [{ command: 'node --test src/a.test.mjs' }] })" },
  }));
  assert.equal(tChecks.phase, '跑校验测试');
  assert.equal(tChecks.phaseKind, 'test');
  assert.equal(tChecks.detail, 'node --test src/a.test.mjs');

  // Tool: bash (also verifies secret redaction)
  const tBash = parseLatestPartActivity('tool::' + JSON.stringify({
    tool: 'bash',
    state: { input: { command: 'curl -H "Authorization: Bearer secret-token-123456" https://example.com' } },
  }));
  assert.equal(tBash.phase, '执行命令');
  assert.equal(tBash.phaseKind, 'test');
  assert.doesNotMatch(tBash.detail, /secret-token-123456/);

  // Text summary (2-3 lines, collapses blank lines)
  const txt = parseLatestPartActivity('text::' + JSON.stringify({
    text: '\n已完成 RPC 更新\n\n通过 10/10 单元测试\n\n构建体积 48KB\n第四行应截断',
  }));
  assert.equal(txt.phase, '输出总结');
  assert.equal(txt.phaseKind, 'text');
  assert.equal(txt.detail, '已完成 RPC 更新\n通过 10/10 单元测试\n构建体积 48KB');

  // Truncated JSON at 600 chars fallback
  const truncReasoning = 'reasoning::{"text":"**Truncated thinking header**\\nMore text cut off mid-stream without closing quote';
  const rTrunc = parseLatestPartActivity(truncReasoning);
  assert.equal(rTrunc.phase, '深度思考中');
  assert.equal(rTrunc.phaseKind, 'thinking');
  assert.equal(rTrunc.detail, 'Truncated thinking header');

  const truncTool = 'tool::{"tool":"execute","state":{"input":{"code":"await tools[\'agy-fast\'].apply_edits({ edits: [{ path: \'vendor/client.js\'';
  const tTrunc = parseLatestPartActivity(truncTool);
  assert.equal(tTrunc.phase, '批量改代码');
  assert.equal(tTrunc.phaseKind, 'edit');
  assert.equal(tTrunc.detail, 'vendor/client.js');
});

test('mergeOpenCodeTasks deduplicates state.jobs + db sessions, preserves queued, ignores stale busy, and caps recent at 5', () => {
  const dir = makeTempDir();
  try {
    const now = 1_770_000_000_000;
    const rawJobs = [
      {
        name: 'Refactor Prism RPC',
        cwd: '/Users/dev/obsidian-prism/',
        branch: 'feat/live-tasks',
        model: 'google-ai-plan/gemini-4-neon#xhigh',
        status: 'running',
        startedAt: now - 30_000,
      },
      {
        name: 'Queued Build Job',
        cwd: '/Users/dev/demo-app',
        branch: 'main',
        model: 'gemini-4-hydrogen#high',
        status: 'queued',
        startedAt: now - 5_000,
      },
      {
        name: 'Standalone State Job',
        cwd: '/Users/dev/other-repo',
        branch: 'dev',
        model: 'gemini-4-carbon#medium',
        status: 'running',
        startedAt: now - 10_000,
      },
    ];
    // Add extra jobs to verify readOpenCodeState caps jobs at 20
    for (let i = 0; i < 25; i += 1) {
      rawJobs.push({ name: `extra-${i}`, cwd: `/tmp/e-${i}`, status: 'queued' });
    }
    fs.writeFileSync(
      path.join(dir, 'state.json'),
      JSON.stringify({ status: 'running', task: 'Fallback task', pid: process.pid, startedAt: now - 20_000, jobs: rawJobs }),
      'utf8'
    );
    const parsedState = readOpenCodeState(dir);
    assert.equal(parsedState.jobs.length, 20);

    const dbSessions = [
      // Active DB session matching first state.job by normalized directory (generic title enriched by job.name)
      {
        id: 'ses_active_1',
        title: 'New session',
        directory: '/Users/dev/obsidian-prism',
        model: JSON.stringify({ providerID: 'google-ai-plan', modelID: 'gemini-4-neon', variant: 'xhigh' }),
        tokens_input: 1000,
        tokens_output: 500,
        tokens_reasoning: 250,
        tokens_cache_read: 4000,
        time_created: now - 20_000,
        time_updated: now - 2_000,
        time_busy: now - 18_000,
        time_idle: null,
        idle_outcome: null,
        latest_part: 'reasoning::' + JSON.stringify({ text: '**Merging task feed**' }),
      },
      // Stale busy session beyond activeWindowMs (45s) -> must NOT be active
      {
        id: 'ses_stale_busy',
        title: 'Stale Hung Task',
        directory: '/Users/dev/stale-repo',
        model: 'gemini-4-neon',
        tokens_input: 100,
        tokens_output: 50,
        tokens_reasoning: 0,
        tokens_cache_read: 0,
        time_created: now - 200_000,
        time_updated: now - 120_000,
        time_busy: now - 120_000,
        time_idle: null,
        idle_outcome: null,
        latest_part: null,
      },
    ];

    // Add 6 completed/failed sessions to verify DESC sorting and capping to 5
    for (let i = 1; i <= 6; i += 1) {
      dbSessions.push({
        id: `ses_done_${i}`,
        title: `Completed Task ${i}`,
        directory: `/Users/dev/repo-${i}`,
        model: 'gemini-4-neon#high',
        tokens_input: i * 100,
        tokens_output: i * 50,
        tokens_reasoning: 0,
        tokens_cache_read: 0,
        time_created: now - (100_000 + i * 10_000),
        time_updated: now - i * 5_000,
        time_busy: now - (i * 5_000 + 3_000),
        time_idle: now - i * 5_000,
        idle_outcome: i === 2 ? 'error' : 'succeeded',
        latest_part: 'text::' + JSON.stringify({ text: `Summary ${i}` }),
      });
    }

    const merged = mergeOpenCodeTasks({
      state: { ...parsedState, jobs: parsedState.jobs.slice(0, 3) },
      stateValid: true,
      dbSessions,
      now,
      activeWindowMs: 45_000,
    });

    // Deduplicated: 1 enriched DB session + 1 standalone state job = 2 active, sorted oldest startedAt first
    assert.equal(merged.active.length, 2);
    assert.equal(merged.active[0].id, 'ses_active_1');
    assert.equal(merged.active[0].title, 'Refactor Prism RPC');
    assert.equal(merged.active[0].branch, 'feat/live-tasks');
    assert.equal(merged.active[0].startedAt, now - 30_000);
    assert.equal(merged.active[0].model, 'gemini-4-neon#xhigh');
    assert.equal(merged.active[0].totalTokens, 5750);
    assert.equal(merged.active[0].phase, '深度思考中');
    assert.equal(merged.active[1].title, 'Standalone State Job');
    assert.equal(merged.active[1].phase, '执行中');

    // Queued job preserved
    assert.equal(merged.queued.length, 1);
    assert.equal(merged.queued[0].title, 'Queued Build Job');
    assert.equal(merged.queued[0].status, 'queued');
    assert.equal(merged.queued[0].phaseKind, 'queued');

    // Recent sorted by time_updated DESC and capped at 5 (ses_done_1 .. ses_done_5; stale_busy & done_6 excluded by cap)
    assert.equal(merged.recent.length, 5);
    assert.equal(merged.recent[0].id, 'ses_done_1');
    assert.equal(merged.recent[0].status, 'done');
    assert.equal(merged.recent[1].id, 'ses_done_2');
    assert.equal(merged.recent[1].status, 'failed');
    assert.equal(merged.recent[4].id, 'ses_done_5');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('createOpenCodeStudioService SQLite fetcher honors 8s idle / 2s running TTL, todayTokens, SQLITE_BUSY stale fallback, and promotes opencodeRunning', async () => {
  const dir = makeTempDir();
  try {
    const fakeDbPath = path.join(dir, 'opencode.db');
    fs.writeFileSync(fakeDbPath, '', 'utf8');

    let nowMs = 1_770_000_100_000;
    let sqliteCalls = 0;
    let sqliteMode = 'idle'; // 'idle' | 'active' | 'busy_error'

    const mockExecFile = async (bin) => {
      if (bin === 'pgrep') {
        const err = new Error('no process');
        err.code = 1;
        throw err;
      }
      return {
        stdout: JSON.stringify({ totalTokens: 500_000, input: 100_000, output: 50_000, reasoning: 10_000, cacheRead: 340_000 }),
        stderr: '',
      };
    };

    const mockSqliteExecFile = async (bin, args) => {
      sqliteCalls += 1;
      assert.ok(args.includes('-readonly'));
      assert.ok(args.includes('-json'));
      if (sqliteMode === 'busy_error') {
        throw new Error('Error: database is locked (SQLITE_BUSY)');
      }
      if (sqliteMode === 'idle') {
        return {
          stdout: JSON.stringify([
            {
              id: 'ses_recent_1',
              title: 'Done Task',
              directory: '/Users/dev/obsidian-prism',
              model: JSON.stringify({ modelID: 'gemini-4-neon', variant: 'xhigh' }),
              tokens_input: 5000,
              tokens_output: 2000,
              tokens_reasoning: 500,
              tokens_cache_read: 12000,
              time_created: nowMs - 60_000,
              time_updated: nowMs - 30_000,
              time_busy: nowMs - 55_000,
              time_idle: nowMs - 30_000,
              idle_outcome: 'succeeded',
              latest_part: 'text::' + JSON.stringify({ text: 'Done!' }),
              today_tokens: 19500,
            },
          ]),
          stderr: '',
        };
      }
      return {
        stdout: JSON.stringify([
          {
            id: 'ses_live_db',
            title: 'Live Daemon Task',
            directory: '/Users/dev/obsidian-prism',
            model: JSON.stringify({ modelID: 'gemini-4-neon', variant: 'xhigh' }),
            tokens_input: 8000,
            tokens_output: 3000,
            tokens_reasoning: 1000,
            tokens_cache_read: 40000,
            time_created: nowMs - 15_000,
            time_updated: nowMs - 2_000,
            time_busy: nowMs - 12_000,
            time_idle: null,
            idle_outcome: null,
            latest_part: 'tool::' + JSON.stringify({ name: 'execute', input: { code: "tools['agy-fast'].run_checks({ commands: [{ command: 'node --test' }] })" } }),
            today_tokens: 71500,
          },
        ]),
        stderr: '',
      };
    };

    const svc = createOpenCodeStudioService({
      stateDir: dir,
      now: () => nowMs,
      execFile: mockExecFile,
      sqliteExecFile: mockSqliteExecFile,
      dbPath: fakeDbPath,
      sqliteBin: '/usr/bin/sqlite3',
      isPidAlive: () => false,
    });

    // 1) Idle initial poll: queries SQLite, reads todayTokens & recent
    const st1 = await svc.getStatus();
    assert.equal(sqliteCalls, 1);
    assert.equal(st1.opencodeRunning, false);
    assert.equal(st1.tasks.active.length, 0);
    assert.equal(st1.tasks.recent.length, 1);
    assert.equal(st1.tasks.todayTokens, 19500);

    // 2) Within 8s idle TTL (+5s): cached, no new SQLite call
    nowMs += 5_000;
    await svc.getStatus();
    assert.equal(sqliteCalls, 1);

    // 3) Past 8s idle TTL (+4s -> total 9s), DB now has fresh active session -> promotes opencodeRunning!
    sqliteMode = 'active';
    nowMs += 4_000;
    const st2 = await svc.getStatus();
    assert.equal(sqliteCalls, 2);
    assert.equal(st2.opencodeRunning, true);
    assert.equal(st2.startedAt, nowMs - 12_000);
    assert.equal(st2.tasks.active.length, 1);
    assert.equal(st2.tasks.active[0].phase, '跑校验测试');
    assert.equal(st2.tasks.todayTokens, 71500);

    // 4) Running TTL is 2s: within 1.5s -> cached
    nowMs += 1_500;
    await svc.getStatus();
    assert.equal(sqliteCalls, 2);

    // 5) Past 2s running TTL (+1s -> total 2.5s) with SQLITE_BUSY -> returns stale cache safely!
    sqliteMode = 'busy_error';
    nowMs += 1_000;
    const st3 = await svc.getStatus();
    assert.equal(sqliteCalls, 3);
    assert.equal(st3.opencodeRunning, true);
    assert.equal(st3.tasks.stale, true);
    assert.equal(st3.tasks.todayTokens, 71500);
    assert.equal(st3.tasks.active.length, 1);
    assert.equal(st3.tasks.active[0].id, 'ses_live_db');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('per-conversation isolation keeps toggle, model, robot running state, and tasks strictly independent across chats', async () => {
  const dir = makeTempDir();
  try {
    const nowMs = 1_770_000_200_000;
    const cidA = 'aaaaaaaa-1111-4444-8888-111111111111';
    const cidB = 'bbbbbbbb-2222-4444-8888-222222222222';
    const fakeDb = path.join(dir, 'opencode.db');
    fs.writeFileSync(fakeDb, 'db', 'utf8');

    // Global default: enabled=on, neon#xhigh
    writeOpenCodeEnabled(true, dir);
    writeOpenCodeModel({ modelId: 'gemini-4-neon', effort: 'xhigh' }, dir);

    const dbRows = [
      {
        id: 'ses_a_live',
        title: 'Build Snake Share [cid:aaaaaaaa]',
        directory: '/tmp/game-snake',
        model: 'google-ai-plan/gemini-4-neon#xhigh',
        tokens_input: 5000,
        tokens_output: 1000,
        tokens_reasoning: 500,
        tokens_cache_read: 8000,
        time_created: nowMs - 20_000,
        time_updated: nowMs - 2_000,
        time_busy: nowMs - 18_000,
        time_idle: null,
        idle_outcome: null,
        latest_part: 'reasoning::' + JSON.stringify({ text: '**Working on A**' }),
        today_tokens: 20000,
      },
      {
        id: 'ses_b_done',
        title: 'Fix Merge UI [cid:bbbbbbbb]',
        directory: '/tmp/game-merge',
        model: 'google-ai-plan/gemini-4-hydrogen#medium',
        tokens_input: 2000,
        tokens_output: 400,
        tokens_reasoning: 100,
        tokens_cache_read: 3000,
        time_created: nowMs - 90_000,
        time_updated: nowMs - 40_000,
        time_busy: nowMs - 85_000,
        time_idle: nowMs - 40_000,
        idle_outcome: 'succeeded',
        latest_part: 'text::' + JSON.stringify({ text: 'Done B' }),
        today_tokens: 20000,
      },
    ];

    const svc = createOpenCodeStudioService({
      stateDir: dir,
      dbPath: fakeDb,
      now: () => nowMs,
      isPidAlive: (pid) => pid === 4444,
      execFile: async (bin) => {
        // Even if pgrep sees global opencode run, scoped conversations MUST NOT bleed running state!
        if (bin === 'pgrep') return { stdout: '4444\n', stderr: '' };
        return { stdout: JSON.stringify({ tokens: { input: 5000, output: 1000, cache: { read: 8000, write: 0 } } }) };
      },
      sqliteExecFile: async () => ({ stdout: JSON.stringify(dbRows), stderr: '' }),
    });

    // Chat A turns OFF and picks Hydrogen#high; Chat B stays inherited ON and Neon#xhigh
    svc.setEnabled(false, cidA);
    svc.setModel({ modelId: 'gemini-4-hydrogen', effort: 'high' }, cidA);

    const stA = await svc.getStatus({ conversationId: cidA });
    const stB = await svc.getStatus({ conversationId: cidB });

    assert.equal(stA.conversationId, cidA);
    assert.equal(stA.enabled, false);
    assert.equal(stA.selectedModel.spec, 'google-ai-plan/gemini-4-hydrogen#high');
    assert.equal(stA.opencodeRunning, true);
    assert.equal(stA.tasks.active.length, 1);
    assert.equal(stA.tasks.active[0].title, 'Build Snake Share'); // [cid:...] tag stripped cleanly
    assert.equal(stA.tasks.recent.length, 0);

    assert.equal(stB.conversationId, cidB);
    assert.equal(stB.enabled, true);
    assert.equal(stB.selectedModel.spec, 'google-ai-plan/gemini-4-neon#xhigh');
    assert.equal(stB.opencodeRunning, false); // Not polluted by Chat A or global pgrep!
    assert.equal(stB.tasks.active.length, 0);
    assert.equal(stB.tasks.recent.length, 1);
    assert.equal(stB.tasks.recent[0].title, 'Fix Merge UI');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('getStatus({ fast: true }) returns cached quota and tasks immediately while refreshing expired caches in background', async () => {
  const dir = makeTempDir();
  try {
    let clock = 1_770_000_300_000;
    const fakeDb = path.join(dir, 'opencode.db');
    fs.writeFileSync(fakeDb, 'db', 'utf8');

    let statsCalls = 0;
    let sqliteCalls = 0;
    let releaseSlowStats = null;

    const svc = createOpenCodeStudioService({
      stateDir: dir,
      dbPath: fakeDb,
      now: () => clock,
      isPidAlive: () => false,
      execFile: async (bin) => {
        if (bin === 'pgrep') throw new Error('no match');
        statsCalls += 1;
        if (statsCalls === 2) {
          await new Promise((resolve) => { releaseSlowStats = resolve; });
        }
        return {
          stdout: JSON.stringify({
            models: [
              {
                model: { id: 'gemini-4-neon', providerID: 'google-ai-plan' },
                tokens: { input: 1000 * statsCalls, output: 500, reasoning: 0, cache: { read: 2000, write: 0 } },
              },
            ],
          }),
          stderr: '',
        };
      },
      sqliteExecFile: async () => {
        sqliteCalls += 1;
        return {
          stdout: JSON.stringify([
            {
              id: 'ses_fast_' + sqliteCalls,
              title: 'Cached Task #' + sqliteCalls,
              directory: '/tmp/fast-demo',
              model: 'google-ai-plan/gemini-4-neon#xhigh',
              tokens_input: 1000,
              tokens_output: 200,
              tokens_reasoning: 0,
              tokens_cache_read: 500,
              time_created: clock - 40_000,
              time_updated: clock - 20_000,
              time_busy: clock - 35_000,
              time_idle: clock - 20_000,
              idle_outcome: 'succeeded',
              latest_part: 'text::' + JSON.stringify({ text: 'Done' }),
              today_tokens: 1700 * sqliteCalls,
            },
          ]),
          stderr: '',
        };
      },
    });

    // Warm caches via normal poll
    const warm = await svc.getStatus({ conversationId: 'conv_fast_1' });
    assert.equal(statsCalls, 1);
    assert.equal(sqliteCalls, 1);
    assert.equal(warm.quota.totalTokens, 3500);
    assert.equal(warm.tasks.todayTokens, 1700);

    // Advance clock past both tasks TTL (8s) and quota TTL (20s)
    clock += 25_000;
    const fastRes = await svc.getStatus({ conversationId: 'conv_fast_2', fast: true });
    assert.equal(fastRes.ok, true);
    assert.equal(fastRes.quota.totalTokens, 3500); // returned cached immediately before slow stats resolves
    assert.equal(fastRes.tasks.todayTokens, 1700);
    assert.equal(statsCalls, 2); // background refresh already kicked off
    assert.equal(typeof releaseSlowStats, 'function');

    // Finish background refresh and verify subsequent fast call sees fresh quota
    releaseSlowStats();
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    const afterBg = await svc.getStatus({ conversationId: 'conv_fast_2', fast: true });
    assert.equal(afterBg.quota.totalTokens, 4500);
    assert.equal(sqliteCalls, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parseStreamPart extracts reasoning headings, filters empty signature-only parts, parses tools, and redacts secrets', () => {
  // Reasoning with **Heading** + multiline body + secret redaction
  const rPart = parseStreamPart({
    message_id: 'msg_1',
    ordinal: 0,
    type: 'reasoning',
    call_id: null,
    time_created: 1000,
    time_updated: 1200,
    data: JSON.stringify({
      type: 'reasoning',
      text: '**Inspecting auth token**\n\nFound key sk-secret1234567890 in config.\nNext step: verify handler.',
      native: { interactionSignature: 'sig_abc' },
    }),
  });
  assert.equal(rPart.type, 'reasoning');
  assert.equal(rPart.key, 'msg_1:0');
  assert.equal(rPart.title, 'Inspecting auth token');
  assert.match(rPart.body, /\*\*\*REDACTED\*\*\*/);
  assert.doesNotMatch(rPart.body, /sk-secret1234567890/);
  assert.match(rPart.body, /Next step: verify handler\./);

  // Empty / signature-only reasoning is dropped
  const emptyR = parseStreamPart({
    message_id: 'msg_1',
    ordinal: 1,
    type: 'reasoning',
    data: JSON.stringify({ type: 'reasoning', text: '   \n  ', native: { interactionSignature: 'sig_only' } }),
  });
  assert.equal(emptyR, null);

  // Tool: edit with oldString/newString + completed output
  const editPart = parseStreamPart({
    message_id: 'msg_2',
    ordinal: 0,
    type: 'tool',
    call_id: 'call_edit_1',
    time_created: 2000,
    time_updated: 2200,
    data: JSON.stringify({
      type: 'tool',
      name: 'edit',
      state: {
        status: 'completed',
        input: { path: 'src/app.js', oldString: 'const a = 1;', newString: 'const a = 2;' },
        output: 'Updated src/app.js successfully',
      },
    }),
  });
  assert.equal(editPart.type, 'tool');
  assert.equal(editPart.phaseKind, 'edit');
  assert.equal(editPart.status, 'completed');
  assert.equal(editPart.target, 'src/app.js');
  assert.match(editPart.body, /- const a = 1;/);
  assert.match(editPart.body, /\+ const a = 2;/);
  assert.match(editPart.outputPreview, /Updated src\/app\.js/);

  // Tool: bash with error + Bearer token redaction
  const bashErr = parseStreamPart({
    message_id: 'msg_2',
    ordinal: 1,
    type: 'tool',
    call_id: 'call_bash_1',
    time_created: 2300,
    time_updated: 2500,
    data: JSON.stringify({
      type: 'tool',
      name: 'bash',
      state: {
        status: 'error',
        input: { command: 'curl -H "Authorization: Bearer super_secret_token_999" https://api.example.com' },
        error: 'Exit 1: token ghp_secretTokenValue123456 rejected',
      },
    }),
  });
  assert.equal(bashErr.phaseKind, 'test');
  assert.equal(bashErr.status, 'error');
  assert.doesNotMatch(bashErr.target, /super_secret_token_999/);
  assert.doesNotMatch(bashErr.body, /super_secret_token_999/);
  assert.doesNotMatch(bashErr.outputPreview, /ghp_secretTokenValue123456/);
  assert.match(bashErr.outputPreview, /\*\*\*REDACTED\*\*\*/);

  // Text summary with secret redaction
  const txtPart = parseStreamPart({
    message_id: 'msg_3',
    ordinal: 0,
    type: 'text',
    time_created: 3000,
    time_updated: 3100,
    data: JSON.stringify({ type: 'text', text: 'Summary done with https://user:pass123@example.com/hook' }),
  });
  assert.equal(txtPart.type, 'text');
  assert.doesNotMatch(txtPart.body, /pass123/);
  assert.match(txtPart.body, /https:\/\/\*\*\*@example\.com\/hook/);
});

test('getSessionStream validates sessionId, enforces per-conversation isolation, orders chronologically, and caches briefly', async () => {
  const dir = makeTempDir();
  const fakeDb = path.join(dir, 'opencode.db');
  fs.writeFileSync(fakeDb, '');
  let clock = 1_750_000_000_000;
  let sqliteCalls = 0;

  try {
    const sessionsById = {
      ses_alpha_1: {
        id: 'ses_alpha_1',
        title: '[cid:conv_aaa] Build stream card',
        directory: '/tmp/repo-a',
        model: 'google-ai-plan/gemini-4-neon#xhigh',
        time_created: clock - 20_000,
        time_updated: clock - 1_000,
        time_busy: clock - 18_000,
        time_idle: 0,
        idle_outcome: '',
      },
      ses_beta_2: {
        id: 'ses_beta_2',
        title: '[cid:conv_bbb] Other conversation task',
        directory: '/tmp/repo-b',
        model: 'google-ai-plan/gemini-4-neon',
        time_created: clock - 15_000,
        time_updated: clock - 2_000,
        time_busy: clock - 12_000,
        time_idle: clock - 2_000,
        idle_outcome: 'succeeded',
      },
    };

    const partsBySession = {
      ses_alpha_1: [
        {
          message_id: 'm1',
          ordinal: 0,
          type: 'reasoning',
          call_id: null,
          time_created: clock - 15_000,
          time_updated: clock - 14_000,
          data: JSON.stringify({ type: 'reasoning', text: '**Step 1**\n\nReading schema' }),
        },
        {
          message_id: 'm1',
          ordinal: 1,
          type: 'reasoning',
          call_id: null,
          time_created: clock - 13_500,
          time_updated: clock - 13_500,
          data: JSON.stringify({ type: 'reasoning', text: '', native: { interactionSignature: 'sig' } }),
        },
        {
          message_id: 'm1',
          ordinal: 2,
          type: 'tool',
          call_id: 'c1',
          time_created: clock - 12_000,
          time_updated: clock - 10_000,
          data: JSON.stringify({ type: 'tool', name: 'read', state: { status: 'completed', input: { path: 'index.js' } } }),
        },
        {
          message_id: 'm2',
          ordinal: 0,
          type: 'text',
          call_id: null,
          time_created: clock - 5_000,
          time_updated: clock - 4_000,
          data: JSON.stringify({ type: 'text', text: 'All checks passed.' }),
        },
      ],
    };

    const svc = createOpenCodeStudioService({
      stateDir: dir,
      dbPath: fakeDb,
      now: () => clock,
      isPidAlive: () => false,
      sqliteExecFile: async (_bin, args) => {
        sqliteCalls += 1;
        assert.equal(args[0], '-readonly');
        const sql = args[args.length - 1];
        if (sql.includes('FROM session_v2')) {
          const m = /WHERE id = '([^']+)'/.exec(sql);
          const row = m && sessionsById[m[1]];
          return { stdout: JSON.stringify(row ? [row] : []), stderr: '' };
        }
        if (sql.includes('FROM session_part')) {
          assert.match(sql, /substr\(data, 1, 8000\)/);
          assert.match(sql, /ORDER BY time_created DESC, ordinal DESC/);
          assert.match(sql, /ORDER BY time_created ASC, ordinal ASC/);
          const m = /WHERE session_id = '([^']+)'/.exec(sql);
          const rows = (m && partsBySession[m[1]]) || [];
          return { stdout: JSON.stringify(rows), stderr: '' };
        }
        return { stdout: '[]', stderr: '' };
      },
    });

    // Rejects invalid / SQL-injection session IDs before touching sqlite
    const bad1 = await svc.getSessionStream({ sessionId: "ses_1' OR 1=1--", conversationId: 'conv_aaa' });
    assert.equal(bad1.ok, false);
    assert.equal(bad1.error, 'invalid_session_id');
    const bad2 = await svc.getSessionStream({ sessionId: 'ab', conversationId: 'conv_aaa' });
    assert.equal(bad2.ok, false);
    assert.equal(bad2.error, 'invalid_session_id');
    assert.equal(sqliteCalls, 0);

    // Enforces per-conversation isolation (conv_aaa cannot read conv_bbb's session)
    const denied = await svc.getSessionStream({ sessionId: 'ses_beta_2', conversationId: 'conv_aaa_full' });
    assert.equal(denied.ok, false);
    assert.equal(denied.error, 'session_not_found');
    assert.equal(sqliteCalls, 1); // queried session_v2 only, never touched session_part

    // Matching conversation succeeds with chronological order & signature-only part filtered
    const okRes = await svc.getSessionStream({ sessionId: 'ses_alpha_1', conversationId: 'conv_aaa_full', limit: 24 });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.session.id, 'ses_alpha_1');
    assert.equal(okRes.session.title, 'Build stream card');
    assert.equal(okRes.session.status, 'running');
    assert.deepEqual(
      okRes.items.map((it) => it.key),
      ['m1:0', 'm1:2', 'm2:0']
    );
    assert.equal(okRes.items[0].title, 'Step 1');
    assert.equal(okRes.items[1].target, 'index.js');
    assert.equal(okRes.items[2].body, 'All checks passed.');
    assert.equal(sqliteCalls, 3);

    // Short 1.2s cache TTL hits cache on immediate repeat
    clock += 500;
    const cachedRes = await svc.getSessionStream({ sessionId: 'ses_alpha_1', conversationId: 'conv_aaa_full', limit: 24 });
    assert.equal(cachedRes.ok, true);
    assert.equal(sqliteCalls, 3);

    // Empty conversationId allows reading any existing session
    const globalRes = await svc.getSessionStream({ sessionId: 'ses_beta_2', conversationId: '' });
    assert.equal(globalRes.ok, true);
    assert.equal(globalRes.session.status, 'done');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('handleOpenCodeStudioBinding routes get-session-stream to service without broadcasting', async () => {
  const seenCalls = [];
  const svc = {
    async getSessionStream(args) {
      seenCalls.push(args);
      return {
        ok: true,
        session: { id: args.sessionId, title: 'Live Worker', model: 'G4-Neon', status: 'running' },
        items: [{ key: 'm1:0', type: 'reasoning', title: 'Plan', body: 'Check files' }],
        truncated: false,
        fetchedAt: 12345,
      };
    },
  };
  const evals = [];
  const entryA = { session: { id: 'A', closed: false }, sidebarDocument: 1 };
  const entryB = { session: { id: 'B', closed: false }, sidebarDocument: 1 };
  const rpc = {
    getCdp: () => ({ readConfig: () => ({ opencodeStudio: 'on' }), shouldEnableOpenCodeStudio: () => true }),
    sessionRegistry: { sessions: new Map([['A', entryA], ['B', entryB]]) },
  };

  const res = await handleOpenCodeStudioBinding(
    rpc,
    entryA,
    JSON.stringify({
      id: 42,
      action: 'get-session-stream',
      payload: { sessionId: 'ses_live_99', conversationId: 'conv_xyz_123', limit: 16 },
    }),
    10,
    {
      isTrustedHostContext: () => true,
      resolveTrustedBroadcastContextId: () => ({ ok: true, contextId: 20 }),
      sendFireAndForgetEval: async (session, expr, ctxId) => {
        evals.push({ sessionId: session.id, expr, ctxId });
      },
      service: svc,
    }
  );

  assert.equal(res.ok, true);
  assert.equal(res.session.id, 'ses_live_99');
  assert.equal(seenCalls.length, 1);
  assert.deepEqual(seenCalls[0], {
    sessionId: 'ses_live_99',
    conversationId: 'conv_xyz_123',
    limit: 16,
  });
  // Only resolves caller window A, no broadcast to peer window B
  assert.equal(evals.length, 1);
  assert.equal(evals[0].sessionId, 'A');
  assert.match(evals[0].expr, /__agPrismOpenCodeStudioResolve/);
});

test('getSessionStream translate: true attaches redacted titleZh/bodyZh, skips CJK, and caches across repeated calls', async () => {
  const dir = makeTempDir();
  const fakeDb = path.join(dir, 'opencode.db');
  fs.writeFileSync(fakeDb, '');
  let clock = 1_750_000_000_000;

  try {
    const sessionRow = {
      id: 'ses_trans_1',
      title: '[cid:conv_tr1] Stream translation test',
      directory: '/tmp/repo-tr',
      model: 'google-ai-plan/gemini-4-neon#xhigh',
      time_created: clock - 10_000,
      time_updated: clock - 1_000,
      time_busy: clock - 8_000,
      time_idle: 0,
      idle_outcome: '',
    };
    const partRows = [
      {
        message_id: 'm1',
        ordinal: 0,
        type: 'reasoning',
        call_id: null,
        time_created: clock - 9_000,
        time_updated: clock - 8_500,
        data: JSON.stringify({ type: 'reasoning', text: '**Analyze auth**\n\nInspecting token layout' }),
      },
      {
        message_id: 'm1',
        ordinal: 1,
        type: 'reasoning',
        call_id: null,
        time_created: clock - 8_000,
        time_updated: clock - 7_500,
        data: JSON.stringify({ type: 'reasoning', text: '**检查配置**\n\n正在检查 API 参数' }),
      },
      {
        message_id: 'm1',
        ordinal: 2,
        type: 'reasoning',
        call_id: null,
        time_created: clock - 7_000,
        time_updated: clock - 6_500,
        data: JSON.stringify({ type: 'reasoning', text: 'Verify fallback path' }),
      },
      {
        message_id: 'm1',
        ordinal: 3,
        type: 'tool',
        call_id: 'c1',
        time_created: clock - 6_000,
        time_updated: clock - 5_500,
        data: JSON.stringify({ type: 'tool', name: 'read', state: { status: 'completed', input: { path: 'rpc.mjs' } } }),
      },
    ];

    const svc = createOpenCodeStudioService({
      stateDir: dir,
      dbPath: fakeDb,
      now: () => clock,
      isPidAlive: () => false,
      translateWaitMs: 200,
      sqliteExecFile: async (_bin, args) => {
        const sql = args[args.length - 1];
        if (sql.includes('FROM session_v2')) return { stdout: JSON.stringify([sessionRow]), stderr: '' };
        if (sql.includes('FROM session_part')) return { stdout: JSON.stringify(partRows), stderr: '' };
        return { stdout: '[]', stderr: '' };
      },
    });

    const translateCalls = [];
    const translator = {
      async translateThought(req) {
        translateCalls.push(req);
        if (req.text.startsWith('**Analyze auth**')) {
          return {
            ok: true,
            text: '**分析认证 sk-secret1234567890**\n\n检查令牌 ghp_secretTokenValue123456 布局',
          };
        }
        if (req.text === 'Verify fallback path') {
          return { ok: true, text: '验证回退路径' };
        }
        return { ok: false };
      },
    };

    const res1 = await svc.getSessionStream({
      sessionId: 'ses_trans_1',
      conversationId: 'conv_tr1_full',
      translate: true,
      translator,
      translateMode: 'ai',
      targetLang: 'zh-CN',
    });
    assert.equal(res1.ok, true);
    assert.equal(res1.translating, false);
    assert.equal(translateCalls.length, 2);
    assert.deepEqual(
      translateCalls.map((c) => ({ text: c.text, mode: c.mode, targetLang: c.targetLang })).sort((a, b) => a.text.localeCompare(b.text)),
      [
        { text: '**Analyze auth**\n\nInspecting token layout', mode: 'ai', targetLang: 'zh-CN' },
        { text: 'Verify fallback path', mode: 'ai', targetLang: 'zh-CN' },
      ]
    );
    // Title + body translated and secrets redacted
    assert.match(res1.items[0].titleZh, /^分析认证 \*\*\*REDACTED\*\*\*$/);
    assert.doesNotMatch(res1.items[0].titleZh, /sk-secret1234567890/);
    assert.match(res1.items[0].bodyZh, /^检查令牌 \*\*\*REDACTED\*\*\* 布局$/);
    assert.doesNotMatch(res1.items[0].bodyZh, /ghp_secretTokenValue123456/);
    // Mostly CJK reasoning skipped
    assert.equal(res1.items[1].titleZh, undefined);
    assert.equal(res1.items[1].bodyZh, undefined);
    // Body-only reasoning attaches bodyZh only
    assert.equal(res1.items[2].titleZh, undefined);
    assert.equal(res1.items[2].bodyZh, '验证回退路径');
    // Tool item untouched
    assert.equal(res1.items[3].titleZh, undefined);
    assert.equal(res1.items[3].bodyZh, undefined);

    // Expire streamCache so SQLite is re-queried; translationCache still avoids re-translating
    clock += 2000;
    const res2 = await svc.getSessionStream({
      sessionId: 'ses_trans_1',
      conversationId: 'conv_tr1_full',
      translate: true,
      translator,
      translateMode: 'ai',
      targetLang: 'zh-CN',
    });
    assert.equal(res2.ok, true);
    assert.equal(res2.translating, false);
    assert.equal(translateCalls.length, 2);
    assert.equal(res2.items[0].titleZh, res1.items[0].titleZh);
    assert.equal(res2.items[0].bodyZh, res1.items[0].bodyZh);
    assert.equal(res2.items[2].bodyZh, '验证回退路径');

    // resetCaches clears translationCache as well
    svc.resetCaches();
    clock += 2000;
    const res3 = await svc.getSessionStream({
      sessionId: 'ses_trans_1',
      conversationId: 'conv_tr1_full',
      translate: true,
      translator,
      translateMode: 'ai',
      targetLang: 'zh-CN',
    });
    assert.equal(res3.ok, true);
    assert.equal(translateCalls.length, 4);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('getSessionStream does not block beyond translateWaitMs on slow translator, caps concurrency <= 3, and returns cached translation next call', async () => {
  const dir = makeTempDir();
  const fakeDb = path.join(dir, 'opencode.db');
  fs.writeFileSync(fakeDb, '');
  const clock = 1_750_000_000_000;

  try {
    const sessionRow = {
      id: 'ses_slow_1',
      title: '[cid:conv_slow] Slow translator test',
      directory: '/tmp/repo-slow',
      model: 'google-ai-plan/gemini-4-neon',
      time_created: clock - 10_000,
      time_updated: clock - 1_000,
      time_busy: clock - 8_000,
      time_idle: 0,
      idle_outcome: '',
    };
    const partRows = [0, 1, 2, 3].map((idx) => ({
      message_id: 'm1',
      ordinal: idx,
      type: 'reasoning',
      call_id: null,
      time_created: clock - (10_000 - idx * 1000),
      time_updated: clock - (9_500 - idx * 1000),
      data: JSON.stringify({ type: 'reasoning', text: `**Step ${idx + 1}**\n\nChecking module ${idx + 1}` }),
    }));

    const svc = createOpenCodeStudioService({
      stateDir: dir,
      dbPath: fakeDb,
      now: () => clock,
      isPidAlive: () => false,
      translateWaitMs: 30,
      sqliteExecFile: async (_bin, args) => {
        const sql = args[args.length - 1];
        if (sql.includes('FROM session_v2')) return { stdout: JSON.stringify([sessionRow]), stderr: '' };
        if (sql.includes('FROM session_part')) return { stdout: JSON.stringify(partRows), stderr: '' };
        return { stdout: '[]', stderr: '' };
      },
    });

    let active = 0;
    let maxConcurrent = 0;
    let totalCalls = 0;
    let completed = 0;
    let markAllDone = null;
    const allDone = new Promise((resolve) => {
      markAllDone = resolve;
    });
    const translator = {
      translateThought({ text }) {
        totalCalls += 1;
        active += 1;
        if (active > maxConcurrent) maxConcurrent = active;
        return new Promise((resolve) => {
          const timer = setTimeout(() => {
            active -= 1;
            const m = /^\*\*Step (\d+)\*\*/.exec(text);
            const num = m ? m[1] : '?';
            resolve({ ok: true, text: `**步骤 ${num}**\n\n正在检查模块 ${num}` });
            completed += 1;
            if (completed >= 4 && markAllDone) markAllDone();
          }, 80);
          if (typeof timer?.unref === 'function') timer.unref();
        });
      },
    };

    const t0 = Date.now();
    const first = await svc.getSessionStream({
      sessionId: 'ses_slow_1',
      conversationId: 'conv_slow_full',
      translate: true,
      translator,
    });
    const elapsed = Date.now() - t0;
    assert.equal(first.ok, true);
    assert.equal(first.translating, true);
    assert.ok(elapsed < 180, `Expected fast-wait return (<180ms), got ${elapsed}ms`);
    assert.ok(maxConcurrent <= 3, `Expected concurrency <= 3, got ${maxConcurrent}`);

    // Wait deterministically for all 4 background translations to finish and populate cache
    await allDone;
    await new Promise((r) => setTimeout(r, 15));

    // Subsequent call within streamCache TTL still picks up freshly cached translations
    const second = await svc.getSessionStream({
      sessionId: 'ses_slow_1',
      conversationId: 'conv_slow_full',
      translate: true,
      translator,
    });
    assert.equal(second.ok, true);
    assert.equal(second.translating, false);
    assert.equal(totalCalls, 4);
    assert.ok(maxConcurrent <= 3, `Expected concurrency <= 3, got ${maxConcurrent}`);
    for (let i = 0; i < 4; i += 1) {
      assert.equal(second.items[i].titleZh, `步骤 ${i + 1}`);
      assert.equal(second.items[i].bodyZh, `正在检查模块 ${i + 1}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('getSessionStream degrades gracefully on translator error, ok:false, or missing translator', async () => {
  const dir = makeTempDir();
  const fakeDb = path.join(dir, 'opencode.db');
  fs.writeFileSync(fakeDb, '');
  let clock = 1_750_000_000_000;

  try {
    const sessionRow = {
      id: 'ses_err_1',
      title: '[cid:conv_err] Graceful degrade',
      directory: '/tmp/repo-err',
      model: 'google-ai-plan/gemini-4-neon',
      time_created: clock - 5_000,
      time_updated: clock - 1_000,
      time_busy: 0,
      time_idle: clock - 1_000,
      idle_outcome: 'succeeded',
    };
    const partRows = [
      {
        message_id: 'm1',
        ordinal: 0,
        type: 'reasoning',
        call_id: null,
        time_created: clock - 4_000,
        time_updated: clock - 3_500,
        data: JSON.stringify({ type: 'reasoning', text: '**Plan**\n\nCheck status' }),
      },
    ];

    const svc = createOpenCodeStudioService({
      stateDir: dir,
      dbPath: fakeDb,
      now: () => clock,
      isPidAlive: () => false,
      translateWaitMs: 100,
      sqliteExecFile: async (_bin, args) => {
        const sql = args[args.length - 1];
        if (sql.includes('FROM session_v2')) return { stdout: JSON.stringify([sessionRow]), stderr: '' };
        if (sql.includes('FROM session_part')) return { stdout: JSON.stringify(partRows), stderr: '' };
        return { stdout: '[]', stderr: '' };
      },
    });

    // Missing translator
    const noTrans = await svc.getSessionStream({
      sessionId: 'ses_err_1',
      conversationId: 'conv_err_full',
      translate: true,
      translator: null,
    });
    assert.equal(noTrans.ok, true);
    assert.equal(noTrans.translating, false);
    assert.equal(noTrans.items[0].title, 'Plan');
    assert.equal(noTrans.items[0].titleZh, undefined);

    // Rejecting translator
    clock += 2000;
    const errRes = await svc.getSessionStream({
      sessionId: 'ses_err_1',
      conversationId: 'conv_err_full',
      translate: true,
      translator: {
        async translateThought() {
          throw new Error('upstream_down');
        },
      },
    });
    assert.equal(errRes.ok, true);
    assert.equal(errRes.translating, false);
    assert.equal(errRes.items[0].body, 'Check status');
    assert.equal(errRes.items[0].bodyZh, undefined);

    // Translator returning { ok: false }
    clock += 2000;
    const falseRes = await svc.getSessionStream({
      sessionId: 'ses_err_1',
      conversationId: 'conv_err_full',
      translate: true,
      translator: {
        async translateThought() {
          return { ok: false, error: 'quota_exceeded' };
        },
      },
    });
    assert.equal(falseRes.ok, true);
    assert.equal(falseRes.translating, false);
    assert.equal(falseRes.items[0].bodyZh, undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('handleOpenCodeStudioBinding resolves ensureThoughtService and passes translateMode/targetLang when translate is true', async () => {
  const seenCalls = [];
  const svc = {
    async getSessionStream(args) {
      seenCalls.push(args);
      return {
        ok: true,
        session: { id: args.sessionId, title: 'Live Worker', model: 'G4-Neon', status: 'running' },
        items: [],
        truncated: false,
        fetchedAt: 12345,
        translating: false,
      };
    },
  };

  const entry = { session: { id: 'A', closed: false }, sidebarDocument: 1 };
  const fakeTranslator = { translateThought: async () => ({ ok: true, text: '已翻译' }) };
  let ensureCalls = 0;

  // 1. Resolves ensureThoughtService and forwards ai + zh-TW
  const rpcAi = {
    getCdp: () => ({
      readConfig: () => ({ opencodeStudio: 'on', thoughtTranslate: 'ai', language: 'zh-TW' }),
      shouldEnableOpenCodeStudio: () => true,
    }),
    channelOrchestrator: {
      services: {
        async ensureThoughtService() {
          ensureCalls += 1;
          return fakeTranslator;
        },
      },
    },
  };
  const res1 = await handleOpenCodeStudioBinding(
    rpcAi,
    entry,
    JSON.stringify({
      id: 101,
      action: 'get-session-stream',
      payload: { sessionId: 'ses_tr_ai', conversationId: 'conv_tr_123', limit: 20, translate: true },
    }),
    10,
    {
      isTrustedHostContext: () => true,
      sendFireAndForgetEval: async () => {},
      service: svc,
    }
  );
  assert.equal(res1.ok, true);
  assert.equal(ensureCalls, 1);
  assert.equal(seenCalls.length, 1);
  assert.deepEqual(seenCalls[0], {
    sessionId: 'ses_tr_ai',
    conversationId: 'conv_tr_123',
    limit: 20,
    translate: true,
    translator: fakeTranslator,
    translateMode: 'ai',
    targetLang: 'zh-TW',
  });

  // 2. Gracefully handles rejecting ensureThoughtService and defaults to machine / zh-CN
  const rpcErr = {
    getCdp: () => ({
      readConfig: () => ({ opencodeStudio: 'on' }),
      shouldEnableOpenCodeStudio: () => true,
    }),
    channelOrchestrator: {
      services: {
        async ensureThoughtService() {
          throw new Error('service_unavailable');
        },
      },
    },
  };
  const res2 = await handleOpenCodeStudioBinding(
    rpcErr,
    entry,
    JSON.stringify({
      id: 102,
      action: 'get-session-stream',
      payload: { sessionId: 'ses_tr_def', conversationId: 'conv_tr_123', limit: 12, translate: true },
    }),
    10,
    {
      isTrustedHostContext: () => true,
      sendFireAndForgetEval: async () => {},
      service: svc,
    }
  );
  assert.equal(res2.ok, true);
  assert.equal(seenCalls.length, 2);
  assert.deepEqual(seenCalls[1], {
    sessionId: 'ses_tr_def',
    conversationId: 'conv_tr_123',
    limit: 12,
    translate: true,
    translator: null,
    translateMode: 'machine',
    targetLang: 'zh-CN',
  });

  // 3. Explicit translator option bypasses ensureThoughtService
  const overrideTranslator = { translateThought: async () => ({ ok: true, text: '覆盖翻译' }) };
  await handleOpenCodeStudioBinding(
    rpcAi,
    entry,
    JSON.stringify({
      id: 103,
      action: 'get-session-stream',
      payload: { sessionId: 'ses_tr_opt', conversationId: 'conv_tr_123', limit: 8, translate: true },
    }),
    10,
    {
      isTrustedHostContext: () => true,
      sendFireAndForgetEval: async () => {},
      service: svc,
      translator: overrideTranslator,
    }
  );
  assert.equal(ensureCalls, 1);
  assert.equal(seenCalls[2].translator, overrideTranslator);
});

test('stopTask enforces security boundaries, signals verified OpenCode PIDs, resets state atomically, and invalidates caches', async () => {
  const dir = makeTempDir();
  const fakeDb = path.join(dir, 'opencode.db');
  fs.writeFileSync(fakeDb, '');
  let clock = 1_750_000_000_000;
  try {
    const cid = 'conv_stop_1';
    const sessionDir = path.join(dir, 'sessions', cid);
    fs.mkdirSync(sessionDir, { recursive: true });
    const stateFile = path.join(sessionDir, 'state.json');

    const writeState = (obj) => fs.writeFileSync(stateFile, JSON.stringify(obj), 'utf8');
    const killed = [];
    const verified = [];
    let pgrepCalls = 0;
    let sqliteCalls = 0;

    const svc = createOpenCodeStudioService({
      stateDir: dir,
      dbPath: fakeDb,
      now: () => clock,
      currentPid: 99999,
      isPidAlive: (pid) => pid === 41001 || pid === 41002 || pid === 41003 || pid === 41004 || pid === 55555,
      verifyPidCommand: async (pid) => {
        verified.push(pid);
        if (pid === 41001) return '/opt/homebrew/bin/opencode run --auto -m google-ai-plan/gemini-4-neon';
        if (pid === 41002) return 'node /Users/tester/scripts/opencode-parallel.mjs --manifest x.json';
        if (pid === 41003) return '/bin/zsh -c sleep 100';
        if (pid === 41004) return '/opt/homebrew/bin/opencode run --auto';
        if (pid === 55555) return '/opt/homebrew/bin/opencode run --auto';
        return '';
      },
      killPid: (pid, signal) => {
        killed.push({ pid, signal });
      },
      execFile: async (bin) => {
        if (bin === 'pgrep') {
          pgrepCalls += 1;
          return { stdout: '', stderr: '' };
        }
        return { stdout: JSON.stringify({ tokens: {} }), stderr: '' };
      },
      sqliteExecFile: async () => {
        sqliteCalls += 1;
        return { stdout: '[]', stderr: '' };
      },
    });

    // 1. Missing state -> no_stoppable_task
    const noState = await svc.stopTask({ conversationId: cid });
    assert.deepEqual(noState, { ok: false, error: 'no_stoppable_task', stopped: false, stoppedPids: [] });
    assert.equal(killed.length, 0);

    // 2. Non-opencode PID is rejected without signaling or mutating state.json
    writeState({
      conversationId: cid,
      status: 'running',
      task: 'Spoofed PID',
      pid: 41003,
      updatedAt: clock,
    });
    const nonOc = await svc.stopTask({ conversationId: cid });
    assert.deepEqual(nonOc, { ok: false, error: 'no_stoppable_task', stopped: false, stoppedPids: [] });
    assert.equal(killed.length, 0);
    assert.equal(readOpenCodeState(dir, cid).status, 'running');

    // 3. Seed state with state.pid + running/done jobs (and verify readOpenCodeState preserves job.pid)
    writeState({
      conversationId: cid,
      status: 'collab',
      task: 'Parallel run',
      pid: 41001,
      startedAt: clock - 5000,
      updatedAt: clock - 1000,
      jobs: [
        { name: 'w1', cwd: '/tmp/a', status: 'running', pid: 41002 },
        { name: 'w2', cwd: '/tmp/b', status: 'running', pid: 41003 },
        { name: 'w3', cwd: '/tmp/c', status: 'done', pid: 41004 },
      ],
    });
    const parsedSt = readOpenCodeState(dir, cid);
    assert.equal(parsedSt.jobs[0].pid, 41002);
    assert.equal(parsedSt.jobs[2].pid, 41004);

    // Foreign / untracked / invalid / currentPid rejected
    for (const badPid of [55555, 41004, 1, 0, -5, 99999, 'abc']) {
      const rej = await svc.stopTask({ conversationId: cid, pid: badPid });
      assert.deepEqual(rej, { ok: false, error: 'no_stoppable_task', stopped: false, stoppedPids: [] });
    }
    assert.equal(killed.length, 0);

    // Prime pgrepCache and tasksCache so we can verify invalidation
    await svc.checkPgrepRunning();
    await svc.fetchDbTasks(false);
    assert.equal(pgrepCalls, 1);
    assert.equal(sqliteCalls, 1);

    // 4. Stop conversation stops verified opencode PIDs (41001, 41002), skips non-opencode 41003 & done 41004
    clock += 200;
    const okRes = await svc.stopTask({ conversationId: cid });
    assert.deepEqual(okRes, { ok: true, stopped: true, stoppedPids: [41001, 41002] });
    assert.deepEqual(killed, [
      { pid: 41001, signal: 'SIGTERM' },
      { pid: 41002, signal: 'SIGTERM' },
    ]);

    // State atomically reset to idle with stopped_by_user and running jobs marked stopped
    const afterSt = readOpenCodeState(dir, cid);
    assert.equal(afterSt.status, 'idle');
    assert.equal(afterSt.pid, null);
    assert.equal(afterSt.lastError, 'stopped_by_user');
    assert.equal(afterSt.updatedAt, clock);
    assert.equal(afterSt.jobs[0].status, 'stopped');
    assert.equal(afterSt.jobs[1].status, 'stopped');
    assert.equal(afterSt.jobs[2].status, 'done');
    const tmpLeftovers = fs.readdirSync(sessionDir).filter((f) => f.endsWith('.tmp'));
    assert.deepEqual(tmpLeftovers, []);

    // Caches invalidated immediately (without advancing clock beyond TTL)
    await svc.checkPgrepRunning();
    await svc.fetchDbTasks(false);
    assert.equal(pgrepCalls, 2);
    assert.equal(sqliteCalls, 2);

    // 5. Explicit tracked PID restricts signal to that PID only
    killed.length = 0;
    writeState({
      conversationId: cid,
      status: 'collab',
      pid: 41001,
      updatedAt: clock,
      jobs: [{ name: 'w1', cwd: '/tmp/a', status: 'running', pid: 41002 }],
    });
    const singleRes = await svc.stopTask({ conversationId: cid, pid: 41002 });
    assert.deepEqual(singleRes, { ok: true, stopped: true, stoppedPids: [41002] });
    assert.deepEqual(killed, [{ pid: 41002, signal: 'SIGTERM' }]);

    // 6. Default verifyPidCommand queries ps -p <pid> -o command= via execFile
    const psCalls = [];
    const defaultVerifySvc = createOpenCodeStudioService({
      stateDir: dir,
      now: () => clock,
      isPidAlive: (pid) => pid === 42001,
      execFile: async (bin, args) => {
        psCalls.push({ bin, args });
        return { stdout: '/Users/tester/.local/bin/opencode run --auto\n', stderr: '' };
      },
      killPid: () => {},
    });
    writeState({ conversationId: cid, status: 'running', pid: 42001, updatedAt: clock });
    const psRes = await defaultVerifySvc.stopTask({ conversationId: cid });
    assert.deepEqual(psRes, { ok: true, stopped: true, stoppedPids: [42001] });
    assert.deepEqual(psCalls, [{ bin: 'ps', args: ['-p', '42001', '-o', 'command='] }]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('handleOpenCodeStudioBinding handles stop-task, returns status + stoppedPids, and broadcasts refresh on success only', async () => {
  const stopCalls = [];
  let nextStopResult = { ok: true, stopped: true, stoppedPids: [43210] };
  const svc = {
    async stopTask(args) {
      stopCalls.push(args);
      return nextStopResult;
    },
    async getStatus({ conversationId }) {
      return { ok: true, conversationId, opencodeRunning: false, lastError: 'stopped_by_user' };
    },
  };

  const evals = [];
  const sendFireAndForgetEval = async (session, expr, ctxId) => {
    evals.push({ sessionId: session.id, expr, ctxId });
  };
  const entryA = { session: { id: 'A', closed: false }, sidebarDocument: 1 };
  const entryB = { session: { id: 'B', closed: false }, sidebarDocument: 1 };
  const rpc = {
    getCdp: () => ({ readConfig: () => ({ opencodeStudio: 'on' }), shouldEnableOpenCodeStudio: () => true }),
    sessionRegistry: { sessions: new Map([['A', entryA], ['B', entryB]]) },
  };

  const okRes = await handleOpenCodeStudioBinding(
    rpc,
    entryA,
    JSON.stringify({
      id: 201,
      action: 'stop-task',
      payload: { conversationId: 'conv_stop_rpc', sessionId: 'ses_abc1', pid: 43210 },
    }),
    10,
    {
      isTrustedHostContext: () => true,
      resolveTrustedBroadcastContextId: () => ({ ok: true, contextId: 20 }),
      sendFireAndForgetEval,
      service: svc,
    }
  );
  assert.deepEqual(stopCalls[0], { conversationId: 'conv_stop_rpc', sessionId: 'ses_abc1', pid: 43210 });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.stopped, true);
  assert.deepEqual(okRes.stoppedPids, [43210]);
  assert.equal(okRes.opencodeRunning, false);
  assert.equal(evals.length, 2);
  assert.equal(evals[1].sessionId, 'B');
  assert.match(evals[1].expr, /"conversationId":"conv_stop_rpc"/);
  assert.match(evals[1].expr, /"refresh":true/);

  // Failure returns error and does not broadcast
  evals.length = 0;
  nextStopResult = { ok: false, error: 'no_stoppable_task', stopped: false, stoppedPids: [] };
  const errRes = await handleOpenCodeStudioBinding(
    rpc,
    entryA,
    JSON.stringify({ id: 202, action: 'stop-task', payload: { conversationId: 'conv_stop_rpc' } }),
    10,
    {
      isTrustedHostContext: () => true,
      resolveTrustedBroadcastContextId: () => ({ ok: true, contextId: 20 }),
      sendFireAndForgetEval,
      service: svc,
    }
  );
  assert.deepEqual(errRes, { ok: false, error: 'no_stoppable_task', stopped: false, stoppedPids: [] });
  assert.equal(evals.length, 1);
  assert.equal(evals[0].sessionId, 'A');
});

test('getSessionStream prioritizes newest 3 uncached reasoning items and exposes session totalTokens & durationMs', async () => {
  const dir = makeTempDir();
  const fakeDb = path.join(dir, 'opencode.db');
  fs.writeFileSync(fakeDb, '');
  let clock = 1_750_000_000_000;

  try {
    let seenSessionSql = '';
    const activeSessionRow = {
      id: 'ses_prio_1',
      title: '[cid:conv_pri] Priority translation',
      directory: '/tmp/repo-pri',
      model: 'google-ai-plan/gemini-4-neon#xhigh',
      tokens_input: 1200,
      tokens_output: 340,
      tokens_reasoning: 560,
      tokens_cache_read: 900,
      time_created: clock - 30_000,
      time_updated: clock - 1_000,
      time_busy: clock - 20_000,
      time_idle: 0,
      idle_outcome: '',
    };
    const doneSessionRow = {
      id: 'ses_done_1',
      title: '[cid:conv_pri] Finished session',
      directory: '/tmp/repo-pri',
      model: 'google-ai-plan/gemini-4-neon',
      tokens_input: 500,
      tokens_output: 100,
      tokens_reasoning: 50,
      tokens_cache_read: 350,
      time_created: clock - 50_000,
      time_updated: clock - 10_000,
      time_busy: clock - 45_000,
      time_idle: clock - 12_000,
      idle_outcome: 'succeeded',
    };
    const partRows = [1, 2, 3, 4, 5, 6].map((n) => ({
      message_id: 'm1',
      ordinal: n - 1,
      type: 'reasoning',
      call_id: null,
      time_created: clock - (10_000 - n * 1000),
      time_updated: clock - (9_500 - n * 1000),
      data: JSON.stringify({ type: 'reasoning', text: `**Thought ${n}**\n\nInspecting part ${n}` }),
    }));

    const svc = createOpenCodeStudioService({
      stateDir: dir,
      dbPath: fakeDb,
      now: () => clock,
      isPidAlive: () => false,
      translateWaitMs: 400,
      sqliteExecFile: async (_bin, args) => {
        const sql = args[args.length - 1];
        if (sql.includes('FROM session_v2')) {
          seenSessionSql = sql;
          if (sql.includes("'ses_done_1'")) return { stdout: JSON.stringify([doneSessionRow]), stderr: '' };
          return { stdout: JSON.stringify([activeSessionRow]), stderr: '' };
        }
        if (sql.includes('FROM session_part')) return { stdout: JSON.stringify(partRows), stderr: '' };
        return { stdout: '[]', stderr: '' };
      },
    });

    const callOrder = [];
    const pendingSecondary = [];
    let activeCount = 0;
    let maxConcurrent = 0;
    const translator = {
      translateThought({ text }) {
        const m = /^\*\*Thought (\d+)\*\*/.exec(text);
        const n = m ? Number(m[1]) : 0;
        callOrder.push(n);
        activeCount += 1;
        if (activeCount > maxConcurrent) maxConcurrent = activeCount;
        // Newest 3 (6, 5, 4) resolve quickly; secondary (3, 2, 1) wait for explicit release
        if (n >= 4) {
          return new Promise((resolve) => {
            setTimeout(() => {
              activeCount -= 1;
              resolve({ ok: true, text: `**思考 ${n}**\n\n检查部分 ${n}` });
            }, 10);
          });
        }
        return new Promise((resolve) => {
          pendingSecondary.push(() => {
            activeCount -= 1;
            resolve({ ok: true, text: `**思考 ${n}**\n\n检查部分 ${n}` });
          });
        });
      },
    };

    const t0 = Date.now();
    const res1 = await svc.getSessionStream({
      sessionId: 'ses_prio_1',
      conversationId: 'conv_pri_full',
      translate: true,
      translator,
    });
    const elapsed = Date.now() - t0;

    // SQL fetches token fields and exposes totalTokens & live durationMs
    assert.match(seenSessionSql, /tokens_input/);
    assert.match(seenSessionSql, /tokens_output/);
    assert.match(seenSessionSql, /tokens_reasoning/);
    assert.match(seenSessionSql, /tokens_cache_read/);
    assert.equal(res1.ok, true);
    assert.equal(res1.session.totalTokens, 3000);
    assert.equal(res1.session.durationMs, 20_000);

    // Returned immediately after newest 3 priority items resolved (well before 400ms wait timeout)
    assert.ok(elapsed < 250, `Expected priority-3 early return (<250ms), got ${elapsed}ms`);
    assert.deepEqual(callOrder.slice(0, 3), [6, 5, 4]);
    assert.ok(maxConcurrent <= 3, `Expected concurrency <= 3, got ${maxConcurrent}`);
    assert.equal(res1.translating, true);
    assert.equal(res1.items[5].titleZh, '思考 6');
    assert.equal(res1.items[4].titleZh, '思考 5');
    assert.equal(res1.items[3].titleZh, '思考 4');
    assert.equal(res1.items[2].titleZh, undefined);
    assert.equal(res1.items[1].titleZh, undefined);
    assert.equal(res1.items[0].titleZh, undefined);

    // Release remaining secondary translations and verify cache pickup on next poll
    while (pendingSecondary.length > 0) pendingSecondary.shift()();
    await new Promise((r) => setTimeout(r, 20));
    while (pendingSecondary.length > 0) pendingSecondary.shift()();
    await new Promise((r) => setTimeout(r, 20));

    const res2 = await svc.getSessionStream({
      sessionId: 'ses_prio_1',
      conversationId: 'conv_pri_full',
      translate: true,
      translator,
    });
    assert.equal(res2.ok, true);
    assert.equal(res2.translating, false);
    assert.ok(maxConcurrent <= 3);
    for (let i = 0; i < 6; i += 1) {
      assert.equal(res2.items[i].titleZh, `思考 ${i + 1}`);
      assert.equal(res2.items[i].bodyZh, `检查部分 ${i + 1}`);
    }

    // Completed session computes totalTokens and durationMs from timeIdle - timeBusy
    const doneRes = await svc.getSessionStream({
      sessionId: 'ses_done_1',
      conversationId: 'conv_pri_full',
    });
    assert.equal(doneRes.ok, true);
    assert.equal(doneRes.session.status, 'done');
    assert.equal(doneRes.session.totalTokens, 1000);
    assert.equal(doneRes.session.durationMs, 33_000);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeFakeChild(pid) {
  const child = new EventEmitter();
  child.pid = pid;
  child.stderr = new EventEmitter();
  child.unrefCalled = false;
  child.unref = () => {
    child.unrefCalled = true;
  };
  return child;
}

test('steerTask rejects invalid sessionId, empty/oversized instruction, cross-conversation session, and missing directory', async () => {
  const dir = makeTempDir();
  const fakeDb = path.join(dir, 'opencode.db');
  const workDir = path.join(dir, 'repo-steer-val');
  fs.writeFileSync(fakeDb, '');
  fs.mkdirSync(workDir, { recursive: true });
  const clock = 1_750_000_100_000;

  try {
    const rowsById = {
      ses_other_1: {
        id: 'ses_other_1',
        title: '[cid:conv_other] Other conversation task',
        directory: workDir,
        model: 'google-ai-plan/gemini-4-neon',
        time_created: clock - 10_000,
        time_updated: clock - 1_000,
        time_busy: clock - 5_000,
        time_idle: 0,
        idle_outcome: '',
      },
      ses_nodir_1: {
        id: 'ses_nodir_1',
        title: '[cid:conv_st1] Missing dir task',
        directory: path.join(dir, 'does-not-exist'),
        model: 'google-ai-plan/gemini-4-neon',
        time_created: clock - 10_000,
        time_updated: clock - 1_000,
        time_busy: clock - 5_000,
        time_idle: 0,
        idle_outcome: '',
      },
    };
    let spawnCount = 0;
    const svc = createOpenCodeStudioService({
      stateDir: dir,
      dbPath: fakeDb,
      now: () => clock,
      isPidAlive: () => false,
      sqliteExecFile: async (_bin, args) => {
        const sql = args[args.length - 1];
        const m = /id = '([^']+)'/.exec(sql);
        const row = m ? rowsById[m[1]] : null;
        return { stdout: JSON.stringify(row ? [row] : []), stderr: '' };
      },
      spawnProcess: () => {
        spawnCount += 1;
        return makeFakeChild(55001);
      },
    });

    assert.deepEqual(await svc.steerTask({ sessionId: '', instruction: 'fix it' }), {
      ok: false,
      error: 'invalid_session_id',
    });
    assert.deepEqual(await svc.steerTask({ sessionId: "ses_1' OR 1=1", instruction: 'fix it' }), {
      ok: false,
      error: 'invalid_session_id',
    });
    assert.deepEqual(await svc.steerTask({ sessionId: 'ses_other_1', instruction: '  \0  ' }), {
      ok: false,
      error: 'invalid_instruction',
    });
    assert.deepEqual(await svc.steerTask({ sessionId: 'ses_other_1', instruction: 'x'.repeat(1201) }), {
      ok: false,
      error: 'invalid_instruction',
    });
    assert.deepEqual(
      await svc.steerTask({ conversationId: 'conv_st1_full', sessionId: 'ses_other_1', instruction: 'continue' }),
      { ok: false, error: 'session_not_found' }
    );
    assert.deepEqual(
      await svc.steerTask({ conversationId: 'conv_st1_full', sessionId: 'ses_nodir_1', instruction: 'continue' }),
      { ok: false, error: 'invalid_session_directory' }
    );
    assert.equal(spawnCount, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('steerTask stops running OpenCode PID first, spawns resumed session, writes collab state, and resets state on exit without clobbering newer PIDs', async () => {
  const dir = makeTempDir();
  const fakeDb = path.join(dir, 'opencode.db');
  const workDir = path.join(dir, 'repo-steer-ok');
  fs.writeFileSync(fakeDb, '');
  fs.mkdirSync(workDir, { recursive: true });
  let clock = 1_750_000_200_000;
  const cid = 'conv_steer_1';
  const sessionStateDir = path.join(dir, 'sessions', cid);
  fs.mkdirSync(sessionStateDir, { recursive: true });

  try {
    writeOpenCodeModel({ modelId: 'gemini-4-hydrogen', effort: 'high' }, dir, cid);
    fs.writeFileSync(
      path.join(sessionStateDir, 'state.json'),
      JSON.stringify({
        conversationId: cid,
        status: 'collab',
        task: 'Old task',
        model: 'google-ai-plan/gemini-4-neon#xhigh',
        cwd: workDir,
        startedAt: clock - 5000,
        pid: 41010,
        updatedAt: clock - 1000,
        jobs: [],
      }),
      'utf8'
    );

    const events = [];
    let oldPidChecksAfterKill = 0;
    let oldPidKilled = false;
    const sleepCalls = [];
    const spawnCalls = [];
    const spawnedChildren = [];
    const nextPids = [42001, 42002, 42003];

    const sessionRow = {
      id: 'ses_steer_1',
      title: '[cid:conv_ste] Fix auth middleware',
      directory: workDir,
      model: 'google-ai-plan/gemini-4-neon',
      time_created: clock - 20_000,
      time_updated: clock - 1_000,
      time_busy: clock - 15_000,
      time_idle: 0,
      idle_outcome: '',
    };

    const svc = createOpenCodeStudioService({
      stateDir: dir,
      dbPath: fakeDb,
      now: () => clock,
      homedir: () => '/Users/tester',
      existsSync: (p) => p === fakeDb || p === workDir || p === '/opt/homebrew/bin/opencode',
      isPidAlive: (pid) => {
        if (pid === 41010) {
          if (!oldPidKilled) return true;
          oldPidChecksAfterKill += 1;
          return oldPidChecksAfterKill <= 2;
        }
        return false;
      },
      verifyPidCommand: async (pid) => (pid === 41010 ? '/opt/homebrew/bin/opencode run --auto' : ''),
      killPid: (pid, sig) => {
        events.push(`kill:${pid}:${sig}`);
        if (pid === 41010) oldPidKilled = true;
      },
      sleep: async (ms) => {
        sleepCalls.push(ms);
      },
      sqliteExecFile: async () => ({ stdout: JSON.stringify([sessionRow]), stderr: '' }),
      spawnProcess: (bin, args, opts) => {
        events.push(`spawn:${bin}`);
        spawnCalls.push({ bin, args, opts });
        const child = makeFakeChild(nextPids.shift());
        spawnedChildren.push(child);
        return child;
      },
    });

    // 1. Stops active PID, waits for exit, spawns resumed session in session.directory, writes collab state
    const res1 = await svc.steerTask({
      conversationId: cid,
      sessionId: 'ses_steer_1',
      instruction: '  Focus on token refresh\0 and add test  ',
    });
    assert.deepEqual(res1, { ok: true, steered: true, pid: 42001, sessionId: 'ses_steer_1' });
    assert.deepEqual(events, ['kill:41010:SIGTERM', 'spawn:/opt/homebrew/bin/opencode']);
    assert.equal(sleepCalls.length, 2);
    assert.deepEqual(spawnCalls[0], {
      bin: '/opt/homebrew/bin/opencode',
      args: [
        'run',
        '--auto',
        '-m',
        'google-ai-plan/gemini-4-hydrogen#high',
        '--session',
        'ses_steer_1',
        'Focus on token refresh and add test',
      ],
      opts: { cwd: workDir, stdio: ['ignore', 'ignore', 'pipe'] },
    });
    assert.equal(spawnedChildren[0].unrefCalled, true);

    const st1 = readOpenCodeState(dir, cid);
    assert.equal(st1.status, 'collab');
    assert.equal(st1.pid, 42001);
    assert.equal(st1.task, 'Fix auth middleware');
    assert.equal(st1.model, 'google-ai-plan/gemini-4-hydrogen#high');
    assert.equal(st1.cwd, workDir);
    assert.equal(st1.lastError, '');

    // 2. Child exits with 429 on stderr -> resets state.json to idle with quota_429
    clock += 500;
    spawnedChildren[0].stderr.emit('data', Buffer.from('HTTP 429 rate limit exceeded'));
    spawnedChildren[0].emit('exit', 1);
    const stAfter429 = readOpenCodeState(dir, cid);
    assert.equal(stAfter429.status, 'idle');
    assert.equal(stAfter429.pid, null);
    assert.equal(stAfter429.lastError, 'quota_429');
    assert.equal(stAfter429.updatedAt, clock);

    // 3. Second steer followed by third steer -> old child exit MUST NOT clobber newer PID state
    clock += 500;
    const res2 = await svc.steerTask({
      conversationId: cid,
      sessionId: 'ses_steer_1',
      instruction: 'Second pass',
    });
    assert.equal(res2.pid, 42002);

    clock += 500;
    const res3 = await svc.steerTask({
      conversationId: cid,
      sessionId: 'ses_steer_1',
      instruction: 'Third pass',
    });
    assert.equal(res3.pid, 42003);

    // Old child (42002) exits late; state must still belong to 42003
    spawnedChildren[1].emit('exit', 1);
    const stStill3 = readOpenCodeState(dir, cid);
    assert.equal(stStill3.status, 'collab');
    assert.equal(stStill3.pid, 42003);

    // Current child (42003) exits cleanly (code 0) -> resets to idle with empty lastError
    clock += 500;
    spawnedChildren[2].emit('exit', 0);
    const stFinal = readOpenCodeState(dir, cid);
    assert.equal(stFinal.status, 'idle');
    assert.equal(stFinal.pid, null);
    assert.equal(stFinal.lastError, '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('handleOpenCodeStudioBinding handles steer-task, returns status + steered metadata, and broadcasts refresh on success only', async () => {
  const steerCalls = [];
  let nextSteerResult = { ok: true, steered: true, pid: 45123, sessionId: 'ses_steer_rpc' };
  const svc = {
    async steerTask(args) {
      steerCalls.push(args);
      return nextSteerResult;
    },
    async getStatus({ conversationId }) {
      return { ok: true, conversationId, opencodeRunning: true, status: 'collab' };
    },
  };

  const evals = [];
  const sendFireAndForgetEval = async (session, expr, ctxId) => {
    evals.push({ sessionId: session.id, expr, ctxId });
  };
  const entryA = { session: { id: 'A', closed: false }, sidebarDocument: 1 };
  const entryB = { session: { id: 'B', closed: false }, sidebarDocument: 1 };
  const rpc = {
    getCdp: () => ({ readConfig: () => ({ opencodeStudio: 'on' }), shouldEnableOpenCodeStudio: () => true }),
    sessionRegistry: { sessions: new Map([['A', entryA], ['B', entryB]]) },
  };

  const okRes = await handleOpenCodeStudioBinding(
    rpc,
    entryA,
    JSON.stringify({
      id: 301,
      action: 'steer-task',
      payload: { conversationId: 'conv_steer_rpc', sessionId: 'ses_steer_rpc', instruction: 'Add unit tests' },
    }),
    10,
    {
      isTrustedHostContext: () => true,
      resolveTrustedBroadcastContextId: () => ({ ok: true, contextId: 20 }),
      sendFireAndForgetEval,
      service: svc,
    }
  );
  assert.deepEqual(steerCalls[0], {
    conversationId: 'conv_steer_rpc',
    sessionId: 'ses_steer_rpc',
    instruction: 'Add unit tests',
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.steered, true);
  assert.equal(okRes.pid, 45123);
  assert.equal(okRes.sessionId, 'ses_steer_rpc');
  assert.equal(okRes.opencodeRunning, true);
  assert.equal(evals.length, 2);
  assert.equal(evals[1].sessionId, 'B');
  assert.match(evals[1].expr, /"conversationId":"conv_steer_rpc"/);
  assert.match(evals[1].expr, /"refresh":true/);

  // Failure returns error and does not broadcast
  evals.length = 0;
  nextSteerResult = { ok: false, error: 'invalid_instruction' };
  const errRes = await handleOpenCodeStudioBinding(
    rpc,
    entryA,
    JSON.stringify({
      id: 302,
      action: 'steer-task',
      payload: { conversationId: 'conv_steer_rpc', sessionId: 'ses_steer_rpc', instruction: '' },
    }),
    10,
    {
      isTrustedHostContext: () => true,
      resolveTrustedBroadcastContextId: () => ({ ok: true, contextId: 20 }),
      sendFireAndForgetEval,
      service: svc,
    }
  );
  assert.deepEqual(errRes, { ok: false, error: 'invalid_instruction' });
  assert.equal(evals.length, 1);
  assert.equal(evals[0].sessionId, 'A');
});

