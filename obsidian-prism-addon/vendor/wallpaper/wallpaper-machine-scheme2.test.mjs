import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

import {
  ALLOWED_WEB_ASSET_MIME,
  ALLOWED_WEB_ENTRY_EXTENSIONS,
  MAX_WEB_ASSET_BYTES,
  MAX_WEB_ENTRY_BYTES,
  validateWebWallpaperAssetPath,
} from './media-security.mjs';
import {
  detectSteamLibraries,
  resolveWallpaperMachinePaths,
  scanSteamWorkshopDir,
} from './steam-connector.mjs';
import {
  buildWebEntryShimHtml,
  buildWebSandboxCsp,
} from './media-stream.mjs';
import {
  createWallpaperMachineFollower,
  readWallpaperMachineStatusSync,
} from './wallpaper-machine-follow.mjs';
import { createWallpaperService } from './wallpaper-service.mjs';

const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
]);

const VALID_MP4_BYTES = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x18]),
  Buffer.from('ftypisom', 'ascii'),
  Buffer.from([0x00, 0x00, 0x02, 0x00]),
  Buffer.from('isomiso2mp41', 'ascii'),
  Buffer.alloc(32, 0x00),
]);

function makeTempFixture() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prism-wm-s2-')));
  const wmDir = path.join(root, 'WallpaperMachine');
  const libraryDir = path.join(wmDir, 'Library');
  const statusPath = path.join(wmDir, 'status.json');
  const outsideSecret = path.join(root, 'escape.txt');
  fs.mkdirSync(libraryDir, { recursive: true });
  fs.writeFileSync(outsideSecret, 'TOP_SECRET_OUTSIDE_DATA', 'utf8');

  // 1) Video wallpaper: 100001
  const videoDir = path.join(libraryDir, '100001');
  fs.mkdirSync(videoDir, { recursive: true });
  fs.writeFileSync(
    path.join(videoDir, 'project.json'),
    JSON.stringify({ title: 'Neon Rain Video', type: 'video', file: 'bg.mp4', preview: 'preview.png' }),
    'utf8'
  );
  fs.writeFileSync(path.join(videoDir, 'bg.mp4'), VALID_MP4_BYTES);
  fs.writeFileSync(path.join(videoDir, 'preview.png'), VALID_PNG_BYTES);

  // 2) Web wallpaper: 200002
  const webDir = path.join(libraryDir, '200002');
  fs.mkdirSync(path.join(webDir, 'image'), { recursive: true });
  fs.mkdirSync(path.join(webDir, 'vendor'), { recursive: true });
  fs.writeFileSync(
    path.join(webDir, 'project.json'),
    JSON.stringify({
      title: 'Spine Live Web',
      type: 'web',
      file: 'index.html',
      preview: 'preview.png',
      general: {
        properties: {
          speed: { value: 1.5, type: 'slider' },
          scheme: { value: 'dark</script><x>', type: 'text' },
          enabledFx: { value: true, type: 'bool' },
          ignoredObj: { value: { nested: 1 } },
        },
      },
    }),
    'utf8'
  );
  fs.writeFileSync(
    path.join(webDir, 'index.html'),
    '<!doctype html><html><head><title>Spine</title></head><body><script src="app.js"></script></body></html>',
    'utf8'
  );
  fs.writeFileSync(path.join(webDir, 'app.js'), 'window.__spineLoaded = true; console.log("ok");\n', 'utf8');
  fs.writeFileSync(path.join(webDir, 'image', 'test.skel'), Buffer.from([0x53, 0x4b, 0x45, 0x4c, 0x01, 0x02, 0x03, 0x04]));
  fs.writeFileSync(path.join(webDir, 'image', 'c.skel'), Buffer.from([0x01, 0x02, 0x03, 0x04]));
  fs.writeFileSync(path.join(webDir, 'image', 'c.atlas'), 'c.png\nsize: 1,1\n', 'utf8');
  fs.writeFileSync(path.join(webDir, 'vendor', 'spine.js'), 'export const spine = 1;\n', 'utf8');
  fs.writeFileSync(path.join(webDir, 'script.lua'), 'return 42\n', 'utf8');
  fs.writeFileSync(path.join(webDir, 'bgm.ogg'), Buffer.from('OggS\x00\x02dummy-ogg-bytes', 'binary'));
  fs.writeFileSync(path.join(webDir, 'preview.png'), VALID_PNG_BYTES);
  fs.writeFileSync(path.join(webDir, 'evil.sh'), '#!/bin/sh\necho bad\n', 'utf8');
  fs.writeFileSync(path.join(webDir, '.env'), 'SECRET=1\n', 'utf8');
  fs.writeFileSync(path.join(webDir, 'bad.exe'), Buffer.from('MZ0000'));
  fs.symlinkSync(outsideSecret, path.join(webDir, 'link.txt'));

  // 3) Scene wallpaper: 300003
  const sceneDir = path.join(libraryDir, '300003');
  fs.mkdirSync(sceneDir, { recursive: true });
  fs.writeFileSync(
    path.join(sceneDir, 'project.json'),
    JSON.stringify({ title: 'Cyber Scene', type: 'scene', file: 'scene.pkg', preview: 'preview.png' }),
    'utf8'
  );
  fs.writeFileSync(path.join(sceneDir, 'scene.pkg'), Buffer.from('PKGV0001dummyscene'));
  fs.writeFileSync(path.join(sceneDir, 'preview.png'), VALID_PNG_BYTES);

  return { root, wmDir, libraryDir, statusPath, videoDir, webDir, sceneDir, outsideSecret };
}

