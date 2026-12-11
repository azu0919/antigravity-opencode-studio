// Obsidian Prism — WallpaperMachine status.json 只读监控与自动跟随器（零第三方依赖 ESM）
import fs from 'node:fs';
import {
  WORKSHOP_ID_RE,
  isPlainObject,
  readSmallTextFileSingleFdSync,
} from './media-security.mjs';

const MAX_STATUS_FILE_BYTES = 64 * 1024;

export function readWallpaperMachineStatusSync(statusPath) {
  if (typeof statusPath !== 'string' || !statusPath.trim()) {
    return { ok: false, code: 'invalid-path' };
  }
  const target = statusPath.trim();
  let lst;
  try {
    lst = fs.lstatSync(target);
  } catch (err) {
    return { ok: false, code: err && err.code === 'ENOENT' ? 'status-not-found' : 'status-unreadable' };
  }
  if (lst.isSymbolicLink()) return { ok: false, code: 'symlink-not-allowed' };
  if (!lst.isFile()) return { ok: false, code: 'not-a-regular-file' };

  const raw = readSmallTextFileSingleFdSync(target, MAX_STATUS_FILE_BYTES);
  if (!raw) return { ok: false, code: 'status-unreadable' };

  let parsed;
  try {
    parsed = JSON.parse(raw.replace(/^\uFEFF/, '').trim());
  } catch {
    return { ok: false, code: 'invalid-json' };
  }
  if (!isPlainObject(parsed) || !Array.isArray(parsed.displays) || parsed.displays.length === 0) {
    return { ok: false, code: 'no-displays' };
  }

  const display =
    parsed.displays.find((d) => isPlainObject(d) && d.displayID === 'primary') ||
    parsed.displays.find((d) => isPlainObject(d));
  if (!display) return { ok: false, code: 'no-displays' };

  const wallpaperID = String(display.wallpaperID || '').trim();
  if (!WORKSHOP_ID_RE.test(wallpaperID)) {
    return { ok: false, code: 'invalid-wallpaper-id' };
  }

  return {
    ok: true,
    wallpaperID,
    wallpaperKind: String(display.wallpaperKind || '').trim().toLowerCase(),
    wallpaperTitle: String(display.wallpaperTitle || '').trim().slice(0, 160),
    isPlaying: display.isPlaying !== false,
    updatedAt: String(parsed.updatedAt || '').trim(),
  };
}

export function createWallpaperMachineFollower({ statusPath, intervalMs = 2500, onChange, log } = {}) {
  const targetPath = typeof statusPath === 'string' ? statusPath.trim() : '';
  const pollInterval = Math.max(
    20,
    Number.isFinite(Number(intervalMs)) && Number(intervalMs) > 0 ? Math.floor(Number(intervalMs)) : 2500
  );

  let running = false;
  let timer = null;
  let lastStatSig = '';
  let lastWallpaperId = '';
  let lastStatus = null;

  function pollNow({ force = false } = {}) {
    if (!targetPath) return null;
    let st;
    try {
      st = fs.lstatSync(targetPath);
    } catch {
      return null;
    }
    if (st.isSymbolicLink() || !st.isFile()) return null;

    const sig = `${st.mtimeMs}:${st.size}`;
    if (!force && sig === lastStatSig) return lastStatus;
    lastStatSig = sig;

    const res = readWallpaperMachineStatusSync(targetPath);
    if (!res.ok) return res;
    lastStatus = res;

    if (force || res.wallpaperID !== lastWallpaperId) {
      lastWallpaperId = res.wallpaperID;
      try {
        Promise.resolve(onChange?.(res)).catch((err) => {
          log?.(`[wallpaper] WallpaperMachine follower callback error: ${err?.message || err}`);
        });
      } catch (err) {
        log?.(`[wallpaper] WallpaperMachine follower callback threw: ${err?.message || err}`);
      }
    }
    return res;
  }

  function start({ syncImmediately = true } = {}) {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    running = true;
    timer = setInterval(() => {
      if (!running) return;
      pollNow({ force: false });
    }, pollInterval);
    timer.unref?.();
    if (syncImmediately) {
      pollNow({ force: true });
    }
  }

  function stop() {
    running = false;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function getSnapshot() {
    return {
      running,
      statusPath: targetPath,
      currentWallpaperId: lastStatus?.wallpaperID || '',
      currentWallpaperKind: lastStatus?.wallpaperKind || '',
      currentWallpaperTitle: lastStatus?.wallpaperTitle || '',
      updatedAt: lastStatus?.updatedAt || '',
    };
  }

  return { start, stop, pollNow, getSnapshot };
}
