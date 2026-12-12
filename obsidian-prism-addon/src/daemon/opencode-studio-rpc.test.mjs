import test from 'node:test';
import assert from 'node:assert/strict';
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

