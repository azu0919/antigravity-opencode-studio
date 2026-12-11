#!/usr/bin/env node
// Environment diagnostics for Antigravity + OpenCode Studio (supports --json for AI-assisted installs)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function runCmd(bin, args, timeout = 4000) {
  try {
    const out = execFileSync(bin, args, { encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'pipe'] });
    return { ok: true, stdout: out.trim() };
  } catch (err) {
    return { ok: false, stdout: String(err?.stdout || '').trim(), stderr: String(err?.stderr || '').trim() };
  }
}

function resolveBin(name, extraPaths = []) {
  for (const p of extraPaths) {
    if (fs.existsSync(p)) return p;
  }
  const which = runCmd(process.platform === 'win32' ? 'where' : 'which', [name], 2000);
  if (which.ok && which.stdout) return which.stdout.split(/\r?\n/)[0].trim();
  return '';
}

export function runDoctor() {
  const home = os.homedir();
  const pluginsDir = path.join(home, '.gemini', 'config', 'plugins');
  const opencodeCfgDir = path.join(home, '.config', 'opencode');
  const checks = [];

  const nodeMajor = Number.parseInt(process.versions.node.split('.')[0], 10);
  checks.push({
    id: 'node',
    status: nodeMajor >= 20 ? 'ok' : 'fail',
    detail: `v${process.versions.node} (${process.execPath})`,
    fix: 'Install Node.js >= 20',
  });

  const rgBin = resolveBin('rg', ['/opt/homebrew/bin/rg', '/usr/local/bin/rg']);
  checks.push({
    id: 'ripgrep',
    status: rgBin ? 'ok' : 'warn',
    detail: rgBin || 'not found (agy-fast falls back to slower Node scan)',
    fix: 'brew install ripgrep',
  });

  const sqliteBin = resolveBin('sqlite3', ['/usr/bin/sqlite3', '/opt/homebrew/bin/sqlite3']);
  checks.push({
    id: 'sqlite3',
    status: sqliteBin ? 'ok' : 'warn',
    detail: sqliteBin || 'not found (live OpenCode DB task feed requires sqlite3)',
    fix: 'Install sqlite3 CLI',
  });

  const opencodeBin = resolveBin('opencode', [
    path.join(home, '.local', 'bin', 'opencode'),
    '/opt/homebrew/bin/opencode',
    '/usr/local/bin/opencode',
  ]);
  checks.push({
    id: 'opencode',
    status: opencodeBin ? 'ok' : 'fail',
    detail: opencodeBin ? `${opencodeBin} (${runCmd(opencodeBin, ['--version']).stdout || 'installed'})` : 'not found',
    fix: 'Install OpenCode CLI (https://opencode.ai) and run: opencode auth login',
  });

  if (opencodeBin) {
    const authRes = runCmd(opencodeBin, ['auth', 'list'], 5000);
    const hasUltra = /google-ai-plan|google/i.test(`${authRes.stdout}\n${authRes.stderr}`);
    checks.push({
      id: 'opencode-auth',
      status: hasUltra ? 'ok' : 'warn',
      detail: hasUltra ? 'Google account connected' : 'Google AI Ultra not detected in `opencode auth list`',
      fix: 'Run `opencode auth login` and select Google AI Ultra (personal @gmail.com)',
    });

    const mcpRes = runCmd(opencodeBin, ['mcp', 'list'], 5000);
    const hasAgyFastMcp = /agy-fast/i.test(`${mcpRes.stdout}\n${mcpRes.stderr}`);
    checks.push({
      id: 'opencode-mcp-agy-fast',
      status: hasAgyFastMcp ? 'ok' : 'warn',
      detail: hasAgyFastMcp ? 'agy-fast MCP configured' : 'agy-fast MCP not mounted in OpenCode',
      fix: 'Run `node scripts/install.mjs` after installing agy-fast plugin',
    });
  }

  for (const [id, relCheck, required, fix] of [
    ['plugin-agy-fast', path.join(pluginsDir, 'agy-fast', 'dist', 'mcp-server.mjs'), true, 'Install agy-fast plugin in Antigravity'],
    ['plugin-ponytail', path.join(pluginsDir, 'ponytail', 'rules', 'AGENTS.md'), false, 'Optional: install ponytail plugin in Antigravity'],
    ['plugin-opencode-master', path.join(pluginsDir, 'opencode-master', 'scripts', 'opencode-parallel.mjs'), true, 'Run `node scripts/install.mjs`'],
    ['opencode-agents-md', path.join(opencodeCfgDir, 'AGENTS.md'), true, 'Run `node scripts/install.mjs`'],
  ]) {
    const exists = fs.existsSync(relCheck);
    checks.push({
      id,
      status: exists ? 'ok' : (required ? 'fail' : 'warn'),
      detail: exists ? relCheck : 'missing',
      fix,
    });
  }

  const prismDir = path.join(pluginsDir, 'obsidian-prism');
  const prismInstalled = fs.existsSync(path.join(prismDir, 'cdp.js'));
  const ch27Installed = fs.existsSync(path.join(prismDir, 'vendor', 'opencode-studio', 'opencode-studio-client.js'));
  checks.push({
    id: 'plugin-obsidian-prism',
    status: prismInstalled ? (ch27Installed ? 'ok' : 'warn') : 'warn',
    detail: !prismInstalled
      ? 'not installed (optional UI visualization)'
      : (ch27Installed ? 'installed + Ch27 OpenCode Studio patched' : 'installed, Ch27 not patched yet'),
    fix: !prismInstalled ? 'Install obsidian-prism plugin, then run `node scripts/install.mjs --reload-prism`' : 'Run `node scripts/install.mjs --reload-prism`',
  });

  const wmAddonInstalled = fs.existsSync(path.join(prismDir, 'vendor', 'wallpaper', 'wallpaper-machine-follow.mjs'));
  const wmLibDir = path.join(home, 'Library', 'Application Support', 'WallpaperMachine', 'Library');
  const wmLibExists = process.platform === 'darwin' ? fs.existsSync(wmLibDir) : false;
  const wmDetails = [
    !prismInstalled
      ? 'obsidian-prism not installed'
      : (wmAddonInstalled ? 'WallpaperMachine Scheme 2 patched' : 'not patched yet'),
  ];
  if (process.platform === 'darwin') {
    wmDetails.push(wmLibExists
      ? '~/Library/Application Support/WallpaperMachine/Library detected'
      : '~/Library/Application Support/WallpaperMachine/Library not found');
  }
  checks.push({
    id: 'wallpaper-machine-addon',
    status: prismInstalled && wmAddonInstalled ? 'ok' : 'warn',
    detail: wmDetails.join('; '),
    fix: !prismInstalled
      ? 'Install obsidian-prism plugin, then run `node scripts/install.mjs --reload-prism`'
      : (wmAddonInstalled
        ? 'Optional on macOS: install WallpaperMachine to auto-sync ~/Library/Application Support/WallpaperMachine/Library'
        : 'Run `node scripts/install.mjs --reload-prism` or `npm run patch-wallpaper`'),
  });

  const failed = checks.filter((c) => c.status === 'fail').length;
  const warned = checks.filter((c) => c.status === 'warn').length;
  return { ok: failed === 0, failed, warned, checks };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const asJson = process.argv.includes('--json');
  const report = runDoctor();
  if (asJson) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    const icon = { ok: '✓', warn: '!', fail: '✗' };
    for (const c of report.checks) {
      process.stdout.write(`[${icon[c.status]}] ${c.id.padEnd(24)} ${c.detail}\n`);
      if (c.status !== 'ok') process.stdout.write(`    -> ${c.fix}\n`);
    }
    process.stdout.write(`\nSummary: ${report.ok ? 'READY' : 'ACTION NEEDED'} (fail=${report.failed}, warn=${report.warned})\n`);
  }
  process.exit(report.ok ? 0 : 1);
}
