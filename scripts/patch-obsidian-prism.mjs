#!/usr/bin/env node
// Idempotent, backup-safe patcher attaching Ch27 (opencodeStudio) + pet terrain reserve to Obsidian Prism
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ADDON_DIR = path.resolve(__dirname, '..', 'obsidian-prism-addon');
export const DEFAULT_PRISM_DIR = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'obsidian-prism');
export const BACKUP_DIR_NAME = '.opencode-studio-backup';

export const ADDON_FILES = Object.freeze([
  'vendor/opencode-studio/opencode-studio-client.js',
  'src/channels/builders-ch27.cjs',
  'src/daemon/opencode-studio-rpc.mjs',
  'src/daemon/opencode-studio-rpc.test.mjs',
]);

const HOOK_SPECS = [
  {
    relPath: 'cdp.js',
    hunks: [
      {
        name: 'cdp-binding',
        check: 'OPENCODE_STUDIO_BINDING',
        insertAfter: "  COMPOSER_DRAFTS_BINDING: schema.COMPOSER_DRAFTS_BINDING || '__agPrismComposerDraftsRpc',",
        addition: "\n  OPENCODE_STUDIO_BINDING: schema.OPENCODE_STUDIO_BINDING || '__agPrismOpenCodeStudioRpc',",
      },
    ],
  },
  {
    relPath: 'src/config/schema.cjs',
    hunks: [
      {
        name: 'schema-const',
        check: 'const OPENCODE_STUDIO_BINDING',
        insertAfter: "const COMPOSER_DRAFTS_BINDING = '__agPrismComposerDraftsRpc';",
        addition: "\nconst OPENCODE_STUDIO_BINDING = '__agPrismOpenCodeStudioRpc';",
      },
      {
        name: 'schema-key',
        check: 'opencodeStudio:',
        insertAfter: "  batterySaver: Object.freeze({ type: 'enum', values: ON_OFF_VALUES, default: 'off', coerceBoolToOnOff: true, dockOnly: true }),",
        addition: "\n  opencodeStudio: Object.freeze({ type: 'enum', values: ON_OFF_VALUES, default: 'on', coerceBoolToOnOff: true, dockOnly: true }),",
      },
      {
        name: 'schema-export',
        check: '  OPENCODE_STUDIO_BINDING,',
        insertAfter: '  COMPOSER_DRAFTS_BINDING,',
        addition: '\n  OPENCODE_STUDIO_BINDING,',
      },
    ],
  },
  {
    relPath: 'src/channels/builders-all.cjs',
    hunks: [
      {
        name: 'builders-require',
        check: 'createCh27Builders',
        insertAfter: "const { createCh26Builders } = require('./builders-ch26.cjs');",
        addition: "\nconst { createCh27Builders } = require('./builders-ch27.cjs');",
      },
      {
        name: 'builders-group',
        check: 'createCh27Builders(baseDeps)',
        insertAfter: '    createCh26Builders(baseDeps),',
        addition: '\n    createCh27Builders(baseDeps),',
      },
    ],
  },
  {
    relPath: 'src/channels/channel-specs.cjs',
    hunks: [
      {
        name: 'channel-spec-ch27',
        check: "id: 'opencodeStudio'",
        insertAfter: "    cfgSig: (cfg) => (cfg?.hostPerf === 'off' || cfg?.hostPerf === false ? 'off' : `on:${String(cfg?.motionLevel || 'ultra')}:${String(cfg?.performanceMode || 'balanced')}`),\n  }),",
        addition: `\n  defineSpec({\n    id: 'opencodeStudio', channelNumber: 27, order: 270, tier: 'addon', topLevelPack: true,\n    label: 'OpenCode Studio Dual-Robot Monitor', configKeys: ['opencodeStudio'],\n    files: ['vendor/opencode-studio/opencode-studio-client.js'],\n    mountGlobal: '__agPrismOpenCodeStudio', bindingConst: 'OPENCODE_STUDIO_BINDING',\n    respectSkippedByLiveCfg: true, tracksSkippedNonHost: true, budgetBytes: 64 * 1024,\n    probeLines: stdProbe('hasOpencodeStudio', 'opencodeStudioCodeHash', '__agPrismOpenCodeStudio', "!$g.getDebugState?.()?.destroyed && $g.getStatus?.()?.status !== 'destroyed'"),\n    fieldOverrides: { skippedField: 'opencodeStudioSkipped', bindingAddedField: 'opencodeStudioBindingAdded', cdpShouldFn: 'shouldEnableOpenCodeStudio', cdpBuildFn: 'buildOpenCodeStudioChannel', cdpRemoveConst: 'OPENCODE_STUDIO_REMOVE_EXPRESSION' },\n    defaultShouldEnable: (cfg) => cfg?.opencodeStudio !== 'off' && cfg?.opencodeStudio !== false,\n    cfgSig: (cfg) => (cfg?.opencodeStudio === 'off' || cfg?.opencodeStudio === false ? 'off' : 'on'),\n  }),`,
      },
    ],
  },
  {
    relPath: 'src/channels/channel-teardowns.cjs',
    hunks: [
      {
        name: 'teardown-map',
        check: 'opencodeStudio: require',
        insertAfter: "  hostPerf: require('./builders-ch26.cjs').HOST_PERF_REMOVE_EXPRESSION,",
        addition: "\n  opencodeStudio: require('./builders-ch27.cjs').OPENCODE_STUDIO_REMOVE_EXPRESSION,",
      },
      {
        name: 'teardown-export',
        check: 'OPENCODE_STUDIO_REMOVE_EXPRESSION:',
        insertAfter: "  HOST_PERF_REMOVE_EXPRESSION: require('./builders-ch26.cjs').HOST_PERF_REMOVE_EXPRESSION,",
        addition: "\n  OPENCODE_STUDIO_REMOVE_EXPRESSION: require('./builders-ch27.cjs').OPENCODE_STUDIO_REMOVE_EXPRESSION,",
      },
    ],
  },
  {
    relPath: 'src/channels/registry.cjs',
    hunks: [
      {
        name: 'registry-entry',
        check: "bindEntry('opencodeStudio'",
        insertAfter: "    bindEntry('hostPerf', builders.shouldEnableHostPerf, builders.buildHostPerfChannel),",
        addition: "\n    bindEntry('opencodeStudio', builders.shouldEnableOpenCodeStudio, builders.buildOpenCodeStudioChannel),",
      },
    ],
  },
  {
    relPath: 'src/daemon/constants.mjs',
    hunks: [
      {
        name: 'constants-binding',
        check: 'export const OPENCODE_STUDIO_BINDING',
        insertAfter: "export const COMPOSER_DRAFTS_BINDING = '__agPrismComposerDraftsRpc';",
        addition: "\nexport const OPENCODE_STUDIO_BINDING = '__agPrismOpenCodeStudioRpc';",
      },
      {
        name: 'constants-actions',
        check: "'steer-task'",
        replaceTargets: [
          "export const COMPOSER_DRAFTS_ALLOWED_ACTIONS = new Set([\n  'drafts-load',\n  'drafts-upsert',\n  'drafts-delete',\n  'drafts-clear',\n]);\n\nexport const OPENCODE_STUDIO_MAX_PAYLOAD = 16384;\nexport const OPENCODE_STUDIO_ALLOWED_ACTIONS = new Set([\n  'get-status',\n  'set-enabled',\n  'set-model',\n  'get-session-stream',\n  'stop-task',\n]);",
          "export const COMPOSER_DRAFTS_ALLOWED_ACTIONS = new Set([\n  'drafts-load',\n  'drafts-upsert',\n  'drafts-delete',\n  'drafts-clear',\n]);\n\nexport const OPENCODE_STUDIO_MAX_PAYLOAD = 16384;\nexport const OPENCODE_STUDIO_ALLOWED_ACTIONS = new Set([\n  'get-status',\n  'set-enabled',\n  'set-model',\n  'get-session-stream',\n]);",
          "export const COMPOSER_DRAFTS_ALLOWED_ACTIONS = new Set([\n  'drafts-load',\n  'drafts-upsert',\n  'drafts-delete',\n  'drafts-clear',\n]);\n\nexport const OPENCODE_STUDIO_MAX_PAYLOAD = 16384;\nexport const OPENCODE_STUDIO_ALLOWED_ACTIONS = new Set([\n  'get-status',\n  'set-enabled',\n  'set-model',\n]);",
          "export const COMPOSER_DRAFTS_ALLOWED_ACTIONS = new Set([\n  'drafts-load',\n  'drafts-upsert',\n  'drafts-delete',\n  'drafts-clear',\n]);",
        ],
        replacement:
          "export const COMPOSER_DRAFTS_ALLOWED_ACTIONS = new Set([\n  'drafts-load',\n  'drafts-upsert',\n  'drafts-delete',\n  'drafts-clear',\n]);\n\nexport const OPENCODE_STUDIO_MAX_PAYLOAD = 16384;\nexport const OPENCODE_STUDIO_ALLOWED_ACTIONS = new Set([\n  'get-status',\n  'set-enabled',\n  'set-model',\n  'get-session-stream',\n  'stop-task',\n  'steer-task',\n]);",
      },
    ],
  },
  {
    relPath: 'src/daemon/channel-sync-engine.mjs',
    hunks: [
      {
        name: 'sync-import',
        check: 'OPENCODE_STUDIO_BINDING',
        replaceTarget: 'COMPOSER_DRAFTS_BINDING, PARTITIONS_BINDING',
        replacement: 'COMPOSER_DRAFTS_BINDING, OPENCODE_STUDIO_BINDING, PARTITIONS_BINDING',
      },
      {
        name: 'sync-binding-map',
        check: 'opencodeStudio: { name:',
        insertAfter: "  composerDrafts: { name: (cdp) => cdp?.COMPOSER_DRAFTS_BINDING || COMPOSER_DRAFTS_BINDING, addedField: 'composerDraftsBindingAdded' },",
        addition: "\n  opencodeStudio: { name: (cdp) => cdp?.OPENCODE_STUDIO_BINDING || OPENCODE_STUDIO_BINDING, addedField: 'opencodeStudioBindingAdded' },",
      },
      {
        name: 'sync-managed-list',
        check: "'opencodeStudio'",
        replaceTarget: "'composerDrafts', 'projectPartitions'",
        replacement: "'composerDrafts', 'opencodeStudio', 'projectPartitions'",
      },
    ],
  },
  {
    relPath: 'src/daemon/rpc-dispatcher.mjs',
    hunks: [
      {
        name: 'rpc-const-import',
        check: 'OPENCODE_STUDIO_BINDING',
        replaceTarget: 'COMPOSER_DRAFTS_BINDING, PARTITIONS_BINDING',
        replacement: 'COMPOSER_DRAFTS_BINDING, OPENCODE_STUDIO_BINDING, PARTITIONS_BINDING',
      },
      {
        name: 'rpc-handler-import',
        check: 'handleOpenCodeStudioBinding',
        insertAfter: "import { handleComposerDraftsBinding } from './composer-drafts-rpc.mjs';",
        addition: "\nimport { handleOpenCodeStudioBinding } from './opencode-studio-rpc.mjs';",
      },
      {
        name: 'rpc-dispatch-fn',
        check: 'dispatchOpenCodeStudioBinding',
        insertAfter: 'const dispatchComposerDraftsBinding = (rpc, entry, payload, ctxId) => handleComposerDraftsBinding(rpc, entry, payload, ctxId, PARTITIONS_RPC_HELPERS);',
        addition: '\nconst dispatchOpenCodeStudioBinding = (rpc, entry, payload, ctxId) => handleOpenCodeStudioBinding(rpc, entry, payload, ctxId, PARTITIONS_RPC_HELPERS);',
      },
      {
        name: 'rpc-static-table',
        check: '[OPENCODE_STUDIO_BINDING]: dispatchOpenCodeStudioBinding',
        insertAfter: '  [COMPOSER_DRAFTS_BINDING]: dispatchComposerDraftsBinding,',
        addition: '\n  [OPENCODE_STUDIO_BINDING]: dispatchOpenCodeStudioBinding,',
      },
      {
        name: 'rpc-route-branch',
        check: 'cdp?.OPENCODE_STUDIO_BINDING || OPENCODE_STUDIO_BINDING',
        insertAfter: '    if (name === (cdp?.COMPOSER_DRAFTS_BINDING || COMPOSER_DRAFTS_BINDING)) return dispatchComposerDraftsBinding(this, entry, payload, executionContextId);',
        addition: '\n    if (name === (cdp?.OPENCODE_STUDIO_BINDING || OPENCODE_STUDIO_BINDING)) return dispatchOpenCodeStudioBinding(this, entry, payload, executionContextId);',
      },
    ],
  },
  {
    relPath: 'ui-runtime.js',
    hunks: [
      {
        name: 'ui-active-cid',
        check: '__agPrismActiveCascadeId',
        insertAfter: 'lastNotifiedPaneCard = nc; lastNotifiedConvView = nv; lastNotifiedCid = nextCid;',
        addition: "\nW.__agPrismActiveCascadeId = nextCid || '';\nde() && setAttrIfChanged(de(), 'data-ag-prism-active-cid', nextCid || '');\nif (cidChanged && isFn(W?.dispatchEvent)) safe(() => W.dispatchEvent(typeof CustomEvent === 'function' ? new CustomEvent('ag-prism-active-conv', { detail: { cascadeId: nextCid || '' } }) : { type: 'ag-prism-active-conv', detail: { cascadeId: nextCid || '' } }));",
      },
      {
        name: 'ui-pet-terrain-reserve',
        check: 'W.__agPrismOcStudioGeom',
        replaceTargets: [
          [
            'const activeInfoForCrab = getLightweightActiveInfo(primaryCard);',
            'if (primaryCard) {',
            "  setAttrIfChanged(primaryCard, 'data-ag-prism-card-busy', activeInfoForCrab?.r ? '1' : '0');",
            "  const pCardCid = resolveCascadeId(cl(primaryCard, S_IB)) || lastNotifiedCid || '';",
            "  setAttrIfChanged(primaryCard, 'data-ag-prism-card-cid', pCardCid);",
            '}',
            'queuedCrabAnchor = pPl?.qa || null;',
            'let ocLeftRes = 0, ocTooNarrow = false;',
            "const ocRoof = queuedCrabAnchor || primaryCard, ocRoot = byId('ag-prism-oc-studio');",
            'if (ocRoof && ocRoot && !isElHiddenByStyle(ocRoot)) {',
            "  const rr = rc(ocRoof), ocRow = qs(ocRoot, '.oc-stage-row') || ocRoot, or = rc(ocRow);",
            '  if (rr && or && or.width > 10 && or.right > rr.left && or.left < rr.right && or.bottom >= rr.top - 24 && or.top <= rr.top + 48) {',
            '    const res = rd(or.right - rr.left + 14);',
            '    if (res > 0 && res < rr.width) {',
            '      ocLeftRes = res;',
            '      if (rd(rr.width) - mx(ttZ[0], ocLeftRes) - ttZ[1] < 96) ocTooNarrow = true;',
            '    }',
            '  }',
            '}',
            'const effLeftRes = mx(ttZ[0], ocLeftRes);',
            "syncCrab(primaryCard, activeInfoForCrab, primaryModelInfo, (mascotShouldPeek || ocTooNarrow) ? 'peek' : 'none', pPl?.qh || 0, effLeftRes, ttZ[1], cp?.wv);",
          ].join('\n'),
          "const activeInfoForCrab = getLightweightActiveInfo(primaryCard);\nqueuedCrabAnchor = pPl?.qa || null;\nsyncCrab(primaryCard, activeInfoForCrab, primaryModelInfo, mascotShouldPeek ? 'peek' : 'none', pPl?.qh || 0, ttZ[0], ttZ[1], cp?.wv);",
        ],
        replacement: [
          'const activeInfoForCrab = getLightweightActiveInfo(primaryCard);',
          'if (primaryCard) {',
          "  setAttrIfChanged(primaryCard, 'data-ag-prism-card-busy', activeInfoForCrab?.r ? '1' : '0');",
          "  const pCardCid = resolveCascadeId(cl(primaryCard, S_IB)) || lastNotifiedCid || '';",
          "  setAttrIfChanged(primaryCard, 'data-ag-prism-card-cid', pCardCid);",
          '}',
          'queuedCrabAnchor = pPl?.qa || null;',
          'let ocLeftRes = 0, ocTooNarrow = false;',
          'const ocG = W.__agPrismOcStudioGeom;',
          'if (ocG) {',
          '  if (ocG.visible && ocG.reserve > 0 && ocG.anchorWidth > 0 && ocG.reserve < ocG.anchorWidth) {',
          '    ocLeftRes = ocG.reserve;',
          '    if (rd(ocG.anchorWidth) - mx(ttZ[0], ocLeftRes) - ttZ[1] < 96) ocTooNarrow = true;',
          '  }',
          '} else {',
          "  const ocRoof = queuedCrabAnchor || primaryCard, ocRoot = byId('ag-prism-oc-studio');",
          "  if (ocRoof && ocRoot && ocRoot.style.display !== 'none') {",
          "    const rr = rc(ocRoof), ocRow = qs(ocRoot, '.oc-stage-row') || ocRoot, or = rc(ocRow);",
          '    if (rr && or && or.width > 10 && or.right > rr.left && or.left < rr.right && or.bottom >= rr.top - 24 && or.top <= rr.top + 48) {',
          '      const res = rd(or.right - rr.left + 14);',
          '      if (res > 0 && res < rr.width) {',
          '        ocLeftRes = res;',
          '        if (rd(rr.width) - mx(ttZ[0], ocLeftRes) - ttZ[1] < 96) ocTooNarrow = true;',
          '      }',
          '    }',
          '  }',
          '}',
          'const effLeftRes = mx(ttZ[0], ocLeftRes);',
          "syncCrab(primaryCard, activeInfoForCrab, primaryModelInfo, (mascotShouldPeek || ocTooNarrow) ? 'peek' : 'none', pPl?.qh || 0, effLeftRes, ttZ[1], cp?.wv);",
        ].join('\n'),
      },
      {
        name: 'ui-resize-and-geom-listener',
        check: 'onOcStudioGeom',
        replaceTarget: '  const onWinResize = () => safe(() => { if (!destroyed) { markRim(); smoothCaretCtl.bumpMetricsEpoch?.(); qCaret(false, false, true); if (hasTt || hasSnowOff) { dirtyFlags.c = true; scheduleSync(); } } });',
        replacement: "  const onWinResize = () => safe(() => { if (!destroyed) { markRim(); smoothCaretCtl.bumpMetricsEpoch?.(); qCaret(false, false, true); if (hasTt || hasSnowOff || byId('ag-prism-oc-studio')) { dirtyFlags.c = true; scheduleSync(); } } });\n  const onOcStudioGeom = () => safe(() => { if (!destroyed) { dirtyFlags.c = true; scheduleSync(); } });",
      },
      {
        name: 'ui-win-listeners',
        check: "'ag-prism-oc-studio-geom'",
        insertAfter: "['ag-prism-wp-vars-updated', onWpVars, false],",
        addition: "\n['ag-prism-oc-studio-geom', onOcStudioGeom, false],",
      },
      {
        name: 'ui-destroy-cleanup',
        check: 'data-ag-prism-card-busy',
        replaceTarget: "for (const s of spB('|thought-view|omni|link-target|sidebar-studio|sidebar-host-sync|project-partitions')) ra(html, 'data-ag-prism' + (s ? '-' + s : ''));",
        replacement: "for (const s of spB('|thought-view|omni|link-target|sidebar-studio|sidebar-host-sync|project-partitions|active-cid')) ra(html, 'data-ag-prism' + (s ? '-' + s : ''));\nqaE(D, '[data-ag-prism-card-busy],[data-ag-prism-card-cid]', (e) => { ra(e, 'data-ag-prism-card-busy'); ra(e, 'data-ag-prism-card-cid'); });",
      },
    ],
  },
];