function writeStatus(statusPath, wallpaperID, wallpaperKind, wallpaperTitle, updatedAt = new Date().toISOString()) {
  fs.writeFileSync(
    statusPath,
    JSON.stringify({
      updatedAt,
      displays: [
        { displayID: 'secondary', wallpaperID: '999999', wallpaperKind: 'video', wallpaperTitle: 'Other', isPlaying: true },
        { displayID: 'primary', wallpaperID, wallpaperKind, wallpaperTitle, isPlaying: true },
      ],
    }),
    'utf8'
  );
}

function rawHttpRequest({ port, method = 'GET', rawPath, headers = {} }) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path: rawPath,
        headers: {
          Host: `127.0.0.1:${port}`,
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks),
            text: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

async function waitFor(predicate, timeoutMs = 2500, stepMs = 25) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  return false;
}

test('1. validateWebWallpaperAssetPath enforces strict allowlist & traversal/symlink isolation', (t) => {
  const fx = makeTempFixture();
  t.after(() => fs.rmSync(fx.root, { recursive: true, force: true }));

  assert.equal(ALLOWED_WEB_ENTRY_EXTENSIONS.has('.html'), true);
  assert.equal(ALLOWED_WEB_ENTRY_EXTENSIONS.has('.htm'), true);
  assert.equal(MAX_WEB_ASSET_BYTES, 256 * 1024 * 1024);
  assert.equal(MAX_WEB_ENTRY_BYTES, 32 * 1024 * 1024);
  assert.equal(ALLOWED_WEB_ASSET_MIME['.skel'], 'application/octet-stream');

  // Accepted static assets
  const entry = validateWebWallpaperAssetPath(fx.webDir, 'index.html', { entryOnly: true });
  assert.equal(entry.ok, true);
  assert.equal(entry.relPath, 'index.html');
  assert.equal(entry.mimeType, 'text/html; charset=utf-8');

  for (const [rel, expectedMime] of [
    ['image/c.skel', 'application/octet-stream'],
    ['vendor/spine.js', 'application/javascript; charset=utf-8'],
    ['image/c.atlas', 'text/plain; charset=utf-8'],
    ['script.lua', 'text/plain; charset=utf-8'],
    ['bgm.ogg', 'audio/ogg'],
  ]) {
    const r = validateWebWallpaperAssetPath(fx.webDir, rel);
    assert.equal(r.ok, true, `expected ok for ${rel}, got ${r.code}: ${r.error}`);
    assert.equal(r.mimeType, expectedMime);
  }

  // entryOnly rejects JS
  assert.equal(validateWebWallpaperAssetPath(fx.webDir, 'vendor/spine.js', { entryOnly: true }).ok, false);

  // Normalize benign ./ and // segments
  for (const rel of ['./image/c.skel', 'image//c.skel', './image/./c.skel', 'image///c.skel']) {
    const norm = validateWebWallpaperAssetPath(fx.webDir, rel);
    assert.equal(norm.ok, true, `expected normalized ok for ${rel}, got ${norm.code}: ${norm.error}`);
    assert.equal(norm.relPath, 'image/c.skel');
    assert.equal(norm.mimeType, 'application/octet-stream');
  }
  assert.equal(validateWebWallpaperAssetPath(fx.webDir, '.').ok, false);
  assert.equal(validateWebWallpaperAssetPath(fx.webDir, '././').ok, false);
  assert.equal(validateWebWallpaperAssetPath(fx.webDir, './../escape.txt').ok, false);
  assert.equal(validateWebWallpaperAssetPath(fx.webDir, 'image//../escape.txt').ok, false);
  assert.equal(validateWebWallpaperAssetPath(fx.webDir, './link.txt').code, 'symlink-not-allowed');
  assert.equal(validateWebWallpaperAssetPath(fx.webDir, './evil.sh').code, 'unsupported-extension');

  // Reject traversal, symlinks, disallowed extensions, absolute paths, backslashes
  assert.equal(validateWebWallpaperAssetPath(fx.webDir, '../escape.txt').ok, false);
  assert.equal(validateWebWallpaperAssetPath(fx.webDir, 'image/../../escape.txt').ok, false);
  assert.equal(validateWebWallpaperAssetPath(fx.webDir, 'link.txt').ok, false);
  assert.equal(validateWebWallpaperAssetPath(fx.webDir, 'link.txt').code, 'symlink-not-allowed');
  assert.equal(validateWebWallpaperAssetPath(fx.webDir, 'evil.sh').ok, false);
  assert.equal(validateWebWallpaperAssetPath(fx.webDir, '.env').ok, false);
  assert.equal(validateWebWallpaperAssetPath(fx.webDir, 'bad.exe').ok, false);
  assert.equal(validateWebWallpaperAssetPath(fx.webDir, '/etc/passwd').ok, false);
  assert.equal(validateWebWallpaperAssetPath(fx.webDir, 'image\\c.skel').ok, false);
  assert.equal(validateWebWallpaperAssetPath(fx.webDir, 'C:/Windows/win.ini').ok, false);
});

