#!/usr/bin/env node
// Minimal local state & toggle helper for opencode-master <-> Obsidian Prism Studio
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DIR = path.join(os.homedir(), '.gemini', 'cache', 'opencode-master');
const DEFAULT_MODEL = 'google-ai-plan/gemini-4-neon#xhigh';
const MODEL_RE = /^google-ai-plan\/(gemini-4-(?:neon|hydrogen|carbon)(?:#(?:low|medium|high|xhigh))?|gemini-3\.5-flash-lite)$/;
const SESSION_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;

function sanitizeSessionId(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return SESSION_ID_RE.test(s) ? s : '';
}

function parseArgs(argv) {
  let sessionId = sanitizeSessionId(process.env.AGY_CONVERSATION_ID || '');
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--session' || a === '--conversation' || a === '-s') {
      sessionId = sanitizeSessionId(argv[++i] || '');
    } else if (a.startsWith('--session=')) {
      sessionId = sanitizeSessionId(a.slice('--session='.length));
    } else {
      positional.push(a);
    }
  }
  return { sessionId, positional };
}

function sessionDir(sid) {
  return sid ? path.join(DIR, 'sessions', sid) : DIR;
}

function readModel(sid) {
  const candidates = sid ? [path.join(sessionDir(sid), 'model'), path.join(DIR, 'model')] : [path.join(DIR, 'model')];
  for (const file of candidates) {
    try {
      const raw = fs.readFileSync(file, 'utf8').trim();
      if (MODEL_RE.test(raw)) return raw;
    } catch {}
  }
  return DEFAULT_MODEL;
}

function readEnabled(sid) {
  const candidates = sid ? [path.join(sessionDir(sid), 'enabled'), path.join(DIR, 'enabled')] : [path.join(DIR, 'enabled')];
  for (const file of candidates) {
    try {
      const raw = fs.readFileSync(file, 'utf8').trim().toLowerCase();
      if (raw === 'off' || raw === 'false' || raw === '0') return 'off';
      if (raw === 'on' || raw === 'true' || raw === '1') return 'on';
    } catch {}
  }
  return 'on';
}

function writeAtomic(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, file);
}

const { sessionId, positional } = parseArgs(process.argv.slice(2));
const [cmd, a1 = '', a2 = '', a3 = '', a4 = ''] = positional;
const targetDir = sessionDir(sessionId);
const ENABLED_FILE = path.join(targetDir, 'enabled');
const MODEL_FILE = path.join(targetDir, 'model');
const STATE_FILE = path.join(targetDir, 'state.json');

if (cmd === 'enabled') {
  process.stdout.write(`${readEnabled(sessionId)}\n`);
} else if (cmd === 'set-enabled') {
  const val = /^(off|false|0)$/i.test(a1.trim()) ? 'off' : 'on';
  writeAtomic(ENABLED_FILE, `${val}\n`);
  process.stdout.write(`${val}\n`);
} else if (cmd === 'model') {
  process.stdout.write(`${readModel(sessionId)}\n`);
} else if (cmd === 'set-model') {
  const spec = a1.trim();
  if (!MODEL_RE.test(spec)) {
    process.stderr.write(`Invalid Google AI Ultra model spec: ${spec}\n`);
    process.exit(1);
  }
  writeAtomic(MODEL_FILE, `${spec}\n`);
  process.stdout.write(`${spec}\n`);
} else if (cmd === 'tag') {
  process.stdout.write(sessionId ? `[cid:${sessionId.slice(0, 8)}]\n` : '\n');
} else if (cmd === 'start' || cmd === 'collab') {
  const now = Date.now();
  const pid = Number.isInteger(Number(a4)) && Number(a4) > 0 ? Number(a4) : null;
  writeAtomic(
    STATE_FILE,
    JSON.stringify({
      conversationId: sessionId || '',
      status: cmd === 'collab' ? 'collab' : 'running',
      task: a1.slice(0, 120),
      model: a2 || readModel(sessionId),
      branch: a3 || '',
      cwd: process.cwd(),
      startedAt: now,
      pid,
      lastError: null,
      updatedAt: now,
    })
  );
} else if (cmd === 'done') {
  const now = Date.now();
  const err = a1.trim() || null;
  writeAtomic(
    STATE_FILE,
    JSON.stringify({
      conversationId: sessionId || '',
      status: 'idle',
      task: '',
      model: '',
      branch: '',
      cwd: process.cwd(),
      startedAt: null,
      pid: null,
      lastError: err,
      lastErrorAt: err ? now : null,
      updatedAt: now,
    })
  );
} else {
  process.stderr.write('Usage: opencode-state.mjs [--session <cid>] <enabled|set-enabled|model|set-model|tag|start|collab|done> [args]\n');
  process.exit(1);
}
