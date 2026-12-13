import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  patchWallpaperMachine,
  unpatchWallpaperMachine,
  WALLPAPER_ADDON_FILES,
  WALLPAPER_BACKUP_DIR_NAME,
  WALLPAPER_HOOK_SPECS,
} from './patch-wallpaper-machine.mjs';

function makeMockPrismDir({ withCh27Constants = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mock-wm-prism-'));
  const files = {
    'src/channels/builders-wallpaper.cjs': [
      'function cleanup() {',
      '  document.querySelectorAll?.("#ag-prism-wallpaper-root video")?.forEach?.((v) => {',
      '          try { v.load?.(); } catch {}',
      '          try { v.remove?.(); } catch {}',
      '        });',
      '}',
    ].join('\n'),
    'src/daemon/channel-orchestrator.mjs': [
      'function createOrchestrator(deps) {',
      '  return new ChannelServices({',
      '      promptEnhancerService: deps.promptEnhancerService || null,',
      '  });',
      '}',
    ].join('\n'),
    'src/daemon/channel-services.mjs': [
      'export class ChannelServices {',
      '  constructor({',
      '    onSidebarServiceStarted = null,',
      '  } = {}) {',
      '    this._onSidebarServiceStarted = onSidebarServiceStarted;',
      '  }',
      '  ensureWallpaper() {',
      '    return createWallpaperService({',
      '        getActiveTheme: () => detectActiveThemeFromConfig(this._getCdp?.()),',
      '    });',
      '  }',
      '}',
    ].join('\n'),
    'src/daemon/constants.mjs': [
      ...(withCh27Constants ? [
        "export const COMPOSER_DRAFTS_BINDING = '__agPrismComposerDraftsRpc';",
        "export const OPENCODE_STUDIO_BINDING = '__agPrismOpenCodeStudioRpc';",
      ] : []),
      'export const WALLPAPER_ALLOWED_ACTIONS = new Set([',
      "  'detect-steam',",
      "  'authorize-steam',",
      "  'scan-steam',",
      "  'select-steam',",
      ']);',
      'export const WALLPAPER_MUTATING_ACTIONS = new Set([',
      "  'authorize-steam',",
      "  'select-steam',",
      ']);',
      ...(withCh27Constants ? [
        "export const OPENCODE_STUDIO_ALLOWED_ACTIONS = new Set(['get-state']);",
      ] : []),
    ].join('\n'),
    'src/daemon/index.mjs': [
      'class PrismDaemon {',
      '  init() {',
      '    this.orchestrator = createOrchestrator({',
      '      onCdpReloaded: (freshCdp) => this.updateStorageSubsystem?.handleCdpReloaded?.(freshCdp),',
      '    });',
      '  }',
      '}',
    ].join('\n'),
    'vendor/prism-dock/dock-wp-gallery-filter.js': [
      "const SOURCES=[['all','wpFilterAll','All'],['steam-media','wpFilterSteam','Steam Media'],['scene','wpFilterScene','Scenes']];",
      "function matchSource(src,ws){return (src==='steam-media'&&ws==='steam-media')||(src==='scene'&&ws==='scene');}",
      "function hideZone2(src){return !(src==='all'||src==='scene'||src==='fav');}",
      "function shown(its){return its.filter((x)=>x&&x.type!=='web');}",
      'function renderControls(c,wp,cfg,ui,cw,mkSB,authB,sInp){',
      "  const dKs=[sInp,dv('dock-btn-row',[mkSB('steam-detect','wpSteamDetect','wpDetecting',async()=>{const r=await cw('detect-steam',{},{skipRefresh:true}),cs=r?.candidates||r?.roots||[];ui.steamCandidates=A(cs)?cs:[];if(!ui.steamCandidates.length)c.toast?.(tx(c,'wpSteamEmpty'),'warn');c.refresh?.();}),authB,mkSB('steam-scan','wpSteamScan','wpScanning',async()=>{ui.autoScanTried=false;ui.steamBusy=true;try{await cw('scan-steam',{});}finally{ui.steamBusy=false;}})])];",
      '  return dKs;',
      '}',
      "const SYNC_KEYS='diagnostics masterAssets studioBaseUrl studioPort serverRunning preWallpaperTheme';",
    ].join('\n'),
    'vendor/prism-dock/dock-wp-gallery.js': [
      "const L_ZH_CN='a|网页壁纸（暂不支持）|网页 · 暂不支持|z';",
      "const L_ZH_TW='a|網頁桌布（暫不支援）|網頁 · 暫不支援|z';",
      "const L_EN='a|Web Wallpapers (Unsupported)|Web · Unsupported|z';",
      "const L_JA='a|Web 壁紙（未対応）|Web · 未対応|z';",
      "const L_KO='a|웹 배경화면 (미지원)|웹 · 미지원|z';",
      "const L_ES='a|Fondos web (no compatibles)|Web · No compatible|z';",
      "const L_FR='a|Fonds web (non supportés)|Web · Non supporté|z';",
      "const L_DE='a|Web-Hintergründe (nicht unterstützt)|Web · Nicht unterstützt|z';",
      "const L_TR='a|Web Duvar Kağıtları (Desteklenmiyor)|Web · Desteklenmiyor|z';",
      'function mkSC(g,it,eff,fav,src,idTag,sr,cw,apSc,sDlc,uSt,mkC,lt,tx,S,Fn){',
      "  const c=g.c,ui=g.b.state,id=S(it.id||''),tt=it.title||'Steam #'+id,iS=it.type==='scene',iW=it.type==='web',pd=!!(iS&&!ui.dlcOk&&g.pi===id);",
      "  const bg=iW?lt(c,'webBadge'):iS?(pd?lt(c,'pendingBadge'):tx(ui.dlcOk?'wpTypeScene':'wpSceneNeedDlc')):tx(it.type==='video'||it.playable?'wpTypeVideo':'wpTypeImage');",
      "  return mkC({kind:'steam',sourceKind:iS?'scene':(iW?'web':'steam-media'),id,title:tt,badge:bg,pend:pd,unsup:iW?'web':'',tid:idTag||'',fav:fav.has('steam:'+id),thumb:it.hasPreview!==false?g.b.buildThumbUrl(c,wp,cfg,'/api/wallpaper/media/steam-thumb/'+encodeURIComponent(id)):'',sel:!iW&&((src.kind==='steam'&&S(src.steamId)===id)||(iS&&ui.dlcOk&&g.sc===id)),onSel:async()=>{if(iW)return void c.toast?.(lt(c,'webUnsupportedToast'),'warn');if(iS){if(!ui.dlcChk&&Fn(c?.callDock))await sDlc(false);if(!ui.dlcOk&&Fn(c?.callDock)){if(g.in)return;g.pi=id;g.pt=tt;g.ps=eff;g.sc=g.er='';g.eh=null;g.sr=true;uSt();return;}await apSc(it,eff);return;}ui.autoScanTried=false;g.sc=ui.activeSceneId='';await cw('select-steam',{workshopId:id,id,slot:eff,slotKey:eff,autoEnable:true,...(Fn(g.b.prePayload)?g.b.prePayload(c):null)},{skipRefresh:true});g.b.syncActiveSelection?.(c);},onFav:iW?null:()=>void cw('toggle-favorite',{key:'steam:'+id})},sr);",
      '}',
      'function syncResp(c,r,O){',
      '  const nx={...(O(c.state.wallpaper)?c.state.wallpaper:null),...(O(r.config)?{...r.config,config:r.config}:null),...(O(r.steam)?{steam:r.steam}:null)};',
      '  return nx;',
      '}',
    ].join('\n'),
    'vendor/wallpaper/media-security.mjs': [
      'export const MAX_CONFIG_FILE_BYTES = 64 * 1024;',
      "export const ALLOWED_IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif']);",
      '',
      'export function findCompanionDepthAssets(mediaPath, opts = {}) {',
      '  return null;',
      '}',
    ].join('\n'),
    'vendor/wallpaper/media-stream.mjs': [
      'import {',
      '  MAX_BLOB_FALLBACK_BYTES,',
      '  MAX_IMAGE_FILE_BYTES,',
      '  MAX_VIDEO_FILE_BYTES,',
      '  RECENT_ID_RE,',
      '  URL_SCHEME_RE,',
      '  hasRedlineSegment,',
      '  hasSymlinkInChain,',
      '  hasWindowsShortNameSegment,',
      '  isSensitiveSystemOrCredentialPath,',
      '  isStrictlyWithinDir,',
      '  isSystemOrBlockedSubpath,',
      '  isUncOrDevicePath,',
      '  realpathNativeCleanSync,',
      '  validateWallpaperMediaPath,',
      '  verifyMediaMagicBytes,',
      "} from './media-security.mjs';",
      '',
      'export function parseSingleByteRange(rangeHeader, fileSize) {',
      '  return null;',
      '}',
      '',
      'export function createStreamController(ctx) {',
      '  function handleHttpRequest(req, res) {',
      "    if (!rawHost || !expectedHost || rawHost !== expectedHost) return deny(403, 'Forbidden host');",
      '',
      "    const reqOrigin = typeof req.headers?.origin === 'string' ? req.headers.origin.trim() : '';",
      '    if (reqOrigin) {',
      "      if (!ALLOWED_ORIGIN_RE.test(reqOrigin)) return deny(403, 'Forbidden origin');",
      "      baseHeaders['Access-Control-Allow-Origin'] = reqOrigin;",
      "      baseHeaders.Vary = 'Origin';",
      '    }',
      '',
      "    const fetchSite = typeof req.headers?.['sec-fetch-site'] === 'string' ? req.headers['sec-fetch-site'].trim().toLowerCase() : '';",
      '    if (fetchSite) {',
      "      const fetchDest = typeof req.headers?.['sec-fetch-dest'] === 'string' ? req.headers['sec-fetch-dest'].trim().toLowerCase() : '';",
      '      const allowedSite =',
      "        fetchSite === 'none' ||",
      "        fetchSite === 'same-origin' ||",
      "        fetchSite === 'same-site' ||",
      "        (fetchSite === 'cross-site' &&",
      '          (Boolean(reqOrigin && (ALLOWED_EXT_ORIGIN_RE.test(reqOrigin) || ALLOWED_ORIGIN_RE.test(reqOrigin))) ||',
      "            fetchDest === 'video' ||",
      "            fetchDest === 'image'));",
      "      if (!allowedSite) return deny(403, 'Forbidden fetch site');",
      '    }',
      '',
      "    if (method !== 'GET' && method !== 'HEAD') return deny(405, 'Method Not Allowed', { Allow: 'GET, HEAD' });",
      '',
      "    const rawUrl = String(req.url || '');",
      "    if (rawUrl.includes('#') || rawUrl.includes('..') || rawUrl.includes('\\\\')) return deny(404, 'Not Found');",
      '',
      '    const routeMatch = /^\\/wallpaper\\/([a-f0-9]{1,128})\\/(\\d{1,12})(?:\\/(fg|depth))?(?:\\?slot=(dark|light))?$/.exec(rawUrl);',
      '    return routeMatch;',
      '  }',
      '',
      '  function buildMediaUrl() {',
      "    if (!ctx.isConfigEnabled() || !activeFile || !ctx.getActiveMedia() || !server || !serverPort || !token || rev <= 0) return '';",
      '    return `http://127.0.0.1:${serverPort}/wallpaper/${token}/${rev}`;',
      '  }',
      '',
      '  function getSlotMediaUrl(slotName) {',
      "    const norm = String(slotName || '').trim().toLowerCase() === 'light' ? 'light' : 'dark';",
      '    const m = ctx.getEffectiveSlotMedia(norm);',
      "    if (!ctx.isConfigEnabled() || !activeFile || !m || !server || !serverPort || !token || rev <= 0) return '';",
      '    return `http://127.0.0.1:${serverPort}/wallpaper/${token}/${rev}?slot=${norm}`;',
      '  }',
      '',
      '  return {',
      '    getSlotMediaUrl,',
      '  };',
      '}',
    ].join('\n'),
    'vendor/wallpaper/optics-css.js': [
      'export function buildCss(EASE_SM) {',
      '  return (',
      '      `& .ag-prism-wp-media{position:absolute;inset:0;width:100%;height:100%;object-fit:var(--ag-prism-wp-fit,cover);object-position:var(--ag-prism-wp-obj-pos,center);opacity:var(--ag-prism-wp-media-opacity,var(--ag-prism-wp-opacity,1));filter:var(--ag-prism-wp-filter,blur(4px));transform:translateZ(0);pointer-events:none;user-select:none;display:block;transition:opacity .35s ${EASE_SM},filter .35s ${EASE_SM},object-position .35s ${EASE_SM}}` +',
      "      '';",
      '  );',
      '}',
    ].join('\n'),
    'vendor/wallpaper/optics-css-stages.js': [
      'const STAGE_CSS_RULES = [',
      '    `:is(body[data-has-browser-hole="true"],body[data-has-drawer-browser-hole="true"],html[data-ag-prism-wallpaper-hole="1"]) :is(${WPR},#ag-prism-wp-split-curtain,${PLQ}){display:none!important;visibility:hidden!important;opacity:0!important}`,',
      '];',
    ].join('\n'),
    'vendor/wallpaper/optics-vars-applier.js': [
      'export function applyVars(rt) {',
      "  const isVid = rt.mediaTag === 'VIDEO', isLive = rt.mediaTag === 'LIVE_SCENE',",
      '    ok = isVid || isLive;',
      '  return ok;',
      '}',
    ].join('\n'),
    'vendor/wallpaper/recipe-store.mjs': [
      "export const ALLOWED_STEAM_FILTERS = new Set(['all', 'video', 'scene']);",
      "const ALLOWED_SLOT_MEDIA_TYPES = new Set(['image', 'video', 'scene', 'live-scene']);",
      "export const DEFAULT_CONFIG = { steam: Object.freeze({ authorizedRoot: '', filter: 'all' }) };",
      'function normSlot(rs, src, base, kind, rawSteamId) {',
      "  const isSteamScene = kind === 'steam' && (strLow(rs.mediaType) === 'scene' || (!hasOwn(rs, 'mediaType') && !hasOwn(rs, 'path') && !hasOwn(rs, 'steamId') && strLow(base.source?.mediaType) === 'scene'));",
      '  const rawSceneId = pickSceneId(rs.sceneId, rawSteamId || pickSceneId(base.source?.sceneId));',
      "  const rMt = hasOwn(src, 'mediaType') ? strLow(src.mediaType) : '', bMt = strLow(base.mediaType);",
      "  const slotMediaType = ALLOWED_SLOT_MEDIA_TYPES.has(rMt) ? rMt : (isSteamScene ? 'scene' : (ALLOWED_SLOT_MEDIA_TYPES.has(bMt) && !hasOwn(src, 'source') ? bMt : ''));",
      '  return {',
      '    source: {',
      "      ...(kind === 'steam' && !isSteamScene && Boolean(rs.coverOnly) ? { coverOnly: true } : {}),",
      '    },',
      '    mediaType: slotMediaType,',
      '  };',
      '}',
      'function sanitize(src, darkSlot, darkPath, mirroredMediaPath, inferredType, rawAuthRoot, steamFilter) {',
      "  const mirroredIsScene = Boolean(mirroredMediaPath && darkSlot.source.kind === 'steam' && darkSlot.source.mediaType === 'scene' && mirroredMediaPath === darkPath);",
      '  const mirroredMediaType = mirroredMediaPath',
      "    ? (mirroredIsScene ? 'scene' : (inferredType || (ALLOWED_SLOT_MEDIA_TYPES.has(src.mediaType) ? src.mediaType : '')))",
      "    : '';",
      '  return {',
      '    mediaType: mirroredMediaType,',
      '    steam: { authorizedRoot: rawAuthRoot, filter: steamFilter },',
      '  };',
      '}',
      'function mergeSlot(merged, s, sid, defB, patchObj, nextCfg, src) {',
      "      const isSc = strLow(s.mediaType) === 'scene', scId = pickSceneId(s.sceneId, sid);",
      '      merged.source = {',
      "        kind: 'steam', builtinId: merged.source.builtinId || defB, path: typeof s.path === 'string' ? s.path.trim() : merged.source.path || '', steamId: sid,",
      "        ...(isSc ? { mediaType: 'scene', ...(scId ? { sceneId: scId } : {}) } : {}),",
      '        ...(!isSc && s.coverOnly ? { coverOnly: true } : {}),',
      '      };',
      "      if (isSc) { if (merged.mediaType !== 'live-scene') merged.mediaType = 'scene'; }",
      "      else if (!hasOwn(patchObj, 'mediaType')) delete merged.mediaType;",
      "  if (isPlainObject(src.steam) && hasOwn(src.steam, 'filter')) {",
      "    const f = String(src.steam.filter || '').trim();",
      '    if (ALLOWED_STEAM_FILTERS.has(f)) nextCfg.steam.filter = f;',
      '  }',
      '}',
    ].join('\n'),
    'vendor/wallpaper/runtime-curator.js': [
      'function buildSpec(mType, meta, url, src, slotKey, effKey, slot) {',
      "      if (mType === 'scene' && (meta?.sceneBundleUrl || url || meta?.sceneId || src.steamId)) {",
      "        return { kind: 'scene', mediaType: 'scene', mediaUrl: url, previewUrl: meta?.previewUrl || meta?.primaryImageUrl || '', sceneId: meta?.sceneId || src.steamId || '', sceneBundleUrl: meta?.sceneBundleUrl || '', sceneAssetBaseUrl: meta?.sceneAssetBaseUrl || '', slotKey, effectiveSlotKey: effKey, slot };",
      '      }',
      '      return null;',
      '}',
    ].join('\n'),
    'vendor/wallpaper/runtime-dom.js': [
      'function createDom(ctx) {',
      '    const { win, doc, bridge, rt, notify, getProceduralMod, isBrowserHoleActive: isHole, shouldPauseDynamic: isPaused } = ctx;',
      "  const skipProc = (rt.mediaTag === 'VIDEO' && rt.renderMode !== 'fallback-builtin');",
      "  const isVL = rt.mediaTag === 'VIDEO' || rt.mediaTag === 'LIVE_SCENE', x = 1;",
      '  function applyLifecycle(paused) {',
      "      if (rt.mediaEl && rt.mediaTag === 'VIDEO') { rt.videoPausedByRule = paused; try { if (paused) rt.mediaEl.pause?.(); else rt.mediaEl.play?.()?.catch?.(() => {}); } catch {} }",
      '      else rt.videoPausedByRule = false;',
      '  }',
      '    function clearVideoTimers() { for (const t of [rt.videoRetryTimer, rt.videoLoadTimer, rt.videoResampleTimer]) if (t) try { clearTimeout(t); } catch {} rt.videoRetryTimer = rt.videoLoadTimer = rt.videoResampleTimer = null; }',
      '  function unmountMedia() {',
      '      if (rt.mediaEl) {',
      '        {',
      "          if (rt.mediaTag === 'VIDEO') relVid(rt.mediaEl);",
      "          else if (rt.mediaTag === 'CANVAS') { try { rt.mediaEl.width = rt.mediaEl.height = 0; } catch {} }",
      '          rm(rt.mediaEl);',
      '        }',
      '      }',
      '      rm(rt.rawMirrorEl);',
      '  }',
      '  function unmountRoot() {',
      "      try { const o = doc.getElementById?.(C.WALLPAPER_ROOT_ID); if (o) { for (const v of o.querySelectorAll?.('video') || []) relVid(v); o.remove?.(); } } catch {}",
      '  }',
      '  function ensureRoot(ex) {',
      "      if (ex) { for (const v of ex.querySelectorAll?.('video') || []) relVid(v); ex.remove?.(); }",
      '  }',
      '  function attachFx(bgCanvas) {',
      "      if (!bgCanvas || rt.mediaTag === 'IMG' || rt.mediaTag === 'VIDEO') { releaseFxCanvas(); return; }",
      '  }',
      '    function syncHoleAvoidance() {',
      '      if (rt.destroyed) return false;',
      '      const hole = isHole(), h = doc.documentElement;',
      '      if (!rt.state.enabled) { h?.removeAttribute?.(C.WALLPAPER_HOLE_ATTR); syncWpLiveAttr(); return hole; }',
      "      if (h) { setAD(h, C.WALLPAPER_HOLE_ATTR, hole ? '1' : null); if (hole && rt.peekActive) { rt.peekActive = false; h.removeAttribute?.(C.WALLPAPER_PEEK_ATTR); } }",
      '      syncWpLiveAttr();',
      '      if (rt.rootEl) {',
      '        rt.rootEl.hidden = hole;',
      "        if (hole) { rt.rootEl.setAttribute('data-hole-hidden', '1'); if (rt.rootEl.style) rt.rootEl.style.display = 'none'; }",
      "        else { rt.rootEl.removeAttribute('data-hole-hidden'); if (rt.rootEl.style) rt.rootEl.style.display = ''; }",
      '      }',
      '      if (rt.splitCurtainEl) rt.splitCurtainEl.hidden = hole || !rt.splitActive;',
      '      rt.homePlaque.syncVisibilityOnly(hole);',
      '      const prev = rt.lastHoleState; rt.lastHoleState = hole;',
      '      if (hole) { syncBrandPriorityVars(false, null); rt.livingStage.stopAmbilight(false); rt.procEngine?.pause?.(true); rt.stageBridge?.syncLifecycle?.(true); }',
      '      else if (rt.state.enabled && (prev === true || (!rt.brandApplied && rt.curator.getActiveSlot()?.advanced?.brandResonance !== false))) applyCssVars();',
      '      return hole;',
      '    }',
      '  return {',
      '    skipProc, isVL, applyLifecycle, clearVideoTimers, unmountMedia, unmountRoot, ensureRoot, attachFx,',
      '      syncProceduralState, ensureSplitCurtain, unmountSplitCurtain, setSplit, syncVideoPlayback,',
      '  };',
      '}',
    ].join('\n'),
    'vendor/wallpaper/slot-media-resolver.mjs': [
      'export function resolveSlot(source, slotCfg, validateOpts, itemDir) {',
      '    const itemOptions = { ...validateOpts, expectedRootDir: itemDir };',
      '    return { ok: true, itemOptions };',
      '}',
    ].join('\n'),
    'vendor/wallpaper/steam-connector.mjs': [
      "import fs from 'node:fs';",
      'import {',
      '  validateWallpaperMediaPath,',
      "} from './media-security.mjs';",
      'const MAX_STEAM_SCAN_DIRS = 5000;',
      'function hasAllowedKey(obj) {',
      '  for (const key of Object.keys(obj)) {',
      '    if (!FORBIDDEN_OBJECT_KEYS.has(key)) return true;',
      '  }',
      '  return false;',
      '}',
      'function inspectItem(rawType, previewChecked) {',
      '  let videoChecked = null;',
      "  if (rawType === 'video') {",
      "  } else if (rawType === 'web') {",
      '    supported = false;',
      '    playable = false;',
      '    sandboxPending = true;',
      '    sizeBytes = previewChecked ? previewChecked.size : 0;',
      '  }',
      '  return {',
      '    publicItem: {',
      "      ...(rawType === 'web' ? { supported: false } : {}),",
      '    },',
      '    internalItem: {',
      '      video: videoChecked,',
      '    },',
      '  };',
      '}',
      'function sortItems(items) {',
      "  const rankOf = (it) => (it.type === 'video' && it.playable ? 0 : it.type === 'scene' && it.playable ? 1 : it.type === 'video' ? 2 : it.type === 'scene' ? 3 : 4);",
      '  return items.sort((a, b) => rankOf(a) - rankOf(b));',
      '}',
      'function quickCountSteamWorkshopDir(realRoot) {',
      '  let totalDirs = 0;',
      '  let videoCount = 0;',
      '  let entries = [];',
      '  try {',
      '    entries = fs.readdirSync(realRoot, { withFileTypes: true });',
      '  } catch {',
      '    return { totalDirs: 0, videoCount: 0 };',
      '  }',
      '  for (const ent of entries) {',
      '    if (totalDirs >= MAX_STEAM_SCAN_DIRS) break;',
      '    if (!ent || ent.isSymbolicLink() || !ent.isDirectory() || !WORKSHOP_ID_RE.test(ent.name)) continue;',
      '    totalDirs += 1;',
      '    const quickRes = inspectSingleSteamWorkshopItem(realRoot, ent.name, {}, { quick: true });',
      "    if (quickRes && !quickRes.filtered && quickRes.type === 'video') videoCount += 1;",
      '  }',
      '  return { totalDirs, videoCount };',
      '}',
      'export function detectSteamLibraries(opts = {}) {',
      '  const validateOpts = opts.validateOpts || {};',
      '',
      "  if (platform !== 'win32' && !opts.steamRootsOverride) {",
      '    return { ok: true, candidates: [] };',
      '  }',
      '  const candidates = [];',
      '  const seenWorkshop = new Set();',
      '  if (counts) {',
      '    candidates.push({',
      '      totalDirs: counts.totalDirs,',
      '      videoCount: counts.videoCount,',
      '    });',
      '  }',
      '  return { ok: true, candidates };',
      '}',
    ].join('\n'),
    'vendor/wallpaper/steam-selection.mjs': [
      'export async function selectItem(info, payload, id) {',
      "    if (info.type === 'web') return failConfig('steam-web-unsupported', 'Web wallpapers are disabled for security');",
      "    if (info.type === 'scene') {",
      "      if (!isSceneDlcReady()) return failConfig('scene-dlc-required', 'Wallpaper Scene Engine DLC is required', undefined, {",
      '        requiresSceneDlc: true, steamId: id, title: info.title,',
      '      });',
      '    }',
      '}',
    ].join('\n'),
    'vendor/wallpaper/wallpaper-client.js': [
      '  const BASE_CSS = [',
      `    'html[data-ag-prism-wallpaper="on"]:not([data-ag-prism-wallpaper-hole="1"])>body:not([data-has-browser-hole="true"]):not([data-has-drawer-browser-hole="true"]){background:transparent!important;background-color:transparent!important;}',`,
      `    'html[data-ag-prism-wallpaper="on"]:not([data-ag-prism-wallpaper-hole="1"]) :is(.agy-shell,.agy-inset-shell,.agy-sheet,[data-ag-cs-home-sheet="1"],[data-main-content-body]):not([data-has-browser-hole="true"]):not([data-has-drawer-browser-hole="true"]){background:transparent!important;background-color:transparent!important;}',`,
      `    'html[data-ag-prism-wallpaper="on"]:not([data-ag-prism-wallpaper-hole="1"]) [data-testid="plugin-theme-home-wallpaper"],html[data-ag-prism-wallpaper="on"]:not([data-ag-prism-wallpaper-hole="1"]) .ag-cs-ripple-host{display:none!important;visibility:hidden!important;opacity:0!important;pointer-events:none!important;}',`,
      `    'body[data-has-browser-hole="true"] #ag-prism-wallpaper-root,body[data-has-drawer-browser-hole="true"] #ag-prism-wallpaper-root,html[data-ag-prism-wallpaper-hole="1"] #ag-prism-wallpaper-root{display:none!important;visibility:hidden!important;opacity:0!important;}',`,
      "  ].join('');",
      "const t1 = oneOf(src.mediaType, ['image', 'video', 'scene', 'live-scene'], '');",
      "const t2 = oneOf(n.mediaType, ['image', 'video', 'scene', 'live-scene', ''], p.mediaType || '');",
      "const MUT_ACT = new Set(['we-scene-switch-mode', 'we-scene-apply-baked']);",
    ].join('\n'),
    'vendor/wallpaper/wallpaper-runtime.js': [
      '  const NOOP_ADMIRE = Object.freeze({ setAdmire: RET_FALSE, onDocDblClick: NOOP, onDocPointerDown: NOOP, handleWindowBlur: NOOP, handleKeyDown: RET_FALSE, handleKeyUp: NOOP, cleanup: NOOP });',
      'function initRuntime() {',
      '  const rt = {',
      '      videoRetryCount: 0, videoRetryTimer: null, videoLoadTimer: null, videoResampleTimer: null, videoPausedByRule: false,',
      '  };',
      "    const isBrowserHoleActive = () => { const b = doc.body; return !!(b?.getAttribute && (b.getAttribute('data-has-browser-hole') === 'true' || b.getAttribute('data-has-drawer-browser-hole') === 'true')); };",
      '      rt.layoutThrottleTimer = setTimeout(() => { rt.layoutThrottleTimer = null; if (!alive()) return; refreshLayout(); if (!onlyIfChanged || rt.lastLayoutChanged) rt.dom.applyCssVars({ batch: true }); }, isInThemeTransition() ? Math.max(base, 400) : base);',
      '    const helperCtx = { win, doc, bridge, rt, notify, getProceduralMod, isBrowserHoleActive, shouldPauseDynamic, refreshLayout, syncParallaxListener, styleId: C.WALLPAPER_STYLE_ID };',
      "  if (rt.mediaTag !== 'VIDEO') { rt.procEngine?.setPointer?.(nx.nx, nx.ny); }",
      "  const ls=spec.liveScene,wantTag=spec.kind==='builtin'?'CANVAS':spec.kind==='live-scene'?'LIVE_SCENE':spec.mediaType==='video'?'VIDEO':'IMG';",
      "        if(wantTag==='VIDEO'){",
      "          if(typeof el.readyState==='number')rt.videoLoadTimer=setTimeout(()=>{if(isCur(el)&&el.readyState<2&&!shouldPauseDynamic())onVF();},VIDEO_LOAD_TIMEOUT_MS);",
      '        }',
      '    const onWindowResize = () => { if (alive()) { scheduleLayoutRefresh(48); rt.stageBridge?.resize?.(); dom.syncProceduralState(true); syncSceneViewport(); } };',
      '    const onRouteChange = () => { if (alive()) scheduleLayoutRefresh(60); };',
      '      rt.sceneFollowupTimer = setTimeout(() => { rt.sceneFollowupTimer = null; if (alive()) { refreshLayout(); if (rt.lastLayoutChanged) dom.applyCssVars(); else livingStage.syncMicaLoop?.(); } }, 280);',
      "    const WIN_EVENTS = [['blur', onWindowBlur], ['focus', onWindowFocus], ['resize', onWindowResize, { passive: true }], ['popstate', onRouteChange], ['hashchange', onRouteChange], ['message', onWindowMessage], ['ag-prism-theme-switch', onThemeSwitch], ['ag-prism-rm-change', onPerfOrRmChange], ['ag-prism-perf-mode-change', onPerfOrRmChange], ['ag-prism-composer-geom-dirty', onComposerGeomDirty]];",
      '  return { rt, wantTag, WIN_EVENTS };',
      '}',
      "  if (typeof module === 'object' && module.exports) module.exports = { createWallpaperRuntime, releaseVideoElement };",
    ].join('\n'),
    'vendor/wallpaper/wallpaper-service.mjs': [
      'import {',
      '  resolveAuthorizedSteamItem, scanSteamWorkshopDir, validateSteamRootPath,',
      "} from './steam-connector.mjs';",
      'export function createWallpaperService(opts = {}) {',
      '  async function getMediaBlob(input) { return slotResolver.getMediaBlob(input); }',
      '  const snapshot = createSnapshot({',
      '    getSlotFields: slotFields, getSteamSummary, getMutationSeq: () => configMutSeq, getSwitchEpoch: () => switchEpoch,',
      '  });',
      '  const {',
      '    toggleFavorite, removeRecent, restoreRecent, resetOpticsField, clearMedia, resetMediaPreset,',
      '  } = actionsHelper;',
      '  async function handleRpc(act, input) {',
      "    if (act === 'save-config' || act === 'set-config') return savePatch(input, { activeTheme: 'dark' });",
      "    if (act === 'detect-steam') return detectSteamLibraries({ platform, execFileImpl, validateOpts, steamRegQueryImpl: opts.steamRegQueryImpl, steamRootsOverride: opts.steamRootsOverride });",
      '  }',
      '  function dispose() {',
      '    disposed = true; slotMedia.dark = null; slotMedia.light = null; activeMedia = null; liveSceneState = null;',
      '  }',
      '  return {',
      '    handleRpc, handleAction: handleRpc, getConfigSync: (input) => getConfigSync(targetSlotOf(input)), getStateSync,',
      '    getMutationSeq: () => configMutSeq, getSwitchEpoch: () => switchEpoch,',
      '    getSlotMediaUrl: streamCtrl.getSlotMediaUrl,',
      '    isEnabledSync, authorizeSteamRoot, scanSteamLibrary, weBridge, wgcRunner, reconcileActiveLiveScene, cleanupSceneDlc, suspendSceneDlc, revertSceneConfigOnDlcUninstall, dispose,',
      '    detectSteamLibraries: () => detectSteamLibraries({ platform, execFileImpl, validateOpts, steamRegQueryImpl: opts.steamRegQueryImpl, steamRootsOverride: opts.steamRootsOverride }),',
      '    serveSteamThumb: streamCtrl.serveSteamThumb, serveSteamVideo: streamCtrl.serveSteamVideo, serveRecentMedia: streamCtrl.serveRecentMedia, serveSlotPreview: streamCtrl.serveSlotPreview,',
      '  };',
      '}',
    ].join('\n'),
    'vendor/wallpaper/wallpaper-state-snapshot.mjs': [
      'export function createSnapshot(deps) {',
      '  function slotFields(config) {',
      "    const companions = streamCtrl.getSlotCompanionUrls('dark');",
      '    const darkMeta = (!media && !liveScene) ? null : {',
      "      mediaType: liveScene ? 'live-scene' : media.mediaType,",
      '      ...(media ? { mimeType: media.mimeType, size: media.size } : {}),',
      '      companionFgUrl: companions.companionFgUrl,',
      '      companionDepthUrl: companions.companionDepthUrl,',
      "      ...(liveScene ? { liveScene, previewUrl: streamCtrl.getSlotMediaUrl('dark') || '' } : {}),",
      '      ...(!liveScene && (media?.isBakedSceneVideo || darkSlot?.source?.bakedScene) ? { isBakedSceneVideo: true, bakedScene: true } : {}),',
      '      ...(!liveScene && (media?.scenePendingBake || darkSlot?.source?.scenePendingBake) ? { scenePendingBake: true } : {}),',
      '    };',
      "    const darkUrl = streamCtrl.getSlotMediaUrl('dark');",
      '    return { darkMeta, darkUrl };',
      '  }',
      '  function getConfigSync() {',
      '    return {',
      "      steam: { authorizedRoot: config.steam?.authorizedRoot || '', filter: config.steam?.filter || 'all' },",
      '    };',
      '  }',
      '  function getStateSync() {',
      '    return {',
      "      ok: true, config, activeTheme: 'dark', ...getSlotFields(config), steam: getSteamSummary(),",
      '    };',
      '  }',
      '  return { slotFields, getConfigSync, getStateSync };',
      '}',
    ].join('\n'),
    '.bundle-cache/ch-wallpaper.json': '{"cached":true}',
    '.bundle-cache/ch-prismDock.json': '{"cached":true}',
  };

  for (const [rel, body] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, body, 'utf8');
  }
  return { dir, files };
}