test('2. detectSteamLibraries + scanSteamWorkshopDir detect WallpaperMachine and parse video/web/scene', async (t) => {
  const fx = makeTempFixture();
  t.after(() => fs.rmSync(fx.root, { recursive: true, force: true }));

  const wmPaths = resolveWallpaperMachinePaths({ wallpaperMachineDir: fx.wmDir });
  assert.equal(wmPaths.baseDir, fx.wmDir);
  assert.equal(wmPaths.libraryDir, fx.libraryDir);
  assert.equal(wmPaths.statusPath, fx.statusPath);

  const detected = await detectSteamLibraries({
    platform: 'darwin',
    homeDir: fx.root,
    wallpaperMachineDir: fx.wmDir,
  });
  assert.equal(detected.ok, true);
  assert.ok(Array.isArray(detected.candidates) && detected.candidates.length > 0);
  const wmLib = detected.candidates.find((l) => l.source === 'wallpaper-machine');
  assert.ok(wmLib, 'expected wallpaper-machine library');
  assert.equal(wmLib.label, 'WallpaperMachine');
  assert.equal(wmLib.path, fx.libraryDir);
  assert.equal(wmLib.totalDirs, 3);
  assert.equal(wmLib.videoCount, 1);
  assert.equal(wmLib.webCount, 1);

  const scanned = scanSteamWorkshopDir(fx.libraryDir);
  assert.equal(scanned.ok, true);
  assert.equal(scanned.items.length, 3);
  // Rank order: playable video (100001) -> playable web (200002) -> scene (300003)
  assert.deepEqual(
    scanned.items.map((x) => x.id),
    ['100001', '200002', '300003']
  );

  const webPublic = scanned.items.find((x) => x.id === '200002');
  assert.equal(webPublic.type, 'web');
  assert.equal(webPublic.mediaType, 'web');
  assert.equal(webPublic.playable, true);
  assert.equal(webPublic.supported, true);
  assert.notEqual(webPublic.sandboxPending, true);

  const webInternal = scanned.internalMap.get('200002');
  assert.ok(webInternal?.webEntry?.realPath);
  assert.deepEqual(webInternal.webEntry.defaultProperties, {
    speed: { value: 1.5 },
    scheme: { value: 'dark</script><x>' },
    enabledFx: { value: true },
  });

  // Verify HTML shim escapes "<" to "\u003c"
  const shimmed = buildWebEntryShimHtml('<html><head></head><body></body></html>', webInternal.webEntry.defaultProperties);
  assert.ok(shimmed.includes('wallpaperPropertyListener'));
  assert.ok(shimmed.includes('applyUserProperties'));
  assert.ok(shimmed.includes('\\u003c/script'));
  assert.ok(!shimmed.includes('dark</script>'));
  assert.ok(shimmed.includes('ag-wp-vis'));
  assert.ok(shimmed.includes('requestAnimationFrame'));
  assert.ok(shimmed.includes('cancelAnimationFrame'));
  assert.ok(shimmed.includes('setPaused'));
});