function applyHunksToContent(relPath, original, hunks) {
  let content = original;
  const applied = [];
  const skipped = [];
  for (const h of hunks) {
    if (content.includes(h.check)) {
      skipped.push(h.name);
      continue;
    }
    if (Array.isArray(h.replaceTargets)) {
      const matched = h.replaceTargets.find((t) => typeof t === 'string' && t && content.includes(t));
      if (!matched) {
        throw new Error(`Patch anchor not found in ${relPath} for hunk "${h.name}". Upstream obsidian-prism version may differ.`);
      }
      content = content.replace(matched, () => h.replacement);
      applied.push(h.name);
    } else if (h.replaceTarget) {
      if (!content.includes(h.replaceTarget)) {
        throw new Error(`Patch anchor not found in ${relPath} for hunk "${h.name}". Upstream obsidian-prism version may differ.`);
      }
      content = content.replace(h.replaceTarget, () => h.replacement);
      applied.push(h.name);
    } else if (h.insertAfter) {
      if (!content.includes(h.insertAfter)) {
        throw new Error(`Patch anchor not found in ${relPath} for hunk "${h.name}". Upstream obsidian-prism version may differ.`);
      }
      content = content.replace(h.insertAfter, () => h.insertAfter + h.addition);
      applied.push(h.name);
    } else {
      throw new Error(`Invalid hunk spec for ${relPath}:${h.name}`);
    }
  }
  return { content, applied, skipped, changed: content !== original };
}

