#!/usr/bin/env node
// One-shot idempotent installer for Antigravity + OpenCode Studio
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { patchObsidianPrism, unpatchObsidianPrism, DEFAULT_PRISM_DIR } from './patch-obsidian-prism.mjs';
import { patchWallpaperMachine, unpatchWallpaperMachine } from './patch-wallpaper-machine.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function copyDirRecursive(srcDir, dstDir, dryRun = false) {
  const copied = [];
  const walk = (curSrc, curDst) => {
    const entries = fs.readdirSync(curSrc, { withFileTypes: true });
    if (!dryRun) fs.mkdirSync(curDst, { recursive: true });
    for (const ent of entries) {
      if (ent.name === '.DS_Store' || ent.name.endsWith('.tmp')) continue;
      const s = path.join(curSrc, ent.name);
      const d = path.join(curDst, ent.name);
      if (ent.isDirectory()) {
        walk(s, d);
      } else if (ent.isFile()) {
        if (!dryRun) {
          fs.copyFileSync(s, d);
          if (ent.name.endsWith('.mjs')) {
            try { fs.chmodSync(d, 0o755); } catch {}
          }
        }
        copied.push(path.relative(dstDir, d));
      }
    }
  };
  walk(srcDir, dstDir);
  return copied;
}

function writeAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, filePath);
}

function installOpenCodeMaster(home, dryRun) {
  const src = path.join(REPO_ROOT, 'plugins', 'opencode-master');
  const dst = path.join(home, '.gemini', 'config', 'plugins', 'opencode-master');
  const files = copyDirRecursive(src, dst, dryRun);
  return { ok: true, target: dst, files };
}

function configureOpenCode(home, dryRun) {
  const cfgDir = path.join(home, '.config', 'opencode');
  const agentsSrc = path.join(REPO_ROOT, 'opencode-config', 'AGENTS.md');
  const agentsDst = path.join(cfgDir, 'AGENTS.md');
  const cfgJsonPath = path.join(cfgDir, 'opencode.json');
  const agyFastMcp = path.join(home, '.gemini', 'config', 'plugins', 'agy-fast', 'dist', 'mcp-server.mjs');
  const hasAgyFast = fs.existsSync(agyFastMcp);

  const actions = [];
  const desiredAgents = fs.readFileSync(agentsSrc, 'utf8');
  if (fs.existsSync(agentsDst)) {
    const existing = fs.readFileSync(agentsDst, 'utf8');
    if (existing !== desiredAgents) {
      if (!dryRun) {
        fs.copyFileSync(agentsDst, `${agentsDst}.bak`);
        writeAtomic(agentsDst, desiredAgents);
      }
      actions.push('updated ~/.config/opencode/AGENTS.md (backed up previous to AGENTS.md.bak)');
    } else {
      actions.push('~/.config/opencode/AGENTS.md already up to date');
    }
  } else {
    if (!dryRun) writeAtomic(agentsDst, desiredAgents);
    actions.push('created ~/.config/opencode/AGENTS.md');
  }

  let cfg = {};
  if (fs.existsSync(cfgJsonPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(cfgJsonPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) cfg = parsed;
    } catch {
      if (!dryRun) fs.copyFileSync(cfgJsonPath, `${cfgJsonPath}.bak`);
      actions.push('existing opencode.json was invalid JSON; backed up to opencode.json.bak');
    }
  }

  if (hasAgyFast) {
    if (!cfg.mcp || typeof cfg.mcp !== 'object') cfg.mcp = {};
    if (!cfg.mcp.servers || typeof cfg.mcp.servers !== 'object') cfg.mcp.servers = {};
    cfg.mcp.servers['agy-fast'] = {
      type: 'local',
      command: [process.execPath, agyFastMcp],
    };
    actions.push(`mounted agy-fast MCP (${process.execPath})`);
  } else {
    actions.push('skipped agy-fast MCP mount (~/.gemini/config/plugins/agy-fast/dist/mcp-server.mjs not found)');
  }

  if (!Array.isArray(cfg.plugins)) cfg.plugins = [];
  if (!cfg.plugins.some((p) => typeof p === 'string' && p.startsWith('@tarquinen/opencode-dcp'))) {
    cfg.plugins.push('@tarquinen/opencode-dcp@latest');
    actions.push('added @tarquinen/opencode-dcp@latest plugin');
  } else {
    actions.push('@tarquinen/opencode-dcp already listed');
  }

  if (!dryRun) writeAtomic(cfgJsonPath, `${JSON.stringify(cfg, null, 2)}\n`);
  return { ok: true, configPath: cfgJsonPath, hasAgyFast, actions };
}