test('3. select-steam on web wallpaper serves sandboxed loopback HTML/assets/preview and rejects attacks', async (t) => {
  const fx = makeTempFixture();
  const configPath = path.join(fx.root, 'wallpaper-config.json');
  const svc = createWallpaperService({
    configPath,
    platform: 'darwin',
    homeDir: fx.root,
    wallpaperMachineDir: fx.wmDir,
  });
  t.after(() => {
    svc.dispose();
    fs.rmSync(fx.root, { recursive: true, force: true });
  });

  const authRes = await svc.handleRpc('authorize-steam', { path: fx.libraryDir });
  assert.equal(authRes.ok, true);
  const scanRes = await svc.handleRpc('scan-steam');
  assert.equal(scanRes.ok, true);

  const selRes = await svc.handleRpc('select-steam', { workshopId: '200002', autoEnable: true });
  assert.equal(selRes.ok, true);
  assert.equal(selRes.webSelected, true);
  assert.equal(selRes.config.mediaType, 'web');
  assert.equal(selRes.config.slotMediaMeta.dark.mediaType, 'web');
  assert.equal(selRes.config.slotMediaMeta.dark.title, 'Spine Live Web');
  assert.ok(selRes.config.slotMediaMeta.dark.webEntryUrl.includes('/web/200002/index.html'));
  assert.ok(selRes.config.slotMediaMeta.dark.previewUrl.includes('/web-preview?slot=dark'));

  const entryUrl = new URL(selRes.config.slotMediaMeta.dark.webEntryUrl);
  const previewUrl = new URL(selRes.config.slotMediaMeta.dark.previewUrl);
  const port = Number(entryUrl.port);
  const prefixMatch = /^\/wallpaper\/([a-f0-9]+)\/(\d+)\/web\/200002\/index\.html$/.exec(entryUrl.pathname);
  assert.ok(prefixMatch, `unexpected web entry path: ${entryUrl.pathname}`);
  const [, token, rev] = prefixMatch;

  // 1) Entry HTML response checks
  const htmlRes = await rawHttpRequest({
    port,
    rawPath: entryUrl.pathname,
    headers: { Origin: 'null', 'Sec-Fetch-Site': 'cross-site' },
  });
  assert.equal(htmlRes.status, 200);
  assert.equal(htmlRes.headers['content-security-policy'], buildWebSandboxCsp(port));
  assert.equal(htmlRes.headers['access-control-allow-origin'], '*');
  assert.equal(htmlRes.headers['access-control-allow-credentials'], undefined);
  assert.equal(htmlRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(htmlRes.headers['cross-origin-resource-policy'], 'cross-origin');
  assert.ok(htmlRes.text.includes('applyUserProperties'));
  assert.ok(htmlRes.text.includes('wallpaperRegisterAudioListener'));
  assert.ok(htmlRes.text.includes('ag-wp-vis'));
  assert.ok(htmlRes.text.includes('\\u003c/script'));

  // 2) Subresources with opaque sandboxed iframe Origin: null & Sec-Fetch-Site: cross-site
  const skelRes = await rawHttpRequest({
    port,
    rawPath: `/wallpaper/${token}/${rev}/web/200002/image/test.skel`,
    headers: { Origin: 'null', 'Sec-Fetch-Site': 'cross-site' },
  });
  assert.equal(skelRes.status, 200);
  assert.equal(skelRes.headers['content-type'], 'application/octet-stream');
  assert.equal(skelRes.headers['access-control-allow-origin'], '*');
  assert.equal(skelRes.headers['access-control-allow-credentials'], undefined);
  assert.deepEqual(skelRes.body, Buffer.from([0x53, 0x4b, 0x45, 0x4c, 0x01, 0x02, 0x03, 0x04]));

  const jsRes = await rawHttpRequest({
    port,
    rawPath: `/wallpaper/${token}/${rev}/web/200002/app.js?v=1`,
    headers: { Origin: 'null', 'Sec-Fetch-Site': 'cross-site' },
  });
  assert.equal(jsRes.status, 200);
  assert.equal(jsRes.headers['content-type'], 'application/javascript; charset=utf-8');
  assert.ok(jsRes.text.includes('__spineLoaded'));

  // Benign ./ and // segments normalize cleanly over HTTP too
  for (const normPath of [
    `/wallpaper/${token}/${rev}/web/200002/./image/test.skel`,
    `/wallpaper/${token}/${rev}/web/200002/image//test.skel`,
  ]) {
    const normRes = await rawHttpRequest({
      port,
      rawPath: normPath,
      headers: { Origin: 'null', 'Sec-Fetch-Site': 'cross-site' },
    });
    assert.equal(normRes.status, 200, `expected 200 for ${normPath}, got ${normRes.status}`);
    assert.deepEqual(normRes.body, Buffer.from([0x53, 0x4b, 0x45, 0x4c, 0x01, 0x02, 0x03, 0x04]));
  }
  const dotOnlyRes = await rawHttpRequest({
    port,
    rawPath: `/wallpaper/${token}/${rev}/web/200002/././`,
    headers: { Origin: 'null', 'Sec-Fetch-Site': 'cross-site' },
  });
  assert.equal(dotOnlyRes.status, 403);

  // Range request (206 Partial Content)
  const rangeRes = await rawHttpRequest({
    port,
    rawPath: `/wallpaper/${token}/${rev}/web/200002/image/test.skel`,
    headers: { Origin: 'null', Range: 'bytes=0-3' },
  });
  assert.equal(rangeRes.status, 206);
  assert.equal(rangeRes.headers['content-range'], 'bytes 0-3/8');
  assert.deepEqual(rangeRes.body, Buffer.from([0x53, 0x4b, 0x45, 0x4c]));

  // 3) Web preview route
  const prevRes = await rawHttpRequest({
    port,
    rawPath: previewUrl.pathname + previewUrl.search,
  });
  assert.equal(prevRes.status, 200);
  assert.equal(prevRes.headers['content-type'], 'image/png');
  assert.deepEqual(prevRes.body, VALID_PNG_BYTES);

  // 4) Security rejection matrix
  const traversalLit = await rawHttpRequest({
    port,
    rawPath: `/wallpaper/${token}/${rev}/web/200002/../escape.txt`,
  });
  assert.ok([403, 404].includes(traversalLit.status), `expected 403/404, got ${traversalLit.status}`);

  const traversalEnc = await rawHttpRequest({
    port,
    rawPath: `/wallpaper/${token}/${rev}/web/200002/%2e%2e/escape.txt`,
  });
  assert.equal(traversalEnc.status, 403);

  const symlinkAsset = await rawHttpRequest({
    port,
    rawPath: `/wallpaper/${token}/${rev}/web/200002/link.txt`,
  });
  assert.equal(symlinkAsset.status, 403);

  const disallowedExt = await rawHttpRequest({
    port,
    rawPath: `/wallpaper/${token}/${rev}/web/200002/evil.sh`,
  });
  assert.equal(disallowedExt.status, 403);

  const wrongWorkshop = await rawHttpRequest({
    port,
    rawPath: `/wallpaper/${token}/${rev}/web/100001/index.html`,
  });
  assert.equal(wrongWorkshop.status, 404);

  const wrongToken = await rawHttpRequest({
    port,
    rawPath: `/wallpaper/deadbeef/${rev}/web/200002/index.html`,
  });
  assert.equal(wrongToken.status, 403);

  const evilOrigin = await rawHttpRequest({
    port,
    rawPath: entryUrl.pathname,
    headers: { Origin: 'https://evil.com' },
  });
  assert.equal(evilOrigin.status, 403);

  const postReq = await rawHttpRequest({
    port,
    method: 'POST',
    rawPath: entryUrl.pathname,
  });
  assert.equal(postReq.status, 405);
});

test('4. sync-wallpaper-machine & createWallpaperMachineFollower auto-follow video -> web -> scene cover and clean up on dispose', async (t) => {
  const fx = makeTempFixture();
  const configPath = path.join(fx.root, 'wallpaper-config.json');

  // Verify standalone reader & symlink rejection
  writeStatus(fx.statusPath, '100001', 'video', 'Neon Rain Video', '2026-12-11T00:00:01Z');
  const parsed = readWallpaperMachineStatusSync(fx.statusPath);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.wallpaperID, '100001');
  assert.equal(parsed.wallpaperKind, 'video');

  const symStatus = path.join(fx.root, 'sym-status.json');
  fs.symlinkSync(fx.statusPath, symStatus);
  assert.equal(readWallpaperMachineStatusSync(symStatus).ok, false);

  // Verify standalone follower triggers onChange
  const seen = [];
  const standaloneFollower = createWallpaperMachineFollower({
    statusPath: fx.statusPath,
    intervalMs: 40,
    onChange: (entry) => seen.push(entry.wallpaperID),
  });
  standaloneFollower.start({ syncImmediately: true });
  assert.equal(seen.length, 1);
  assert.equal(seen[0], '100001');
  standaloneFollower.stop();

  // Full service auto-follow lifecycle
  const autoEvents = [];
  const svc = createWallpaperService({
    configPath,
    platform: 'darwin',
    homeDir: fx.root,
    wallpaperMachineDir: fx.wmDir,
    wmPollIntervalMs: 40,
    onAutoConfigChanged: (cfg) => autoEvents.push(cfg),
  });
  t.after(() => {
    svc.dispose();
    fs.rmSync(fx.root, { recursive: true, force: true });
  });

  // Initial sync -> video (100001)
  const syncRes = await svc.handleRpc('sync-wallpaper-machine', { follow: true });
  assert.equal(syncRes.ok, true);
  assert.equal(syncRes.steamId, '100001');
  assert.equal(syncRes.config.steam.followWallpaperMachine, true);
  assert.equal(syncRes.wallpaperMachine.available, true);
  assert.equal(syncRes.wallpaperMachine.following, true);
  assert.equal(syncRes.config.slotMediaMeta.dark.mediaType, 'video');

  // Switch status.json -> web (200002)
  await new Promise((r) => setTimeout(r, 30));
  writeStatus(fx.statusPath, '200002', 'web', 'Spine Live Web', '2026-12-11T00:00:02Z');
  const gotWeb = await waitFor(() =>
    autoEvents.some((c) => c.slots?.dark?.source?.steamId === '200002' && c.slotMediaMeta?.dark?.mediaType === 'web')
  );
  assert.equal(gotWeb, true, 'expected auto-follow switch to web wallpaper 200002');
  const webEvt = autoEvents.find((c) => c.slots?.dark?.source?.steamId === '200002');
  assert.ok(webEvt.slotMediaMeta.dark.webEntryUrl.includes('/web/200002/index.html'));

  // Switch status.json -> scene (300003) -> preview cover fallback
  await new Promise((r) => setTimeout(r, 30));
  writeStatus(fx.statusPath, '300003', 'scene', 'Cyber Scene', '2026-12-11T00:00:03Z');
  const gotScene = await waitFor(() =>
    autoEvents.some((c) => c.slots?.dark?.source?.steamId === '300003' && c.slots?.dark?.source?.coverOnly === true)
  );
  assert.equal(gotScene, true, 'expected auto-follow switch to scene preview cover fallback 300003');
  const sceneEvt = autoEvents.find((c) => c.slots?.dark?.source?.steamId === '300003');
  assert.equal(sceneEvt.slotMediaMeta.dark.mediaType, 'image');

  // Dispose stops follower cleanly: further status.json changes produce zero events
  const countBeforeDispose = autoEvents.length;
  svc.dispose();
  await new Promise((r) => setTimeout(r, 30));
  writeStatus(fx.statusPath, '100001', 'video', 'Neon Rain Video', '2026-12-11T00:00:04Z');
  await new Promise((r) => setTimeout(r, 140));
  assert.equal(autoEvents.length, countBeforeDispose);
});

