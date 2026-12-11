// Channel 27 (opencodeStudio) 独立通道编译器：反重力 + OpenCode 双机器人状态监控与额度面板
'use strict';

const fs = require('fs');
const path = require('path');
const {
  getFileSig,
  sha256Text,
  computeHash,
  serializeJsonForEval,
} = require('../utils/fs-safe.cjs');
const { DEFAULT_CONFIG, reconcileConfigAliases } = require('../config/schema.cjs');
const { resolveBundleCachePathOption } = require('../compiler/cache-validate.cjs');
const { minifySingleSource } = require('../compiler/js-string-pool.cjs');
const { CHANNEL_MAIN_FRAME_HOST_GUARD } = require('./host-guard.cjs');
const { tagChannelExpressionHash } = require('./channel-spec.cjs');

const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..', '..');
const STANDALONE_MEM_CACHE = new Map();
const MAX_STANDALONE_CACHE_ENTRIES = 16;

const CH27_FILES = Object.freeze([
  'vendor/opencode-studio/opencode-studio-client.js',
]);

const CH27_CONFIG_KEYS = Object.freeze([
  'opencodeStudio',
]);

const OPENCODE_STUDIO_CLEANUP_SNIPPET = `
      try { ((typeof window !== 'undefined' && window.__agPrismOpenCodeStudioPending) || globalThis.__agPrismOpenCodeStudioPending)?.(); } catch {}
      try { ((typeof window !== 'undefined' && window.__agPrismOpenCodeStudio) || globalThis.__agPrismOpenCodeStudio)?.destroy?.(); } catch {}
      try { ((typeof window !== 'undefined' && window.__agPrismOpenCodeStudioBridge) || globalThis.__agPrismOpenCodeStudioBridge)?.dispose?.(); } catch {}
      try { document.getElementById?.('ag-prism-oc-studio')?.remove?.(); } catch {}
      try { document.getElementById?.('ag-prism-opencode-studio-css')?.remove?.(); } catch {}
      for (const k of [
        '__agPrismOpenCodeStudio',
        '__agPrismOpenCodeStudioFactory',
        '__agPrismOpenCodeStudioBridge',
        '__agPrismOpenCodeStudioResolve',
        '__agPrismOpenCodeStudioPending',
      ]) {
        try { if (typeof window !== 'undefined') delete window[k]; } catch {}
        try { delete globalThis[k]; } catch {}
      }`;

const OPENCODE_STUDIO_REMOVE_EXPRESSION = `(() => {${OPENCODE_STUDIO_CLEANUP_SNIPPET}
  return { ok: true, status: 'off' };
})()`;

function shouldEnableOpenCodeStudio(cfg) {
  if (!cfg || typeof cfg !== 'object') return true;
  return cfg.opencodeStudio !== 'off' && cfg.opencodeStudio !== false;
}

function unwrapConfigAndOpts(config, opts) {
  let resolvedCfg = config;
  let resolvedOpts = opts;
  if (
    !resolvedOpts &&
    config &&
    typeof config === 'object' &&
    ('cachePath' in config || 'noDiskCache' in config || 'deferCacheWrite' in config || 'rootDir' in config || 'noCache' in config) &&
    !CH27_CONFIG_KEYS.some((k) => k in config)
  ) {
    resolvedOpts = config;
    resolvedCfg = null;
  }
  return { resolvedCfg, resolvedOpts };
}

function resolveEffectiveRootDir(baseRootDir, opts) {
  if (opts && typeof opts.rootDir === 'string' && opts.rootDir.trim()) {
    return path.resolve(opts.rootDir.trim());
  }
  return typeof baseRootDir === 'string' && baseRootDir.trim()
    ? path.resolve(baseRootDir.trim())
    : DEFAULT_ROOT_DIR;
}

function setStandaloneMemCache(key, value) {
  if (STANDALONE_MEM_CACHE.has(key)) STANDALONE_MEM_CACHE.delete(key);
  STANDALONE_MEM_CACHE.set(key, value);
  if (STANDALONE_MEM_CACHE.size > MAX_STANDALONE_CACHE_ENTRIES) {
    const oldestKey = STANDALONE_MEM_CACHE.keys().next().value;
    if (oldestKey !== undefined) STANDALONE_MEM_CACHE.delete(oldestKey);
  }
}

let cachedWrapperTemplate = '';