function reloadPrismDaemon(prismDir, dryRun) {
  if (process.platform === 'win32') {
    return { reloaded: false, reason: 'Windows: restart Antigravity or toggle Obsidian Prism in Plugins Manager to reload' };
  }
  const absPrism = path.resolve(prismDir);
  const expectedCwd = path.join(absPrism, 'sidecars', 'daemon');
  let pids = [];
  try {
    const out = execFileSync('pgrep', ['-f', 'main\\.mjs'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    pids = out.trim().split(/\r?\n/).map((s) => Number.parseInt(s.trim(), 10)).filter((n) => Number.isSafeInteger(n) && n > 0 && n !== process.pid);
  } catch {
    return { reloaded: false, reason: 'PrismDaemon not currently running' };
  }

  const matched = [];
  for (const pid of pids) {
    try {
      const lsofOut = execFileSync('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      const cwdLine = lsofOut.split(/\r?\n/).find((l) => l.startsWith('n'));
      const procCwd = cwdLine ? cwdLine.slice(1).trim() : '';
      if (procCwd !== absPrism && procCwd !== expectedCwd) continue;
      const cmdLine = execFileSync('ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (!/\bmain\.mjs\b/.test(cmdLine) && !cmdLine.includes('obsidian-prism')) continue;
      matched.push(pid);
      if (!dryRun) process.kill(pid, 'SIGTERM');
    } catch {}
  }
  return { reloaded: matched.length > 0, pids: matched };
}

function parseCli(argv) {
  const opts = {
    dryRun: false,
    skipPrism: false,
    skipWallpaper: false,
    skipOpencode: false,
    uninstallPrism: false,
    uninstallWallpaper: false,
    reloadPrism: false,
    prismDir: DEFAULT_PRISM_DIR,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--skip-prism') opts.skipPrism = true;
    else if (a === '--skip-wallpaper') opts.skipWallpaper = true;
    else if (a === '--skip-opencode') opts.skipOpencode = true;
    else if (a === '--uninstall-prism') opts.uninstallPrism = true;
    else if (a === '--uninstall-wallpaper') opts.uninstallWallpaper = true;
    else if (a === '--reload-prism') opts.reloadPrism = true;
    else if (a === '--prism-dir') opts.prismDir = argv[++i] || opts.prismDir;
  }
  return opts;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const opts = parseCli(process.argv.slice(2));
  const home = os.homedir();
  const report = { dryRun: opts.dryRun, steps: {} };

  if (opts.uninstallPrism) {
    report.steps.unpatchWallpaper = unpatchWallpaperMachine({ prismDir: opts.prismDir, dryRun: opts.dryRun });
    report.steps.unpatchPrism = unpatchObsidianPrism({ prismDir: opts.prismDir, dryRun: opts.dryRun });
    if (opts.reloadPrism) report.steps.reloadPrism = reloadPrismDaemon(opts.prismDir, opts.dryRun);
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exit(0);
  }

  if (opts.uninstallWallpaper) {
    report.steps.unpatchWallpaper = unpatchWallpaperMachine({ prismDir: opts.prismDir, dryRun: opts.dryRun });
    if (opts.reloadPrism) report.steps.reloadPrism = reloadPrismDaemon(opts.prismDir, opts.dryRun);
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exit(0);
  }

  report.steps.opencodeMaster = installOpenCodeMaster(home, opts.dryRun);
  if (!opts.skipOpencode) {
    report.steps.opencodeConfig = configureOpenCode(home, opts.dryRun);
  }
  if (!opts.skipPrism) {
    if (fs.existsSync(path.join(opts.prismDir, 'cdp.js'))) {
      report.steps.obsidianPrism = patchObsidianPrism({ prismDir: opts.prismDir, dryRun: opts.dryRun });
      if (!opts.dryRun) {
        execFileSync(process.execPath, ['--test', 'src/daemon/opencode-studio-rpc.test.mjs'], {
          cwd: opts.prismDir,
          stdio: 'pipe',
        });
        report.steps.prismRpcTests = 'PASS';
      }
      if (!opts.skipWallpaper) {
        report.steps.wallpaperMachine = patchWallpaperMachine({ prismDir: opts.prismDir, dryRun: opts.dryRun });
        if (!opts.dryRun) {
          execFileSync(process.execPath, ['--test', 'vendor/wallpaper/wallpaper-machine-scheme2.test.mjs'], {
            cwd: opts.prismDir,
            stdio: 'pipe',
          });
          report.steps.wallpaperScheme2Tests = 'PASS';
        }
      }
      if (opts.reloadPrism) {
        report.steps.reloadPrism = reloadPrismDaemon(opts.prismDir, opts.dryRun);
      }
    } else {
      report.steps.obsidianPrism = { skipped: true, reason: `Obsidian Prism not installed at ${opts.prismDir}` };
    }
  }

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}