test('5. buildWebEntryShimHtml auto-sets crossOrigin=anonymous and buildWebSandboxCsp allows wasm-unsafe-eval & blob styles', () => {
  const csp = buildWebSandboxCsp(43210);
  assert.ok(csp.includes("script-src http://127.0.0.1:43210 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:;"));
  assert.ok(csp.includes("style-src http://127.0.0.1:43210 'unsafe-inline' blob:;"));

  const html = buildWebEntryShimHtml('<!doctype html><html><head></head><body></body></html>', {});
  const m = /<script>([\s\S]*?)<\/script>/.exec(html);
  assert.ok(m && m[1], 'expected injected shim script');

  const srcLog = [];
  class NativeImage {
    constructor(w, h) {
      this.width = w;
      this.height = h;
      this.crossOrigin = null;
      this._src = '';
    }
    get src() { return this._src; }
    set src(v) {
      srcLog.push({ crossOriginAtSet: this.crossOrigin, val: v });
      this._src = v;
    }
  }
  class FakeDocument {
    constructor() { this.readyState = 'complete'; }
    createElement(tag) { return { tagName: String(tag).toUpperCase(), crossOrigin: null }; }
    querySelectorAll() { return []; }
    addEventListener() {}
  }
  const doc = new FakeDocument();
  const sandbox = {
    Document: FakeDocument,
    document: doc,
    HTMLImageElement: NativeImage,
    Image: NativeImage,
    addEventListener() {},
    setTimeout: () => 0,
    clearTimeout: () => {},
  };
  sandbox.window = sandbox;
  vm.runInNewContext(m[1], sandbox);

  // 1) Wrapped window.Image sets crossOrigin and preserves instanceof & ctor args
  const img1 = new sandbox.Image(64, 32);
  assert.equal(img1.crossOrigin, 'anonymous');
  assert.equal(img1.width, 64);
  assert.equal(img1.height, 32);
  assert.equal(img1 instanceof sandbox.Image, true);
  assert.equal(img1 instanceof NativeImage, true);

  // 2) Document.prototype.createElement sets crossOrigin for img/video (case-insensitive) only
  assert.equal(doc.createElement('img').crossOrigin, 'anonymous');
  assert.equal(doc.createElement('IMG').crossOrigin, 'anonymous');
  assert.equal(doc.createElement('video').crossOrigin, 'anonymous');
  assert.equal(doc.createElement('VIDEO').crossOrigin, 'anonymous');
  assert.equal(doc.createElement('div').crossOrigin, null);

  // 3) HTMLImageElement.prototype.src setter auto-sets crossOrigin for non-data/blob URLs before native setter
  const rawImg = new NativeImage();
  rawImg.src = 'assets/hero.png';
  assert.equal(rawImg.crossOrigin, 'anonymous');
  assert.deepEqual(srcLog.at(-1), { crossOriginAtSet: 'anonymous', val: 'assets/hero.png' });

  const dataImg = new NativeImage();
  dataImg.src = 'data:image/png;base64,AAAA';
  assert.equal(dataImg.crossOrigin, null);

  const blobImg = new NativeImage();
  blobImg.src = 'blob:null/1234';
  assert.equal(blobImg.crossOrigin, null);

  const explicitImg = new NativeImage();
  explicitImg.crossOrigin = 'use-credentials';
  explicitImg.src = 'assets/cred.png';
  assert.equal(explicitImg.crossOrigin, 'use-credentials');
});