function getMinifiedCh27Wrapper() {
  if (cachedWrapperTemplate) return cachedWrapperTemplate;
  const wrapperTemplate = `(() => {
  try {
${CHANNEL_MAIN_FRAME_HOST_GUARD}
    const isChannelOn = (c) => !c || (c.opencodeStudio !== 'off' && c.opencodeStudio !== false);
    const cleanupChannel = () => {${OPENCODE_STUDIO_CLEANUP_SNIPPET}};
    const getLiveCfg = () => {
      try {
        const api = (typeof window !== 'undefined' && (window.__agPrism || window.__agClaudeStyle)) || globalThis.__agPrism || globalThis.__agClaudeStyle;
        const st = api?.getState?.();
        return st && st.cfg && typeof st.cfg === 'object' ? st.cfg : null;
      } catch {
        return null;
      }
    };
    const bootCfg = __BC__;
    const targetHash = __TH__;
    const mountOrReuse = () => {
      if (needDomMarkerOnReady && !hasDomMarker() && (isPlainHttpLocalhost || !/\\bantigravity\\b/i.test(String(document.title || '')))) {
        return { ok: false, status: 'skipped-non-host' };
      }
      const liveCfg = getLiveCfg();
      const effectiveCfg = liveCfg ? Object.assign({}, bootCfg, liveCfg) : bootCfg;
      if (liveCfg && !isChannelOn(effectiveCfg)) {
        cleanupChannel();
        return { ok: true, status: 'off', skippedByLiveCfg: true };
      }
      const syncOpts = Object.assign({}, effectiveCfg, { enabled: true });
      const existing = (typeof window !== 'undefined' && window.__agPrismOpenCodeStudio) || globalThis.__agPrismOpenCodeStudio;
      if (existing && !existing.getDebugState?.()?.destroyed && existing.getStatus?.()?.status !== 'destroyed' && existing.__prismCodeHash === targetHash) {
        try { existing.sync?.(syncOpts); } catch { return { ok: false, status: 'reuse-sync-failed', codeHash: targetHash }; }
        return { ok: true, reused: true, codeHash: targetHash };
      }
      cleanupChannel();
      __RAW_BODY__;
      let mounted = (typeof window !== 'undefined' && window.__agPrismOpenCodeStudio) || globalThis.__agPrismOpenCodeStudio;
      const factory = (typeof window !== 'undefined' && window.__agPrismOpenCodeStudioFactory) || globalThis.__agPrismOpenCodeStudioFactory;
      if (!mounted && typeof factory === 'function') {
        try {
          const rootWin = typeof window !== 'undefined' ? window : globalThis;
          mounted = factory(Object.assign({}, syncOpts, { window: rootWin, document, root: rootWin, doc: document, win: rootWin, config: syncOpts }));
        } catch {
          mounted = null;
        }
      }
      if (!mounted || typeof mounted !== 'object') {
        cleanupChannel();
        return { ok: false, status: 'mount-failed', codeHash: targetHash };
      }
      mounted.__prismCodeHash = targetHash;
      try { if (typeof window !== 'undefined') window.__agPrismOpenCodeStudio = mounted; } catch {}
      try { globalThis.__agPrismOpenCodeStudio = mounted; } catch {}
      try { mounted.sync?.(syncOpts); } catch {
        cleanupChannel();
        return { ok: false, status: 'sync-failed', codeHash: targetHash };
      }
      return { ok: true, status: 'mounted', codeHash: targetHash };
    };
    if ((needDomMarkerOnReady || !document.documentElement) && typeof document.addEventListener === 'function') {
      let cancelled = false;
      const cancelPending = () => {
        cancelled = true;
        try { document.removeEventListener?.('DOMContentLoaded', onReady); } catch {}
        try { if (typeof window !== 'undefined' && window.__agPrismOpenCodeStudioPending === cancelPending) delete window.__agPrismOpenCodeStudioPending; } catch {}
        try { if (globalThis.__agPrismOpenCodeStudioPending === cancelPending) delete globalThis.__agPrismOpenCodeStudioPending; } catch {}
      };
      const onReady = () => {
        if (cancelled) return;
        cancelPending();
        try { mountOrReuse(); } catch {}
      };
      try { ((typeof window !== 'undefined' && window.__agPrismOpenCodeStudioPending) || globalThis.__agPrismOpenCodeStudioPending)?.(); } catch {}
      try { if (typeof window !== 'undefined') window.__agPrismOpenCodeStudioPending = cancelPending; } catch {}
      try { globalThis.__agPrismOpenCodeStudioPending = cancelPending; } catch {}
      document.addEventListener('DOMContentLoaded', onReady, { once: true });
      return { ok: true, status: 'deferred', codeHash: targetHash };
    }
    return mountOrReuse();
  } catch (err) {
    return __ERR_BND__(err);
  }
})()`;
  cachedWrapperTemplate = minifySingleSource(wrapperTemplate, { allowMemberProps: false })
    .replace(/__ERR_BND__\(([^)]+)\)/, (_, errVar) => `{ ok: false, status: 'error', channel: 'opencodeStudio', error: String(${errVar} && ${errVar}.message || ${errVar}).slice(0, 300), stack: String(${errVar} && ${errVar}.stack || '').slice(0, 600) }`);
  return cachedWrapperTemplate;
}

