// Ch27 OpenCode Studio RPC 处理器（状态文件、进程保活校验、月度额度统计与启停原子落盘）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile as nodeExecFile, spawn as nodeSpawn } from 'node:child_process';
import { sanitizeSecretText } from '../../sidecars/daemon/redact.mjs';
import {
  OPENCODE_STUDIO_MAX_PAYLOAD,
  OPENCODE_STUDIO_ALLOWED_ACTIONS,
} from './constants.mjs';
import { formatJsonArgForEval, serializeJsonForEval } from './fs-atomic.mjs';

export const DEFAULT_STATE_DIR = path.join(os.homedir(), '.gemini', 'cache', 'opencode-master');
export const DEFAULT_MODEL_ID = 'gemini-4-neon';
export const DEFAULT_EFFORT = 'xhigh';
export const DEFAULT_MODEL_SPEC = `google-ai-plan/${DEFAULT_MODEL_ID}#${DEFAULT_EFFORT}`;
export const ALLOWED_ULTRA_MODELS = Object.freeze([
  'gemini-4-neon',
  'gemini-4-hydrogen',
  'gemini-4-carbon',
  'gemini-3.5-flash-lite',
]);
const ALLOWED_ULTRA_MODEL_SET = new Set(ALLOWED_ULTRA_MODELS);
const EFFORT_MODELS = new Set(['gemini-4-neon', 'gemini-4-hydrogen', 'gemini-4-carbon']);
export const ALLOWED_EFFORTS = Object.freeze(['low', 'medium', 'high', 'xhigh']);
const ALLOWED_EFFORT_SET = new Set(ALLOWED_EFFORTS);
const STATE_MAX_BYTES = 64 * 1024;
const STALE_NO_PID_MS = 15000;
const QUOTA_429_WINDOW_MS = 30 * 60 * 1000;
const PGREP_CACHE_TTL_MS = 2000;
const QUOTA_IDLE_TTL_MS = 20000;
const QUOTA_RUNNING_TTL_MS = 5000;
const TASKS_RUNNING_TTL_MS = 2000;
const TASKS_IDLE_TTL_MS = 8000;
const STREAM_CACHE_TTL_MS = 1200;
const STREAM_MAX_BYTES = 28 * 1024;
const STREAM_TRANSLATE_MAX_BYTES = 36 * 1024;
const STREAM_TRANSLATE_WAIT_MS = 450;
const STREAM_TRANSLATE_MAX_ITEMS = 8;
const STREAM_TRANSLATE_PRIORITY_ITEMS = 3;
const STREAM_TRANSLATE_CONCURRENCY = 3;
const STREAM_TRANSLATE_CACHE_MAX = 256;
const STREAM_ACTIVE_WINDOW_MS = 45 * 1000;
const SESSION_ID_RE = /^[a-zA-Z0-9_:-]{4,120}$/;
const STATE_JOBS_MAX = 20;
const CONVERSATION_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;
const CID_TAG_RE = /\[cid:([a-zA-Z0-9_-]{6,16})\]/i;
const OPENCODE_PROCESS_CMD_RE = /\bopencode\b|opencode-parallel\.mjs/i;
const STEER_INSTRUCTION_MAX_CHARS = 1200;
const STEER_STDERR_MAX_BYTES = 4096;
const STEER_STOP_WAIT_MS = 800;
const STEER_STOP_POLL_MS = 80;
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function sanitizeConversationId(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return CONVERSATION_ID_RE.test(s) ? s : '';
}

function resolveSessionDir(stateDir, conversationId = '') {
  const cid = sanitizeConversationId(conversationId);
  return cid ? path.join(stateDir, 'sessions', cid) : stateDir;
}

export function extractCidTag(title) {
  if (typeof title !== 'string' || !title) return '';
  const m = CID_TAG_RE.exec(title);
  return m && m[1] ? m[1].toLowerCase() : '';
}

export function stripCidTag(title) {
  if (typeof title !== 'string' || !title) return '';
  return title.replace(/\s*\[cid:[a-zA-Z0-9_-]{6,16}\]\s*/gi, ' ').replace(/\s+/g, ' ').trim();
}

const isPlainObject = (v) => Boolean(v && typeof v === 'object' && !Array.isArray(v));
const toNonNegInt = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};
const sanitizeShortStr = (v, maxLen = 160) =>
  typeof v === 'string' ? v.replace(/[\0\r\n]+/g, ' ').trim().slice(0, maxLen) : '';