test('6. select-steam on scene item defaults to preview fallback when Scene DLC is unavailable unless explicitly disabled', async (t) => {
  const fx = makeTempFixture();
  const configPath = path.join(fx.root, 'wallpaper-config.json');
  const svc = createWallpaperService({
    configPath,
    platform: 'darwin',
    homeDir: fx.root,
    wallpaperMachineDir: fx.wmDir,
  });
  t.after(() => {
    svc.dispose();
    fs.rmSync(fx.root, { recursive: true, force: true });
  });

  await svc.handleRpc('authorize-steam', { path: fx.libraryDir });
  await svc.handleRpc('scan-steam');

  // Default (allowScenePreviewFallback omitted): automatically falls back to preview cover
  const fallbackRes = await svc.handleRpc('select-steam', { workshopId: '300003' });
  assert.equal(fallbackRes.ok, true);
  assert.equal(fallbackRes.coverOnly, true);
  assert.equal(fallbackRes.scenePreviewFallback, true);
  assert.equal(fallbackRes.config.slotMediaMeta.dark.mediaType, 'image');

  // Explicitly disabled: still rejects with scene-dlc-required
  const strictRes = await svc.handleRpc('select-steam', { workshopId: '300003', allowScenePreviewFallback: false });
  assert.equal(strictRes.ok, false);
  assert.equal(strictRes.code, 'scene-dlc-required');
});