export function patchObsidianPrism({
  prismDir = DEFAULT_PRISM_DIR,
  addonDir = DEFAULT_ADDON_DIR,
  dryRun = false,
} = {}) {
  const absPrism = path.resolve(prismDir);
  const absAddon = path.resolve(addonDir);
  if (!fs.existsSync(absPrism)) {
    throw new Error(`Obsidian Prism directory not found: ${absPrism}`);
  }

  // Phase 1: validate all addon sources & target hook files before writing anything
  const stagedCopies = [];
  for (const rel of ADDON_FILES) {
    const src = path.join(absAddon, rel);
    const dst = path.join(absPrism, rel);
    if (!fs.existsSync(src)) throw new Error(`Missing addon file: ${src}`);
    stagedCopies.push({ rel, src, dst });
  }

  const stagedPatches = [];
  for (const spec of HOOK_SPECS) {
    const targetPath = path.join(absPrism, spec.relPath);
    if (!fs.existsSync(targetPath)) {
      throw new Error(`Missing Obsidian Prism target file: ${targetPath}`);
    }
    const original = fs.readFileSync(targetPath, 'utf8');
    const res = applyHunksToContent(spec.relPath, original, spec.hunks);
    stagedPatches.push({ relPath: spec.relPath, targetPath, original, ...res });
  }

  // Phase 2: write backups, copy addon files, apply patches, clear bundle caches
  const backupRoot = path.join(absPrism, BACKUP_DIR_NAME);
  if (!dryRun) {
    for (const item of stagedCopies) {
      fs.mkdirSync(path.dirname(item.dst), { recursive: true });
      fs.copyFileSync(item.src, item.dst);
    }
    for (const p of stagedPatches) {
      if (!p.changed) continue;
      const backupFile = path.join(backupRoot, p.relPath);
      if (!fs.existsSync(backupFile)) {
        fs.mkdirSync(path.dirname(backupFile), { recursive: true });
        fs.writeFileSync(backupFile, p.original, 'utf8');
      }
      fs.writeFileSync(p.targetPath, p.content, 'utf8');
    }
    for (const cacheName of ['ch1.json', 'ch-opencodeStudio.json']) {
      try { fs.rmSync(path.join(absPrism, '.bundle-cache', cacheName), { force: true }); } catch {}
    }
  }

  return {
    ok: true,
    dryRun,
    prismDir: absPrism,
    copiedFiles: stagedCopies.map((c) => c.rel),
    patchedFiles: stagedPatches.filter((p) => p.changed).map((p) => ({ file: p.relPath, applied: p.applied })),
    alreadyPatchedFiles: stagedPatches.filter((p) => !p.changed).map((p) => p.relPath),
  };
}