test('patchWallpaperMachine dryRun, patch, idempotency, and byte-for-byte unpatch roundtrip', () => {
  const { dir, files } = makeMockPrismDir({ withCh27Constants: true });
  try {
    assert.equal(WALLPAPER_HOOK_SPECS.length, 22);

    // 1. dryRun reports all 22 files to patch without mutating disk
    const dry = patchWallpaperMachine({ prismDir: dir, dryRun: true });
    assert.equal(dry.ok, true);
    assert.equal(dry.dryRun, true);
    assert.equal(dry.copiedFiles.length, WALLPAPER_ADDON_FILES.length);
    assert.equal(dry.patchedFiles.length, 22);
    assert.equal(dry.alreadyPatchedFiles.length, 0);
    assert.equal(fs.existsSync(path.join(dir, WALLPAPER_BACKUP_DIR_NAME)), false);
    assert.equal(fs.existsSync(path.join(dir, '.bundle-cache', 'ch-wallpaper.json')), true);
    assert.equal(fs.existsSync(path.join(dir, '.bundle-cache', 'ch-prismDock.json')), true);
    for (const rel of WALLPAPER_ADDON_FILES) {
      assert.equal(fs.existsSync(path.join(dir, rel)), false);
    }
    for (const spec of WALLPAPER_HOOK_SPECS) {
      assert.equal(fs.readFileSync(path.join(dir, spec.relPath), 'utf8'), files[spec.relPath]);
    }

    // 2. First real patch patches all 22 files, copies both addon files, creates backup dir, clears both caches
    const res1 = patchWallpaperMachine({ prismDir: dir });
    assert.equal(res1.ok, true);
    assert.equal(res1.patchedFiles.length, 22);
    assert.equal(res1.alreadyPatchedFiles.length, 0);
    assert.equal(fs.existsSync(path.join(dir, WALLPAPER_BACKUP_DIR_NAME)), true);
    assert.equal(fs.existsSync(path.join(dir, '.bundle-cache', 'ch-wallpaper.json')), false);
    assert.equal(fs.existsSync(path.join(dir, '.bundle-cache', 'ch-prismDock.json')), false);
    for (const rel of WALLPAPER_ADDON_FILES) {
      assert.equal(fs.existsSync(path.join(dir, rel)), true);
    }
    const patchedConstants = fs.readFileSync(path.join(dir, 'src/daemon/constants.mjs'), 'utf8');
    assert.match(patchedConstants, /OPENCODE_STUDIO_BINDING/);
    assert.match(patchedConstants, /'scan-steam',\n  'select-steam',\n  'sync-wallpaper-machine',/);
    assert.match(patchedConstants, /'authorize-steam',\n  'select-steam',\n  'sync-wallpaper-machine',/);
    const patchedStream = fs.readFileSync(path.join(dir, 'vendor/wallpaper/media-stream.mjs'), 'utf8');
    assert.match(patchedStream, /ag-wp-vis/);
    assert.match(patchedStream, /__wpDprW/);
    assert.match(fs.readFileSync(path.join(dir, 'vendor/wallpaper/optics-css.js'), 'utf8'), /contain:strict/);
    assert.match(fs.readFileSync(path.join(dir, 'vendor/wallpaper/optics-css-stages.js'), 'utf8'), /data-ag-prism-wallpaper-hole="partial"/);
    const patchedDom = fs.readFileSync(path.join(dir, 'vendor/wallpaper/runtime-dom.js'), 'utf8');
    assert.match(patchedDom, /postWebPaused/);
    assert.match(patchedDom, /yieldWebDuringSwitch,/);
    assert.match(patchedDom, /partialHole = g\.mode === 'partial'/);
    const patchedClient = fs.readFileSync(path.join(dir, 'vendor/wallpaper/wallpaper-client.js'), 'utf8');
    assert.match(patchedClient, /data-ag-prism-wallpaper-hole="partial"/);
    const patchedRt = fs.readFileSync(path.join(dir, 'vendor/wallpaper/wallpaper-runtime.js'), 'utf8');
    assert.match(patchedRt, /webSoftPaused: false, webYieldTimer: null/);
    assert.match(patchedRt, /dom\.yieldWebDuringSwitch\?\.\(280\)/);
    assert.match(patchedRt, /dom\.applyCssVars\(\{ batch: true \}\)/);
    assert.match(patchedRt, /\['ag-prism-active-conv', onRouteChange\]/);
    assert.match(patchedRt, /function computeBrowserHoleGeometry/);
    assert.match(patchedRt, /getBrowserHoleGeometry, shouldPauseDynamic/);

    // 3. Second run is 100% idempotent
    const res2 = patchWallpaperMachine({ prismDir: dir });
    assert.equal(res2.ok, true);
    assert.equal(res2.patchedFiles.length, 0);
    assert.equal(res2.alreadyPatchedFiles.length, 22);

    // 4. Unpatch restores every single file byte-for-byte identical to original and removes addon/backup/caches
    fs.writeFileSync(path.join(dir, '.bundle-cache', 'ch-wallpaper.json'), '{"rebuilt":true}', 'utf8');
    fs.writeFileSync(path.join(dir, '.bundle-cache', 'ch-prismDock.json'), '{"rebuilt":true}', 'utf8');
    const un = unpatchWallpaperMachine({ prismDir: dir });
    assert.equal(un.ok, true);
    assert.equal(un.restored.length, 22);
    assert.equal(un.removed.length, WALLPAPER_ADDON_FILES.length);
    assert.equal(fs.existsSync(path.join(dir, WALLPAPER_BACKUP_DIR_NAME)), false);
    assert.equal(fs.existsSync(path.join(dir, '.bundle-cache', 'ch-wallpaper.json')), false);
    assert.equal(fs.existsSync(path.join(dir, '.bundle-cache', 'ch-prismDock.json')), false);
    for (const rel of WALLPAPER_ADDON_FILES) {
      assert.equal(fs.existsSync(path.join(dir, rel)), false);
    }
    for (const spec of WALLPAPER_HOOK_SPECS) {
      assert.equal(
        fs.readFileSync(path.join(dir, spec.relPath), 'utf8'),
        files[spec.relPath],
        `restored content mismatch for ${spec.relPath}`
      );
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('patchWallpaperMachine works on unpatched upstream constants.mjs without Ch27', () => {
  const { dir } = makeMockPrismDir({ withCh27Constants: false });
  try {
    const res = patchWallpaperMachine({ prismDir: dir });
    assert.equal(res.ok, true);
    assert.equal(res.patchedFiles.length, 22);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('patchWallpaperMachine fails atomically on anchor mismatch without writing any files', () => {
  const { dir, files } = makeMockPrismDir();
  try {
    const brokenFile = 'vendor/wallpaper/wallpaper-state-snapshot.mjs';
    fs.writeFileSync(path.join(dir, brokenFile), '// upstream changed\n', 'utf8');

    assert.throws(
      () => patchWallpaperMachine({ prismDir: dir }),
      /Patch anchor not found/
    );

    // Zero side effects: no backup dir, no addon files, no other target files mutated, cache intact
    assert.equal(fs.existsSync(path.join(dir, WALLPAPER_BACKUP_DIR_NAME)), false);
    assert.equal(fs.existsSync(path.join(dir, '.bundle-cache', 'ch-wallpaper.json')), true);
    assert.equal(fs.existsSync(path.join(dir, '.bundle-cache', 'ch-prismDock.json')), true);
    for (const rel of WALLPAPER_ADDON_FILES) {
      assert.equal(fs.existsSync(path.join(dir, rel)), false);
    }
    for (const spec of WALLPAPER_HOOK_SPECS) {
      if (spec.relPath === brokenFile) continue;
      assert.equal(
        fs.readFileSync(path.join(dir, spec.relPath), 'utf8'),
        files[spec.relPath],
        `unexpected partial mutation in ${spec.relPath}`
      );
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('patchWallpaperMachine upgrades v1.1 Scheme 2 install in place without overwriting backup', () => {
  const { dir, files } = makeMockPrismDir({ withCh27Constants: true });
  try {
    // First apply current patch so all 21 backups contain original upstream files
    patchWallpaperMachine({ prismDir: dir });

    // Revert the 7 upgraded files to their exact v1.1 Scheme 2 state
    const v1_1MediaSec = fs.readFileSync(path.join(dir, 'vendor/wallpaper/media-security.mjs'), 'utf8')
      .replace(
        [
          "  const rawParts = relNorm.split('/');",
          '  const parts = [];',
          '  for (const seg of rawParts) {',
          "    if (seg === '..') {",
          "      return { ok: false, code: 'path-outside-root', error: 'Web asset path traversal is not allowed' };",
          '    }',
          "    if (!seg || seg === '.') continue;",
          '    parts.push(seg);',
          '  }',
          '  if (parts.length === 0) {',
          "    return { ok: false, code: 'invalid-path', error: 'Web asset path is empty' };",
          '  }',
          '',
          "  const normRel = parts.join('/');",
          '  const ext = path.extname(normRel).toLowerCase();',
        ].join('\n'),
        [
          "  const parts = relNorm.split('/');",
          '  if (parts.length === 0) {',
          "    return { ok: false, code: 'invalid-path', error: 'Web asset path is empty' };",
          '  }',
          '  for (const seg of parts) {',
          "    if (!seg || seg === '.') {",
          "      return { ok: false, code: 'invalid-path', error: 'Web asset path contains empty or dot segment' };",
          '    }',
          "    if (seg === '..') {",
          "      return { ok: false, code: 'path-outside-root', error: 'Web asset path traversal is not allowed' };",
          '    }',
          '  }',
          '',
          '  const ext = path.extname(relNorm).toLowerCase();',
        ].join('\n')
      );
    fs.writeFileSync(path.join(dir, 'vendor/wallpaper/media-security.mjs'), v1_1MediaSec, 'utf8');

    const v1_1MediaStream = fs.readFileSync(path.join(dir, 'vendor/wallpaper/media-stream.mjs'), 'utf8')
      .replace(
        /export function buildWebEntryShimHtml[\s\S]*?export function parseSingleByteRange\(rangeHeader, fileSize\) \{/,
        [
          'export function buildWebEntryShimHtml(rawHtml, defaultProperties) {',
          "  const html = typeof rawHtml === 'string' ? rawHtml : '';",
          '  const propsObj = isPlainObject(defaultProperties) ? defaultProperties : {};',
          '  const safePropsJson = JSON.stringify(propsObj)',
          "    .replace(/</g, '\\\\u003c')",
          "    .replace(/>/g, '\\\\u003e')",
          "    .replace(/\\u2028/g, '\\\\u2028')",
          "    .replace(/\\u2029/g, '\\\\u2029');",
          '  const shimScript =',
          "    '<script>(function(){' +",
          "    'var mkStore=function(){var m=new Map();return{' +",
          "    'getItem:function(k){k=String(k);return m.has(k)?m.get(k):null;},' +",
          "    'setItem:function(k,v){m.set(String(k),String(v));},' +",
          "    'removeItem:function(k){m.delete(String(k));},' +",
          "    'clear:function(){m.clear();},' +",
          "    'key:function(i){var a=Array.from(m.keys());return i>=0&&i<a.length?a[i]:null;},' +",
          "    'get length(){return m.size;}' +",
          "    '};};' +",
          "    '[\"localStorage\",\"sessionStorage\"].forEach(function(n){try{var s=window[n];if(s){s.getItem(\"__wp_probe__\");}}catch(_e){try{Object.defineProperty(window,n,{value:mkStore(),configurable:true});}catch(_e2){}}});' +",
          "    'window.wallpaperRegisterAudioListener=window.wallpaperRegisterAudioListener||function(){};' +",
          "    'var PROPS=' + safePropsJson + ';' +",
          "    'var HAS_PROPS=Object.keys(PROPS).length>0;' +",
          "    'var appliedGen=null,appliedUser=null;' +",
          "    'var applyProps=function(){try{document.querySelectorAll(\"video,audio\").forEach(function(m){try{m.muted=true;m.volume=0;}catch(_v){}});}catch(_m){}try{var l=window.wallpaperPropertyListener;if(!l||typeof l!==\"object\")return;' +",
          "    'if(typeof l.applyGeneralProperties===\"function\"&&l.applyGeneralProperties!==appliedGen){appliedGen=l.applyGeneralProperties;try{appliedGen({fps:30});}catch(_g){}}' +",
          "    'if(HAS_PROPS&&typeof l.applyUserProperties===\"function\"&&l.applyUserProperties!==appliedUser){appliedUser=l.applyUserProperties;try{appliedUser(PROPS);}catch(_u){}}' +",
          "    '}catch(_e){}};' +",
          "    'if(document.readyState===\"loading\"){document.addEventListener(\"DOMContentLoaded\",function(){setTimeout(applyProps,60);},{once:true});}else{setTimeout(applyProps,60);}' +",
          "    'window.addEventListener(\"load\",function(){applyProps();},{once:true});' +",
          "    '})();</script>';",
          '  const headMatch = /<head\\b[^>]*>/i.exec(html);',
          '  if (headMatch) {',
          '    const idx = headMatch.index + headMatch[0].length;',
          '    return html.slice(0, idx) + shimScript + html.slice(idx);',
          '  }',
          '  return shimScript + html;',
          '}',
          '',
          'export function buildWebSandboxCsp(port) {',
          "  return `default-src http://127.0.0.1:${port} data: blob:; script-src http://127.0.0.1:${port} 'unsafe-inline' 'unsafe-eval' blob:; style-src http://127.0.0.1:${port} 'unsafe-inline'; img-src http://127.0.0.1:${port} data: blob:; media-src http://127.0.0.1:${port} data: blob:; font-src http://127.0.0.1:${port} data: blob:; connect-src http://127.0.0.1:${port} data: blob:; worker-src http://127.0.0.1:${port} blob:; object-src 'none'; frame-src 'none'; base-uri http://127.0.0.1:${port}; form-action 'none'`;",
          '}',
          '',
          'export function parseSingleByteRange(rangeHeader, fileSize) {',
        ].join('\n')
      )
      .replace(
        [
          '      for (const seg of rawSegs) {',
          '        if (!seg) continue;',
          '        let dec;',
          '        try {',
          '          dec = decodeURIComponent(seg);',
          '        } catch {',
          "          return deny(400, 'Malformed path encoding');",
          '        }',
          "        if (dec === '.') continue;",
          "        if (!dec || dec === '..' || CONTROL_CHAR_RE.test(dec) || dec.includes('/') || dec.includes('\\\\')) {",
          "          return deny(403, 'Invalid web asset path');",
          '        }',
          '        decodedSegs.push(dec);',
          '      }',
          "      if (decodedSegs.length === 0) return deny(403, 'Invalid web asset path');",
        ].join('\n'),
        [
          '      for (const seg of rawSegs) {',
          "        if (!seg) return deny(403, 'Invalid web asset path');",
          '        let dec;',
          '        try {',
          '          dec = decodeURIComponent(seg);',
          '        } catch {',
          "          return deny(400, 'Malformed path encoding');",
          '        }',
          "        if (!dec || dec === '.' || dec === '..' || CONTROL_CHAR_RE.test(dec) || dec.includes('/') || dec.includes('\\\\')) {",
          "          return deny(403, 'Invalid web asset path');",
          '        }',
          '        decodedSegs.push(dec);',
          '      }',
        ].join('\n')
      );
    fs.writeFileSync(path.join(dir, 'vendor/wallpaper/media-stream.mjs'), v1_1MediaStream, 'utf8');

    const v1_1Optics = fs.readFileSync(path.join(dir, 'vendor/wallpaper/optics-css.js'), 'utf8')
      .replace(';contain:strict', '');
    fs.writeFileSync(path.join(dir, 'vendor/wallpaper/optics-css.js'), v1_1Optics, 'utf8');
    fs.writeFileSync(path.join(dir, 'vendor/wallpaper/optics-css-stages.js'), files['vendor/wallpaper/optics-css-stages.js'], 'utf8');

    const v1_1Dom = [
      'function createDom(ctx) {',
      '    const { win, doc, bridge, rt, notify, getProceduralMod, isBrowserHoleActive: isHole, shouldPauseDynamic: isPaused } = ctx;',
      "  const skipProc = ((rt.mediaTag === 'VIDEO' || rt.mediaTag === 'IFRAME') && rt.renderMode !== 'fallback-builtin');",
      "  const isVL = rt.mediaTag === 'VIDEO' || rt.mediaTag === 'LIVE_SCENE' || rt.mediaTag === 'IFRAME', x = 1;",
      '  function applyLifecycle(paused) {',
      "      if (rt.mediaEl && rt.mediaTag === 'VIDEO') { rt.videoPausedByRule = paused; try { if (paused) rt.mediaEl.pause?.(); else rt.mediaEl.play?.()?.catch?.(() => {}); } catch {} }",
      '      else {',
      '        rt.videoPausedByRule = false;',
      "        if (rt.mediaEl && rt.mediaTag === 'IFRAME') {",
      '          if (paused) {',
      '            if (doc.hidden === true || isHole()) {',
      '              if (rt.webSuspendTimer) { try { clearTimeout(rt.webSuspendTimer); } catch {} rt.webSuspendTimer = null; }',
      '              rt.webSuspended = true;',
      "              try { if (rt.mediaEl.src !== 'about:blank') rt.mediaEl.src = 'about:blank'; } catch {}",
      '            } else if (!rt.webSuspended && !rt.webSuspendTimer) {',
      '              rt.webSuspendTimer = setTimeout(() => {',
      '                rt.webSuspendTimer = null;',
      "                if (!rt.destroyed && rt.mediaEl && rt.mediaTag === 'IFRAME' && isPaused()) {",
      '                  rt.webSuspended = true;',
      "                  try { if (rt.mediaEl.src !== 'about:blank') rt.mediaEl.src = 'about:blank'; } catch {}",
      '                }',
      '              }, 1500);',
      '            }',
      '          } else {',
      '            if (rt.webSuspendTimer) { try { clearTimeout(rt.webSuspendTimer); } catch {} rt.webSuspendTimer = null; }',
      '            if (rt.webSuspended && rt.webTargetUrl) {',
      '              rt.webSuspended = false;',
      '              try { rt.mediaEl.src = rt.webTargetUrl; } catch {}',
      '            }',
      '          }',
      '        }',
      '      }',
      '  }',
      '    function clearVideoTimers() { for (const t of [rt.videoRetryTimer, rt.videoLoadTimer, rt.videoResampleTimer, rt.webSuspendTimer]) if (t) try { clearTimeout(t); } catch {} rt.videoRetryTimer = rt.videoLoadTimer = rt.videoResampleTimer = rt.webSuspendTimer = null; }',
      '  function unmountMedia() {',
      '      if (rt.mediaEl) {',
      '        {',
      "          if (rt.mediaTag === 'VIDEO') relVid(rt.mediaEl);",
      "          else if (rt.mediaTag === 'CANVAS') { try { rt.mediaEl.width = rt.mediaEl.height = 0; } catch {} }",
      "          else if (rt.mediaTag === 'IFRAME') { try { rt.mediaEl.src = 'about:blank'; } catch {} }",
      '          rm(rt.mediaEl);',
      '        }',
      '      }',
      "      rt.webSuspended = false; rt.webTargetUrl = '';",
      '      rm(rt.rawMirrorEl);',
      '  }',
      '  function unmountRoot() {',
      "      try { const o = doc.getElementById?.(C.WALLPAPER_ROOT_ID); if (o) { for (const v of o.querySelectorAll?.('video') || []) relVid(v); for (const f of o.querySelectorAll?.('iframe') || []) { try { f.src = 'about:blank'; } catch {} rm(f); } o.remove?.(); } } catch {}",
      '  }',
      '  function ensureRoot(ex) {',
      "      if (ex) { for (const v of ex.querySelectorAll?.('video') || []) relVid(v); for (const f of ex.querySelectorAll?.('iframe') || []) { try { f.src = 'about:blank'; } catch {} rm(f); } ex.remove?.(); }",
      '  }',
      '  function attachFx(bgCanvas) {',
      "      if (!bgCanvas || rt.mediaTag === 'IMG' || rt.mediaTag === 'VIDEO' || rt.mediaTag === 'IFRAME') { releaseFxCanvas(); return; }",
      '  }',
      '    function syncHoleAvoidance() {',
      '      if (rt.destroyed) return false;',
      '      const hole = isHole(), h = doc.documentElement;',
      '      if (!rt.state.enabled) { h?.removeAttribute?.(C.WALLPAPER_HOLE_ATTR); syncWpLiveAttr(); return hole; }',
      "      if (h) { setAD(h, C.WALLPAPER_HOLE_ATTR, hole ? '1' : null); if (hole && rt.peekActive) { rt.peekActive = false; h.removeAttribute?.(C.WALLPAPER_PEEK_ATTR); } }",
      '      syncWpLiveAttr();',
      '      if (rt.rootEl) {',
      '        rt.rootEl.hidden = hole;',
      "        if (hole) { rt.rootEl.setAttribute('data-hole-hidden', '1'); if (rt.rootEl.style) rt.rootEl.style.display = 'none'; }",
      "        else { rt.rootEl.removeAttribute('data-hole-hidden'); if (rt.rootEl.style) rt.rootEl.style.display = ''; }",
      '      }',
      '      if (rt.splitCurtainEl) rt.splitCurtainEl.hidden = hole || !rt.splitActive;',
      '      rt.homePlaque.syncVisibilityOnly(hole);',
      '      const prev = rt.lastHoleState; rt.lastHoleState = hole;',
      '      if (hole) { syncBrandPriorityVars(false, null); rt.livingStage.stopAmbilight(false); rt.procEngine?.pause?.(true); rt.stageBridge?.syncLifecycle?.(true); }',
      '      else if (rt.state.enabled && (prev === true || (!rt.brandApplied && rt.curator.getActiveSlot()?.advanced?.brandResonance !== false))) applyCssVars();',
      '      return hole;',
      '    }',
      '  return {',
      '    skipProc, isVL, applyLifecycle, clearVideoTimers, unmountMedia, unmountRoot, ensureRoot, attachFx,',
      '      syncProceduralState, ensureSplitCurtain, unmountSplitCurtain, setSplit, syncVideoPlayback,',
      '  };',
      '}',
    ].join('\n');
    fs.writeFileSync(path.join(dir, 'vendor/wallpaper/runtime-dom.js'), v1_1Dom, 'utf8');

    const v1_1Selection = fs.readFileSync(path.join(dir, 'vendor/wallpaper/steam-selection.mjs'), 'utf8')
      .replace('payload.allowScenePreviewFallback !== false', 'payload.allowScenePreviewFallback === true');
    fs.writeFileSync(path.join(dir, 'vendor/wallpaper/steam-selection.mjs'), v1_1Selection, 'utf8');

    const v1_1Client = fs.readFileSync(path.join(dir, 'vendor/wallpaper/wallpaper-client.js'), 'utf8')
      .replace(/  const BASE_CSS = \[[\s\S]*?  \]\.join\(''\);/, files['vendor/wallpaper/wallpaper-client.js'].match(/  const BASE_CSS = \[[\s\S]*?  \]\.join\(''\);/)[0]);
    fs.writeFileSync(path.join(dir, 'vendor/wallpaper/wallpaper-client.js'), v1_1Client, 'utf8');

    const v1_1Rt = fs.readFileSync(path.join(dir, 'vendor/wallpaper/wallpaper-runtime.js'), 'utf8')
      .replace(/\n  function computeBrowserHoleGeometry\([\s\S]*?\n  \}/, '')
      .replace(
        "    const getBrowserHoleGeometry = () => computeBrowserHoleGeometry(doc, win);\n    const isBrowserHoleActive = () => getBrowserHoleGeometry().mode === 'full';",
        "    const isBrowserHoleActive = () => { const b = doc.body; return !!(b?.getAttribute && (b.getAttribute('data-has-browser-hole') === 'true' || b.getAttribute('data-has-drawer-browser-hole') === 'true')); };"
      )
      .replace(" if (doc.body?.getAttribute?.('data-has-browser-hole') === 'true') rt.dom.syncHoleAvoidance();", '')
      .replace(', getBrowserHoleGeometry,', ',')
      .replace(" if (doc.body?.getAttribute?.('data-has-browser-hole') === 'true') dom.syncHoleAvoidance();", '')
      .replace(', computeBrowserHoleGeometry }', ' }')
      .replace(', webSoftPaused: false, webYieldTimer: null,', ',')
      .replace(
        'const onRouteChange = () => { if (alive()) { dom.yieldWebDuringSwitch?.(280); scheduleLayoutRefresh(90, true); } };',
        'const onRouteChange = () => { if (alive()) scheduleLayoutRefresh(60); };'
      )
      .replace(
        'if (rt.lastLayoutChanged) dom.applyCssVars({ batch: true }); else livingStage.syncMicaLoop?.();',
        'if (rt.lastLayoutChanged) dom.applyCssVars(); else livingStage.syncMicaLoop?.();'
      )
      .replace(", ['ag-prism-active-conv', onRouteChange]", '');
    fs.writeFileSync(path.join(dir, 'vendor/wallpaper/wallpaper-runtime.js'), v1_1Rt, 'utf8');

    const v1_1Service = fs.readFileSync(path.join(dir, 'vendor/wallpaper/wallpaper-service.mjs'), 'utf8')
      .replace(/\n    if \(\n      \(act === 'select-steam'[\s\S]*?return res;\n    \}/, '');
    fs.writeFileSync(path.join(dir, 'vendor/wallpaper/wallpaper-service.mjs'), v1_1Service, 'utf8');

    // Run patcher: upgrades ONLY those 9 files cleanly without duplicating code or clobbering backup
    const up = patchWallpaperMachine({ prismDir: dir });
    assert.equal(up.ok, true);
    assert.deepEqual(up.patchedFiles.map((p) => p.file).sort(), [
      'vendor/wallpaper/media-security.mjs',
      'vendor/wallpaper/media-stream.mjs',
      'vendor/wallpaper/optics-css-stages.js',
      'vendor/wallpaper/optics-css.js',
      'vendor/wallpaper/runtime-dom.js',
      'vendor/wallpaper/steam-selection.mjs',
      'vendor/wallpaper/wallpaper-client.js',
      'vendor/wallpaper/wallpaper-runtime.js',
      'vendor/wallpaper/wallpaper-service.mjs',
    ]);
    assert.equal(up.alreadyPatchedFiles.length, 13);

    // Ensure no duplicate functions and all fixes are present
    const secAfter = fs.readFileSync(path.join(dir, 'vendor/wallpaper/media-security.mjs'), 'utf8');
    assert.equal(secAfter.match(/export function validateWebWallpaperAssetPath/g)?.length, 1);
    assert.ok(secAfter.includes("const rawParts = relNorm.split('/');"));
    const msAfter = fs.readFileSync(path.join(dir, 'vendor/wallpaper/media-stream.mjs'), 'utf8');
    assert.equal(msAfter.match(/export function buildWebEntryShimHtml/g)?.length, 1);
    assert.ok(msAfter.includes('ag-wp-vis'));
    assert.ok(msAfter.includes('wasm-unsafe-eval'));
    assert.ok(msAfter.includes('crossOrigin'));
    assert.ok(msAfter.includes('__wpDprW'));
    assert.ok(msAfter.includes('if (decodedSegs.length === 0) return deny(403'));
    const cssAfter = fs.readFileSync(path.join(dir, 'vendor/wallpaper/optics-css.js'), 'utf8');
    assert.equal(cssAfter.match(/iframe\.ag-prism-wp-media/g)?.length, 1);
    assert.ok(cssAfter.includes('contain:strict'));
    const stagesAfter = fs.readFileSync(path.join(dir, 'vendor/wallpaper/optics-css-stages.js'), 'utf8');
    assert.ok(stagesAfter.includes('data-ag-prism-wallpaper-hole="partial"'));
    const domAfter = fs.readFileSync(path.join(dir, 'vendor/wallpaper/runtime-dom.js'), 'utf8');
    assert.ok(domAfter.includes("rt.mediaTag === 'IFRAME' && doc.hidden === true && isPaused()"));
    assert.ok(domAfter.includes("partialHole = g.mode === 'partial'"));
    const selAfter = fs.readFileSync(path.join(dir, 'vendor/wallpaper/steam-selection.mjs'), 'utf8');
    assert.ok(selAfter.includes('payload.allowScenePreviewFallback !== false'));
    const svcAfter = fs.readFileSync(path.join(dir, 'vendor/wallpaper/wallpaper-service.mjs'), 'utf8');
    assert.ok(svcAfter.includes('input._fromWmFollower !== true'));

    // Idempotent on re-run
    const idem = patchWallpaperMachine({ prismDir: dir });
    assert.equal(idem.patchedFiles.length, 0);
    assert.equal(idem.alreadyPatchedFiles.length, 22);

    // Unpatch restores all 21 original upstream files byte-for-byte
    unpatchWallpaperMachine({ prismDir: dir });
    for (const spec of WALLPAPER_HOOK_SPECS) {
      assert.equal(fs.readFileSync(path.join(dir, spec.relPath), 'utf8'), files[spec.relPath]);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('patchWallpaperMachine upgrades v1.2 Scheme 2 install in place without overwriting backup', () => {
  const { dir, files } = makeMockPrismDir({ withCh27Constants: true });
  try {
    patchWallpaperMachine({ prismDir: dir });

    // Revert the 5 files changed in v1.3 back to exact v1.2 Scheme 2 state
    const v1_2Sec = fs.readFileSync(path.join(dir, 'vendor/wallpaper/media-security.mjs'), 'utf8')
      .replace(
        [
          "  const rawParts = relNorm.split('/');",
          '  const parts = [];',
          '  for (const seg of rawParts) {',
          "    if (seg === '..') {",
          "      return { ok: false, code: 'path-outside-root', error: 'Web asset path traversal is not allowed' };",
          '    }',
          "    if (!seg || seg === '.') continue;",
          '    parts.push(seg);',
          '  }',
          '  if (parts.length === 0) {',
          "    return { ok: false, code: 'invalid-path', error: 'Web asset path is empty' };",
          '  }',
          '',
          "  const normRel = parts.join('/');",
          '  const ext = path.extname(normRel).toLowerCase();',
        ].join('\n'),
        [
          "  const parts = relNorm.split('/');",
          '  if (parts.length === 0) {',
          "    return { ok: false, code: 'invalid-path', error: 'Web asset path is empty' };",
          '  }',
          '  for (const seg of parts) {',
          "    if (!seg || seg === '.') {",
          "      return { ok: false, code: 'invalid-path', error: 'Web asset path contains empty or dot segment' };",
          '    }',
          "    if (seg === '..') {",
          "      return { ok: false, code: 'path-outside-root', error: 'Web asset path traversal is not allowed' };",
          '    }',
          '  }',
          '',
          '  const ext = path.extname(relNorm).toLowerCase();',
        ].join('\n')
      );
    fs.writeFileSync(path.join(dir, 'vendor/wallpaper/media-security.mjs'), v1_2Sec, 'utf8');

    const v1_2Stream = fs.readFileSync(path.join(dir, 'vendor/wallpaper/media-stream.mjs'), 'utf8')
      .replace(/\n    'try\{var NI=window\.Image[\s\S]*?catch\(_r\)\{\}' \+/, '')
      .replace("'unsafe-eval' 'wasm-unsafe-eval' blob:; style-src http://127.0.0.1:${port} 'unsafe-inline' blob:;", "'unsafe-eval' blob:; style-src http://127.0.0.1:${port} 'unsafe-inline';")
      .replace(
        [
          '      for (const seg of rawSegs) {',
          '        if (!seg) continue;',
          '        let dec;',
          '        try {',
          '          dec = decodeURIComponent(seg);',
          '        } catch {',
          "          return deny(400, 'Malformed path encoding');",
          '        }',
          "        if (dec === '.') continue;",
          "        if (!dec || dec === '..' || CONTROL_CHAR_RE.test(dec) || dec.includes('/') || dec.includes('\\\\')) {",
          "          return deny(403, 'Invalid web asset path');",
          '        }',
          '        decodedSegs.push(dec);',
          '      }',
          "      if (decodedSegs.length === 0) return deny(403, 'Invalid web asset path');",
        ].join('\n'),
        [
          '      for (const seg of rawSegs) {',
          "        if (!seg) return deny(403, 'Invalid web asset path');",
          '        let dec;',
          '        try {',
          '          dec = decodeURIComponent(seg);',
          '        } catch {',
          "          return deny(400, 'Malformed path encoding');",
          '        }',
          "        if (!dec || dec === '.' || dec === '..' || CONTROL_CHAR_RE.test(dec) || dec.includes('/') || dec.includes('\\\\')) {",
          "          return deny(403, 'Invalid web asset path');",
          '        }',
          '        decodedSegs.push(dec);',
          '      }',
        ].join('\n')
      );
    fs.writeFileSync(path.join(dir, 'vendor/wallpaper/media-stream.mjs'), v1_2Stream, 'utf8');

    const v1_2Dom = fs.readFileSync(path.join(dir, 'vendor/wallpaper/runtime-dom.js'), 'utf8')
      .replace(
        [
          '            if (doc.hidden === true) {',
          '              if (!rt.webSuspended && !rt.webSuspendTimer) {',
          '                rt.webSuspendTimer = setTimeout(() => {',
          '                  rt.webSuspendTimer = null;',
          "                  if (!rt.destroyed && rt.mediaEl && rt.mediaTag === 'IFRAME' && doc.hidden === true && isPaused()) {",
          '                    rt.webSuspended = true;',
          '                    rt.webSoftPaused = !1;',
          "                    try { if (rt.mediaEl.src !== 'about:blank') rt.mediaEl.src = 'about:blank'; } catch {}",
          '                  }',
          '                }, 30000);',
          '              }',
          '            } else if (rt.webSuspendTimer) {',
          '              try { clearTimeout(rt.webSuspendTimer); } catch {}',
          '              rt.webSuspendTimer = null;',
          '            }',
        ].join('\n'),
        [
          '            if (!rt.webSuspended && !rt.webSuspendTimer) {',
          '              const graceMs = (doc.hidden === true || isHole()) ? 15000 : 20000;',
          '              rt.webSuspendTimer = setTimeout(() => {',
          '                rt.webSuspendTimer = null;',
          "                if (!rt.destroyed && rt.mediaEl && rt.mediaTag === 'IFRAME' && isPaused()) {",
          '                  rt.webSuspended = true;',
          '                  rt.webSoftPaused = !1;',
          "                  try { if (rt.mediaEl.src !== 'about:blank') rt.mediaEl.src = 'about:blank'; } catch {}",
          '                }',
          '              }, graceMs);',
          '            }',
        ].join('\n')
      )
      .replace(
        /    const \{ win, doc, bridge, rt, notify, getProceduralMod, isBrowserHoleActive: isHole, getBrowserHoleGeometry, shouldPauseDynamic: isPaused \} = ctx;\n    const getHoleGeom = [^\n]+/,
        '    const { win, doc, bridge, rt, notify, getProceduralMod, isBrowserHoleActive: isHole, shouldPauseDynamic: isPaused } = ctx;'
      )
      .replace(
        /    function syncHoleAvoidance\(\) \{[\s\S]*?return fullHole;\n    \}/,
        files['vendor/wallpaper/runtime-dom.js'].match(/    function syncHoleAvoidance\(\) \{[\s\S]*?return hole;\n    \}/)[0]
      );
    fs.writeFileSync(path.join(dir, 'vendor/wallpaper/runtime-dom.js'), v1_2Dom, 'utf8');
    fs.writeFileSync(path.join(dir, 'vendor/wallpaper/optics-css-stages.js'), files['vendor/wallpaper/optics-css-stages.js'], 'utf8');
    const v1_2Client = fs.readFileSync(path.join(dir, 'vendor/wallpaper/wallpaper-client.js'), 'utf8')
      .replace(/  const BASE_CSS = \[[\s\S]*?  \]\.join\(''\);/, files['vendor/wallpaper/wallpaper-client.js'].match(/  const BASE_CSS = \[[\s\S]*?  \]\.join\(''\);/)[0]);
    fs.writeFileSync(path.join(dir, 'vendor/wallpaper/wallpaper-client.js'), v1_2Client, 'utf8');
    const v1_2Rt = fs.readFileSync(path.join(dir, 'vendor/wallpaper/wallpaper-runtime.js'), 'utf8')
      .replace(/\n  function computeBrowserHoleGeometry\([\s\S]*?\n  \}/, '')
      .replace(
        "    const getBrowserHoleGeometry = () => computeBrowserHoleGeometry(doc, win);\n    const isBrowserHoleActive = () => getBrowserHoleGeometry().mode === 'full';",
        "    const isBrowserHoleActive = () => { const b = doc.body; return !!(b?.getAttribute && (b.getAttribute('data-has-browser-hole') === 'true' || b.getAttribute('data-has-drawer-browser-hole') === 'true')); };"
      )
      .replace(" if (doc.body?.getAttribute?.('data-has-browser-hole') === 'true') rt.dom.syncHoleAvoidance();", '')
      .replace(', getBrowserHoleGeometry,', ',')
      .replace(" if (doc.body?.getAttribute?.('data-has-browser-hole') === 'true') dom.syncHoleAvoidance();", '')
      .replace(', computeBrowserHoleGeometry }', ' }');
    fs.writeFileSync(path.join(dir, 'vendor/wallpaper/wallpaper-runtime.js'), v1_2Rt, 'utf8');

    const v1_2Sel = fs.readFileSync(path.join(dir, 'vendor/wallpaper/steam-selection.mjs'), 'utf8')
      .replace('payload.allowScenePreviewFallback !== false', 'payload.allowScenePreviewFallback === true');
    fs.writeFileSync(path.join(dir, 'vendor/wallpaper/steam-selection.mjs'), v1_2Sel, 'utf8');

    const v1_2Svc = fs.readFileSync(path.join(dir, 'vendor/wallpaper/wallpaper-service.mjs'), 'utf8')
      .replace(/\n    if \(\n      \(act === 'select-steam'[\s\S]*?return res;\n    \}/, '');
    fs.writeFileSync(path.join(dir, 'vendor/wallpaper/wallpaper-service.mjs'), v1_2Svc, 'utf8');

    const up = patchWallpaperMachine({ prismDir: dir });
    assert.equal(up.ok, true);
    assert.deepEqual(up.patchedFiles.map((p) => p.file).sort(), [
      'vendor/wallpaper/media-security.mjs',
      'vendor/wallpaper/media-stream.mjs',
      'vendor/wallpaper/optics-css-stages.js',
      'vendor/wallpaper/runtime-dom.js',
      'vendor/wallpaper/steam-selection.mjs',
      'vendor/wallpaper/wallpaper-client.js',
      'vendor/wallpaper/wallpaper-runtime.js',
      'vendor/wallpaper/wallpaper-service.mjs',
    ]);
    assert.equal(up.alreadyPatchedFiles.length, 14);

    const idem = patchWallpaperMachine({ prismDir: dir });
    assert.equal(idem.patchedFiles.length, 0);
    assert.equal(idem.alreadyPatchedFiles.length, 22);

    // Also verify v1.3 -> current in-place upgrade (only the 5 newly changed files upgrade)
    const v1_3Stream = fs.readFileSync(path.join(dir, 'vendor/wallpaper/media-stream.mjs'), 'utf8')
      .replace(/\n    'try\{var wpDpr=[\s\S]*?catch\(_r\)\{\}' \+/, '');
    fs.writeFileSync(path.join(dir, 'vendor/wallpaper/media-stream.mjs'), v1_3Stream, 'utf8');
    const v1_3Dom = fs.readFileSync(path.join(dir, 'vendor/wallpaper/runtime-dom.js'), 'utf8')
      .replace(
        /    const \{ win, doc, bridge, rt, notify, getProceduralMod, isBrowserHoleActive: isHole, getBrowserHoleGeometry, shouldPauseDynamic: isPaused \} = ctx;\n    const getHoleGeom = [^\n]+/,
        '    const { win, doc, bridge, rt, notify, getProceduralMod, isBrowserHoleActive: isHole, shouldPauseDynamic: isPaused } = ctx;'
      )
      .replace(
        /    function syncHoleAvoidance\(\) \{[\s\S]*?return fullHole;\n    \}/,
        files['vendor/wallpaper/runtime-dom.js']
          .match(/    function syncHoleAvoidance\(\) \{[\s\S]*?return hole;\n    \}/)[0]
          .replace(
            "      else if (rt.state.enabled && (prev === true || (!rt.brandApplied && rt.curator.getActiveSlot()?.advanced?.brandResonance !== false))) applyCssVars();",
            [
              '      else {',
              '        if (rt.state.enabled && (prev === true || (!rt.brandApplied && rt.curator.getActiveSlot()?.advanced?.brandResonance !== false))) applyCssVars();',
              '        if (prev === true) syncVideoPlayback();',
              '      }',
            ].join('\n')
          )
      );
    fs.writeFileSync(path.join(dir, 'vendor/wallpaper/runtime-dom.js'), v1_3Dom, 'utf8');
    fs.writeFileSync(path.join(dir, 'vendor/wallpaper/optics-css-stages.js'), files['vendor/wallpaper/optics-css-stages.js'], 'utf8');
    fs.writeFileSync(path.join(dir, 'vendor/wallpaper/wallpaper-client.js'), v1_2Client, 'utf8');
    fs.writeFileSync(path.join(dir, 'vendor/wallpaper/wallpaper-runtime.js'), v1_2Rt, 'utf8');

    const up13 = patchWallpaperMachine({ prismDir: dir });
    assert.equal(up13.ok, true);
    assert.deepEqual(up13.patchedFiles.map((p) => p.file).sort(), [
      'vendor/wallpaper/media-stream.mjs',
      'vendor/wallpaper/optics-css-stages.js',
      'vendor/wallpaper/runtime-dom.js',
      'vendor/wallpaper/wallpaper-client.js',
      'vendor/wallpaper/wallpaper-runtime.js',
    ]);
    assert.equal(up13.alreadyPatchedFiles.length, 17);

    unpatchWallpaperMachine({ prismDir: dir });
    for (const spec of WALLPAPER_HOOK_SPECS) {
      assert.equal(fs.readFileSync(path.join(dir, spec.relPath), 'utf8'), files[spec.relPath]);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
