import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { patchObsidianPrism, unpatchObsidianPrism, ADDON_FILES, BACKUP_DIR_NAME } from './patch-obsidian-prism.mjs';

function makeMockPrismDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mock-obsidian-prism-'));
  const files = {
    'cdp.js': [
      'module.exports = {',
      "  COMPOSER_DRAFTS_BINDING: schema.COMPOSER_DRAFTS_BINDING || '__agPrismComposerDraftsRpc',",
      '  PORT_FILE: fsSafe.PORT_FILE,',
      '};',
    ].join('\n'),
    'src/config/schema.cjs': [
      "const COMPOSER_DRAFTS_BINDING = '__agPrismComposerDraftsRpc';",
      'const CONFIG_SCHEMA = {',
      "  batterySaver: Object.freeze({ type: 'enum', values: ON_OFF_VALUES, default: 'off', coerceBoolToOnOff: true, dockOnly: true }),",
      '};',
      'module.exports = {',
      '  COMPOSER_DRAFTS_BINDING,',
      '  CONFIG_SCHEMA,',
      '};',
    ].join('\n'),
    'src/channels/builders-all.cjs': [
      "const { createCh26Builders } = require('./builders-ch26.cjs');",
      'const groups = [',
      '    createCh26Builders(baseDeps),',
      '];',
    ].join('\n'),
    'src/channels/channel-specs.cjs': [
      'const CHANNEL_STATIC_SPECS = Object.freeze([',
      '  defineSpec({',
      "    id: 'hostPerf', channelNumber: 26,",
      "    cfgSig: (cfg) => (cfg?.hostPerf === 'off' || cfg?.hostPerf === false ? 'off' : `on:${String(cfg?.motionLevel || 'ultra')}:${String(cfg?.performanceMode || 'balanced')}`),",
      '  }),',
      ']);',
    ].join('\n'),
    'src/channels/channel-teardowns.cjs': [
      'const CHANNEL_TEARDOWN_MAP = Object.freeze({',
      "  hostPerf: require('./builders-ch26.cjs').HOST_PERF_REMOVE_EXPRESSION,",
      '});',
      'module.exports = {',
      "  HOST_PERF_REMOVE_EXPRESSION: require('./builders-ch26.cjs').HOST_PERF_REMOVE_EXPRESSION,",
      '  CHANNEL_TEARDOWN_MAP,',
      '};',
    ].join('\n'),
    'src/channels/registry.cjs': [
      'const CHANNEL_REGISTRY = Object.freeze([',
      "    bindEntry('hostPerf', builders.shouldEnableHostPerf, builders.buildHostPerfChannel),",
      ']);',
    ].join('\n'),
    'src/daemon/constants.mjs': [
      "export const COMPOSER_DRAFTS_BINDING = '__agPrismComposerDraftsRpc';",
      "export const COMPOSER_DRAFTS_ALLOWED_ACTIONS = new Set([\n  'drafts-load',\n  'drafts-upsert',\n  'drafts-delete',\n  'drafts-clear',\n]);",
    ].join('\n'),
    'src/daemon/channel-sync-engine.mjs': [
      "import { COMPOSER_DRAFTS_BINDING, PARTITIONS_BINDING } from './constants.mjs';",
      'const BINDING_BY_CHANNEL = Object.freeze({',
      "  composerDrafts: { name: (cdp) => cdp?.COMPOSER_DRAFTS_BINDING || COMPOSER_DRAFTS_BINDING, addedField: 'composerDraftsBindingAdded' },",
      '});',
      "const BINDING_MANAGED_CHANNELS = Object.freeze(['thought', 'composerDrafts', 'projectPartitions']);",
    ].join('\n'),
    'src/daemon/rpc-dispatcher.mjs': [
      "import { COMPOSER_DRAFTS_BINDING, PARTITIONS_BINDING } from './constants.mjs';",
      "import { handleComposerDraftsBinding } from './composer-drafts-rpc.mjs';",
      'const dispatchComposerDraftsBinding = (rpc, entry, payload, ctxId) => handleComposerDraftsBinding(rpc, entry, payload, ctxId, PARTITIONS_RPC_HELPERS);',
      'const STATIC_BINDING_TABLE = Object.freeze({',
      '  [COMPOSER_DRAFTS_BINDING]: dispatchComposerDraftsBinding,',
      '});',
      'function route(name, cdp, entry, payload, executionContextId) {',
      '    if (name === (cdp?.COMPOSER_DRAFTS_BINDING || COMPOSER_DRAFTS_BINDING)) return dispatchComposerDraftsBinding(this, entry, payload, executionContextId);',
      '}',
    ].join('\n'),
    'ui-runtime.js': [
      'lastNotifiedPaneCard = nc; lastNotifiedConvView = nv; lastNotifiedCid = nextCid;',
      "const activeInfoForCrab = getLightweightActiveInfo(primaryCard);\nqueuedCrabAnchor = pPl?.qa || null;\nsyncCrab(primaryCard, activeInfoForCrab, primaryModelInfo, mascotShouldPeek ? 'peek' : 'none', pPl?.qh || 0, ttZ[0], ttZ[1], cp?.wv);",
      '  const onWinResize = () => safe(() => { if (!destroyed) { markRim(); smoothCaretCtl.bumpMetricsEpoch?.(); qCaret(false, false, true); if (hasTt || hasSnowOff) { dirtyFlags.c = true; scheduleSync(); } } });',
      'const WIN_LISTENERS = [',
      "['ag-prism-wp-vars-updated', onWpVars, false],",
      '];',
      "for (const s of spB('|thought-view|omni|link-target|sidebar-studio|sidebar-host-sync|project-partitions')) ra(html, 'data-ag-prism' + (s ? '-' + s : ''));",
    ].join('\n'),
  };

  for (const [rel, body] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body, 'utf8');
  }
  return { dir, originals: files };
}