export function unpatchObsidianPrism({
  prismDir = DEFAULT_PRISM_DIR,
  dryRun = false,
} = {}) {
  const absPrism = path.resolve(prismDir);
  const backupRoot = path.join(absPrism, BACKUP_DIR_NAME);
  const restored = [];
  const removed = [];

  for (const spec of HOOK_SPECS) {
    const backupFile = path.join(backupRoot, spec.relPath);
    const targetPath = path.join(absPrism, spec.relPath);
    if (fs.existsSync(backupFile)) {
      if (!dryRun) fs.copyFileSync(backupFile, targetPath);
      restored.push(spec.relPath);
    }
  }
  for (const rel of ADDON_FILES) {
    const dst = path.join(absPrism, rel);
    if (fs.existsSync(dst)) {
      if (!dryRun) fs.rmSync(dst, { force: true });
      removed.push(rel);
    }
  }
  if (!dryRun) {
    try { fs.rmSync(path.join(absPrism, 'vendor', 'opencode-studio'), { recursive: true, force: true }); } catch {}
    try { fs.rmSync(backupRoot, { recursive: true, force: true }); } catch {}
    for (const cacheName of ['ch1.json', 'ch-opencodeStudio.json']) {
      try { fs.rmSync(path.join(absPrism, '.bundle-cache', cacheName), { force: true }); } catch {}
    }
  }
  return { ok: true, dryRun, prismDir: absPrism, restored, removed };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  let prismDir = DEFAULT_PRISM_DIR;
  let dryRun = false;
  let uninstall = false;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--prism-dir') prismDir = args[++i] || prismDir;
    else if (args[i] === '--dry-run') dryRun = true;
    else if (args[i] === '--uninstall') uninstall = true;
  }
  const res = uninstall
    ? unpatchObsidianPrism({ prismDir, dryRun })
    : patchObsidianPrism({ prismDir, dryRun });
  process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
}