test('7. manual select-steam / select-recent / pick-media / clear-media disables followWallpaperMachine and stops wmFollower', async (t) => {
  const fx = makeTempFixture();
  const configPath = path.join(fx.root, 'wallpaper-config.json');
  const pickedPng = path.join(fx.root, 'manual-pick.png');
  fs.writeFileSync(pickedPng, VALID_PNG_BYTES);
  let pickResult = { ok: true, canceled: false, path: pickedPng };
  writeStatus(fx.statusPath, '100001', 'video', 'Neon Rain Video', '2026-12-11T00:00:01Z');

  const autoEvents = [];
  const svc = createWallpaperService({
    configPath,
    platform: 'darwin',
    homeDir: fx.root,
    wallpaperMachineDir: fx.wmDir,
    wmPollIntervalMs: 40,
    pickMediaImpl: async () => pickResult,
    onAutoConfigChanged: (cfg) => autoEvents.push(cfg),
  });
  t.after(() => {
    svc.dispose();
    fs.rmSync(fx.root, { recursive: true, force: true });
  });

  // Enable followWallpaperMachine
  const sync1 = await svc.handleRpc('sync-wallpaper-machine', { follow: true });
  assert.equal(sync1.ok, true);
  assert.equal(sync1.config.steam.followWallpaperMachine, true);
  assert.equal(sync1.wallpaperMachine.following, true);

  // 1) Manual select-steam disables followWallpaperMachine & stops wmFollower
  const manualSteam = await svc.handleRpc('select-steam', { workshopId: '200002' });
  assert.equal(manualSteam.ok, true);
  assert.equal(manualSteam.config.steam.followWallpaperMachine, false);
  assert.equal(manualSteam.wallpaperMachine.following, false);

  // Subsequent status.json change must NOT overwrite manual choice
  const eventsAfterManual = autoEvents.length;
  await new Promise((r) => setTimeout(r, 30));
  writeStatus(fx.statusPath, '100001', 'video', 'Neon Rain Video', '2026-12-11T00:00:02Z');
  await new Promise((r) => setTimeout(r, 140));
  assert.equal(autoEvents.length, eventsAfterManual);
  assert.equal(svc.getConfigSync().slots.dark.source.steamId, '200002');

  // 2) Re-enable follow; canceled pick-media must NOT disable follow
  await svc.handleRpc('save-config', { steam: { followWallpaperMachine: true } });
  assert.equal(svc.getConfigSync().steam.followWallpaperMachine, true);
  pickResult = { ok: true, canceled: true };
  const canceledPick = await svc.handleRpc('pick-media', {});
  assert.equal(canceledPick.canceled, true);
  assert.equal(svc.getConfigSync().steam.followWallpaperMachine, true);

  // 3) Successful pick-media disables followWallpaperMachine
  pickResult = { ok: true, canceled: false, path: pickedPng };
  const manualPick = await svc.handleRpc('pick-media', {});
  assert.equal(manualPick.ok, true);
  assert.equal(manualPick.config.steam.followWallpaperMachine, false);
  assert.equal(manualPick.wallpaperMachine.following, false);
  const recentId = manualPick.config.library?.recent?.[0]?.id;
  assert.ok(recentId, 'expected picked media in config.library.recent');

  // 4) Re-enable follow; manual select-recent disables followWallpaperMachine
  await svc.handleRpc('save-config', { steam: { followWallpaperMachine: true } });
  const manualRecent = await svc.handleRpc('select-recent', { id: recentId });
  assert.equal(manualRecent.ok, true);
  assert.equal(manualRecent.config.steam.followWallpaperMachine, false);
  assert.equal(manualRecent.wallpaperMachine.following, false);

  // 5) Re-enable follow; manual clear-media disables followWallpaperMachine
  await svc.handleRpc('save-config', { steam: { followWallpaperMachine: true } });
  const manualClear = await svc.handleRpc('clear-media', {});
  assert.equal(manualClear.ok, true);
  assert.equal(manualClear.config.steam.followWallpaperMachine, false);
  assert.equal(manualClear.wallpaperMachine.following, false);

  // 6) _fromWmFollower: true preserves followWallpaperMachine
  await svc.handleRpc('save-config', { steam: { followWallpaperMachine: true } });
  const followerSel = await svc.handleRpc('select-steam', { workshopId: '200002', _fromWmFollower: true });
  assert.equal(followerSel.ok, true);
  assert.equal(svc.getConfigSync().steam.followWallpaperMachine, true);
});