test('patchObsidianPrism patches cleanly, is idempotent on re-run, and unpatch restores originals byte-for-byte', () => {
  const { dir, originals } = makeMockPrismDir();
  try {
    // 1. Dry-run touches nothing
    const dry = patchObsidianPrism({ prismDir: dir, dryRun: true });
    assert.equal(dry.ok, true);
    assert.equal(dry.patchedFiles.length, 10);
    assert.equal(fs.existsSync(path.join(dir, ADDON_FILES[0])), false);

    // 2. First real patch applies all 10 files & copies 4 addon files
    const first = patchObsidianPrism({ prismDir: dir });
    assert.equal(first.ok, true);
    assert.equal(first.patchedFiles.length, 10);
    assert.equal(first.alreadyPatchedFiles.length, 0);
    for (const rel of ADDON_FILES) {
      assert.equal(fs.existsSync(path.join(dir, rel)), true);
    }
    const patchedUi = fs.readFileSync(path.join(dir, 'ui-runtime.js'), 'utf8');
    assert.ok(patchedUi.includes('ag-prism-oc-studio-geom'));
    assert.ok(patchedUi.includes('W.__agPrismOcStudioGeom'));
    assert.ok(!patchedUi.includes('isElHiddenByStyle(ocRoot)'));
    assert.ok(fs.readFileSync(path.join(dir, 'src/daemon/rpc-dispatcher.mjs'), 'utf8').includes('handleOpenCodeStudioBinding'));

    // 3. Second real patch is 100% idempotent
    const second = patchObsidianPrism({ prismDir: dir });
    assert.equal(second.ok, true);
    assert.equal(second.patchedFiles.length, 0);
    assert.equal(second.alreadyPatchedFiles.length, 10);

    // 4. Uninstall restores every patched file byte-for-byte and removes addon files + backup dir
    const undone = unpatchObsidianPrism({ prismDir: dir });
    assert.equal(undone.ok, true);
    assert.equal(undone.restored.length, 10);
    assert.equal(undone.removed.length, ADDON_FILES.length);
    assert.equal(fs.existsSync(path.join(dir, BACKUP_DIR_NAME)), false);
    for (const rel of ADDON_FILES) {
      assert.equal(fs.existsSync(path.join(dir, rel)), false);
    }
    for (const [rel, body] of Object.entries(originals)) {
      assert.equal(fs.readFileSync(path.join(dir, rel), 'utf8'), body, `Mismatch after uninstall: ${rel}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('patchObsidianPrism upgrades v1.1 patched ui-runtime.js in place without overwriting backup', () => {
  const { dir, originals } = makeMockPrismDir();
  try {
    // Seed a v1.1 installation: first patch all files, then replace ui-runtime.js with the legacy v1.1 hunk
    patchObsidianPrism({ prismDir: dir });
    const uiPath = path.join(dir, 'ui-runtime.js');
    const bakUiPath = path.join(dir, BACKUP_DIR_NAME, 'ui-runtime.js');
    assert.equal(fs.readFileSync(bakUiPath, 'utf8'), originals['ui-runtime.js']);

    const v1_1Ui = [
      "lastNotifiedPaneCard = nc; lastNotifiedConvView = nv; lastNotifiedCid = nextCid;",
      "W.__agPrismActiveCascadeId = nextCid || '';",
      "de() && setAttrIfChanged(de(), 'data-ag-prism-active-cid', nextCid || '');",
      "if (cidChanged && isFn(W?.dispatchEvent)) safe(() => W.dispatchEvent(typeof CustomEvent === 'function' ? new CustomEvent('ag-prism-active-conv', { detail: { cascadeId: nextCid || '' } }) : { type: 'ag-prism-active-conv', detail: { cascadeId: nextCid || '' } }));",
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
      "  const onWinResize = () => safe(() => { if (!destroyed) { markRim(); smoothCaretCtl.bumpMetricsEpoch?.(); qCaret(false, false, true); if (hasTt || hasSnowOff || byId('ag-prism-oc-studio')) { dirtyFlags.c = true; scheduleSync(); } } });",
      '  const onOcStudioGeom = () => safe(() => { if (!destroyed) { dirtyFlags.c = true; scheduleSync(); } });',
      'const WIN_LISTENERS = [',
      "['ag-prism-wp-vars-updated', onWpVars, false],",
      "['ag-prism-oc-studio-geom', onOcStudioGeom, false],",
      '];',
      "for (const s of spB('|thought-view|omni|link-target|sidebar-studio|sidebar-host-sync|project-partitions|active-cid')) ra(html, 'data-ag-prism' + (s ? '-' + s : ''));",
      "qaE(D, '[data-ag-prism-card-busy],[data-ag-prism-card-cid]', (e) => { ra(e, 'data-ag-prism-card-busy'); ra(e, 'data-ag-prism-card-cid'); });",
    ].join('\n');
    fs.writeFileSync(uiPath, v1_1Ui, 'utf8');

    // Re-running patchObsidianPrism upgrades ui-runtime.js cleanly in place
    const upgraded = patchObsidianPrism({ prismDir: dir });
    assert.equal(upgraded.ok, true);
    assert.deepEqual(upgraded.patchedFiles.map((p) => p.file), ['ui-runtime.js']);
    assert.equal(upgraded.alreadyPatchedFiles.length, 9);

    const upgradedUi = fs.readFileSync(uiPath, 'utf8');
    assert.ok(upgradedUi.includes('W.__agPrismOcStudioGeom'));
    assert.ok(!upgradedUi.includes('isElHiddenByStyle(ocRoot)'));
    // Original upstream backup MUST remain untouched
    assert.equal(fs.readFileSync(bakUiPath, 'utf8'), originals['ui-runtime.js']);

    // Idempotent after upgrade
    const idem = patchObsidianPrism({ prismDir: dir });
    assert.equal(idem.patchedFiles.length, 0);
    assert.equal(idem.alreadyPatchedFiles.length, 10);

    // Uninstall still restores original upstream byte-for-byte
    unpatchObsidianPrism({ prismDir: dir });
    assert.equal(fs.readFileSync(uiPath, 'utf8'), originals['ui-runtime.js']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('patchObsidianPrism upgrades OPENCODE_STUDIO_ALLOWED_ACTIONS from 3-action, 4-action, and 5-action sets to 6 actions in place without overwriting backup', () => {
  const { dir, originals } = makeMockPrismDir();
  try {
    patchObsidianPrism({ prismDir: dir });
    const constantsPath = path.join(dir, 'src/daemon/constants.mjs');
    const bakConstantsPath = path.join(dir, BACKUP_DIR_NAME, 'src/daemon/constants.mjs');
    assert.equal(fs.readFileSync(bakConstantsPath, 'utf8'), originals['src/daemon/constants.mjs']);

    const makeLegacyConstants = (actions) =>
      [
        "export const COMPOSER_DRAFTS_BINDING = '__agPrismComposerDraftsRpc';",
        "export const OPENCODE_STUDIO_BINDING = '__agPrismOpenCodeStudioRpc';",
        'export const COMPOSER_DRAFTS_ALLOWED_ACTIONS = new Set([',
        "  'drafts-load',",
        "  'drafts-upsert',",
        "  'drafts-delete',",
        "  'drafts-clear',",
        ']);',
        '',
        'export const OPENCODE_STUDIO_MAX_PAYLOAD = 16384;',
        'export const OPENCODE_STUDIO_ALLOWED_ACTIONS = new Set([',
        ...actions.map((a) => `  '${a}',`),
        ']);',
        '',
      ].join('\n');

    for (const legacyActions of [
      ['get-status', 'set-enabled', 'set-model'],
      ['get-status', 'set-enabled', 'set-model', 'get-session-stream'],
      ['get-status', 'set-enabled', 'set-model', 'get-session-stream', 'stop-task'],
    ]) {
      fs.writeFileSync(constantsPath, makeLegacyConstants(legacyActions), 'utf8');

      const upgraded = patchObsidianPrism({ prismDir: dir });
      assert.deepEqual(
        upgraded.patchedFiles.map((p) => p.file),
        ['src/daemon/constants.mjs']
      );
      const updatedContent = fs.readFileSync(constantsPath, 'utf8');
      assert.match(updatedContent, /'get-status'/);
      assert.match(updatedContent, /'set-enabled'/);
      assert.match(updatedContent, /'set-model'/);
      assert.match(updatedContent, /'get-session-stream'/);
      assert.match(updatedContent, /'stop-task'/);
      assert.match(updatedContent, /'steer-task'/);
      assert.equal(updatedContent.match(/OPENCODE_STUDIO_ALLOWED_ACTIONS/g)?.length, 1);

      // Backup must still preserve original upstream content
      assert.equal(fs.readFileSync(bakConstantsPath, 'utf8'), originals['src/daemon/constants.mjs']);

      // Re-running patch is idempotent
      const second = patchObsidianPrism({ prismDir: dir });
      assert.equal(second.patchedFiles.length, 0);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