function execFileAsync(file, args, options) {
  return new Promise((resolve, reject) => {
    nodeExecFile(file, args, options, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
        return;
      }
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

export function defaultIsPidAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

export function defaultKillPid(pid, signal = 'SIGTERM') {
  process.kill(pid, signal);
}

export function resolveOpenCodeBinary({ existsSync = fs.existsSync, homedir = os.homedir } = {}) {
  const candidates = [
    path.join(homedir(), '.local', 'bin', 'opencode'),
    '/opt/homebrew/bin/opencode',
    '/usr/local/bin/opencode',
    'opencode',
  ];
  for (const bin of candidates) {
    if (!path.isAbsolute(bin)) return bin;
    try {
      if (existsSync(bin)) return bin;
    } catch {}
  }
  return 'opencode';
}

export function readOpenCodeEnabled(stateDir = DEFAULT_STATE_DIR, conversationId = '') {
  const cid = sanitizeConversationId(conversationId);
  const candidates = cid
    ? [path.join(stateDir, 'sessions', cid, 'enabled'), path.join(stateDir, 'enabled')]
    : [path.join(stateDir, 'enabled')];
  for (const filePath of candidates) {
    try {
      const st = fs.statSync(filePath);
      if (!st.isFile() || st.size > 1024) continue;
      const raw = fs.readFileSync(filePath, 'utf8').trim().toLowerCase();
      if (raw === 'off' || raw === 'false' || raw === '0') return false;
      if (raw === 'on' || raw === 'true' || raw === '1') return true;
    } catch {}
  }
  return true;
}

export function writeOpenCodeEnabled(enabled, stateDir = DEFAULT_STATE_DIR, conversationId = '') {
  const next = Boolean(enabled);
  const dir = resolveSessionDir(stateDir, conversationId);
  fs.mkdirSync(dir, { recursive: true });
  const targetPath = path.join(dir, 'enabled');
  const tmpPath = path.join(
    dir,
    `.enabled.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`
  );
  try {
    fs.writeFileSync(tmpPath, next ? 'on\n' : 'off\n', { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try { fs.unlinkSync(tmpPath); } catch {}
    throw err;
  }
  return next;
}

export function normalizeModelSelection(input) {
  let rawModel = '';
  let rawEffort = '';
  if (typeof input === 'string') {
    const trimmed = input.trim();
    const m = /^google-ai-plan\/([a-z0-9.-]+)(?:#([a-z]+))?$/i.exec(trimmed);
    if (!m) return null;
    rawModel = m[1].toLowerCase();
    rawEffort = (m[2] || '').toLowerCase();
  } else if (isPlainObject(input)) {
    if (typeof input.spec === 'string' && input.spec.trim()) {
      return normalizeModelSelection(input.spec);
    }
    rawModel = typeof input.modelId === 'string' ? input.modelId.trim().toLowerCase() : '';
    if (rawModel.startsWith('google-ai-plan/')) rawModel = rawModel.slice('google-ai-plan/'.length);
    rawEffort = typeof input.effort === 'string' ? input.effort.trim().toLowerCase() : '';
  } else {
    return null;
  }

  if (!ALLOWED_ULTRA_MODEL_SET.has(rawModel)) return null;
  if (!EFFORT_MODELS.has(rawModel)) {
    return { modelId: rawModel, effort: '', spec: `google-ai-plan/${rawModel}` };
  }
  const effort = rawEffort ? (ALLOWED_EFFORT_SET.has(rawEffort) ? rawEffort : null) : DEFAULT_EFFORT;
  if (!effort) return null;
  return { modelId: rawModel, effort, spec: `google-ai-plan/${rawModel}#${effort}` };
}

export function readOpenCodeModel(stateDir = DEFAULT_STATE_DIR, conversationId = '') {
  const fallback = { modelId: DEFAULT_MODEL_ID, effort: DEFAULT_EFFORT, spec: DEFAULT_MODEL_SPEC };
  const cid = sanitizeConversationId(conversationId);
  const candidates = cid
    ? [path.join(stateDir, 'sessions', cid, 'model'), path.join(stateDir, 'model')]
    : [path.join(stateDir, 'model')];
  for (const filePath of candidates) {
    try {
      const st = fs.statSync(filePath);
      if (!st.isFile() || st.size <= 0 || st.size > 1024) continue;
      const raw = fs.readFileSync(filePath, 'utf8').trim();
      const norm = normalizeModelSelection(raw);
      if (norm) return norm;
    } catch {}
  }
  return fallback;
}

export function writeOpenCodeModel(input, stateDir = DEFAULT_STATE_DIR, conversationId = '') {
  const normalized = normalizeModelSelection(input);
  if (!normalized) return null;
  const dir = resolveSessionDir(stateDir, conversationId);
  fs.mkdirSync(dir, { recursive: true });
  const targetPath = path.join(dir, 'model');
  const tmpPath = path.join(
    dir,
    `.model.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`
  );
  try {
    fs.writeFileSync(tmpPath, `${normalized.spec}\n`, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try { fs.unlinkSync(tmpPath); } catch {}
    throw err;
  }
  return normalized;
}

export function readOpenCodeState(stateDir = DEFAULT_STATE_DIR, conversationId = '') {
  const dir = resolveSessionDir(stateDir, conversationId);
  const filePath = path.join(dir, 'state.json');
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile() || st.size <= 0 || st.size > STATE_MAX_BYTES) return null;
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    if (!isPlainObject(parsed)) return null;
    const startedAtNum = Number(parsed.startedAt);
    const updatedAtNum = Number(parsed.updatedAt);
    const pidNum = Number(parsed.pid);
    const jobs = [];
    if (Array.isArray(parsed.jobs)) {
      for (const j of parsed.jobs) {
        if (jobs.length >= STATE_JOBS_MAX) break;
        if (!isPlainObject(j)) continue;
        const name = sanitizeShortStr(j.name, 80);
        const cwd = sanitizeShortStr(j.cwd, 240);
        const branch = sanitizeShortStr(j.branch, 80);
        const model = sanitizeShortStr(j.model, 120);
        const status = sanitizeShortStr(j.status, 32).toLowerCase();
        if (!name && !cwd && !status) continue;
        const jobStartedAtNum = Number(j.startedAt);
        const jobPidNum = Number(j.pid);
        jobs.push({
          name,
          cwd,
          branch,
          model,
          status,
          pid: Number.isSafeInteger(jobPidNum) && jobPidNum > 0 ? jobPidNum : null,
          startedAt: Number.isFinite(jobStartedAtNum) && jobStartedAtNum > 0 ? jobStartedAtNum : null,
          durationMs: toNonNegInt(j.durationMs),
        });
      }
    }
    return {
      conversationId: sanitizeConversationId(parsed.conversationId),
      status: sanitizeShortStr(parsed.status, 32).toLowerCase(),
      task: sanitizeShortStr(parsed.task, 240),
      model: sanitizeShortStr(parsed.model, 120),
      branch: sanitizeShortStr(parsed.branch, 120),
      cwd: sanitizeShortStr(parsed.cwd, 240),
      startedAt: Number.isFinite(startedAtNum) && startedAtNum > 0 ? startedAtNum : null,
      pid: Number.isSafeInteger(pidNum) && pidNum > 0 ? pidNum : null,
      lastError: sanitizeShortStr(parsed.lastError, 240),
      updatedAt: Number.isFinite(updatedAtNum) && updatedAtNum > 0 ? updatedAtNum : null,
      mtimeMs: Number.isFinite(st.mtimeMs) ? st.mtimeMs : 0,
      jobs,
    };
  } catch {
    return null;
  }
}

function writeOpenCodeState(nextState, stateDir = DEFAULT_STATE_DIR, conversationId = '') {
  const dir = resolveSessionDir(stateDir, conversationId);
  fs.mkdirSync(dir, { recursive: true });
  const targetPath = path.join(dir, 'state.json');
  const tmpPath = path.join(
    dir,
    `.state.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`
  );
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(nextState), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try { fs.unlinkSync(tmpPath); } catch {}
    throw err;
  }
}

function extractTokenBag(bag) {
  if (!isPlainObject(bag)) {
    return { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 };
  }
  const cacheObj = isPlainObject(bag.cache) ? bag.cache : null;
  return {
    input: toNonNegInt(bag.input),
    output: toNonNegInt(bag.output),
    reasoning: toNonNegInt(bag.reasoning),
    cacheRead: toNonNegInt(cacheObj ? cacheObj.read : bag.cacheRead),
    cacheWrite: toNonNegInt(cacheObj ? cacheObj.write : bag.cacheWrite),
  };
}

function isGoogleAiPlanEntry(entry, key = '') {
  if (typeof key === 'string' && key.toLowerCase().includes('google-ai-plan')) return true;
  if (!isPlainObject(entry)) return false;
  if (typeof entry.providerID === 'string' && entry.providerID.toLowerCase() === 'google-ai-plan') return true;
  if (typeof entry.provider === 'string' && entry.provider.toLowerCase() === 'google-ai-plan') return true;
  if (isPlainObject(entry.model)) {
    if (typeof entry.model.providerID === 'string' && entry.model.providerID.toLowerCase() === 'google-ai-plan') return true;
    if (typeof entry.model.id === 'string' && entry.model.id.toLowerCase().includes('google-ai-plan')) return true;
  }
  if (typeof entry.id === 'string' && entry.id.toLowerCase().includes('google-ai-plan')) return true;
  return false;
}

export function parseOpenCodeStatsJson(rawInput) {
  let data = rawInput;
  if (typeof rawInput === 'string') {
    const trimmed = rawInput.trim();
    if (!trimmed) return null;
    try {
      data = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!isPlainObject(data)) return null;

  let input = 0;
  let output = 0;
  let reasoning = 0;
  let cacheRead = 0;
  let cacheWrite = 0;
  let matchedModels = 0;

  const addBag = (bag) => {
    const t = extractTokenBag(bag);
    input += t.input;
    output += t.output;
    reasoning += t.reasoning;
    cacheRead += t.cacheRead;
    cacheWrite += t.cacheWrite;
  };

  if (Array.isArray(data.models)) {
    for (const item of data.models) {
      if (isGoogleAiPlanEntry(item)) {
        matchedModels += 1;
        addBag(item.tokens || item);
      }
    }
  } else if (isPlainObject(data.models)) {
    for (const [key, item] of Object.entries(data.models)) {
      if (isGoogleAiPlanEntry(item, key)) {
        matchedModels += 1;
        addBag(isPlainObject(item) ? (item.tokens || item) : null);
      }
    }
  }

  if (matchedModels === 0 && isPlainObject(data.tokens)) {
    addBag(data.tokens);
  }

  const totalTokens = input + output + reasoning + cacheRead + cacheWrite;
  const cacheHitPct = Math.round((cacheRead / Math.max(1, input + cacheRead)) * 100);
  return {
    ok: true,
    totalTokens,
    input,
    output,
    reasoning,
    cacheRead,
    cacheWrite,
    cacheHitPct,
    sessions: toNonNegInt(data.sessions),
    prompts: toNonNegInt(data.prompts),
    steps: toNonNegInt(data.steps),
  };
}

function findJsonStringField(raw, fieldName) {
  if (typeof raw !== 'string' || !raw) return null;
  const re = new RegExp(`"${fieldName}"\\s*:\\s*"`, 'g');
  let m;
  while ((m = re.exec(raw)) !== null) {
    let bs = 0;
    for (let k = m.index - 1; k >= 0 && raw[k] === '\\'; k -= 1) bs += 1;
    if (bs % 2 === 1) continue;
    let i = m.index + m[0].length;
    let out = '';
    while (i < raw.length) {
      const ch = raw[i];
      if (ch === '"') break;
      if (ch === '\\') {
        if (i + 1 >= raw.length) break;
        const nxt = raw[i + 1];
        if (nxt === '"' || nxt === '\\' || nxt === '/') { out += nxt; i += 2; }
        else if (nxt === 'n') { out += '\n'; i += 2; }
        else if (nxt === 'r') { out += '\r'; i += 2; }
        else if (nxt === 't') { out += '\t'; i += 2; }
        else if (nxt === 'b' || nxt === 'f') { i += 2; }
        else if (nxt === 'u' && i + 5 < raw.length) {
          const code = Number.parseInt(raw.slice(i + 2, i + 6), 16);
          if (Number.isFinite(code)) out += String.fromCharCode(code);
          i += 6;
        } else {
          out += nxt;
          i += 2;
        }
        continue;
      }
      out += ch;
      i += 1;
    }
    return { index: m.index, value: out };
  }
  return null;
}

function cleanActivityDetail(text, maxLen = 200, keepNewlines = false) {
  if (typeof text !== 'string' || !text) return '';
  const redacted = sanitizeSecretText(text);
  if (keepNewlines) {
    const normalized = redacted.replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]+/g, ' ');
    const lines = normalized.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 3);
    return lines.join('\n').slice(0, maxLen).trim();
  }
  return redacted.replace(/[\x00-\x1F\x7F]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function extractCodeTarget(code) {
  if (typeof code !== 'string' || !code.trim()) return '';
  const targetMatch =
    /(?:lineRanges|paths)\s*:\s*\[\s*(['"`])((?:\\.|(?!\1)[^\r\n]){1,100})\1/.exec(code) ||
    /(?:filePath|path|command|pattern|query)\s*:\s*(['"`])((?:\\.|(?!\1)[^\r\n]){1,100})\1/.exec(code);
  if (targetMatch && targetMatch[2]) return targetMatch[2].replace(/\\(["'`])/g, '$1').replace(/\\+$/, '').trim();
  const lines = code.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines.find((l) => !l.startsWith('//') && !/^const\s+cwd\s*=/.test(l)) || lines[0] || '';
}

export function parseLatestPartActivity(rawPart) {
  const fallback = { phase: '启动中', phaseKind: 'starting', detail: '' };
  if (typeof rawPart !== 'string' || !rawPart.trim()) return fallback;
  const sepIdx = rawPart.indexOf('::');
  if (sepIdx <= 0) return fallback;
  const partType = rawPart.slice(0, sepIdx).trim().toLowerCase();
  const rawJson = rawPart.slice(sepIdx + 2).trim();

  let parsed = null;
  if (rawJson.startsWith('{')) {
    try {
      const obj = JSON.parse(rawJson);
      if (isPlainObject(obj)) parsed = obj;
    } catch {}
  }

  if (partType === 'reasoning') {
    const rawText = typeof parsed?.text === 'string'
      ? parsed.text
      : (findJsonStringField(rawJson, 'text')?.value || '');
    const lines = rawText.replace(/\r\n?/g, '\n').split('\n');
    let firstLine = '';
    for (const line of lines) {
      const cleaned = line.replace(/\*\*/g, '').trim();
      if (cleaned) {
        firstLine = cleaned;
        break;
      }
    }
    return {
      phase: '深度思考中',
      phaseKind: 'thinking',
      detail: cleanActivityDetail(firstLine, 140, false),
    };
  }

  if (partType === 'tool') {
    let toolName = '';
    let code = '';
    let command = '';
    let filePath = '';
    let pattern = '';
    let description = '';

    if (parsed) {
      toolName = String(parsed.name || parsed.tool || '').trim().toLowerCase();
      const inp =
        (isPlainObject(parsed.state?.input) && parsed.state.input) ||
        (isPlainObject(parsed.input) && parsed.input) ||
        (isPlainObject(parsed.args) && parsed.args) ||
        parsed;
      code = typeof inp.code === 'string' ? inp.code : (typeof parsed.code === 'string' ? parsed.code : '');
      command = typeof inp.command === 'string' ? inp.command : (typeof parsed.command === 'string' ? parsed.command : '');
      filePath = typeof inp.filePath === 'string'
        ? inp.filePath
        : (typeof inp.path === 'string'
          ? inp.path
          : (typeof parsed.filePath === 'string' ? parsed.filePath : (typeof parsed.path === 'string' ? parsed.path : '')));
      pattern = typeof inp.pattern === 'string' ? inp.pattern : (typeof inp.query === 'string' ? inp.query : '');
      description = typeof inp.description === 'string' ? inp.description : '';
    } else {
      const mName = findJsonStringField(rawJson, 'name');
      const mTool = findJsonStringField(rawJson, 'tool');
      if (mName && mTool) {
        toolName = (mName.index <= mTool.index ? mName.value : mTool.value).trim().toLowerCase();
      } else {
        toolName = String((mName || mTool)?.value || '').trim().toLowerCase();
      }
      code = findJsonStringField(rawJson, 'code')?.value || '';
      command = findJsonStringField(rawJson, 'command')?.value || '';
      filePath = findJsonStringField(rawJson, 'filePath')?.value || findJsonStringField(rawJson, 'path')?.value || '';
      pattern = findJsonStringField(rawJson, 'pattern')?.value || findJsonStringField(rawJson, 'query')?.value || '';
      description = findJsonStringField(rawJson, 'description')?.value || '';
    }

    let phase = '执行工具';
    let phaseKind = 'tool';
    if (code.includes('apply_edits') || toolName === 'apply_edits') {
      phase = '批量改代码';
      phaseKind = 'edit';
    } else if (code.includes('batch_search') || toolName === 'batch_search') {
      phase = '批量搜代码';
      phaseKind = 'read';
    } else if (code.includes('quick_outline') || code.includes('read_slices') || toolName === 'quick_outline' || toolName === 'read_slices') {
      phase = '读代码结构';
      phaseKind = 'read';
    } else if (code.includes('run_checks') || code.includes('node --test') || toolName === 'run_checks') {
      phase = '跑校验测试';
      phaseKind = 'test';
    } else if (toolName === 'edit' || toolName === 'write') {
      phase = '修改文件';
      phaseKind = 'edit';
    } else if (toolName === 'read' || toolName === 'grep' || toolName === 'glob') {
      phase = '查阅代码';
      phaseKind = 'read';
    } else if (toolName === 'bash') {
      phase = '执行命令';
      phaseKind = 'test';
    }

    const rawDetail = filePath || command || extractCodeTarget(code) || pattern || description || toolName;
    return {
      phase,
      phaseKind,
      detail: cleanActivityDetail(rawDetail, 120, false),
    };
  }

  if (partType === 'text') {
    const rawText = typeof parsed?.text === 'string'
      ? parsed.text
      : (findJsonStringField(rawJson, 'text')?.value || '');
    return {
      phase: '输出总结',
      phaseKind: 'text',
      detail: cleanActivityDetail(rawText, 200, true),
    };
  }

  return fallback;
}

function cleanStreamText(text, maxLen = 1200, keepNewlines = true) {
  if (typeof text !== 'string' || !text) return '';
  const redacted = sanitizeSecretText(text);
  if (keepNewlines) {
    const normalized = redacted
      .replace(/\r\n?/g, '\n')
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    return normalized.length > maxLen ? normalized.slice(0, maxLen).trimEnd() : normalized;
  }
  return redacted.replace(/[\x00-\x1F\x7F]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function classifyToolPhase(toolName, code) {
  let phase = '执行工具';
  let phaseKind = 'tool';
  if (code.includes('apply_edits') || toolName === 'apply_edits') {
    phase = '批量改代码';
    phaseKind = 'edit';
  } else if (code.includes('batch_search') || toolName === 'batch_search') {
    phase = '批量搜代码';
    phaseKind = 'read';
  } else if (code.includes('quick_outline') || code.includes('read_slices') || toolName === 'quick_outline' || toolName === 'read_slices') {
    phase = '读代码结构';
    phaseKind = 'read';
  } else if (code.includes('run_checks') || code.includes('node --test') || toolName === 'run_checks') {
    phase = '跑校验测试';
    phaseKind = 'test';
  } else if (toolName === 'edit' || toolName === 'write') {
    phase = '修改文件';
    phaseKind = 'edit';
  } else if (toolName === 'read' || toolName === 'grep' || toolName === 'glob') {
    phase = '查阅代码';
    phaseKind = 'read';
  } else if (toolName === 'bash' || toolName === 'shell') {
    phase = '执行命令';
    phaseKind = 'test';
  }
  return { phase, phaseKind };
}

function extractToolTextValue(val) {
  if (typeof val === 'string') return val;
  if (Array.isArray(val)) {
    const parts = [];
    for (const item of val) {
      if (typeof item === 'string') parts.push(item);
      else if (isPlainObject(item) && typeof item.text === 'string') parts.push(item.text);
    }
    return parts.join('\n');
  }
  if (isPlainObject(val)) {
    if (typeof val.message === 'string') return val.message;
    if (typeof val.text === 'string') return val.text;
    try {
      return JSON.stringify(val);
    } catch {
      return '';
    }
  }
  return '';
}

function formatToolBodyPreview(toolName, inp, code, command) {
  if (code) return code;
  if (command) return command;
  if (!isPlainObject(inp)) return '';
  if (toolName === 'edit') {
    const oldStr = typeof inp.oldString === 'string' ? inp.oldString : (typeof inp.old_string === 'string' ? inp.old_string : '');
    const newStr = typeof inp.newString === 'string' ? inp.newString : (typeof inp.new_string === 'string' ? inp.new_string : '');
    if (oldStr || newStr) {
      const chunks = [];
      if (oldStr) chunks.push('- ' + oldStr.slice(0, 320));
      if (newStr) chunks.push('+ ' + newStr.slice(0, 420));
      return chunks.join('\n');
    }
  }
  if (toolName === 'write' && typeof inp.content === 'string') {
    return inp.content;
  }
  if (Array.isArray(inp.edits) && inp.edits.length > 0) {
    const lines = [];
    for (const ed of inp.edits.slice(0, 4)) {
      if (!isPlainObject(ed)) continue;
      if (typeof ed.path === 'string') lines.push(ed.path);
      if (Array.isArray(ed.hunks) && ed.hunks[0] && typeof ed.hunks[0].replacement === 'string') {
        lines.push('+ ' + ed.hunks[0].replacement.slice(0, 240));
      } else if (typeof ed.create === 'string') {
        lines.push('+ ' + ed.create.slice(0, 240));
      }
    }
    if (lines.length > 0) return lines.join('\n');
  }
  const keys = Object.keys(inp);
  if (keys.length === 0) return '';
  if (keys.length === 1 && (keys[0] === 'path' || keys[0] === 'filePath' || keys[0] === 'pattern' || keys[0] === 'query')) {
    return '';
  }
  try {
    return JSON.stringify(inp, null, 2);
  } catch {
    return '';
  }
}

export function parseStreamPart(row) {
  if (!isPlainObject(row)) return null;
  const partType = typeof row.type === 'string' ? row.type.trim().toLowerCase() : '';
  if (partType !== 'reasoning' && partType !== 'tool' && partType !== 'text') return null;

  let parsed = null;
  let rawJson = '';
  if (isPlainObject(row.data)) {
    parsed = row.data;
  } else if (typeof row.data === 'string') {
    rawJson = row.data.trim();
    if (rawJson.startsWith('{')) {
      try {
        const obj = JSON.parse(rawJson);
        if (isPlainObject(obj)) parsed = obj;
      } catch {}
    }
  }

  const messageId = sanitizeShortStr(row.message_id, 120);
  const ordinal = toNonNegInt(row.ordinal);
  const callId = sanitizeShortStr(row.call_id, 120);
  const timeCreated = toNonNegInt(row.time_created);
  const timeUpdated = toNonNegInt(row.time_updated);
  const key = `${messageId || 'm'}:${ordinal}`;

  if (partType === 'reasoning') {
    const rawText = typeof parsed?.text === 'string'
      ? parsed.text
      : (findJsonStringField(rawJson, 'text')?.value || '');
    if (!rawText || !rawText.trim()) return null;
    const normalized = rawText.replace(/\r\n?/g, '\n').trim();
    let title = '';
    let body = '';
    const headMatch = /^\*\*([^*\n]{1,140})\*\*(?:\s*\n+([\s\S]*)|\s+([\s\S]*))?$/.exec(normalized);
    if (headMatch) {
      title = cleanStreamText(headMatch[1], 120, false);
      body = cleanStreamText(headMatch[2] ?? headMatch[3] ?? '', 1400, true);
    } else {
      body = cleanStreamText(normalized, 1400, true);
    }
    if (!title && !body) return null;
    return {
      key,
      messageId,
      ordinal,
      type: 'reasoning',
      callId,
      timeCreated,
      timeUpdated,
      title,
      body,
    };
  }

  if (partType === 'tool') {
    let toolName = '';
    let code = '';
    let command = '';
    let filePath = '';
    let pattern = '';
    let description = '';
    let inp = null;

    if (parsed) {
      toolName = String(parsed.name || parsed.tool || '').trim().toLowerCase();
      inp =
        (isPlainObject(parsed.state?.input) && parsed.state.input) ||
        (isPlainObject(parsed.input) && parsed.input) ||
        (isPlainObject(parsed.args) && parsed.args) ||
        null;
      const src = inp || parsed;
      code = typeof src.code === 'string' ? src.code : (typeof parsed.code === 'string' ? parsed.code : '');
      command = typeof src.command === 'string'
        ? src.command
        : (typeof src.cmd === 'string' ? src.cmd : (typeof parsed.command === 'string' ? parsed.command : ''));
      filePath = typeof src.filePath === 'string'
        ? src.filePath
        : (typeof src.file_path === 'string'
          ? src.file_path
          : (typeof src.path === 'string'
            ? src.path
            : (Array.isArray(src.edits) && typeof src.edits[0]?.path === 'string'
              ? src.edits[0].path
              : (Array.isArray(src.paths) && typeof src.paths[0] === 'string'
                ? src.paths[0]
                : (Array.isArray(src.lineRanges) && typeof src.lineRanges[0] === 'string'
                  ? src.lineRanges[0]
                  : (typeof parsed.filePath === 'string' ? parsed.filePath : (typeof parsed.path === 'string' ? parsed.path : '')))))));
      pattern = typeof src.pattern === 'string'
        ? src.pattern
        : (typeof src.query === 'string'
          ? src.query
          : (Array.isArray(src.queries) && typeof src.queries[0]?.pattern === 'string' ? src.queries[0].pattern : ''));
      description = typeof src.description === 'string' ? src.description : '';
    } else {
      const mName = findJsonStringField(rawJson, 'name');
      const mTool = findJsonStringField(rawJson, 'tool');
      if (mName && mTool) {
        toolName = (mName.index <= mTool.index ? mName.value : mTool.value).trim().toLowerCase();
      } else {
        toolName = String((mName || mTool)?.value || '').trim().toLowerCase();
      }
      code = findJsonStringField(rawJson, 'code')?.value || '';
      command = findJsonStringField(rawJson, 'command')?.value || findJsonStringField(rawJson, 'cmd')?.value || '';
      filePath = findJsonStringField(rawJson, 'filePath')?.value ||
        findJsonStringField(rawJson, 'file_path')?.value ||
        findJsonStringField(rawJson, 'path')?.value || '';
      pattern = findJsonStringField(rawJson, 'pattern')?.value || findJsonStringField(rawJson, 'query')?.value || '';
      description = findJsonStringField(rawJson, 'description')?.value || '';
    }

    const rawStatus = String(
      parsed?.state?.status || parsed?.status || findJsonStringField(rawJson, 'status')?.value || ''
    ).trim().toLowerCase();
    const status =
      rawStatus === 'error' || rawStatus === 'failed'
        ? 'error'
        : (rawStatus === 'completed' || rawStatus === 'done' || rawStatus === 'success' ? 'completed' : 'running');

    const { phase, phaseKind } = classifyToolPhase(toolName, code);
    const rawTarget = filePath || command || extractCodeTarget(code) || pattern || description || toolName;
    const target = cleanStreamText(rawTarget, 160, false);
    const rawBody = formatToolBodyPreview(toolName, inp, code, command);
    const body = cleanStreamText(rawBody, 800, true);

    let rawOutput = '';
    if (parsed) {
      const st = isPlainObject(parsed.state) ? parsed.state : null;
      const errText = extractToolTextValue(st?.error ?? parsed.error);
      const outText = extractToolTextValue(st?.output ?? parsed.output ?? st?.content);
      rawOutput = status === 'error' ? (errText || outText) : (errText || outText);
    } else {
      rawOutput = findJsonStringField(rawJson, 'error')?.value || findJsonStringField(rawJson, 'output')?.value || '';
    }
    const outputPreview = cleanStreamText(rawOutput, 400, true);

    return {
      key,
      messageId,
      ordinal,
      type: 'tool',
      callId,
      timeCreated,
      timeUpdated,
      toolName: cleanStreamText(toolName || 'tool', 48, false) || 'tool',
      phase,
      phaseKind,
      status,
      target,
      body,
      outputPreview,
    };
  }

  const rawText = typeof parsed?.text === 'string'
    ? parsed.text
    : (findJsonStringField(rawJson, 'text')?.value || '');
  if (!rawText || !rawText.trim()) return null;
  const body = cleanStreamText(rawText, 1200, true);
  if (!body) return null;
  return {
    key,
    messageId,
    ordinal,
    type: 'text',
    callId,
    timeCreated,
    timeUpdated,
    body,
  };
}

function boundStreamItems(items, maxBytes = STREAM_MAX_BYTES) {
  if (!Array.isArray(items) || items.length === 0) {
    return { items: [], truncated: false };
  }
  const out = items.slice();
  let truncated = false;
  while (out.length > 1 && Buffer.byteLength(JSON.stringify(out), 'utf8') > maxBytes) {
    out.shift();
    truncated = true;
  }
  if (out.length === 1 && Buffer.byteLength(JSON.stringify(out), 'utf8') > maxBytes) {
    const only = { ...out[0] };
    if (typeof only.body === 'string' && only.body.length > 600) only.body = only.body.slice(0, 600);
    if (typeof only.bodyZh === 'string' && only.bodyZh.length > 600) only.bodyZh = only.bodyZh.slice(0, 600);
    if (typeof only.outputPreview === 'string' && only.outputPreview.length > 200) only.outputPreview = only.outputPreview.slice(0, 200);
    out[0] = only;
    truncated = true;
  }
  return { items: out, truncated };
}

function isMostlyCjk(text) {
  if (typeof text !== 'string' || !text) return false;
  const cjk = text.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g);
  if (!cjk || cjk.length === 0) return false;
  const letters = text.match(/\p{L}/gu);
  const total = Math.max(cjk.length, letters ? letters.length : 0);
  return total > 0 && cjk.length / total >= 0.3;
}

function buildReasoningTranslateSource(item) {
  const title = typeof item?.title === 'string' ? item.title.trim() : '';
  const body = typeof item?.body === 'string' ? item.body.trim() : '';
  const src = title ? (body ? `**${title}**\n\n${body}` : `**${title}**`) : body;
  return { src, hasTitle: Boolean(title) };
}

function stripOuterBold(line) {
  const trimmed = line.trim();
  if (trimmed.startsWith('**') && trimmed.endsWith('**') && trimmed.length >= 4) {
    if (!/^\*{3}[^*]+\*{3}$/.test(trimmed)) {
      return trimmed.slice(2, -2).trim();
    }
  }
  if (trimmed.startsWith('**') && !trimmed.startsWith('***')) {
    return trimmed.slice(2).trim();
  }
  return trimmed;
}

function parseTranslatedReasoning(rawText, hasTitle) {
  if (typeof rawText !== 'string' || !rawText.trim()) return null;
  const normalized = rawText
    .replace(/\r\n?/g, '\n')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!normalized) return null;

  if (!hasTitle) {
    const bodyZh = cleanStreamText(normalized, 1400, true);
    return bodyZh ? { titleZh: '', bodyZh } : null;
  }

  const nlIdx = normalized.indexOf('\n');
  let rawTitle = '';
  let rawBody = '';
  if (nlIdx >= 0) {
    rawTitle = stripOuterBold(normalized.slice(0, nlIdx));
    rawBody = normalized.slice(nlIdx + 1);
  } else {
    const inlineBold = /^\*\*\s*(.+?)\s*\*\*\s+([\s\S]+)$/.exec(normalized);
    if (inlineBold) {
      rawTitle = inlineBold[1];
      rawBody = inlineBold[2];
    } else {
      rawTitle = stripOuterBold(normalized);
      rawBody = '';
    }
  }

  const titleZh = cleanStreamText(rawTitle, 120, false);
  const bodyZh = cleanStreamText(rawBody, 1400, true);
  if (!titleZh && !bodyZh) return null;
  return { titleZh, bodyZh };
}

function buildStateDirWindows(state, stateValid, nowMs) {
  const stateDirWindows = [];
  if (!state) return stateDirWindows;
  if (Array.isArray(state.jobs)) {
    for (const j of state.jobs) {
      const key = normalizeDirKey(j?.cwd);
      if (!key) continue;
      const stTs = Number(j.startedAt) || Number(state.startedAt) || Number(state.updatedAt) || 0;
      const endTs = stateValid ? nowMs + 60_000 : ((Number(state.updatedAt) || stTs) + 60_000);
      stateDirWindows.push({ key, start: Math.max(0, stTs - 15_000), end: endTs });
    }
  }
  const singleKey = normalizeDirKey(state.cwd);
  if (singleKey && (stateValid || state.startedAt || state.updatedAt)) {
    const stTs = Number(state.startedAt) || Number(state.updatedAt) || 0;
    const endTs = stateValid ? nowMs + 60_000 : ((Number(state.updatedAt) || stTs) + 60_000);
    stateDirWindows.push({ key: singleKey, start: Math.max(0, stTs - 15_000), end: endTs });
  }
  return stateDirWindows;
}

function matchesConversationSession(row, safeCid, stateDirWindows) {
  if (!safeCid) return true;
  const cidLower = safeCid.toLowerCase();
  const cidPrefix = cidLower.slice(0, 8);
  const rawTitleWithTag = sanitizeShortStr(row?.title, 180);
  const rowCidTag = extractCidTag(rawTitleWithTag);
  if (rowCidTag && (rowCidTag === cidPrefix || cidLower.startsWith(rowCidTag))) return true;
  if (!rowCidTag && Array.isArray(stateDirWindows) && stateDirWindows.length > 0) {
    const dirKey = normalizeDirKey(sanitizeShortStr(row?.directory, 240));
    const timeCreated = toNonNegInt(row?.time_created);
    const timeUpdated = toNonNegInt(row?.time_updated);
    const timeBusy = toNonNegInt(row?.time_busy);
    const rowTs = Math.max(timeUpdated, timeBusy, timeCreated);
    return Boolean(dirKey && stateDirWindows.some((w) => w.key === dirKey && rowTs >= w.start && (timeCreated <= w.end || !timeCreated)));
  }
  return false;
}

function normalizeDirKey(dir) {
  const s = sanitizeShortStr(dir, 240);
  if (!s) return '';
  return s === '/' ? '/' : s.replace(/\/+$/, '');
}

function formatTaskModel(rawModel) {
  if (!rawModel) return '';
  let obj = null;
  if (isPlainObject(rawModel)) {
    obj = rawModel;
  } else if (typeof rawModel === 'string') {
    const trimmed = rawModel.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (isPlainObject(parsed)) obj = parsed;
      } catch {}
    }
    if (!obj) {
      const short = trimmed.includes('/') ? trimmed.slice(trimmed.lastIndexOf('/') + 1) : trimmed;
      return sanitizeShortStr(short, 120);
    }
  }
  if (!obj) return '';
  const rawId = sanitizeShortStr(obj.modelID || obj.modelId || obj.id || obj.model || '', 100);
  const shortId = rawId.includes('/') ? rawId.slice(rawId.lastIndexOf('/') + 1) : rawId;
  const variant = sanitizeShortStr(obj.variant || obj.effort || '', 24);
  if (!shortId) return '';
  return variant ? `${shortId}#${variant}` : shortId;
}

export function mergeOpenCodeTasks({
  state = null,
  stateValid = false,
  dbSessions = [],
  now = Date.now(),
  activeWindowMs = 45 * 1000,
  conversationId = '',
} = {}) {
  const nowMs = typeof now === 'function' ? Number(now()) : (Number.isFinite(Number(now)) ? Number(now) : Date.now());
  const winMs = Number.isFinite(Number(activeWindowMs)) && Number(activeWindowMs) > 0 ? Number(activeWindowMs) : 45 * 1000;
  const safeCid = sanitizeConversationId(conversationId);
  const cidLower = safeCid.toLowerCase();
  const cidPrefix = cidLower.slice(0, 8);

  const stateDirWindows = safeCid ? buildStateDirWindows(state, stateValid, nowMs) : [];

  const active = [];
  const queued = [];
  const recentCandidates = [];

  if (Array.isArray(dbSessions)) {
    for (const row of dbSessions) {
      if (!isPlainObject(row)) continue;
      const directory = sanitizeShortStr(row.directory, 240);
      const dirKey = normalizeDirKey(directory);
      const repo = dirKey ? path.basename(dirKey) : '';
      const rawTitleWithTag = sanitizeShortStr(row.title, 180);
      const rowCidTag = extractCidTag(rawTitleWithTag);
      const rawTitle = stripCidTag(rawTitleWithTag);
      const timeCreated = toNonNegInt(row.time_created);
      const timeUpdated = toNonNegInt(row.time_updated);
      const timeBusy = toNonNegInt(row.time_busy);
      const timeIdle = toNonNegInt(row.time_idle);

      if (safeCid) {
        const tagMatches = Boolean(rowCidTag && (rowCidTag === cidPrefix || cidLower.startsWith(rowCidTag)));
        let stateMatches = false;
        if (!rowCidTag && dirKey && stateDirWindows.length > 0) {
          const rowTs = Math.max(timeUpdated, timeBusy, timeCreated);
          stateMatches = stateDirWindows.some((w) => w.key === dirKey && rowTs >= w.start && (timeCreated <= w.end || !timeCreated));
        }
        if (!tagMatches && !stateMatches) continue;
      }

      const model = formatTaskModel(row.model);
      const totalTokens =
        toNonNegInt(row.tokens_input) +
        toNonNegInt(row.tokens_output) +
        toNonNegInt(row.tokens_reasoning) +
        toNonNegInt(row.tokens_cache_read);
      const idleOutcome = sanitizeShortStr(row.idle_outcome, 32).toLowerCase();
      const activity = parseLatestPartActivity(row.latest_part);
      const rowId = sanitizeShortStr(row.id, 120) || `db:${dirKey || active.length + recentCandidates.length}`;

      const isActive =
        timeBusy > 0 &&
        (!timeIdle || timeIdle < timeBusy) &&
        nowMs - Math.max(timeUpdated, timeBusy) <= winMs;

      if (isActive) {
        const startedAt = timeBusy || timeCreated || nowMs;
        const genericTitle = !rawTitle || /^new session\b/i.test(rawTitle) || rawTitle === repo;
        active.push({
          id: rowId,
          status: 'running',
          title: rawTitle || repo || 'OpenCode 任务',
          repo,
          directory,
          branch: '',
          model,
          startedAt,
          durationMs: Math.max(0, nowMs - startedAt),
          phase: activity.phase,
          phaseKind: activity.phaseKind,
          detail: activity.detail,
          totalTokens,
          source: 'db',
          _dirKey: dirKey,
          _genericTitle: genericTitle,
        });
      } else {
        const status = idleOutcome && idleOutcome !== 'succeeded' && idleOutcome !== 'completed' ? 'failed' : 'done';
        const endTs = timeIdle || timeUpdated || 0;
        const startTs = timeBusy || timeCreated || 0;
        recentCandidates.push({
          id: rowId,
          status,
          title: rawTitle || repo || 'OpenCode 任务',
          repo,
          directory,
          model,
          durationMs: Math.max(0, endTs - startTs),
          updatedAt: timeIdle || timeUpdated || timeCreated || 0,
          phase: activity.phase,
          phaseKind: activity.phaseKind,
          detail: activity.detail,
          totalTokens,
          _sortUpdatedAt: timeUpdated || timeIdle || timeCreated || 0,
        });
      }
    }
  }

  if (stateValid && Array.isArray(state?.jobs)) {
    for (const job of state.jobs) {
      if (!isPlainObject(job)) continue;
      const status = sanitizeShortStr(job.status, 32).toLowerCase();
      const jobDir = sanitizeShortStr(job.cwd, 240);
      const jobDirKey = normalizeDirKey(jobDir);
      const jobRepo = jobDirKey ? path.basename(jobDirKey) : '';
      const jobName = sanitizeShortStr(job.name, 80);
      const jobBranch = sanitizeShortStr(job.branch, 80);
      const jobModel = formatTaskModel(job.model);
      const jobStartedAt = Number.isFinite(Number(job.startedAt)) && Number(job.startedAt) > 0 ? Number(job.startedAt) : null;

      if (status === 'running') {
        const match = jobDirKey ? active.find((item) => item.source === 'db' && item._dirKey === jobDirKey) : null;
        if (match) {
          if (jobName && match._genericTitle) {
            match.title = jobName;
            match._genericTitle = false;
          }
          if (jobBranch && !match.branch) match.branch = jobBranch;
          if (jobModel && !match.model) match.model = jobModel;
          if (jobStartedAt && (!match.startedAt || jobStartedAt < match.startedAt)) {
            match.startedAt = jobStartedAt;
            match.durationMs = Math.max(0, nowMs - jobStartedAt);
          }
        } else {
          const startedAt = jobStartedAt || nowMs;
          active.push({
            id: `job:running:${jobName || jobDirKey || active.length}`,
            status: 'running',
            title: jobName || jobRepo || 'OpenCode 任务',
            repo: jobRepo,
            directory: jobDir,
            branch: jobBranch,
            model: jobModel,
            startedAt,
            durationMs: jobStartedAt ? Math.max(0, nowMs - jobStartedAt) : toNonNegInt(job.durationMs),
            phase: '执行中',
            phaseKind: 'tool',
            detail: '',
            totalTokens: 0,
            source: 'state',
            _dirKey: jobDirKey,
            _genericTitle: false,
          });
        }
      } else if (status === 'queued') {
        queued.push({
          id: `job:queued:${jobName || jobDirKey || queued.length}`,
          status: 'queued',
          title: jobName || jobRepo || '排队任务',
          repo: jobRepo,
          directory: jobDir,
          branch: jobBranch,
          model: jobModel,
          startedAt: jobStartedAt,
          durationMs: toNonNegInt(job.durationMs),
          phase: '排队中',
          phaseKind: 'queued',
          detail: '',
          totalTokens: 0,
          source: 'state',
        });
      }
    }
  }

  if (stateValid && state?.task && active.length === 0) {
    const startedAt = Number.isFinite(Number(state.startedAt)) && Number(state.startedAt) > 0 ? Number(state.startedAt) : nowMs;
    active.push({
      id: 'state:primary',
      status: 'running',
      title: sanitizeShortStr(state.task, 160),
      repo: '',
      directory: '',
      branch: sanitizeShortStr(state.branch, 120),
      model: formatTaskModel(state.model),
      startedAt,
      durationMs: Math.max(0, nowMs - startedAt),
      phase: '执行中',
      phaseKind: 'tool',
      detail: '',
      totalTokens: 0,
      source: 'state',
      _dirKey: '',
      _genericTitle: false,
    });
  }

  active.sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));
  recentCandidates.sort((a, b) => b._sortUpdatedAt - a._sortUpdatedAt);

  return {
    active: active.slice(0, 8).map(({ _dirKey, _genericTitle, ...rest }) => rest),
    queued: queued.slice(0, 8),
    recent: recentCandidates.slice(0, 5).map(({ _sortUpdatedAt, ...rest }) => rest),
  };
}

export function createOpenCodeStudioService({
  stateDir = DEFAULT_STATE_DIR,
  now = Date.now,
  execFile = execFileAsync,
  spawnProcess = nodeSpawn,
  sleep = defaultSleep,
  isPidAlive = defaultIsPidAlive,
  verifyPidCommand,
  killPid = defaultKillPid,
  currentPid = process.pid,
  existsSync = fs.existsSync,
  homedir = os.homedir,
  dbPath,
  sqliteBin,
  sqliteExecFile,
  translateWaitMs = STREAM_TRANSLATE_WAIT_MS,
} = {}) {
  let pgrepCache = { checkedAt: 0, running: false, inFlight: null };
  let quotaCache = { fetchedAt: 0, value: null, inFlight: null };
  let tasksCache = { fetchedAt: 0, value: null, inFlight: null };
  const streamCache = new Map();
  const translationCache = new Map();
  const translationInFlight = new Map();
  const untrackedStartedByCid = new Map();
  const dbPromotedByCid = new Map();
  const rawTranslateWaitMs = Number(translateWaitMs);
  const effectiveTranslateWaitMs = Number.isFinite(rawTranslateWaitMs)
    ? Math.max(0, Math.floor(rawTranslateWaitMs))
    : STREAM_TRANSLATE_WAIT_MS;
  let translationEpoch = 0;
  let activeTranslations = 0;
  const translationQueue = [];

  function getTranslationCache(key) {
    if (!translationCache.has(key)) return null;
    const val = translationCache.get(key);
    translationCache.delete(key);
    translationCache.set(key, val);
    return val;
  }

  function setTranslationCache(key, val) {
    if (translationCache.has(key)) {
      translationCache.delete(key);
    } else if (translationCache.size >= STREAM_TRANSLATE_CACHE_MAX) {
      const oldestKey = translationCache.keys().next().value;
      if (oldestKey !== undefined) translationCache.delete(oldestKey);
    }
    translationCache.set(key, val);
  }

  function runTranslationSlot(fn) {
    return new Promise((resolve) => {
      const start = () => {
        activeTranslations += 1;
        Promise.resolve()
          .then(fn)
          .catch(() => {})
          .finally(() => {
            activeTranslations = Math.max(0, activeTranslations - 1);
            const next = translationQueue.shift();
            if (next) next();
            resolve();
          });
      };
      if (activeTranslations < STREAM_TRANSLATE_CONCURRENCY) {
        start();
      } else {
        translationQueue.push(start);
      }
    });
  }

  const rememberScoped = (map, key, val) => {
    if (map.size > 64) map.clear();
    map.set(key, val);
  };

  const shouldQuerySqlite = Boolean(sqliteExecFile || dbPath || execFile === execFileAsync);
  const effectiveDbPath = dbPath || path.join(homedir(), '.local', 'share', 'opencode', 'opencode.db');
  const dbRunner = sqliteExecFile || execFile;
  const defaultVerifyPidCommand = async (pid) => {
    if (!Number.isSafeInteger(pid) || pid <= 1) return '';
    try {
      const res = await execFile('ps', ['-p', String(pid), '-o', 'command='], {
        timeout: 1000,
        maxBuffer: 16 * 1024,
      });
      return (typeof res === 'string' ? res : String(res?.stdout || '')).trim();
    } catch {
      return '';
    }
  };
  const effectiveVerifyPidCommand =
    typeof verifyPidCommand === 'function' ? verifyPidCommand : defaultVerifyPidCommand;
  const effectiveKillPid = typeof killPid === 'function' ? killPid : defaultKillPid;
  const effectiveSpawnProcess = typeof spawnProcess === 'function' ? spawnProcess : nodeSpawn;
  const effectiveSleep = typeof sleep === 'function' ? sleep : defaultSleep;
  const safeIsPidAlive = (pid) => {
    try {
      return Boolean(isPidAlive(pid));
    } catch {
      return false;
    }
  };

  function resolveSqliteBinary() {
    if (sqliteBin) return sqliteBin;
    try {
      if (existsSync('/usr/bin/sqlite3')) return '/usr/bin/sqlite3';
    } catch {}
    return 'sqlite3';
  }

  async function checkPgrepRunning() {
    const ts = now();
    if (pgrepCache.checkedAt > 0 && ts - pgrepCache.checkedAt < PGREP_CACHE_TTL_MS) {
      return pgrepCache.running;
    }
    if (pgrepCache.inFlight) return pgrepCache.inFlight;
    const task = (async () => {
      let running = false;
      try {
        const res = await execFile('pgrep', ['-f', 'opencode run'], { timeout: 800, maxBuffer: 64 * 1024 });
        const stdout = typeof res === 'string' ? res : String(res?.stdout || '');
        const pids = stdout
          .split(/\r?\n/)
          .map((line) => Number.parseInt(line.trim(), 10))
          .filter((pid) => Number.isSafeInteger(pid) && pid > 0 && pid !== currentPid);
        running = pids.length > 0;
      } catch {
        running = false;
      }
      pgrepCache.checkedAt = now();
      pgrepCache.running = running;
      return running;
    })().finally(() => {
      pgrepCache.inFlight = null;
    });
    pgrepCache.inFlight = task;
    return task;
  }

  async function fetchQuota(opencodeRunning) {
    const ts = now();
    const ttl = opencodeRunning ? QUOTA_RUNNING_TTL_MS : QUOTA_IDLE_TTL_MS;
    if (quotaCache.value && quotaCache.fetchedAt > 0 && ts - quotaCache.fetchedAt < ttl) {
      return quotaCache.value;
    }
    if (quotaCache.inFlight) return quotaCache.inFlight;
    const task = (async () => {
      const bin = resolveOpenCodeBinary({ existsSync, homedir });
      try {
        const res = await execFile(bin, ['stats', '--models', '--days', '30', '--json'], {
          timeout: 5000,
          maxBuffer: 512 * 1024,
        });
        const stdout = typeof res === 'string' ? res : String(res?.stdout || '');
        const parsed = parseOpenCodeStatsJson(stdout);
        if (parsed) {
          const val = { ...parsed, updatedAt: now() };
          quotaCache.value = val;
          quotaCache.fetchedAt = val.updatedAt;
          return val;
        }
      } catch {}
      if (quotaCache.value) {
        return { ...quotaCache.value, stale: true };
      }
      return {
        ok: false,
        totalTokens: 0,
        input: 0,
        output: 0,
        reasoning: 0,
        cacheRead: 0,
        cacheWrite: 0,
        cacheHitPct: 0,
        sessions: 0,
        prompts: 0,
        steps: 0,
        updatedAt: now(),
      };
    })().finally(() => {
      quotaCache.inFlight = null;
    });
    quotaCache.inFlight = task;
    return task;
  }

  async function fetchDbTasks(opencodeRunning) {
    if (!shouldQuerySqlite) {
      return { rows: [], todayTokens: 0, updatedAt: now() };
    }
    let dbExists = false;
    try {
      dbExists = Boolean(existsSync(effectiveDbPath));
    } catch {
      dbExists = false;
    }
    if (!dbExists) {
      return { rows: [], todayTokens: 0, updatedAt: now() };
    }

    const ts = now();
    const anyDbPromoted = Array.from(dbPromotedByCid.values()).some(Boolean);
    const ttl = (opencodeRunning || anyDbPromoted) ? TASKS_RUNNING_TTL_MS : TASKS_IDLE_TTL_MS;
    if (tasksCache.value && tasksCache.fetchedAt > 0 && ts - tasksCache.fetchedAt < ttl) {
      return tasksCache.value;
    }
    if (tasksCache.inFlight) return tasksCache.inFlight;

    const task = (async () => {
      const bin = resolveSqliteBinary();
      const d = new Date(now());
      d.setHours(0, 0, 0, 0);
      const rawMidnight = Math.floor(d.getTime());
      const todayStartMs = Number.isSafeInteger(rawMidnight) && rawMidnight >= 0 ? rawMidnight : 0;
      const sql = [
        'SELECT s.id, s.title, s.directory, s.model,',
        '  s.tokens_input, s.tokens_output, s.tokens_reasoning, s.tokens_cache_read,',
        '  s.time_created, s.time_updated, s.time_busy, s.time_idle, s.idle_outcome,',
        "  (SELECT p.type || '::' || substr(p.data, 1, 600)",
        '   FROM session_part p WHERE p.session_id = s.id',
        '   ORDER BY p.time_updated DESC, p.ordinal DESC LIMIT 1) AS latest_part,',
        '  (SELECT COALESCE(SUM(t.tokens_input + t.tokens_output + t.tokens_reasoning + t.tokens_cache_read), 0)',
        `   FROM session_v2 t WHERE t.time_updated >= ${todayStartMs}) AS today_tokens`,
        'FROM session_v2 s',
        'WHERE s.time_archived IS NULL',
        'ORDER BY s.time_updated DESC',
        'LIMIT 24;',
      ].join(' ');
      try {
        const res = await dbRunner(
          bin,
          ['-readonly', '-json', '-cmd', '.timeout 200', effectiveDbPath, sql],
          { timeout: 1800, maxBuffer: 256 * 1024 }
        );
        const stdout = typeof res === 'string' ? res : String(res?.stdout || '');
        const trimmed = stdout.trim();
        let rows = [];
        if (trimmed) {
          const parsed = JSON.parse(trimmed);
          if (Array.isArray(parsed)) rows = parsed;
        }
        const todayTokens = rows.length > 0 ? toNonNegInt(rows[0]?.today_tokens) : 0;
        const val = { rows, todayTokens, updatedAt: now() };
        tasksCache.value = val;
        tasksCache.fetchedAt = val.updatedAt;
        return val;
      } catch {
        if (tasksCache.value) {
          return { ...tasksCache.value, stale: true };
        }
        return { rows: [], todayTokens: 0, updatedAt: now() };
      }
    })().finally(() => {
      tasksCache.inFlight = null;
    });
    tasksCache.inFlight = task;
    return task;
  }

  async function getStatus(opts = {}) {
    const safeCid = sanitizeConversationId(typeof opts === 'string' ? opts : opts?.conversationId);
    const fast = Boolean(isPlainObject(opts) && opts.fast);
    const scopeKey = safeCid || '__global__';
    const enabled = readOpenCodeEnabled(stateDir, safeCid);
    const state = readOpenCodeState(stateDir, safeCid);
    const isStateActive = Boolean(state && (state.status === 'running' || state.status === 'collab'));

    let opencodeRunning = false;
    let stateStatus = '';
    let stateValid = false;

    if (isStateActive && state.pid) {
      if (isPidAlive(state.pid)) {
        opencodeRunning = true;
        stateStatus = state.status;
        stateValid = true;
      } else if (!safeCid) {
        const pgrepActive = await checkPgrepRunning();
        if (pgrepActive) {
          opencodeRunning = true;
          stateStatus = '';
          stateValid = false;
        }
      }
    } else if (isStateActive && !state.pid) {
      const freshNoPid = Boolean(state.updatedAt && now() - state.updatedAt < STALE_NO_PID_MS);
      if (freshNoPid) {
        opencodeRunning = true;
        stateStatus = state.status;
        stateValid = true;
      } else if (!safeCid) {
        const pgrepActive = await checkPgrepRunning();
        if (pgrepActive) {
          opencodeRunning = true;
          stateStatus = state.status;
          stateValid = true;
        }
      }
    } else if (!safeCid) {
      const pgrepActive = await checkPgrepRunning();
      if (pgrepActive) {
        opencodeRunning = true;
        stateStatus = '';
        stateValid = false;
      }
    }

    let startedAt = null;
    if (opencodeRunning) {
      if (stateValid && state?.startedAt) {
        startedAt = state.startedAt;
        untrackedStartedByCid.delete(scopeKey);
      } else {
        let fallbackTs = untrackedStartedByCid.get(scopeKey) || 0;
        if (!fallbackTs) {
          fallbackTs = now();
          rememberScoped(untrackedStartedByCid, scopeKey, fallbackTs);
        }
        startedAt = fallbackTs;
      }
    } else {
      untrackedStartedByCid.delete(scopeKey);
    }

    const errTs = state?.updatedAt || state?.mtimeMs || 0;
    const quotaLimited = Boolean(
      state &&
      state.lastError === 'quota_429' &&
      errTs > 0 &&
      now() - errTs <= QUOTA_429_WINDOW_MS
    );

    let dbResult;
    let rawQuota;
    if (fast) {
      const anyDbPromoted = Array.from(dbPromotedByCid.values()).some(Boolean);
      const tasksTtl = (opencodeRunning || anyDbPromoted) ? TASKS_RUNNING_TTL_MS : TASKS_IDLE_TTL_MS;
      const hasCachedTasks = Boolean(tasksCache.value);
      if (hasCachedTasks) {
        dbResult = tasksCache.value;
        if (now() - tasksCache.fetchedAt >= tasksTtl) {
          void fetchDbTasks(opencodeRunning).catch(() => {});
        }
      }
      const hasCachedQuota = Boolean(quotaCache.value);
      if (hasCachedQuota) {
        rawQuota = quotaCache.value;
      }
      if (!hasCachedTasks && !hasCachedQuota) {
        [dbResult, rawQuota] = await Promise.all([
          fetchDbTasks(opencodeRunning),
          fetchQuota(opencodeRunning),
        ]);
      } else if (!hasCachedTasks) {
        dbResult = await fetchDbTasks(opencodeRunning);
      } else if (!hasCachedQuota) {
        rawQuota = await fetchQuota(opencodeRunning);
      }
    } else {
      [dbResult, rawQuota] = await Promise.all([
        fetchDbTasks(opencodeRunning),
        fetchQuota(opencodeRunning),
      ]);
    }

    const activeWindowMs = (stateValid || opencodeRunning) ? 12 * 60 * 1000 : 45 * 1000;
    const merged = mergeOpenCodeTasks({
      state,
      stateValid,
      dbSessions: dbResult.rows,
      now: now(),
      activeWindowMs,
      conversationId: safeCid,
    });
    const wasRunning = opencodeRunning;
    if (!opencodeRunning && merged.active.length > 0) {
      opencodeRunning = true;
      startedAt = merged.active[0].startedAt || now();
      rememberScoped(dbPromotedByCid, scopeKey, true);
    } else {
      dbPromotedByCid.delete(scopeKey);
    }

    if (fast) {
      if (quotaCache.value) {
        const quotaTtl = opencodeRunning ? QUOTA_RUNNING_TTL_MS : QUOTA_IDLE_TTL_MS;
        if (now() - quotaCache.fetchedAt >= quotaTtl) {
          void fetchQuota(opencodeRunning).catch(() => {});
        }
      }
    } else if (!wasRunning && opencodeRunning) {
      rawQuota = await fetchQuota(true);
    }
    const quota = { ...rawQuota, quotaLimited };
    const selectedModel = readOpenCodeModel(stateDir, safeCid);

    return {
      ok: true,
      conversationId: safeCid,
      enabled,
      selectedModel,
      opencodeRunning,
      stateStatus,
      task: stateValid && state?.task ? state.task : '',
      model: stateValid && state?.model ? state.model : '',
      branch: stateValid && state?.branch ? state.branch : '',
      startedAt,
      lastError: state?.lastError || '',
      quota,
      tasks: {
        active: merged.active,
        queued: merged.queued,
        recent: merged.recent,
        todayTokens: dbResult.todayTokens,
        updatedAt: dbResult.updatedAt,
        ...(dbResult.stale ? { stale: true } : {}),
      },
    };
  }

  function setEnabled(nextEnabled, conversationId = '') {
    const safeCid = sanitizeConversationId(conversationId);
    const enabled = writeOpenCodeEnabled(Boolean(nextEnabled), stateDir, safeCid);
    return { ok: true, conversationId: safeCid, enabled };
  }

  function setModel(selection, conversationId = '') {
    const safeCid = sanitizeConversationId(conversationId || selection?.conversationId);
    const selectedModel = writeOpenCodeModel(selection, stateDir, safeCid);
    if (!selectedModel) return { ok: false, error: 'invalid_model_spec' };
    return { ok: true, conversationId: safeCid, selectedModel };
  }

  async function stopTask({ conversationId = '', sessionId = '', pid } = {}) {
    void sessionId;
    const safeCid = sanitizeConversationId(conversationId);
    const state = readOpenCodeState(stateDir, safeCid);
    if (!state) {
      return { ok: false, error: 'no_stoppable_task', stopped: false, stoppedPids: [] };
    }

    const candidateSet = new Set();
    if (Number.isSafeInteger(state.pid) && state.pid > 1 && state.pid !== currentPid) {
      candidateSet.add(state.pid);
    }
    if (Array.isArray(state.jobs)) {
      for (const job of state.jobs) {
        if (
          job &&
          job.status === 'running' &&
          Number.isSafeInteger(job.pid) &&
          job.pid > 1 &&
          job.pid !== currentPid
        ) {
          candidateSet.add(job.pid);
        }
      }
    }

    let targetPids;
    if (pid !== undefined && pid !== null && pid !== '') {
      const reqPid =
        typeof pid === 'number'
          ? pid
          : (typeof pid === 'string' && /^\d+$/.test(pid.trim()) ? Number(pid.trim()) : NaN);
      if (!Number.isSafeInteger(reqPid) || reqPid <= 1 || reqPid === currentPid || !candidateSet.has(reqPid)) {
        return { ok: false, error: 'no_stoppable_task', stopped: false, stoppedPids: [] };
      }
      targetPids = [reqPid];
    } else {
      targetPids = Array.from(candidateSet);
    }

    if (targetPids.length === 0) {
      return { ok: false, error: 'no_stoppable_task', stopped: false, stoppedPids: [] };
    }

    const stoppedPids = [];
    for (const p of targetPids) {
      if (!Number.isSafeInteger(p) || p <= 1 || p === currentPid) continue;
      let alive = false;
      try {
        alive = Boolean(isPidAlive(p));
      } catch {
        alive = false;
      }
      if (!alive) continue;

      let cmdLine = '';
      try {
        const rawCmd = await effectiveVerifyPidCommand(p);
        cmdLine =
          typeof rawCmd === 'string'
            ? rawCmd
            : (rawCmd && typeof rawCmd.stdout === 'string' ? rawCmd.stdout : '');
      } catch {
        cmdLine = '';
      }
      if (!OPENCODE_PROCESS_CMD_RE.test(cmdLine)) continue;

      try {
        await effectiveKillPid(p, 'SIGTERM');
        stoppedPids.push(p);
      } catch {}
    }

    if (stoppedPids.length === 0) {
      return { ok: false, error: 'no_stoppable_task', stopped: false, stoppedPids: [] };
    }

    const nextJobs = Array.isArray(state.jobs)
      ? state.jobs.map((job) =>
          job && job.status === 'running'
            ? { ...job, status: 'stopped', pid: null }
            : { ...job }
        )
      : [];
    const nextState = {
      conversationId: safeCid || state.conversationId || '',
      status: 'idle',
      task: state.task || '',
      model: state.model || '',
      branch: state.branch || '',
      cwd: state.cwd || '',
      startedAt: state.startedAt || null,
      pid: null,
      lastError: 'stopped_by_user',
      updatedAt: now(),
      jobs: nextJobs,
    };
    writeOpenCodeState(nextState, stateDir, safeCid);
    pgrepCache = { checkedAt: 0, running: false, inFlight: null };
    tasksCache = { fetchedAt: 0, value: null, inFlight: null };
    streamCache.clear();
    const scopeKey = safeCid || '__global__';
    untrackedStartedByCid.delete(scopeKey);
    dbPromotedByCid.delete(scopeKey);

    return { ok: true, stopped: true, stoppedPids };
  }

  async function steerTask({ conversationId = '', sessionId = '', instruction = '' } = {}) {
    const safeSessionId = typeof sessionId === 'string' ? sessionId.trim() : '';
    if (!SESSION_ID_RE.test(safeSessionId)) {
      return { ok: false, error: 'invalid_session_id' };
    }
    if (typeof instruction !== 'string') {
      return { ok: false, error: 'invalid_instruction' };
    }
    const cleanInstruction = instruction.replace(/\0/g, '').trim();
    if (!cleanInstruction || cleanInstruction.length > STEER_INSTRUCTION_MAX_CHARS) {
      return { ok: false, error: 'invalid_instruction' };
    }

    const safeCid = sanitizeConversationId(conversationId);
    if (!shouldQuerySqlite || !effectiveDbPath) {
      return { ok: false, error: 'session_not_found' };
    }
    let dbExists = false;
    try {
      dbExists = Boolean(existsSync(effectiveDbPath));
    } catch {
      dbExists = false;
    }
    if (!dbExists) {
      return { ok: false, error: 'session_not_found' };
    }

    const sqliteBinPath = resolveSqliteBinary();
    const sessionSql = [
      'SELECT id, title, directory, model, time_created, time_updated, time_busy, time_idle, idle_outcome',
      'FROM session_v2',
      `WHERE id = '${safeSessionId}' AND time_archived IS NULL`,
      'LIMIT 1;',
    ].join(' ');
    let sessionRow = null;
    try {
      const sRes = await dbRunner(
        sqliteBinPath,
        ['-readonly', '-json', '-cmd', '.timeout 200', effectiveDbPath, sessionSql],
        { timeout: 1800, maxBuffer: 64 * 1024 }
      );
      const sOut = (typeof sRes === 'string' ? sRes : String(sRes?.stdout || '')).trim();
      if (sOut) {
        const parsedRows = JSON.parse(sOut);
        if (Array.isArray(parsedRows) && isPlainObject(parsedRows[0])) {
          sessionRow = parsedRows[0];
        }
      }
    } catch {
      return { ok: false, error: 'session_query_failed' };
    }
    if (!sessionRow) {
      return { ok: false, error: 'session_not_found' };
    }

    const nowMs = now();
    const state = readOpenCodeState(stateDir, safeCid);
    if (safeCid) {
      const hasAlivePid = Boolean(
        state && (
          (state.pid && safeIsPidAlive(state.pid)) ||
          (Array.isArray(state.jobs) && state.jobs.some((j) => j.pid && safeIsPidAlive(j.pid)))
        )
      );
      const stateValid = Boolean(
        state && (hasAlivePid || (!state.pid && state.updatedAt && nowMs - state.updatedAt <= STALE_NO_PID_MS))
      );
      const stateDirWindows = buildStateDirWindows(state, stateValid, nowMs);
      if (!matchesConversationSession(sessionRow, safeCid, stateDirWindows)) {
        return { ok: false, error: 'session_not_found' };
      }
    }

    const sessionDir = sanitizeShortStr(sessionRow.directory, 240);
    let dirExists = false;
    if (sessionDir) {
      try {
        dirExists = Boolean(existsSync(sessionDir));
      } catch {
        dirExists = false;
      }
    }
    if (!sessionDir || !dirExists) {
      return { ok: false, error: 'invalid_session_directory' };
    }

    const hasLiveCandidatePid = Boolean(
      state && (
        (Number.isSafeInteger(state.pid) && state.pid > 1 && state.pid !== currentPid && safeIsPidAlive(state.pid)) ||
        (Array.isArray(state.jobs) &&
          state.jobs.some(
            (job) =>
              job &&
              job.status === 'running' &&
              Number.isSafeInteger(job.pid) &&
              job.pid > 1 &&
              job.pid !== currentPid &&
              safeIsPidAlive(job.pid)
          ))
      )
    );
    if (hasLiveCandidatePid) {
      const stopRes = await stopTask({ conversationId: safeCid, sessionId: safeSessionId });
      if (stopRes.stopped && Array.isArray(stopRes.stoppedPids) && stopRes.stoppedPids.length > 0) {
        const maxSteps = Math.ceil(STEER_STOP_WAIT_MS / STEER_STOP_POLL_MS);
        for (let step = 0; step < maxSteps; step += 1) {
          if (!stopRes.stoppedPids.some((p) => safeIsPidAlive(p))) break;
          await effectiveSleep(STEER_STOP_POLL_MS);
        }
      }
    }

    const modelSpec = readOpenCodeModel(stateDir, safeCid).spec;
    const bin = resolveOpenCodeBinary({ existsSync, homedir });
    let child = null;
    try {
      child = effectiveSpawnProcess(
        bin,
        ['run', '--auto', '-m', modelSpec, '--session', safeSessionId, cleanInstruction],
        { cwd: sessionDir, stdio: ['ignore', 'ignore', 'pipe'] }
      );
    } catch {
      return { ok: false, error: 'spawn_failed' };
    }
    if (!child || !Number.isSafeInteger(child.pid) || child.pid <= 1) {
      try { child?.once?.('error', () => {}); } catch {}
      return { ok: false, error: 'spawn_failed' };
    }

    const childPid = child.pid;
    try { child.unref?.(); } catch {}
    try { child.stderr?.unref?.(); } catch {}

    const cleanTitle = cleanStreamText(stripCidTag(sanitizeShortStr(sessionRow.title, 180)), 120, false);
    const startedAt = now();
    const nextState = {
      conversationId: safeCid,
      status: 'collab',
      task: cleanTitle || path.basename(sessionDir) || 'OpenCode 纠偏续跑',
      model: modelSpec,
      branch: '',
      cwd: sessionDir,
      startedAt,
      pid: childPid,
      lastError: null,
      updatedAt: startedAt,
      jobs: [],
    };
    writeOpenCodeState(nextState, stateDir, safeCid);
    pgrepCache = { checkedAt: 0, running: false, inFlight: null };
    tasksCache = { fetchedAt: 0, value: null, inFlight: null };
    streamCache.clear();
    const scopeKey = safeCid || '__global__';
    untrackedStartedByCid.delete(scopeKey);
    dbPromotedByCid.delete(scopeKey);

    let stderrTail = '';
    if (child.stderr && typeof child.stderr.on === 'function') {
      child.stderr.on('data', (chunk) => {
        const text = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk || '');
        if (!text) return;
        const redacted = sanitizeSecretText(text);
        const combined = stderrTail + redacted;
        stderrTail =
          combined.length > STEER_STDERR_MAX_BYTES
            ? combined.slice(-STEER_STDERR_MAX_BYTES)
            : combined;
      });
      if (typeof child.stderr.once === 'function') {
        child.stderr.once('error', () => {});
      }
    }

    let settled = false;
    const handleChildEnd = (code, err) => {
      if (settled) return;
      settled = true;
      try {
        const curState = readOpenCodeState(stateDir, safeCid);
        if (!curState || curState.pid !== childPid) return;
        const combinedTail = sanitizeSecretText(
          stderrTail + (err ? `\n${err?.message || String(err)}` : '')
        );
        const lastError = /429|quota|rate.?limit/i.test(combinedTail)
          ? 'quota_429'
          : (code && code !== 0 ? `exit_${code}` : null);
        writeOpenCodeState(
          {
            conversationId: safeCid || curState.conversationId || '',
            status: 'idle',
            task: curState.task || '',
            model: curState.model || '',
            branch: curState.branch || '',
            cwd: curState.cwd || '',
            startedAt: curState.startedAt || null,
            pid: null,
            lastError,
            updatedAt: now(),
            jobs: Array.isArray(curState.jobs) ? curState.jobs : [],
          },
          stateDir,
          safeCid
        );
        pgrepCache = { checkedAt: 0, running: false, inFlight: null };
        tasksCache = { fetchedAt: 0, value: null, inFlight: null };
        streamCache.clear();
      } catch {}
    };
    if (typeof child.once === 'function') {
      child.once('exit', (code) => handleChildEnd(code, null));
      child.once('error', (err) => handleChildEnd(1, err));
    }

    return { ok: true, steered: true, pid: childPid, sessionId: safeSessionId };
  }

  async function attachReasoningTranslations(
    parsedItems,
    { translator, translateMode = 'machine', targetLang = 'zh-CN' } = {}
  ) {
    if (!Array.isArray(parsedItems) || parsedItems.length === 0) {
      return { items: parsedItems || [], stillTranslatingItemKeys: new Set() };
    }

    const safeMode = String(translateMode || '').trim().toLowerCase() === 'ai' ? 'ai' : 'machine';
    const safeLang = String(targetLang || 'zh-CN').trim() || 'zh-CN';
    const canTranslate = Boolean(translator && typeof translator.translateThought === 'function');

    const metaByIndex = new Map();
    const eligibleIndicesDesc = [];
    for (let i = parsedItems.length - 1; i >= 0; i -= 1) {
      const item = parsedItems[i];
      if (!item || item.type !== 'reasoning') continue;
      const { src, hasTitle } = buildReasoningTranslateSource(item);
      if (!src || isMostlyCjk(src)) continue;
      const key = `${safeMode}\0${safeLang}\0${src}`;
      metaByIndex.set(i, { src, hasTitle, key });
      if (eligibleIndicesDesc.length < STREAM_TRANSLATE_MAX_ITEMS) {
        eligibleIndicesDesc.push(i);
      }
    }

    if (eligibleIndicesDesc.length === 0) {
      return { items: parsedItems, stillTranslatingItemKeys: new Set() };
    }

    const uncachedIndicesDesc = eligibleIndicesDesc.filter((idx) => {
      const meta = metaByIndex.get(idx);
      return Boolean(meta && !translationCache.has(meta.key));
    });
    const priorityIndices = uncachedIndicesDesc.slice(0, STREAM_TRANSLATE_PRIORITY_ITEMS);
    const secondaryIndices = uncachedIndicesDesc.slice(STREAM_TRANSLATE_PRIORITY_ITEMS);

    const enqueueTranslation = (idx) => {
      const meta = metaByIndex.get(idx);
      if (!meta || translationCache.has(meta.key)) return null;
      const existing = translationInFlight.get(meta.key);
      if (existing) return existing;
      if (!canTranslate) return null;

      const epoch = translationEpoch;
      let task;
      task = runTranslationSlot(async () => {
        if (epoch !== translationEpoch) return;
        const res = await translator.translateThought({
          text: meta.src,
          mode: safeMode,
          targetLang: safeLang,
        });
        if (res && res.ok && typeof res.text === 'string' && res.text.trim()) {
          const parsedZh = parseTranslatedReasoning(res.text, meta.hasTitle);
          if (parsedZh && epoch === translationEpoch) {
            setTranslationCache(meta.key, parsedZh);
          }
        }
      })
        .catch(() => {})
        .finally(() => {
          if (translationInFlight.get(meta.key) === task) {
            translationInFlight.delete(meta.key);
          }
        });
      translationInFlight.set(meta.key, task);
      return task;
    };

    const priorityPromises = new Set();
    for (const idx of priorityIndices) {
      const task = enqueueTranslation(idx);
      if (task) priorityPromises.add(task);
    }
    for (const idx of secondaryIndices) {
      enqueueTranslation(idx);
    }

    if (priorityPromises.size > 0 && effectiveTranslateWaitMs > 0) {
      let timer = null;
      try {
        await Promise.race([
          Promise.allSettled(Array.from(priorityPromises)),
          new Promise((resolve) => {
            timer = setTimeout(resolve, effectiveTranslateWaitMs);
            if (typeof timer?.unref === 'function') timer.unref();
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    const prioritizedSet = new Set(eligibleIndicesDesc);
    const stillTranslatingItemKeys = new Set();
    const outItems = parsedItems.map((item, idx) => {
      const meta = metaByIndex.get(idx);
      if (!meta) return item;
      const hit = getTranslationCache(meta.key);
      if (hit) {
        const next = { ...item };
        if (hit.titleZh) next.titleZh = hit.titleZh;
        if (hit.bodyZh) next.bodyZh = hit.bodyZh;
        return next;
      }
      if (prioritizedSet.has(idx) && translationInFlight.has(meta.key)) {
        stillTranslatingItemKeys.add(item.key);
      }
      return item;
    });

    return { items: outItems, stillTranslatingItemKeys };
  }

  async function fetchRawSessionStream(safeSessionId, safeCid, safeLimit) {
    const cacheKey = `${safeSessionId}\0${safeCid}\0${safeLimit}`;
    const ts = now();
    const cached = streamCache.get(cacheKey);
    if (cached && cached.value && cached.fetchedAt > 0 && ts - cached.fetchedAt < STREAM_CACHE_TTL_MS) {
      return cached.value;
    }
    if (cached && cached.inFlight) return cached.inFlight;

    const task = (async () => {
      const bin = resolveSqliteBinary();
      const sessionSql = [
        'SELECT id, title, directory, model, tokens_input, tokens_output, tokens_reasoning, tokens_cache_read, time_created, time_updated, time_busy, time_idle, idle_outcome',
        'FROM session_v2',
        `WHERE id = '${safeSessionId}' AND time_archived IS NULL`,
        'LIMIT 1;',
      ].join(' ');
      let sessionRow = null;
      try {
        const sRes = await dbRunner(
          bin,
          ['-readonly', '-json', '-cmd', '.timeout 200', effectiveDbPath, sessionSql],
          { timeout: 1800, maxBuffer: 64 * 1024 }
        );
        const sOut = (typeof sRes === 'string' ? sRes : String(sRes?.stdout || '')).trim();
        if (sOut) {
          const parsedRows = JSON.parse(sOut);
          if (Array.isArray(parsedRows) && isPlainObject(parsedRows[0])) {
            sessionRow = parsedRows[0];
          }
        }
      } catch {
        return { ok: false, error: 'session_query_failed' };
      }
      if (!sessionRow) {
        return { ok: false, error: 'session_not_found' };
      }

      const nowMs = now();
      if (safeCid) {
        const state = readOpenCodeState(stateDir, safeCid);
        const hasAlivePid = Boolean(
          state && (
            (state.pid && isPidAlive(state.pid)) ||
            (Array.isArray(state.jobs) && state.jobs.some((j) => j.pid && isPidAlive(j.pid)))
          )
        );
        const stateValid = Boolean(
          state && (hasAlivePid || (!state.pid && state.updatedAt && nowMs - state.updatedAt <= STALE_NO_PID_MS))
        );
        const stateDirWindows = buildStateDirWindows(state, stateValid, nowMs);
        if (!matchesConversationSession(sessionRow, safeCid, stateDirWindows)) {
          return { ok: false, error: 'session_not_found' };
        }
      }

      const partsSql = [
        'SELECT message_id, ordinal, type, call_id, time_created, time_updated, substr(data, 1, 8000) AS data',
        'FROM (',
        '  SELECT message_id, ordinal, type, call_id, time_created, time_updated, data',
        '  FROM session_part',
        `  WHERE session_id = '${safeSessionId}'`,
        "    AND type IN ('reasoning', 'tool', 'text')",
        '  ORDER BY time_created DESC, ordinal DESC',
        `  LIMIT ${safeLimit}`,
        ')',
        'ORDER BY time_created ASC, ordinal ASC;',
      ].join(' ');

      let partRows = [];
      try {
        const pRes = await dbRunner(
          bin,
          ['-readonly', '-json', '-cmd', '.timeout 200', effectiveDbPath, partsSql],
          { timeout: 1800, maxBuffer: 512 * 1024 }
        );
        const pOut = (typeof pRes === 'string' ? pRes : String(pRes?.stdout || '')).trim();
        if (pOut) {
          const parsedParts = JSON.parse(pOut);
          if (Array.isArray(parsedParts)) partRows = parsedParts;
        }
      } catch {
        if (cached && cached.value) return { ...cached.value, stale: true };
        return { ok: false, error: 'stream_query_failed' };
      }

      const parsedItems = [];
      for (const pRow of partRows) {
        const item = parseStreamPart(pRow);
        if (item) parsedItems.push(item);
      }

      const timeCreated = toNonNegInt(sessionRow.time_created);
      const timeUpdated = toNonNegInt(sessionRow.time_updated);
      const timeBusy = toNonNegInt(sessionRow.time_busy);
      const timeIdle = toNonNegInt(sessionRow.time_idle);
      const idleOutcome = sanitizeShortStr(sessionRow.idle_outcome, 32).toLowerCase();
      const isActive =
        timeBusy > 0 &&
        (!timeIdle || timeIdle < timeBusy) &&
        nowMs - Math.max(timeUpdated, timeBusy) <= STREAM_ACTIVE_WINDOW_MS;
      const status = isActive
        ? 'running'
        : (idleOutcome && idleOutcome !== 'succeeded' && idleOutcome !== 'completed' ? 'failed' : 'done');
      const totalTokens =
        toNonNegInt(sessionRow.tokens_input) +
        toNonNegInt(sessionRow.tokens_output) +
        toNonNegInt(sessionRow.tokens_reasoning) +
        toNonNegInt(sessionRow.tokens_cache_read);
      const durationMs = Math.max(
        0,
        (isActive ? nowMs : (timeIdle || timeUpdated || nowMs)) - (timeBusy || timeCreated || nowMs)
      );
      const dirKey = normalizeDirKey(sanitizeShortStr(sessionRow.directory, 240));
      const repo = dirKey ? path.basename(dirKey) : '';
      const cleanTitle = cleanStreamText(stripCidTag(sanitizeShortStr(sessionRow.title, 180)), 120, false);

      const rawVal = {
        ok: true,
        session: {
          id: safeSessionId,
          title: cleanTitle || repo || 'OpenCode 任务',
          model: formatTaskModel(sessionRow.model),
          status,
          totalTokens,
          durationMs,
          timeCreated,
          timeUpdated,
          timeBusy,
          timeIdle,
        },
        parsedItems,
        fetchedAt: now(),
      };
      if (streamCache.size >= 32 && !streamCache.has(cacheKey)) {
        const oldestKey = streamCache.keys().next().value;
        if (oldestKey !== undefined) streamCache.delete(oldestKey);
      }
      streamCache.set(cacheKey, { fetchedAt: rawVal.fetchedAt, value: rawVal, inFlight: null });
      return rawVal;
    })().finally(() => {
      const cur = streamCache.get(cacheKey);
      if (cur && cur.inFlight === task) {
        if (cur.value) cur.inFlight = null;
        else streamCache.delete(cacheKey);
      }
    });

    streamCache.set(cacheKey, {
      fetchedAt: cached?.fetchedAt || 0,
      value: cached?.value || null,
      inFlight: task,
    });
    return task;
  }

  async function getSessionStream({
    sessionId,
    conversationId = '',
    limit = 24,
    translate = false,
    translator = null,
    translateMode = 'machine',
    targetLang = 'zh-CN',
  } = {}) {
    const safeSessionId = typeof sessionId === 'string' ? sessionId.trim() : '';
    if (!SESSION_ID_RE.test(safeSessionId)) {
      return { ok: false, error: 'invalid_session_id' };
    }
    const safeCid = sanitizeConversationId(conversationId);
    const rawLimit = Number(limit);
    const safeLimit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(40, Math.floor(rawLimit)))
      : 24;

    if (!shouldQuerySqlite || !effectiveDbPath) {
      return { ok: false, error: 'session_not_found' };
    }
    let dbExists = false;
    try {
      dbExists = Boolean(existsSync(effectiveDbPath));
    } catch {
      dbExists = false;
    }
    if (!dbExists) {
      return { ok: false, error: 'session_not_found' };
    }

    const raw = await fetchRawSessionStream(safeSessionId, safeCid, safeLimit);
    if (!raw || !raw.ok) return raw;

    const wantTranslate = Boolean(translate);
    let itemsForResponse = raw.parsedItems;
    let stillTranslatingItemKeys = null;
    if (wantTranslate) {
      const translated = await attachReasoningTranslations(raw.parsedItems, {
        translator,
        translateMode,
        targetLang,
      });
      itemsForResponse = translated.items;
      stillTranslatingItemKeys = translated.stillTranslatingItemKeys;
    }

    const maxBytes = wantTranslate ? STREAM_TRANSLATE_MAX_BYTES : STREAM_MAX_BYTES;
    const bounded = boundStreamItems(itemsForResponse, maxBytes);
    const translating = Boolean(
      wantTranslate &&
      stillTranslatingItemKeys &&
      stillTranslatingItemKeys.size > 0 &&
      bounded.items.some((it) => stillTranslatingItemKeys.has(it.key))
    );

    const out = {
      ok: true,
      session: raw.session,
      items: bounded.items,
      truncated: bounded.truncated,
      fetchedAt: raw.fetchedAt,
      translating,
    };
    if (raw.stale) out.stale = true;
    return out;
  }

  function resetCaches() {
    pgrepCache = { checkedAt: 0, running: false, inFlight: null };
    quotaCache = { fetchedAt: 0, value: null, inFlight: null };
    tasksCache = { fetchedAt: 0, value: null, inFlight: null };
    streamCache.clear();
    translationCache.clear();
    translationInFlight.clear();
    translationEpoch += 1;
    untrackedStartedByCid.clear();
    dbPromotedByCid.clear();
  }

  return {
    getStatus,
    setEnabled,
    setModel,
    stopTask,
    steerTask,
    getSessionStream,
    checkPgrepRunning,
    fetchQuota,
    fetchDbTasks,
    resetCaches,
  };
}

const defaultService = createOpenCodeStudioService();

export function resetOpenCodeStudioCachesForTest() {
  defaultService.resetCaches();
}

export async function handleOpenCodeStudioBinding(
  rpc,
  entry,
  payload,
  executionContextId,
  { isTrustedHostContext, resolveTrustedBroadcastContextId, sendFireAndForgetEval, service, translator } = {}
) {
  if (typeof isTrustedHostContext !== 'function' || typeof sendFireAndForgetEval !== 'function') {
    return;
  }

  const initialCtx =
    typeof executionContextId === 'number' ? entry?.contextFrames?.get?.(executionContextId) : undefined;
  const expectedDocGen = typeof entry?.sidebarDocument === 'number' ? entry.sidebarDocument : null;
  const checkCtx = () =>
    isTrustedHostContext(entry, executionContextId, expectedDocGen, {
      stopped: Boolean(rpc?.channelOrchestrator?.services?._opencodeStudioStopped),
      expectedContext: initialCtx,
    });
  if (!checkCtx()) return;

  if (
    typeof payload !== 'string' ||
    payload.length > OPENCODE_STUDIO_MAX_PAYLOAD ||
    Buffer.byteLength(payload, 'utf8') > OPENCODE_STUDIO_MAX_PAYLOAD
  ) {
    return;
  }

  let parsed;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return;
  }
  if (!isPlainObject(parsed)) return;

  const reqId = Number.isSafeInteger(parsed.id) && parsed.id >= 0 ? parsed.id : null;
  if (reqId === null) return;

  const action = typeof parsed.action === 'string' ? parsed.action.trim() : '';
  const sendResolve = async (res, raw = false) => {
    const safeId = Number(reqId) | 0;
    const rExpr = raw ? serializeJsonForEval(res) : formatJsonArgForEval(res);
    const expr = `(() => { const r = ${rExpr}; if (typeof window.__agPrismOpenCodeStudioResolve === 'function') window.__agPrismOpenCodeStudioResolve(${safeId}, r); else if (window.__agPrismOpenCodeStudioBridge && typeof window.__agPrismOpenCodeStudioBridge.resolve === 'function') window.__agPrismOpenCodeStudioBridge.resolve(${safeId}, r); })()`;
    await sendFireAndForgetEval(entry.session, expr, executionContextId);
  };

  const cdp = typeof rpc?.getCdp === 'function' ? rpc.getCdp() : null;
  const readableCfg = typeof cdp?.readConfig === 'function' ? cdp.readConfig() : null;
  const channelEnabled =
    typeof cdp?.shouldEnableOpenCodeStudio === 'function'
      ? cdp.shouldEnableOpenCodeStudio(readableCfg)
      : !readableCfg || (readableCfg.opencodeStudio !== 'off' && readableCfg.opencodeStudio !== false);
  if (!channelEnabled) {
    const disabledRes = { ok: false, error: 'opencode_studio_disabled' };
    if (checkCtx()) await sendResolve(disabledRes, true);
    return disabledRes;
  }

  if (!OPENCODE_STUDIO_ALLOWED_ACTIONS.has(action)) {
    const errRes = { ok: false, error: `Unknown opencode studio action: ${action || 'empty'}` };
    if (checkCtx()) await sendResolve(errRes, true);
    return errRes;
  }

  const actionPayload = isPlainObject(parsed.payload)
    ? parsed.payload
    : (isPlainObject(parsed.input) ? parsed.input : {});
  const conversationId = sanitizeConversationId(actionPayload.conversationId);
  const svc = service || defaultService;

  let result;
  let broadcastPatch = null;
  try {
    if (!checkCtx()) return;
    if (action === 'get-status') {
      result = await svc.getStatus({ conversationId, fast: Boolean(actionPayload.fast) });
    } else if (action === 'set-enabled') {
      const rawEnabled = actionPayload.enabled;
      if (typeof rawEnabled !== 'boolean' && rawEnabled !== 'on' && rawEnabled !== 'off') {
        result = { ok: false, error: 'invalid_enabled_value' };
      } else {
        const nextEnabled = typeof rawEnabled === 'boolean' ? rawEnabled : rawEnabled === 'on';
        svc.setEnabled(nextEnabled, conversationId);
        broadcastPatch = conversationId ? { conversationId, enabled: nextEnabled } : { enabled: nextEnabled };
        result = await svc.getStatus({ conversationId });
      }
    } else if (action === 'set-model') {
      const setRes = svc.setModel(actionPayload, conversationId);
      if (!setRes.ok) {
        result = setRes;
      } else {
        broadcastPatch = conversationId
          ? { conversationId, selectedModel: setRes.selectedModel }
          : { selectedModel: setRes.selectedModel };
        result = await svc.getStatus({ conversationId });
      }
    } else if (action === 'get-session-stream') {
      if (actionPayload.translate) {
        let resolvedTranslator = translator || null;
        if (!resolvedTranslator && typeof rpc?.channelOrchestrator?.services?.ensureThoughtService === 'function') {
          try {
            resolvedTranslator = (await rpc.channelOrchestrator.services.ensureThoughtService()) || null;
          } catch {
            resolvedTranslator = null;
          }
        }
        if (!checkCtx()) return;
        const translateMode =
          String(readableCfg?.thoughtTranslate || '').trim().toLowerCase() === 'ai' ? 'ai' : 'machine';
        const targetLang = String(readableCfg?.language || 'zh-CN').trim() || 'zh-CN';
        result = await svc.getSessionStream({
          sessionId: actionPayload.sessionId,
          conversationId,
          limit: actionPayload.limit,
          translate: true,
          translator: resolvedTranslator,
          translateMode,
          targetLang,
        });
      } else {
        result = await svc.getSessionStream({
          sessionId: actionPayload.sessionId,
          conversationId,
          limit: actionPayload.limit,
        });
      }
    } else if (action === 'stop-task') {
      const stopRes = await svc.stopTask({
        conversationId,
        sessionId: actionPayload.sessionId,
        pid: actionPayload.pid,
      });
      if (!stopRes.ok) {
        result = stopRes;
      } else {
        broadcastPatch = conversationId ? { conversationId, refresh: true } : { refresh: true };
        result = {
          ...(await svc.getStatus({ conversationId })),
          stopped: true,
          stoppedPids: stopRes.stoppedPids,
        };
      }
    } else if (action === 'steer-task') {
      const steerRes = await svc.steerTask({
        conversationId,
        sessionId: actionPayload.sessionId,
        instruction: actionPayload.instruction,
      });
      if (!steerRes.ok) {
        result = steerRes;
      } else {
        broadcastPatch = conversationId ? { conversationId, refresh: true } : { refresh: true };
        result = {
          ...(await svc.getStatus({ conversationId })),
          steered: true,
          pid: steerRes.pid,
          sessionId: steerRes.sessionId,
        };
      }
    }
  } catch (err) {
    result = { ok: false, error: sanitizeSecretText(err?.message || err) };
  }

  if (checkCtx()) {
    await sendResolve(result);
  }

  if (broadcastPatch && result?.ok && typeof resolveTrustedBroadcastContextId === 'function') {
    const sessions = rpc?.sessionRegistry?.sessions;
    if (sessions && typeof sessions.values === 'function') {
      const patchExpr = `try { window.__agPrismOpenCodeStudio?.applyExternalUpdate?.(${serializeJsonForEval(broadcastPatch)}); } catch {}`;
      const tasks = [];
      for (const other of sessions.values()) {
        if (!other || other === entry || other.opencodeStudioSkipped) continue;
        const target = resolveTrustedBroadcastContextId(other);
        if (!target || !target.ok) continue;
        tasks.push(sendFireAndForgetEval(other.session, patchExpr, target.contextId, 2000));
      }
      if (tasks.length > 0) await Promise.allSettled(tasks);
    }
  }

  return result;
}