function readCompiledAssets({ baseRootDir, bundleCache, opts }) {
  const effectiveRootDir = resolveEffectiveRootDir(baseRootDir, opts);
  const rel = CH27_FILES[0];
  const fullPath = path.join(effectiveRootDir, ...rel.split('/'));
  if (!fs.existsSync(fullPath)) return { sig: '', minRuntime: '', codeHash: '' };
  const sig = getFileSig(fullPath);

  const compileFn = () => {
    const raw = fs.readFileSync(fullPath, 'utf8');
    const minRuntime = minifySingleSource(raw, { allowMemberProps: false });
    const codeHash = minRuntime ? computeHash(minRuntime) : '';
    return { minRuntime, codeHash };
  };

  const normalizedBaseRoot = path.resolve(baseRootDir || DEFAULT_ROOT_DIR);
  const useBundleCache =
    bundleCache &&
    typeof bundleCache.getChannelMemCache === 'function' &&
    typeof bundleCache.resolveChannelAssetsWithDiskCache === 'function' &&
    effectiveRootDir === normalizedBaseRoot;

  if (useBundleCache) {
    const cachePath = resolveBundleCachePathOption(opts);
    const curMem = bundleCache.getChannelMemCache('opencodeStudio');
    if (!cachePath && curMem && curMem.sig === sig && curMem.codeHash) {
      return curMem;
    }
    return bundleCache.resolveChannelAssetsWithDiskCache({
      channelName: 'opencodeStudio',
      sig,
      fileEntries: [{ rel, fullPath }],
      opts,
      compileFn,
      toCacheEntry: (assets, sourceHash) => ({
        sourceHash,
        codeHash: assets.codeHash,
        minRuntime: assets.minRuntime,
        payloadSha256: sha256Text(`${assets.codeHash}\0${assets.minRuntime}`),
        updatedAt: Date.now(),
      }),
      fromCacheEntry: (entry) => ({
        minRuntime: entry.minRuntime,
        codeHash: entry.codeHash,
      }),
    });
  }

  const cacheKey = `opencodeStudio:${effectiveRootDir}`;
  const bypassMem = Boolean(opts && opts.noCache === true);
  const cached = !bypassMem ? STANDALONE_MEM_CACHE.get(cacheKey) : null;
  if (cached && cached.sig === sig && cached.codeHash) return cached;
  const compiled = compileFn();
  const record = { ...compiled, sig };
  if (!bypassMem && record.codeHash) setStandaloneMemCache(cacheKey, record);
  return record;
}

function createCh27Builders({ rootDir = DEFAULT_ROOT_DIR, readConfig = null, bundleCache = null } = {}) {
  const resolveCfg = (rawConfig) => {
    if (rawConfig && typeof rawConfig === 'object') return reconcileConfigAliases(rawConfig);
    if (typeof readConfig === 'function') return reconcileConfigAliases(readConfig());
    return reconcileConfigAliases(DEFAULT_CONFIG);
  };

  function shouldEnableOpenCodeStudioBound(config = null) {
    return shouldEnableOpenCodeStudio(resolveCfg(config));
  }

  function buildOpenCodeStudioChannelBound(config = null, opts = null) {
    const { resolvedCfg, resolvedOpts } = unwrapConfigAndOpts(config, opts);
    const cfg = resolveCfg(resolvedCfg);
    if (!shouldEnableOpenCodeStudio(cfg)) return '';

    const { minRuntime, codeHash } = readCompiledAssets({
      baseRootDir: rootDir,
      bundleCache,
      opts: resolvedOpts,
    });
    if (!minRuntime || !codeHash) return '';

    const bootCfgJson = serializeJsonForEval({
      opencodeStudio: cfg.opencodeStudio === 'off' || cfg.opencodeStudio === false ? 'off' : 'on',
    });
    const hashJson = serializeJsonForEval(codeHash);
    const slots = { __BC__: bootCfgJson, __TH__: hashJson, __RAW_BODY__: minRuntime };

    return tagChannelExpressionHash(
      getMinifiedCh27Wrapper().replace(/__BC__|__TH__|__RAW_BODY__/g, (tok) => slots[tok]),
      codeHash
    );
  }

  function clearOpenCodeStudioMemCacheBound() {
    STANDALONE_MEM_CACHE.clear();
    try { bundleCache?.setChannelMemCache?.('opencodeStudio', null); } catch {}
  }

  return {
    shouldEnableOpenCodeStudio: shouldEnableOpenCodeStudioBound,
    buildOpenCodeStudioChannel: buildOpenCodeStudioChannelBound,
    clearOpenCodeStudioMemCache: clearOpenCodeStudioMemCacheBound,
    OPENCODE_STUDIO_REMOVE_EXPRESSION,
  };
}

const defaultBuilders = createCh27Builders();

module.exports = {
  createCh27Builders,
  shouldEnableOpenCodeStudio,
  buildOpenCodeStudioChannel: defaultBuilders.buildOpenCodeStudioChannel,
  clearOpenCodeStudioMemCache: defaultBuilders.clearOpenCodeStudioMemCache,
  OPENCODE_STUDIO_REMOVE_EXPRESSION,
};
