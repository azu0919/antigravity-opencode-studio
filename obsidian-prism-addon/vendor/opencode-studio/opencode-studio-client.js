// Obsidian Prism -- Ch27 OpenCode Studio Client (Scheme 1: Borderless Composer Top-Left Duo + Micro-Pill + Model/Effort Popover)
(function (root) {
  'use strict';
  var G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  var BINDING_NAME = '__agPrismOpenCodeStudioRpc';
  var STYLE_ID = 'ag-prism-opencode-studio-css';
  var ROOT_ID = 'ag-prism-oc-studio';
  var STREAM_ID = 'ag-prism-oc-stream';
  var POLL_MS = 1500;
  var RPC_TIMEOUT_MS = 6000;
  var PRIMARY_COMPOSER_SEL = '[data-testid="agent-input-box"] .surface-composer-card, .surface-composer-card';
  var FALLBACK_COMPOSER_SEL = '[data-testid="composer-editor"], [data-testid="agent-input-box"], .agy-composer, .surface-composer';
  var TOP_CARDS_SEL = '[data-testid="queued-messages-card"], [data-testid="interaction-takeover-card"], .agy-takeover-frame, [data-testid="input-box-notification-card"], [data-testid="inline-permission-card"], [data-testid="computer-confirmation-card"], [data-testid="computer-permissions-card"]';
  var BUSY_SEL = '[data-testid="input-cancel-button"], [data-testid="status-task-running"]';

  var MODEL_SHORT = {
    'gemini-4-neon': 'Neon',
    'gemini-4-hydrogen': 'Hydrogen',
    'gemini-4-carbon': 'Carbon',
    'gemini-3.5-flash-lite': 'Flash-Lite',
  };
  var EFFORT_CN = { low: '低', medium: '中', high: '高', xhigh: '极高' };
  var EFFORT_NOTE = { low: '最快轻思考', medium: '速度与质量均衡', high: '深度推理', xhigh: '满血深度思考' };

  var isFn = function (v) { return typeof v === 'function'; };
  var setT = function (fn, ms) { try { return typeof setTimeout === 'function' ? setTimeout(fn, ms) : 0; } catch { return 0; } };
  var clrT = function (id) { try { if (id) clearTimeout(id); } catch {} };
  var setI = function (fn, ms) { try { return typeof setInterval === 'function' ? setInterval(fn, ms) : 0; } catch { return 0; } };
  var clrI = function (id) { try { if (id) clearInterval(id); } catch {} };

  var R = '#' + ROOT_ID;
  var SR = '#' + STREAM_ID;
  var LT_PFX = ':is(html[data-ag-cs-theme="light"],html[data-theme="light"],body.vscode-light) ';
  var LT = LT_PFX + R;
  var SLT = LT_PFX + SR;
  var CSS_TEXT = "@keyframes ao0{0%,100%{transform:translateY(4px) rotate(0deg)}50%{transform:translateY(1px) rotate(-.5deg)}}@keyframes ao1{0%,100%{transform:translateY(-3px) rotate(-1.4deg)}50%{transform:translateY(-8px) rotate(1.4deg)}}@keyframes ao2{0%,100%{transform:translateY(-2px) rotate(3deg)}50%{transform:translateY(-5px) rotate(5deg)}}@keyframes ao3{0%,100%{transform:translateY(0) rotate(0deg)}50%{transform:translateY(-1.4px) rotate(1.2deg)}}@keyframes ao4{0%{stroke-dashoffset:0}100%{stroke-dashoffset:-44}}@keyframes ao5{0%,100%{transform:translate(0,0) rotate(0deg)}50%{transform:translate(-2px,-2.5px) rotate(-5deg)}}@keyframes ao6{0%,100%{transform:translate(0,0) rotate(0deg)}50%{transform:translate(2px,-2.5px) rotate(5deg)}}@keyframes ao7{0%,100%{transform:translate(3px,-3px) rotate(-15deg)}50%{transform:translate(6px,-5.5px) rotate(-24deg)}}@keyframes ao8{0%,44%,48%,92%,95%,100%{transform:scaleY(1)}46%,93.5%{transform:scaleY(.08)}}@keyframes ao9{0%,100%{transform:translateX(-2.2px)}50%{transform:translateX(3px)}}@keyframes aoa{0%,100%{transform:translateX(2.6px)}50%{transform:translateX(3.8px)}}@keyframes aob{0%,100%{opacity:.65;transform:scale(.95)}50%{opacity:1;transform:scale(1.08)}}@keyframes aoc{0%,100%{opacity:.45;transform:scaleX(.94)}50%{opacity:.95;transform:scaleX(1.06)}}@keyframes aod{0%,100%{opacity:.72;transform:translateY(0)}50%{opacity:1;transform:translateY(-2px)}}@keyframes aoe{0%{transform:translateY(0);opacity:.95}100%{transform:translateY(18px);opacity:.1}}@keyframes aof{0%,100%{transform:translateY(3.5px) rotate(-4deg)}50%{transform:translateY(4.8px) rotate(-5.5deg)}}@keyframes aog{0%,100%{transform:translateY(0) rotate(-3deg)}50%{transform:translateY(-1.5px) rotate(-4.5deg)}}@keyframes aoh{0%,100%{transform:translateY(0) rotate(-1deg)}50%{transform:translateY(-1.6px) rotate(1.4deg)}}@keyframes aoi{0%,100%{transform:translateY(0)}50%{transform:translateY(-1px)}}@keyframes aoj{0%,100%{transform:translate(0,0) rotate(0deg)}50%{transform:translate(1px,-3px) rotate(10deg)}}@keyframes aok{0%,100%{transform:translate(-1px,-2.8px) rotate(-9deg)}50%{transform:translate(0,.4px) rotate(3deg)}}@keyframes aol{0%,46%,50%,100%{transform:scaleY(1)}48%{transform:scaleY(.1)}}@keyframes aom{0%,100%{opacity:.45;transform:scale(.9)}50%{opacity:1;transform:scale(1.18)}}@keyframes aon{0%{r:3.5;opacity:.9}100%{r:13;opacity:0}}@keyframes aoo{0%,100%{width:14px;opacity:.85}50%{width:22px;opacity:1}}@keyframes aop{0%,100%{width:19px;opacity:.7}50%{width:10px;opacity:1}}@keyframes aoq{0%,100%{width:11px;opacity:.9}50%{width:17px;opacity:.65}}@keyframes aor{0%,49%{opacity:1}50%,100%{opacity:0}}@keyframes aos{0%{opacity:0;transform:translate(0,2px) scale(.6)}22%{opacity:1}100%{opacity:0;transform:translate(-9px,-20px) scale(1.1)}}@keyframes aot{0%{opacity:0;transform:translate(0,2px) scale(.6)}28%{opacity:1}100%{opacity:0;transform:translate(8px,-22px) scale(1.05)}}@keyframes aou{0%{opacity:0;transform:translate(0,4px) scale(.7)}40%{opacity:.7}100%{opacity:0;transform:translate(7px,-13px) scale(1.05)}}@keyframes aov{0%{offset-distance:0%;opacity:0;transform:scale(.5)}12%{opacity:1;transform:scale(1.15)}86%{opacity:1;transform:scale(1)}100%{offset-distance:100%;opacity:0;transform:scale(.45)}}@keyframes aow{0%{stroke-dashoffset:28}100%{stroke-dashoffset:0}}@keyframes aox{0%{stroke-dashoffset:0}100%{stroke-dashoffset:28}}@keyframes aoy{0%,100%{transform:translateY(0) scale(1)}50%{transform:translateY(-3px) scale(1.08)}}@keyframes aoz{0%,100%{opacity:1}50%{opacity:.35}}~,~ *,~ *::before,~ *::after{box-sizing:border-box}~{position:fixed;z-index:42;display:none;pointer-events:none;contain:layout style;background:transparent;border:0;font-family:-apple-system,BlinkMacSystemFont,\"Segoe UI\",\"PingFang SC\",\"Microsoft YaHei\",sans-serif;color:var(--foreground,#e4e4e7);user-select:none}~[data-paused=\"1\"] *,~[data-paused=\"1\"] *::before,~[data-paused=\"1\"] *::after{animation-play-state:paused !important}~ .oc-stage-row{display:flex;align-items:flex-end;gap:8px;position:relative}~ .oc-robot-wrap{pointer-events:auto;cursor:pointer;flex-shrink:0;margin-bottom:-4px;transition:transform 180ms ease;filter:drop-shadow(0 4px 10px #00000073)}~ .oc-robot-wrap:hover{transform:translateY(-1px)}~ .oc-svg{width:100%;height:auto;display:block;overflow:visible}~ .oc-right-col{display:flex;flex-direction:column;align-items:flex-start;gap:5px;min-width:0}~ .oc-live-feed{display:none;flex-direction:column;align-items:flex-start;gap:4px;min-width:0;pointer-events:none}~ .oc-live-chip{pointer-events:auto;cursor:pointer;display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;background:#0f121cad;border:1px solid #94a3b829;backdrop-filter:blur(12px);box-shadow:0 3px 12px #00000038;color:#e4e4e7;font:inherit;font-size:11px;line-height:1.25;white-space:nowrap;max-width:100%;outline:none;transition:border-color 150ms ease,background-color 150ms ease}~ .oc-live-chip:hover{border-color:#22d3ee7a;background:#0f1724d6}$ .oc-live-chip{background:#ffffffd6;border-color:#0f172a1f;color:#0f172a;box-shadow:0 3px 10px #0f172a14}$ .oc-live-chip:hover{border-color:#0891b27a;background:#fffffff5}~ .oc-chip-title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;font-weight:500}~ .oc-chip-phase{flex-shrink:0;font-size:10.5px;opacity:.78}~ .oc-chip-dur{flex-shrink:0;font-size:10.5px;color:#67e8f9}$ .oc-chip-dur{color:#0e7490}~ .oc-chip-more{flex-shrink:0;font-size:10px;padding:0 5px;border-radius:999px;background:#22d3ee29;color:#67e8f9;font-weight:600}$ .oc-chip-more{background:#0891b224;color:#0e7490}~ .oc-pill{pointer-events:auto;display:inline-flex;align-items:center;gap:6px;padding:3px 9px;margin-bottom:6px;border-radius:999px;background:#11131cc7;border:1px solid #94a3b838;backdrop-filter:blur(14px);box-shadow:0 4px 16px #00000047;font-size:12px;line-height:1.25;white-space:nowrap;transition:border-color 200ms ease,background-color 200ms ease}$ .oc-pill{background:#ffffffe0;border-color:#0f172a24;color:#0f172a;box-shadow:0 4px 14px #0f172a1a}~ .oc-pill-btn{display:inline-flex;align-items:center;gap:5px;background:transparent;border:0;padding:0;margin:0;color:inherit;font:inherit;cursor:pointer;outline:none}~ .oc-pill-btn:hover .oc-pill-model,~ .oc-pill-tasks:hover,~ .oc-pill-quota:hover{color:#67e8f9}$ .oc-pill-btn:hover .oc-pill-model,$ .oc-pill-tasks:hover,$ .oc-pill-quota:hover{color:#0891b2}~ .oc-pill-model{font-weight:500;transition:color 150ms ease}~ .oc-pill-tasks{transition:color 150ms ease}~ .oc-pill-tasks.is-live .oc-pill-tasks-txt{color:#22d3ee;text-shadow:0 0 8px #22d3ee61;font-weight:600}$ .oc-pill-tasks.is-live .oc-pill-tasks-txt{color:#0891b2;text-shadow:none;font-weight:600}~ .oc-sep{color:#94a3b861;font-size:11px}~ .oc-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-variant-numeric:tabular-nums}~ .oc-muted{color:var(--muted-foreground,#94a3b8)}$ .oc-muted{color:#475569}~ .oc-led{width:6px;height:6px;border-radius:999px;flex-shrink:0;display:inline-block}~ .oc-led-pulse{animation:aoz 1.5s ease-in-out infinite}~ .oc-switch-btn{display:inline-flex;align-items:center;gap:5px;cursor:pointer;background:transparent;border:0;padding:0;margin:0;color:inherit;font:inherit;outline:none}~ .oc-switch-text{font-size:11px;font-weight:600;letter-spacing:.02em}~ .oc-switch-track{position:relative;display:inline-flex;align-items:center;width:28px;height:15px;border-radius:999px;background:#94a3b857;transition:background-color 180ms ease}~ .oc-switch-track.is-on{background:#06b6d4e0}~ .oc-switch-thumb{display:inline-block;width:11px;height:11px;border-radius:999px;background:#fff;box-shadow:0 1px 2px #00000059;transition:transform 180ms cubic-bezier(.22,1,.36,1);transform:translateX(2px)}~ .oc-switch-track.is-on .oc-switch-thumb{transform:translateX(15px)}~ .oc-popover{pointer-events:auto;position:absolute;bottom:calc(100% + 10px);left:0;width:332px;max-width:calc(100vw - 24px);border-radius:16px;padding:12px;background:#11131cf0;border:1px solid #94a3b838;backdrop-filter:blur(20px);box-shadow:0 16px 40px #00000085;display:none;flex-direction:column;gap:10px;font-size:12px;line-height:1.4;color:#e4e4e7}$ .oc-popover{background:#fffffff5;border-color:#0f172a24;color:#0f172a;box-shadow:0 14px 36px #0f172a29}~ .oc-popover.is-open{display:flex}~ .oc-pop-head{display:flex;align-items:center;justify-content:space-between;gap:8px}~ .oc-pop-title{font-weight:600;font-size:12.5px}~ .oc-pop-badge{font-size:11.5px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:190px}~ .oc-tabs{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:3px;border-radius:10px;background:#94a3b81a}$ .oc-tabs{background:#0f172a0f}~ .oc-tab{padding:5px 8px;border:0;border-radius:7px;background:transparent;color:inherit;font:inherit;font-size:11.5px;font-weight:500;cursor:pointer;opacity:.72;transition:background-color 150ms ease,color 150ms ease,opacity 150ms ease;outline:none}~ .oc-tab:hover{opacity:.95}~ .oc-tab.is-active{background:#22d3ee29;color:#67e8f9;opacity:1;font-weight:600}$ .oc-tab.is-active{background:#fff;color:#0e7490;box-shadow:0 1px 3px #0f172a1a;opacity:1}~ .oc-pane{display:flex;flex-direction:column;gap:10px}~ .oc-tasks-pane{max-height:300px;overflow-y:auto;gap:8px;padding-right:2px}~ .oc-task-sec-hd{font-size:11px;font-weight:600;letter-spacing:.02em;opacity:.72;margin-top:2px}~ .oc-task-empty{font-size:11.5px;opacity:.68;padding:10px 4px;text-align:center}~ .oc-task-row{display:flex;flex-direction:column;gap:3px;padding:7px 8px;border-radius:10px;background:transparent;border:1px solid transparent;cursor:pointer;text-align:left;color:inherit;font:inherit;width:100%;transition:background-color 140ms ease,border-color 140ms ease;outline:none}~ .oc-task-row:hover{background:#94a3b81a;border-color:#94a3b824}$ .oc-task-row:hover{background:#0f172a0b;border-color:#0f172a14}~ .oc-task-row.is-open{background:#22d3ee12;border-color:#22d3ee38}$ .oc-task-row.is-open{background:#06b6d412;border-color:#0891b238}~ .oc-task-top{display:flex;align-items:center;gap:6px;min-width:0}~ .oc-task-ico{flex-shrink:0;font-size:11.5px;font-weight:700;line-height:1}~ .oc-task-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500;font-size:12px}~ .oc-task-dur{flex-shrink:0;font-size:11px;opacity:.82}~ .oc-task-meta{display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:11px;padding-left:12px}~ .oc-phase-tag{padding:1px 6px;border-radius:999px;font-size:10.5px;background:#94a3b824}$ .oc-phase-tag{background:#0f172a0f}~ .oc-task-detail{margin-top:4px;margin-left:12px;padding:6px 8px;border-radius:8px;background:#0f121c8c;border-left:2px solid #22d3ee73;display:flex;flex-direction:column;gap:3px;font-size:11px;line-height:1.4;user-select:text}$ .oc-task-detail{background:#0f172a0a;border-left-color:#0891b280}~ .oc-detail-dir{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:.78}~ .oc-detail-txt{white-space:pre-wrap;word-break:break-word;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}~ .oc-sec{display:flex;flex-direction:column;gap:5px}~ .oc-sec-head{display:flex;align-items:center;justify-content:space-between;font-size:11.5px}~ .oc-grid-2{display:grid;grid-template-columns:1fr 1fr;gap:6px}~ .oc-grid-4{display:grid;grid-template-columns:repeat(4,1fr);gap:5px}~ .oc-opt-btn{padding:6px 8px;border-radius:9px;border:1px solid #94a3b838;background:transparent;color:inherit;font-size:11.5px;cursor:pointer;text-align:left;transition:border-color 150ms ease,background-color 150ms ease,color 150ms ease;outline:none}~ .oc-opt-btn:hover{border-color:#94a3b873}~ .oc-opt-btn.is-model-on{border-color:#22d3eeb8;background:#06b6d429;color:#22d3ee;font-weight:600}~ .oc-opt-btn.is-effort-on{border-color:#a78bfabf;background:#8b5cf62e;color:#c4b5fd;font-weight:600}$ .oc-opt-btn.is-model-on{color:#0e7490;background:#06b6d41f}$ .oc-opt-btn.is-effort-on{color:#6d28d9;background:#8b5cf61f}~ .oc-opt-center{text-align:center;padding:5px 4px}~ .oc-quota-box{padding-top:8px;border-top:1px solid #94a3b82e;display:flex;flex-direction:column;gap:4px}~ .oc-quota-note{font-size:11px;opacity:.75}~ .agy-rest{animation:ao0 3.6s ease-in-out infinite}~ .agy-work{animation:ao1 1.75s ease-in-out infinite}~ .agy-dispatch{animation:ao2 1.95s ease-in-out infinite}~ .agy-head-micro{transform-box:fill-box;transform-origin:center;animation:ao3 2.4s ease-in-out infinite}~ .agy-crown-spin{stroke-dasharray:8 5;animation:ao4 3.2s linear infinite}~ .agy-fin-l{transform-box:fill-box;transform-origin:right center;animation:ao5 2.3s ease-in-out infinite}~ .agy-fin-r{transform-box:fill-box;transform-origin:left center;animation:ao6 2.3s ease-in-out infinite}~ .agy-fin-emit{transform-box:fill-box;transform-origin:left center;animation:ao7 1.25s ease-in-out infinite}~ .agy-blink{transform-box:fill-box;transform-origin:center;animation:ao8 4.8s ease-in-out infinite}~ .agy-look-scan{animation:ao9 1.9s ease-in-out infinite}~ .agy-look-right{animation:aoa 2s ease-in-out infinite}~ .core-pulse{transform-box:fill-box;transform-origin:center;animation:aob 1.8s ease-in-out infinite}~ .ring-breath{transform-box:fill-box;transform-origin:center;animation:aoc 1.7s ease-in-out infinite}~ .holo-hover{animation:aod 1.7s ease-in-out infinite}~ .scan-sweep{animation:aoe 1.25s linear infinite}~ .oc-head-rest{transform-box:fill-box;transform-origin:50% 95%;animation:aof 3.4s ease-in-out infinite}~ .oc-head-watch{transform-box:fill-box;transform-origin:50% 95%;animation:aog 2.6s ease-in-out infinite}~ .oc-head-focus{transform-box:fill-box;transform-origin:50% 95%;animation:aoh .58s ease-in-out infinite}~ .oc-body-breath{animation:aoi 1.4s ease-in-out infinite}~ .oc-arm-l-type{transform-box:fill-box;transform-origin:85% 15%;animation:aoj .25s ease-in-out infinite}~ .oc-arm-r-type{transform-box:fill-box;transform-origin:15% 15%;animation:aok .25s ease-in-out infinite}~ .oc-blink{transform-box:fill-box;transform-origin:center;animation:aol 4.4s ease-in-out infinite}~ .beacon-pulse{transform-box:fill-box;transform-origin:center;animation:aom .85s ease-in-out infinite}~ .signal-wave-1{animation:aon 1.4s ease-out infinite}~ .signal-wave-2{animation:aon 1.4s ease-out infinite .7s}~ .code-s1{animation:aoo .68s ease-in-out infinite}~ .code-s2{animation:aop .76s ease-in-out infinite .18s}~ .code-s3{animation:aoq .82s ease-in-out infinite .35s}~ .caret-blink{animation:aor .7s steps(2) infinite}~ .spark-a{animation:aos 1.1s ease-out infinite}~ .spark-b{animation:aot 1.25s ease-out infinite .42s}~ .sleep-m1{animation:aou 2.6s ease-out infinite}~ .sleep-m2{animation:aou 2.6s ease-out infinite 1.3s}~ .pkt-1{offset-path:path(\"M 108 62 Q 168 10 232 21\");animation:aov 1.45s cubic-bezier(.36,0,.24,1) infinite}~ .pkt-2{offset-path:path(\"M 108 62 Q 168 10 232 21\");animation:aov 1.45s cubic-bezier(.36,0,.24,1) infinite .72s}~ .stream-fwd{stroke-dasharray:5 4;animation:aow .85s linear infinite}~ .stream-rev{stroke-dasharray:5 4;animation:aox .85s linear infinite}~ .prism-hover{transform-box:fill-box;transform-origin:center;animation:aoy 1.6s ease-in-out infinite}~ .oc-st-rk{padding:0 5px;border-radius:999px;font-size:10px;background:#818cf829;color:#a5b4fc}$ .oc-st-rk{background:#6366f11f;color:#4f46e5}^,^ *{box-sizing:border-box}^{--ln:#94a3b826;--hv:#94a3b82e;--it:#ffffff09;--pr:#02060e94;--pc:#cbd5e1;--m:#94a3b8;--cy:#67e8f9;--gn:#6ee7b7;--rd:#fca5a5;--in:#c7d2fe;--am:#fde68a;position:fixed;z-index:41;display:none;flex-direction:column;contain:layout style;border-radius:14px;background:#0d1019e0;border:1px solid #94a3b833;backdrop-filter:blur(18px);box-shadow:0 12px 34px #0007;font:11.5px/1.42 system-ui,-apple-system,\"PingFang SC\",sans-serif;color:#e4e4e7;overflow:hidden;pointer-events:auto}?{--ln:#0f172a18;--hv:#0f172a14;--it:#0f172a09;--pr:#0f172a0f;--pc:#1e293b;--m:#475569;--cy:#0e7490;--gn:#047857;--rd:#b91c1c;--in:#4338ca;--am:#b45309;background:#fffffff0;border-color:#0f172a24;color:#0f172a;box-shadow:0 10px 28px #0f172a24}^[data-paused=\"1\"] *{animation-play-state:paused!important}^ .oc-mono{font-family:ui-monospace,Menlo,monospace}^ .oc-muted{color:var(--m)}^ .oc-led{width:6px;height:6px;border-radius:9px;display:inline-block}^ .oc-led-pulse{animation:aoz 1.5s ease-in-out infinite}^ .oc-led,^ .s-bg,^ .s-ac,^ .s-tg,^ .s-st,^ .s-fm,^ .s-go{flex-shrink:0}^ .s-hd,^ .s-hl,^ .s-sm,^ .s-ac,^ .s-fm{display:flex;align-items:center}^ .s-hl,^ .s-sm,^ .s-tk,^ .s-tt{flex:1;min-width:0}^ .s-tl,^ .s-tk,^ .s-tbt,^ .s-tt{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}^ .s-hd{justify-content:space-between;gap:8px;padding:6px 10px;border-bottom:1px solid var(--ln);cursor:pointer;user-select:none;min-height:32px}^.is-col .s-hd{border-bottom-color:transparent}^ .s-hl,^ .s-sm{gap:6px}^ .s-tl{font-weight:600;max-width:44%}^ .s-tk{font-size:11px}^ .s-bg{padding:1px 6px;border-radius:9px;font-size:10px;font-weight:600;background:#22d3ee24;color:var(--cy)}^ .s-bg.is-done{background:#34d39926;color:var(--gn)}^ .s-bg.is-err{background:#f871712b;color:var(--rd)}^ .s-ac{gap:3px}^ .s-b{width:22px;height:20px;border-radius:6px;border:0;background:0;color:inherit;opacity:.72;cursor:pointer;font-size:12px;display:inline-flex;align-items:center;justify-content:center;padding:0}^ .s-b:hover,^ .s-b.is-on{opacity:1;background:var(--hv)}^ .s-tbs{display:none;align-items:center;gap:4px;padding:4px 10px;border-bottom:1px solid var(--ln);overflow-x:auto;scrollbar-width:none}^ .s-tb{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:9px;border:1px solid var(--hv);background:0;color:inherit;font:10.5px inherit;cursor:pointer;white-space:nowrap;max-width:160px;opacity:.74}^ .s-tb.is-on{opacity:1;border-color:#22d3ee80;background:#22d3ee20;color:var(--cy);font-weight:600}^ .s-bd{display:flex;flex-direction:column;gap:6px;padding:8px 10px;overflow-y:auto;overscroll-behavior:contain;user-select:text}^.is-col .s-tbs,^.is-col .s-bd,^.is-col .s-fm{display:none!important}^ .s-em{padding:12px 4px;text-align:center;font-size:11px;opacity:.72}^ .s-it{border-radius:9px;padding:6px 8px;background:var(--it);border-left:2.5px solid #94a3b861}^ .s-it.kr{border-left-color:#818cf8;background:#6366f114}^ .s-it.ke{border-left-color:#34d399}^ .s-it.kd{border-left-color:#22d3ee}^ .s-it.kt{border-left-color:#fbbf24}^ .s-it.kl{border-left-color:#38bdf8}^ .s-it.kx{border-left-color:#f87171;background:#ef444414}^ .s-sm{cursor:pointer;list-style:none;user-select:none}^ .s-sm::-webkit-details-marker{display:none}^ .s-tg{padding:0 5px;border-radius:4px;font-size:10px;font-weight:600;background:var(--hv);color:var(--pc)}^ .kr .s-tg{background:#818cf830;color:var(--in)}^ .ke .s-tg{background:#34d3992b;color:var(--gn)}^ .kd .s-tg{background:#22d3ee2b;color:var(--cy)}^ .kt .s-tg{background:#fbbf242b;color:var(--am)}^ .kx .s-tg{background:#f8717133;color:var(--rd)}^ .s-tt{font-weight:500}^ .s-st{font-size:10.5px;opacity:.85}^ .s-tx{margin-top:4px;white-space:pre-wrap;word-break:break-word;font-size:11.2px;opacity:.92;max-height:240px;overflow-y:auto}^ .s-pr{margin:5px 0 0;padding:5px 7px;border-radius:6px;background:var(--pr);font-size:10.5px;line-height:1.38;white-space:pre-wrap;word-break:break-all;max-height:150px;overflow:auto;color:var(--pc)}^ .s-ou{border-top:1px dashed var(--hv);color:var(--m)}^ .kx .s-ou{color:var(--rd)}~ .oc-task-stop{padding:1px 6px;border-radius:5px;border:1px solid #f8717159;background:#ef444420;color:#fca5a5;font:600 10px/1.3 inherit;cursor:pointer;flex-shrink:0;transition:background .14s,border-color .14s}~ .oc-task-stop:hover:not(:disabled){background:#ef44443d;border-color:#f87171a6}~ .oc-task-stop:disabled{opacity:.5;cursor:default}$ .oc-task-stop{border-color:#dc262652;background:#dc262614;color:#b91c1c}$ .oc-task-stop:hover:not(:disabled){background:#dc262629}^ .s-stp{width:auto;padding:0 5px;font-size:10.5px;font-weight:600;color:var(--rd);background:#ef444424;opacity:.92}^ .s-stp:hover:not(:disabled){background:#ef444440;opacity:1}^ .s-stp:disabled,^ .s-go:disabled{opacity:.5;cursor:default}^ .s-mt{font-size:10px;color:var(--m);white-space:nowrap;flex-shrink:0}^ .s-mt:empty{display:none}^ .s-fm{gap:6px;margin:0;padding:6px 10px;border-top:1px solid var(--ln);background:var(--it)}^ .s-in{flex:1;min-width:0;height:24px;padding:0 8px;border-radius:7px;border:1px solid var(--hv);background:var(--pr);color:inherit;font:inherit;outline:0;user-select:text}^ .s-in::placeholder{color:var(--m)}^ .s-in:focus{border-color:#22d3ee80}^ .s-in:disabled{opacity:.55}? .s-in{background:#fff;border-color:#0f172a24}? .s-in:focus{border-color:#0891b288}^ .s-go{width:auto;height:24px;padding:0 9px;border-radius:7px;font-size:11px;font-weight:600;color:var(--cy);background:#22d3ee24;border:1px solid #22d3ee4d;opacity:.95}^ .s-go:hover:not(:disabled){background:#22d3ee38;border-color:#22d3ee8c;opacity:1}^ .s-go.is-err{color:var(--rd);background:#ef444424;border-color:#f8717166}? .s-go{background:#0891b218;border-color:#0891b247}? .s-go:hover:not(:disabled){background:#0891b229;border-color:#0891b280}".replace(/[~\$\^\?]/g, function (m) { return m === "~" ? R : (m === "$" ? LT : (m === "^" ? SR : SLT)); });

  var WIDGET_HTML = "<div data-oc-el=\"popover\" class=\"oc-popover\" role=\"dialog\" aria-label=\"OpenCode 控制台\"><div class=\"oc-pop-head\"><span class=\"oc-pop-title\">OpenCode 控制台</span><span data-oc-el=\"pop-badge\" class=\"oc-pop-badge oc-muted\">双机休眠待命</span></div><div class=\"oc-tabs\" role=\"tablist\"><button type=\"button\" role=\"tab\" data-oc-tab=\"tasks\" class=\"oc-tab\">任务</button><button type=\"button\" role=\"tab\" data-oc-tab=\"config\" class=\"oc-tab is-active\">模型与额度</button></div><div data-oc-pane=\"tasks\" class=\"oc-pane oc-tasks-pane\" style=\"display:none\"></div><div data-oc-pane=\"config\" class=\"oc-pane\"><div class=\"oc-sec\"><div class=\"oc-sec-head\"><span class=\"oc-muted\">模型（Google AI Ultra 独立池）</span></div><div class=\"oc-grid-2\"><button type=\"button\" data-oc-model=\"gemini-4-neon\" class=\"oc-opt-btn\">Gemini 4 Neon</button><button type=\"button\" data-oc-model=\"gemini-4-hydrogen\" class=\"oc-opt-btn\">Gemini 4 Hydrogen</button><button type=\"button\" data-oc-model=\"gemini-4-carbon\" class=\"oc-opt-btn\">Gemini 4 Carbon</button><button type=\"button\" data-oc-model=\"gemini-3.5-flash-lite\" class=\"oc-opt-btn\">3.5 Flash-Lite</button></div></div><div data-oc-el=\"effort-sec\" class=\"oc-sec\"><div class=\"oc-sec-head\"><span class=\"oc-muted\">推理强度</span><span data-oc-el=\"effort-note\" class=\"oc-muted\">满血深度思考</span></div><div class=\"oc-grid-4\"><button type=\"button\" data-oc-effort=\"low\" class=\"oc-opt-btn oc-opt-center\">低</button><button type=\"button\" data-oc-effort=\"medium\" class=\"oc-opt-btn oc-opt-center\">中</button><button type=\"button\" data-oc-effort=\"high\" class=\"oc-opt-btn oc-opt-center\">高</button><button type=\"button\" data-oc-effort=\"xhigh\" class=\"oc-opt-btn oc-opt-center\">极高</button></div></div><div class=\"oc-quota-box\"><div class=\"oc-sec-head\"><span class=\"oc-muted\">今日实耗 · <strong data-oc-el=\"pop-today\" class=\"oc-mono\" style=\"color:inherit\">--</strong></span><span data-oc-el=\"pop-health\" style=\"color:#34d399\">状态正常</span></div><div class=\"oc-sec-head\"><span class=\"oc-muted\">近 30 天实耗 · <strong data-oc-el=\"pop-total\" class=\"oc-mono\" style=\"color:inherit\">--</strong></span></div><div data-oc-el=\"pop-breakdown\" class=\"oc-muted oc-mono\" style=\"font-size:11px\">缓存命中 -- · 净新增 --</div><div class=\"oc-muted oc-quota-note\">Google AI Ultra 独立池仅统计本机实耗（官方无剩余 % 接口）</div></div></div></div><div class=\"oc-stage-row\"><div data-oc-el=\"robot-wrap\" class=\"oc-robot-wrap\" title=\"点击展开/收起 OpenCode 控制台\"><svg viewBox=\"8 10 274 112\" class=\"oc-svg\" role=\"img\" aria-label=\"反重力与 OpenCode 无框悬浮双机器人\"><defs><radialGradient id=\"og0\" cx=\"34%\" cy=\"22%\" r=\"72%\"><stop offset=\"0%\" stop-color=\"#ffffff\"/><stop offset=\"32%\" stop-color=\"#e2e8f0\"/><stop offset=\"68%\" stop-color=\"#94a3b8\"/><stop offset=\"92%\" stop-color=\"#52607a\"/><stop offset=\"100%\" stop-color=\"#3b3663\"/></radialGradient><linearGradient id=\"og1\" x1=\"15%\" y1=\"0%\" x2=\"88%\" y2=\"100%\"><stop offset=\"0%\" stop-color=\"#f1f5f9\"/><stop offset=\"35%\" stop-color=\"#cbd5e1\"/><stop offset=\"72%\" stop-color=\"#64748b\"/><stop offset=\"100%\" stop-color=\"#334155\"/></linearGradient><linearGradient id=\"og2\" x1=\"0%\" y1=\"0%\" x2=\"100%\" y2=\"100%\"><stop offset=\"0%\" stop-color=\"#f8fafc\"/><stop offset=\"50%\" stop-color=\"#94a3b8\"/><stop offset=\"100%\" stop-color=\"#334155\"/></linearGradient><linearGradient id=\"og3\" x1=\"10%\" y1=\"0%\" x2=\"90%\" y2=\"100%\"><stop offset=\"0%\" stop-color=\"#1e1b4b\"/><stop offset=\"45%\" stop-color=\"#090a14\"/><stop offset=\"100%\" stop-color=\"#151329\"/></linearGradient><linearGradient id=\"og4\" x1=\"0%\" y1=\"0%\" x2=\"100%\" y2=\"100%\"><stop offset=\"0%\" stop-color=\"#e9d5ff\"/><stop offset=\"50%\" stop-color=\"#a855f7\"/><stop offset=\"100%\" stop-color=\"#6366f1\"/></linearGradient><radialGradient id=\"og5\" cx=\"50%\" cy=\"50%\" r=\"50%\"><stop offset=\"0%\" stop-color=\"#a78bfa\" stop-opacity=\".7\"/><stop offset=\"55%\" stop-color=\"#6366f1\" stop-opacity=\".22\"/><stop offset=\"100%\" stop-color=\"#6366f1\" stop-opacity=\"0\"/></radialGradient><linearGradient id=\"og6\" x1=\"12%\" y1=\"0%\" x2=\"88%\" y2=\"100%\"><stop offset=\"0%\" stop-color=\"#52525b\"/><stop offset=\"28%\" stop-color=\"#2e313b\"/><stop offset=\"74%\" stop-color=\"#181920\"/><stop offset=\"100%\" stop-color=\"#0e141c\"/></linearGradient><linearGradient id=\"og7\" x1=\"10%\" y1=\"0%\" x2=\"92%\" y2=\"100%\"><stop offset=\"0%\" stop-color=\"#3f4350\"/><stop offset=\"45%\" stop-color=\"#22252e\"/><stop offset=\"100%\" stop-color=\"#101218\"/></linearGradient><linearGradient id=\"og8\" x1=\"0%\" y1=\"0%\" x2=\"0%\" y2=\"100%\"><stop offset=\"0%\" stop-color=\"#cbd5e1\"/><stop offset=\"48%\" stop-color=\"#64748b\"/><stop offset=\"100%\" stop-color=\"#334155\"/></linearGradient><linearGradient id=\"og9\" x1=\"0%\" y1=\"0%\" x2=\"100%\" y2=\"100%\"><stop offset=\"0%\" stop-color=\"#072c3a\"/><stop offset=\"50%\" stop-color=\"#03131b\"/><stop offset=\"100%\" stop-color=\"#081119\"/></linearGradient><radialGradient id=\"oga\" cx=\"50%\" cy=\"50%\" r=\"50%\"><stop offset=\"0%\" stop-color=\"#22d3ee\" stop-opacity=\".55\"/><stop offset=\"60%\" stop-color=\"#0891b2\" stop-opacity=\".16\"/><stop offset=\"100%\" stop-color=\"#0891b2\" stop-opacity=\"0\"/></radialGradient><linearGradient id=\"ogb\" x1=\"0%\" y1=\"0%\" x2=\"100%\" y2=\"100%\"><stop offset=\"0%\" stop-color=\"#ffffff\" stop-opacity=\".34\"/><stop offset=\"40%\" stop-color=\"#ffffff\" stop-opacity=\".06\"/><stop offset=\"100%\" stop-color=\"#ffffff\" stop-opacity=\"0\"/></linearGradient><linearGradient id=\"ogc\" x1=\"0%\" y1=\"0%\" x2=\"100%\" y2=\"0%\"><stop offset=\"0%\" stop-color=\"#06b6d4\" stop-opacity=\".22\"/><stop offset=\"50%\" stop-color=\"#22d3ee\" stop-opacity=\".4\"/><stop offset=\"100%\" stop-color=\"#fbbf24\" stop-opacity=\".24\"/></linearGradient><filter id=\"of0\" x=\"-50%\" y=\"-50%\" width=\"200%\" height=\"200%\"><feGaussianBlur stdDeviation=\"2.4\" result=\"blur\"/><feMerge><feMergeNode in=\"blur\"/><feMergeNode in=\"SourceGraphic\"/></feMerge></filter><filter id=\"of1\" x=\"-50%\" y=\"-50%\" width=\"200%\" height=\"200%\"><feGaussianBlur stdDeviation=\"2.3\" result=\"blur\"/><feMerge><feMergeNode in=\"blur\"/><feMergeNode in=\"SourceGraphic\"/></feMerge></filter><filter id=\"of2\" x=\"-50%\" y=\"-50%\" width=\"200%\" height=\"200%\"><feGaussianBlur stdDeviation=\"2.6\" result=\"blur\"/><feMerge><feMergeNode in=\"blur\"/><feMergeNode in=\"SourceGraphic\"/></feMerge></filter></defs><ellipse cx=\"76\" cy=\"116\" rx=\"34\" ry=\"6.5\" fill=\"url(#og5)\" class=\"ring-breath\"/><ellipse cx=\"236\" cy=\"116\" rx=\"36\" ry=\"6.5\" fill=\"url(#oga)\"/><g data-oc-el=\"fx-handoff\" style=\"display:none\"><path d=\"M108 62Q168 10 232 21\" fill=\"none\" stroke=\"#38bdf8\" stroke-width=\"1.3\" stroke-dasharray=\"3 4\" opacity=\".5\"/><path d=\"M108 62Q168 10 232 21\" fill=\"none\" stroke=\"#c084fc\" stroke-width=\"1\" stroke-dasharray=\"2 8\" opacity=\".55\" class=\"stream-fwd\"/><g class=\"pkt-1\"><circle r=\"7\" fill=\"#22d3ee\" opacity=\".22\"/><rect x=\"-5.5\" y=\"-2.5\" width=\"11\" height=\"5\" rx=\"2.5\" fill=\"#fbbf24\" filter=\"url(#of2)\"/><rect x=\"-2.5\" y=\"-1\" width=\"5\" height=\"2\" rx=\"1\" fill=\"#ffffff\"/></g><g class=\"pkt-2\"><circle r=\"5\" fill=\"#a855f7\" opacity=\".24\"/><circle r=\"2.4\" fill=\"#67e8f9\" filter=\"url(#of1)\"/></g></g><g data-oc-el=\"fx-collab\" style=\"display:none\"><path d=\"M114 55Q158 36 202 54\" fill=\"none\" stroke=\"#a855f7\" stroke-width=\"2\" class=\"stream-fwd\" filter=\"url(#of0)\"/><path d=\"M202 74Q158 92 114 73\" fill=\"none\" stroke=\"#22d3ee\" stroke-width=\"2\" class=\"stream-rev\" filter=\"url(#of1)\"/><g class=\"prism-hover\"><circle cx=\"158\" cy=\"64\" r=\"11\" fill=\"#38bdf8\" opacity=\".14\"/><polygon points=\"158,53 166,64 158,75 150,64\" fill=\"#1e1b4b\" stroke=\"#67e8f9\" stroke-width=\"1.2\" filter=\"url(#of1)\"/><polygon points=\"158,56 163,64 158,72 153,64\" fill=\"#e0f2fe\" opacity=\".85\"/><line x1=\"150\" y1=\"64\" x2=\"166\" y2=\"64\" stroke=\"#c084fc\" stroke-width=\".9\" opacity=\".9\"/></g></g><g data-oc-el=\"bot-agy\" class=\"agy-rest\"><ellipse cx=\"76\" cy=\"105\" rx=\"24\" ry=\"4.8\" fill=\"none\" stroke=\"#818cf8\" stroke-width=\"1.3\" opacity=\".65\" class=\"ring-breath\"/><ellipse cx=\"76\" cy=\"105\" rx=\"16\" ry=\"3.1\" fill=\"none\" stroke=\"#c084fc\" stroke-width=\"1.5\" opacity=\".9\" class=\"agy-crown-spin\" filter=\"url(#of0)\"/><ellipse cx=\"76\" cy=\"105\" rx=\"8\" ry=\"1.6\" fill=\"#e9d5ff\" opacity=\".55\"/><g class=\"agy-fin-l\"><path d=\"M46 62C37 67 36 81 42 90C46 86 48 74 49 65Z\" fill=\"url(#og2)\" stroke=\"#cbd5e1\" stroke-width=\".7\"/><path d=\"M45 67C42 73 42 80 44 85\" fill=\"none\" stroke=\"#a78bfa\" stroke-width=\"1.2\" stroke-linecap=\"round\" opacity=\".85\"/></g><g data-oc-el=\"agy-fin-r\" class=\"agy-fin-r\"><path d=\"M106 62C115 67 116 81 110 90C106 86 104 74 103 65Z\" fill=\"url(#og2)\" stroke=\"#cbd5e1\" stroke-width=\".7\"/><path d=\"M107 67C110 73 110 80 108 85\" fill=\"none\" stroke=\"#a78bfa\" stroke-width=\"1.2\" stroke-linecap=\"round\" opacity=\".85\"/></g><path d=\"M52 63C52 84 61 97 76 97C91 97 100 84 100 63C92 67 60 67 52 63Z\" fill=\"url(#og1)\" stroke=\"#e2e8f0\" stroke-width=\".75\"/><path d=\"M57 65Q76 70 95 65\" fill=\"none\" stroke=\"#334155\" stroke-width=\"2\" stroke-linecap=\"round\"/><path d=\"M60 66Q76 70 92 66\" fill=\"none\" stroke=\"#818cf8\" stroke-width=\".9\" stroke-linecap=\"round\" opacity=\".75\"/><polygon points=\"76,72 82.5,77.5 76,83 69.5,77.5\" fill=\"#1e1b4b\" stroke=\"#94a3b8\" stroke-width=\".8\"/><polygon data-oc-el=\"agy-core-gem\" points=\"76,73.8 80.5,77.5 76,81.2 71.5,77.5\" fill=\"url(#og4)\" filter=\"url(#of0)\" class=\"core-pulse\"/><g class=\"agy-head-micro\"><ellipse data-oc-el=\"agy-halo\" cx=\"76\" cy=\"21\" rx=\"22\" ry=\"4.5\" fill=\"none\" stroke=\"#a78bfa\" stroke-width=\"1\" opacity=\".55\" class=\"agy-crown-spin\"/><rect x=\"46\" y=\"38\" width=\"4\" height=\"12\" rx=\"2\" fill=\"#475569\" stroke=\"#cbd5e1\" stroke-width=\".6\"/><line x1=\"48\" y1=\"41\" x2=\"48\" y2=\"47\" stroke=\"#c084fc\" stroke-width=\"1.1\" stroke-linecap=\"round\"/><rect x=\"102\" y=\"38\" width=\"4\" height=\"12\" rx=\"2\" fill=\"#475569\" stroke=\"#cbd5e1\" stroke-width=\".6\"/><line x1=\"104\" y1=\"41\" x2=\"104\" y2=\"47\" stroke=\"#c084fc\" stroke-width=\"1.1\" stroke-linecap=\"round\"/><path d=\"M48 46C48 25 59 17 76 17C93 17 104 25 104 46C104 56 93 60 76 60C59 60 48 56 48 46Z\" fill=\"url(#og0)\" stroke=\"#f1f5f9\" stroke-width=\".85\"/><path d=\"M59 22C68 18.8 84 18.8 93 22\" fill=\"none\" stroke=\"#ffffff\" stroke-width=\"1.8\" stroke-linecap=\"round\" opacity=\".72\"/><rect x=\"54\" y=\"30\" width=\"44\" height=\"24\" rx=\"12\" fill=\"url(#og3)\" stroke=\"#6366f1\" stroke-width=\"1\"/><rect x=\"55.3\" y=\"31.3\" width=\"41.4\" height=\"21.4\" rx=\"10.7\" fill=\"none\" stroke=\"#a5b4fc\" stroke-opacity=\".22\" stroke-width=\".7\"/><path d=\"M56 38C58 31.5 68 31 78 31L65 52C58 51.5 56 47 56 38Z\" fill=\"url(#ogb)\"/><g data-oc-el=\"agy-eyes-active\" class=\"agy-blink\" style=\"display:none\"><g data-oc-el=\"agy-eye-track\"><path d=\"M61.5 43.2Q66.8 36.8 72 43.2\" fill=\"none\" stroke=\"#a855f7\" stroke-width=\"4.2\" stroke-linecap=\"round\" opacity=\".38\"/><path d=\"M62 43Q66.8 37.2 71.5 43\" fill=\"none\" stroke=\"#ddd6fe\" stroke-width=\"2.4\" stroke-linecap=\"round\" filter=\"url(#of0)\"/><path d=\"M64.2 41.2Q66.8 38.6 69.3 41.2\" fill=\"none\" stroke=\"#ffffff\" stroke-width=\"1\" stroke-linecap=\"round\" opacity=\".9\"/><path d=\"M80 43.2Q85.2 36.8 90.5 43.2\" fill=\"none\" stroke=\"#a855f7\" stroke-width=\"4.2\" stroke-linecap=\"round\" opacity=\".38\"/><path d=\"M80.5 43Q85.2 37.2 90 43\" fill=\"none\" stroke=\"#ddd6fe\" stroke-width=\"2.4\" stroke-linecap=\"round\" filter=\"url(#of0)\"/><path d=\"M82.7 41.2Q85.2 38.6 87.8 41.2\" fill=\"none\" stroke=\"#ffffff\" stroke-width=\"1\" stroke-linecap=\"round\" opacity=\".9\"/></g></g><g data-oc-el=\"agy-eyes-rest\"><path d=\"M62.5 42.5Q67 45.4 71.5 42.5\" fill=\"none\" stroke=\"#818cf8\" stroke-width=\"2\" stroke-linecap=\"round\" opacity=\".65\"/><path d=\"M80.5 42.5Q85 45.4 89.5 42.5\" fill=\"none\" stroke=\"#818cf8\" stroke-width=\"2\" stroke-linecap=\"round\" opacity=\".65\"/></g></g><g data-oc-el=\"agy-holo\" class=\"holo-hover\" style=\"display:none\"><polygon points=\"45,45 38,27 10,27 10,53 38,53\" fill=\"#6366f1\" fill-opacity=\".16\" stroke=\"#a5b4fc\" stroke-width=\"1\"/><line x1=\"14\" y1=\"33\" x2=\"34\" y2=\"33\" stroke=\"#ddd6fe\" stroke-width=\"1.5\" stroke-linecap=\"round\"/><line x1=\"14\" y1=\"39.5\" x2=\"29\" y2=\"39.5\" stroke=\"#818cf8\" stroke-width=\"1.5\" stroke-linecap=\"round\"/><line x1=\"14\" y1=\"46\" x2=\"34\" y2=\"46\" stroke=\"#34d399\" stroke-width=\"1.5\" stroke-linecap=\"round\"/><circle cx=\"33.5\" cy=\"39.5\" r=\"1.6\" fill=\"#34d399\"/><line x1=\"11\" y1=\"29\" x2=\"37\" y2=\"29\" stroke=\"#c084fc\" stroke-width=\"1.1\" opacity=\".9\" class=\"scan-sweep\"/></g></g><g data-oc-el=\"bot-oc\" title=\"点击显示/收起 OpenCode 实时思考流\"><title>点击显示/收起 OpenCode 实时思考流</title><g data-oc-el=\"oc-sparks\" style=\"display:none\"><rect x=\"214\" y=\"26\" width=\"6\" height=\"2.4\" rx=\"1.2\" fill=\"#22d3ee\" class=\"spark-a\"/><rect x=\"246\" y=\"22\" width=\"5\" height=\"2.4\" rx=\"1.2\" fill=\"#fbbf24\" class=\"spark-b\"/><circle cx=\"232\" cy=\"19\" r=\"2\" fill=\"#38bdf8\" class=\"spark-a\"/></g><g data-oc-el=\"oc-sleep-fx\"><circle cx=\"262\" cy=\"34\" r=\"1.7\" fill=\"#64748b\" class=\"sleep-m1\"/><circle cx=\"269\" cy=\"26\" r=\"2.2\" fill=\"#64748b\" class=\"sleep-m2\"/></g><path d=\"M212 104C212 100 218 98 236 98C254 98 260 100 260 104L257 110C255 112 217 112 215 110Z\" fill=\"#14161e\" stroke=\"#52525b\" stroke-width=\".9\"/><line data-oc-el=\"oc-base-led\" x1=\"222\" y1=\"105\" x2=\"250\" y2=\"105\" stroke=\"#22d3ee\" stroke-width=\"1.8\" stroke-linecap=\"round\" filter=\"url(#of1)\" opacity=\".15\"/><g data-oc-el=\"oc-body\"><rect x=\"230\" y=\"65\" width=\"12\" height=\"8\" rx=\"2\" fill=\"url(#og8)\"/><line x1=\"231\" y1=\"68\" x2=\"241\" y2=\"68\" stroke=\"#18181b\" stroke-width=\"1\"/><line x1=\"231\" y1=\"70.5\" x2=\"241\" y2=\"70.5\" stroke=\"#18181b\" stroke-width=\"1\"/><path d=\"M213 76C213 71 217 69 224 69L248 69C255 69 259 71 259 76L256 97C255 101 251 102 246 102L226 102C221 102 217 101 216 97Z\" fill=\"url(#og7)\" stroke=\"#52525b\" stroke-width=\".9\"/><line x1=\"221\" y1=\"70.5\" x2=\"251\" y2=\"70.5\" stroke=\"#ffffff\" stroke-opacity=\".22\" stroke-width=\".9\" stroke-linecap=\"round\"/><rect x=\"221\" y=\"75\" width=\"30\" height=\"20\" rx=\"5\" fill=\"#0d0f15\" stroke=\"#3f3f46\" stroke-width=\".85\"/><rect data-oc-el=\"oc-chest-bar\" x=\"226\" y=\"79\" width=\"20\" height=\"2.4\" rx=\"1.2\" fill=\"#22d3ee\" opacity=\".18\"/><line x1=\"226\" y1=\"85\" x2=\"246\" y2=\"85\" stroke=\"#3f3f46\" stroke-width=\"1.4\" stroke-linecap=\"round\"/><line x1=\"226\" y1=\"89.5\" x2=\"241\" y2=\"89.5\" stroke=\"#3f3f46\" stroke-width=\"1.4\" stroke-linecap=\"round\"/><circle cx=\"245\" cy=\"89.5\" r=\"1.5\" fill=\"#fbbf24\"/></g><g data-oc-el=\"oc-head\" class=\"oc-head-rest\"><circle data-oc-el=\"oc-sig-1\" cx=\"236\" cy=\"20\" r=\"4\" fill=\"none\" stroke=\"#22d3ee\" stroke-width=\"1\" class=\"signal-wave-1\" style=\"display:none\"/><circle data-oc-el=\"oc-sig-2\" cx=\"236\" cy=\"20\" r=\"4\" fill=\"none\" stroke=\"#fbbf24\" stroke-width=\".9\" class=\"signal-wave-2\" style=\"display:none\"/><path d=\"M233 32L234.5 23L237.5 23L239 32Z\" fill=\"url(#og8)\"/><circle data-oc-el=\"oc-ant-led\" cx=\"236\" cy=\"20\" r=\"3.4\" fill=\"#475569\" filter=\"url(#of2)\"/><circle cx=\"235.2\" cy=\"19.1\" r=\"1.1\" fill=\"#ffffff\" opacity=\".85\"/><rect x=\"203\" y=\"42\" width=\"5.5\" height=\"15\" rx=\"2.7\" fill=\"url(#og8)\" stroke=\"#334155\" stroke-width=\".6\"/><line x1=\"205.7\" y1=\"45.5\" x2=\"205.7\" y2=\"53.5\" stroke=\"#22d3ee\" stroke-width=\"1.1\" stroke-linecap=\"round\"/><rect x=\"263.5\" y=\"42\" width=\"5.5\" height=\"15\" rx=\"2.7\" fill=\"url(#og8)\" stroke=\"#334155\" stroke-width=\".6\"/><line x1=\"266.2\" y1=\"45.5\" x2=\"266.2\" y2=\"53.5\" stroke=\"#22d3ee\" stroke-width=\"1.1\" stroke-linecap=\"round\"/><path d=\"M208 42C208 34 214 31 224 31L248 31C258 31 264 34 264 42L263 58C263 65 257 68 247 68L225 68C215 68 209 65 209 58Z\" fill=\"url(#og6)\" stroke=\"#71717a\" stroke-width=\".95\"/><line x1=\"219\" y1=\"33\" x2=\"253\" y2=\"33\" stroke=\"#f4f4f5\" stroke-opacity=\".32\" stroke-width=\"1.2\" stroke-linecap=\"round\"/><rect x=\"213.5\" y=\"36.5\" width=\"45\" height=\"25.5\" rx=\"7.5\" fill=\"url(#og9)\" stroke=\"#0e7490\" stroke-width=\"1\"/><rect x=\"214.8\" y=\"37.8\" width=\"42.4\" height=\"22.9\" rx=\"6.5\" fill=\"none\" stroke=\"#22d3ee\" stroke-opacity=\".22\" stroke-width=\".7\"/><path d=\"M215 43C217 38 226 37.5 234 37.5L223.5 60C216.5 59.5 215 55 215 43Z\" fill=\"url(#ogb)\"/><g data-oc-el=\"oc-face-code\" style=\"display:none\"><path d=\"M220 44L225 47L220 50\" fill=\"none\" stroke=\"#22d3ee\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" filter=\"url(#of1)\"/><rect x=\"228.5\" y=\"45.6\" width=\"18\" height=\"2.6\" rx=\"1.3\" fill=\"#fbbf24\" class=\"code-s1\"/><rect x=\"220\" y=\"52.6\" width=\"16\" height=\"2.2\" rx=\"1.1\" fill=\"#38bdf8\" class=\"code-s2\"/><rect x=\"220\" y=\"56.8\" width=\"12\" height=\"2\" rx=\"1\" fill=\"#34d399\" class=\"code-s3\"/><rect x=\"251\" y=\"45.2\" width=\"2.2\" height=\"3.4\" rx=\".8\" fill=\"#e0f2fe\" class=\"caret-blink\"/></g><g data-oc-el=\"oc-face-standby\" class=\"oc-blink\" style=\"display:none\"><rect x=\"221\" y=\"44.5\" width=\"6.5\" height=\"9\" rx=\"3.2\" fill=\"#22d3ee\" filter=\"url(#of1)\"/><rect x=\"222.4\" y=\"46.2\" width=\"2\" height=\"3.2\" rx=\"1\" fill=\"#ffffff\" opacity=\".85\"/><rect x=\"235.5\" y=\"44.5\" width=\"6.5\" height=\"9\" rx=\"3.2\" fill=\"#22d3ee\" filter=\"url(#of1)\"/><rect x=\"236.9\" y=\"46.2\" width=\"2\" height=\"3.2\" rx=\"1\" fill=\"#ffffff\" opacity=\".85\"/></g><g data-oc-el=\"oc-face-sleep\"><path d=\"M221 49.5Q225.5 51.5 230 49.5\" fill=\"none\" stroke=\"#64748b\" stroke-width=\"2\" stroke-linecap=\"round\"/><path d=\"M242 49.5Q246.5 51.5 251 49.5\" fill=\"none\" stroke=\"#64748b\" stroke-width=\"2\" stroke-linecap=\"round\"/><circle cx=\"253\" cy=\"57.5\" r=\"1.2\" fill=\"#fbbf24\" opacity=\".55\"/></g></g><g data-oc-el=\"oc-console\" style=\"opacity:0.12\"><polygon points=\"203,97 211,88 261,88 269,97\" fill=\"url(#ogc)\" stroke=\"#22d3ee\" stroke-width=\"1\"/><line x1=\"214\" y1=\"91.2\" x2=\"258\" y2=\"91.2\" stroke=\"#67e8f9\" stroke-width=\"1.3\" stroke-dasharray=\"3.5 2.4\" opacity=\".95\"/><line x1=\"210\" y1=\"94.4\" x2=\"262\" y2=\"94.4\" stroke=\"#fbbf24\" stroke-width=\"1.3\" stroke-dasharray=\"4.5 2.6\" opacity=\".88\"/></g><g data-oc-el=\"oc-arm-l\"><circle cx=\"213\" cy=\"76\" r=\"4.2\" fill=\"url(#og8)\" stroke=\"#334155\" stroke-width=\".7\"/><path d=\"M211 77L201 82.5L203 85.5L213 80Z\" fill=\"url(#og8)\"/><circle cx=\"202\" cy=\"84\" r=\"2.8\" fill=\"#18181b\" stroke=\"#22d3ee\" stroke-width=\"1.1\"/><path d=\"M203 84.5L213.5 90.5L212 93.2L201.5 87.2Z\" fill=\"#94a3b8\"/><circle cx=\"214\" cy=\"92.2\" r=\"2.2\" fill=\"#e0f2fe\"/></g><g data-oc-el=\"oc-arm-r\"><circle cx=\"259\" cy=\"76\" r=\"4.2\" fill=\"url(#og8)\" stroke=\"#334155\" stroke-width=\".7\"/><path d=\"M261 77L271 82.5L269 85.5L259 80Z\" fill=\"url(#og8)\"/><circle cx=\"270\" cy=\"84\" r=\"2.8\" fill=\"#18181b\" stroke=\"#22d3ee\" stroke-width=\"1.1\"/><path d=\"M269 84.5L258.5 90.5L260 93.2L270.5 87.2Z\" fill=\"#94a3b8\"/><circle cx=\"258\" cy=\"92.2\" r=\"2.2\" fill=\"#e0f2fe\"/></g></g></svg></div><div class=\"oc-right-col\"><div data-oc-el=\"live-feed\" class=\"oc-live-feed\"></div><div data-oc-el=\"pill\" class=\"oc-pill\"><button data-oc-el=\"pill-btn\" type=\"button\" class=\"oc-pill-btn\" title=\"点击配置 OpenCode 模型与推理强度\"><span data-oc-el=\"led\" class=\"oc-led\" style=\"background:#71717a\"></span><span data-oc-el=\"pill-model\" class=\"oc-pill-model\">Neon · 极高</span><span class=\"oc-muted\" style=\"font-size:10px\">▾</span></button><span class=\"oc-sep\">|</span><button data-oc-el=\"pill-tasks-btn\" type=\"button\" class=\"oc-pill-btn oc-pill-tasks\" title=\"点击查看 OpenCode 实时与最近任务\"><span data-oc-el=\"pill-tasks-text\" class=\"oc-mono oc-muted oc-pill-tasks-txt\">任务</span></button><span class=\"oc-sep\">|</span><button data-oc-el=\"pill-quota\" type=\"button\" class=\"oc-pill-btn oc-pill-quota oc-mono oc-muted\" title=\"点击查看 OpenCode 用量与额度\">--</button><span class=\"oc-sep\">|</span><button data-oc-el=\"switch\" type=\"button\" role=\"switch\" aria-checked=\"true\" aria-label=\"自动派发 OpenCode 开关\" class=\"oc-switch-btn\"><span data-oc-el=\"switch-text\" class=\"oc-switch-text oc-mono\" style=\"color:#22d3ee\">ON</span><span data-oc-el=\"switch-track\" class=\"oc-switch-track is-on\"><span class=\"oc-switch-thumb\"></span></span></button></div></div></div>";

  var STREAM_HTML = '<div data-s="h" class="s-hd"><div class="s-hl"><span data-s="l" class="oc-led" style="background:#22d3ee"></span><span data-s="t" class="s-tl">OpenCode Live</span><span data-s="g" class="s-bg">实时</span><span data-s="m" class="s-mt oc-mono"></span><span data-s="k" class="s-tk oc-muted"></span></div><div class="s-ac"><button type="button" class="s-b s-stp" data-s="stp" style="display:none" title="停止当前 OpenCode 任务">停止</button><button type="button" class="s-b is-on" data-s="tr" title="切换思考中/英翻译">译</button><button type="button" data-s="c" class="s-b" title="折叠">▾</button><button type="button" data-s="e" class="s-b" title="放大">⤢</button><button type="button" data-s="x" class="s-b" title="隐藏">×</button></div></div><div data-s="w" class="s-tbs"></div><div data-s="b" class="s-bd"></div><form data-s="f" class="s-fm"><input type="text" data-s="in" class="s-in" maxlength="1200" placeholder="发纠偏/续跑指令给 OpenCode…"/><button type="submit" data-s="go" class="s-b s-go">纠偏</button></form>';

  function createBridge(win) {
    var seq = 0, disposed = false, pending = new Map();
    var resolve = function (id, res) {
      var entry = pending.get(Number(id));
      if (!entry) return false;
      pending.delete(Number(id));
      clrT(entry.timer);
      entry.resolve(res);
      return true;
    };
    var call = function (action, payload, timeoutMs) {
      if (disposed) return Promise.resolve({ ok: false, error: 'bridge_disposed' });
      var fn = (win && isFn(win[BINDING_NAME])) ? win[BINDING_NAME] : (isFn(G[BINDING_NAME]) ? G[BINDING_NAME] : null);
      if (!isFn(fn)) return Promise.resolve({ ok: false, error: 'bridge_offline' });
      var id = ++seq;
      var ms = typeof timeoutMs === 'number' && timeoutMs > 0 ? timeoutMs : RPC_TIMEOUT_MS;
      return new Promise(function (resFn) {
        var timer = setT(function () { resolve(id, { ok: false, error: 'rpc_timeout' }); }, ms);
        if (timer && timer.unref) timer.unref();
        pending.set(id, { resolve: resFn, timer: timer });
        try {
          fn(JSON.stringify({ id: id, action: action, payload: payload || {} }));
        } catch (err) {
          resolve(id, { ok: false, error: 'rpc_throw', message: String((err && err.message) || err) });
        }
      });
    };
    var dispose = function () {
      disposed = true;
      pending.forEach(function (entry) {
        clrT(entry.timer);
        try { entry.resolve({ ok: false, error: 'bridge_disposed' }); } catch {}
      });
      pending.clear();
    };
    return { call: call, resolve: resolve, dispose: dispose };
  }

  function formatDuration(sec) {
    var s = Math.max(0, Math.floor(Number(sec) || 0));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
  }

  function formatTokens(n) {
    var v = Number(n);
    if (!Number.isFinite(v) || v < 0) return '--';
    if (v >= 1000000) return (v / 1000000).toFixed(2) + 'M';
    if (v >= 1000) return (v / 1000).toFixed(1) + 'k';
    return String(Math.floor(v));
  }

  function formatTokensShort(n) {
    var v = Number(n);
    if (!Number.isFinite(v) || v < 0) return '--';
    if (v >= 1000000) return (v / 1000000).toFixed(1) + 'M';
    if (v >= 1000) return Math.round(v / 1000) + 'k';
    return String(Math.floor(v));
  }

  function formatShortDur(ms) {
    var v = Number(ms);
    if (!Number.isFinite(v) || v <= 0) return '<1s';
    var sec = v / 1000;
    if (sec < 1) return '<1s';
    if (sec < 60) return sec.toFixed(1) + 's';
    var m = Math.floor(sec / 60);
    var r = Math.floor(sec % 60);
    if (m < 60) return m + 'm' + (r < 10 ? '0' : '') + r + 's';
    var h = Math.floor(m / 60);
    var rm = m % 60;
    return h + 'h' + (rm < 10 ? '0' : '') + rm + 'm';
  }

  function formatRelativeTime(ts) {
    var t = Number(ts);
    if (!Number.isFinite(t) || t <= 0) return '';
    var diff = Math.max(0, Math.floor((Date.now() - t) / 1000));
    if (diff < 60) return '刚刚';
    if (diff < 3600) return Math.floor(diff / 60) + '分钟前';
    if (diff < 86400) return Math.floor(diff / 3600) + '小时前';
    return Math.floor(diff / 86400) + '天前';
  }

  function phaseDotInfo(kind) {
    if (kind === 'thinking' || kind === 'starting') return { color: '#22d3ee', pulse: true };
    if (kind === 'edit' || kind === 'read') return { color: '#a78bfa', pulse: true };
    if (kind === 'test') return { color: '#fbbf24', pulse: true };
    if (kind === 'text') return { color: '#34d399', pulse: true };
    if (kind === 'queued') return { color: '#94a3b8', pulse: false };
    return { color: '#22d3ee', pulse: true };
  }

  function taskRowKey(item, idx, bucket) {
    if (item && item.id) return String(item.id);
    return bucket + ':' + idx + ':' + ((item && item.title) || '') + ':' + ((item && item.directory) || '');
  }

  function createRuntime(env) {
    var opts = env && typeof env === 'object' ? env : {};
    var win = opts.window || opts.win || G;
    var doc = opts.document || opts.doc || (win && win.document) || null;
    if (!doc) return null;

    var ownedBridge = (!opts.bridge && !isFn(opts.call)) ? createBridge(win) : null;
    if (ownedBridge) {
      [win, G].forEach(function (target) {
        if (!target) return;
        try { target.__agPrismOpenCodeStudioBridge = ownedBridge; } catch {}
        try { target.__agPrismOpenCodeStudioResolve = ownedBridge.resolve; } catch {}
      });
    }
    var callBridge = function (action, payload, ms) {
      if (opts.bridge && isFn(opts.bridge.call)) return Promise.resolve(opts.bridge.call(action, payload, ms));
      if (isFn(opts.call)) return Promise.resolve(opts.call(action, payload, ms));
      return ownedBridge.call(action, payload, ms);
    };

    var destroyed = false;
    var active = false;
    var styleEl = null;
    var rootEl = null;
    var streamEl = null;
    var elStageRow = null, elPopover = null, elPopBadge = null, elTabTasks = null, elTabConfig = null, elPaneTasks = null;
    var elPaneConfig = null, elEffortSec = null, elEffortNote = null, elPopToday = null, elPopTotal = null, elPopHealth = null;
    var elPopBreakdown = null, elRobotWrap = null, elLiveFeed = null, elPill = null, elPillBtn = null, elPillTasksBtn = null;
    var elPillTasksText = null, elLed = null, elPillModel = null, elPillQuota = null, elSwitchBtn = null, elSwitchText = null;
    var elSwitchTrack = null, elModelBtns = null, elEffortBtns = null, elFxHandoff = null, elFxCollab = null, elBotAgy = null;
    var elAgyFinR = null, elAgyCoreGem = null, elAgyHalo = null, elAgyEyesActive = null, elAgyEyeTrack = null, elAgyEyesRest = null;
    var elAgyHolo = null, elBotOc = null, elOcSparks = null, elOcSleepFx = null, elOcBaseLed = null, elOcBody = null;
    var elOcChestBar = null, elOcHead = null, elOcSig1 = null, elOcSig2 = null, elOcAntLed = null, elOcFaceCode = null;
    var elOcFaceStandby = null, elOcFaceSleep = null, elOcConsole = null, elOcArmL = null, elOcArmR = null;
    var pollTimer = 0;
    var elapsedTimer = 0;
    var pollInFlight = false;
    var toggleInFlight = false;
    var modelInFlight = false;
    var measureRaf = 0;
    var terrainRaf = 0;
    var resizeObs = null;
    var observedEls = new Set();
    var cleanups = [];
    var fallbackStartedAt = 0;
    var lastRobotW = 216;
    var lastStripMaxW = 0;
    var lastLiveFeedSig = '';
    var lastTasksPaneSig = '';
    var lastReportedGeom = '';
    var lastCompRect = null;
    var lastPos = { vis: false, left: -1, bottom: -1, robotW: -1 };
    var lastRobotSig = '';
    var stHead = null, stLed = null, stTitle = null, stBadge = null, stMeta = null, stTicker = null;
    var stBtnStp = null, stBtnTr = null, stBtnCol = null, stBtnExp = null, stBtnCls = null, stTabs = null, stBody = null, stForm = null, stIn = null, stGo = null;
    var stPosV = false, stPosL = -1, stPosW = -1, stPosB = -1, stPosH = -1;
    var stMode = 'normal', stSel = '', stPin = '', stPinMeta = null, stFetched = '';
    var stWasAct = false, stLoad = false, stErr = '', stData = null, stInFlt = false, stInFltId = '';
    var stFetchAt = 0, stBodySig = '', stTabsSig = '', stTr = true, stTrTimer = 0, stTrTries = 0;
    var stSteerBusy = false, stSteerErr = '', stSteerTimer = 0;
    var stDism = Object.create(null), stOpen = Object.create(null), stoppingSids = Object.create(null);
    var convCache = new Map();
    var activeCompEl = null;
    var reqEpoch = 0;

    function setText(el, val) {
      if (el && el.textContent !== val) el.textContent = val;
    }
    function setAttr(el, k, v) {
      if (el && el.getAttribute(k) !== v) el.setAttribute(k, v);
    }
    function setCls(el, v) {
      if (el && el.className !== v) el.className = v;
    }
    function setDisp(el, v) {
      if (el && el.style.display !== v) el.style.display = v;
    }
    function setStyle(el, k, v) {
      if (el && el.style[k] !== v) el.style[k] = v;
    }

    var sConvId = '', sEnabled = true, sModelId = 'gemini-4-neon', sEffort = 'xhigh',
      sPopOpen = false, sActiveTab = 'config', sExpTaskId = '', sOcRunning = false,
      sStateStatus = '', sTask = '', sModel = '', sBranch = '', sStartedAt = null,
      sLastError = '', sQuota = null, sMode = 'idle', sVisible = false,
      sTasks = { active: [], queued: [], recent: [], todayTokens: 0, updatedAt: 0 };

    var CID_RE = /^[a-zA-Z0-9_-]{4,80}$/;
    function cleanCid(raw) {
      var s = typeof raw === 'string' ? raw.trim() : '';
      return CID_RE.test(s) && s !== 'conversation' ? s : '';
    }

    function resolveConversationId(compEl) {
      var compConnected = compEl && compEl.isConnected !== false;
      if (compConnected && isFn(compEl.getAttribute)) {
        var cardCid = cleanCid(compEl.getAttribute('data-ag-prism-card-cid'));
        if (cardCid) return cardCid;
      }
      if (compConnected && isFn(compEl.closest)) {
        var cv = compEl.closest('[data-testid="conversation-view"]');
        if (cv) {
          var cvCid = cleanCid(cv.getAttribute('data-cascade-id'));
          if (cvCid) return cvCid;
        }
      }
      try {
        var pathname = String((win && win.location && win.location.pathname) || '');
        var m = pathname.match(/\/c\/([^/?#]+)/);
        if (m && m[1]) {
          var decoded = m[1];
          try { decoded = decodeURIComponent(m[1]); } catch {}
          var urlCid = cleanCid(decoded);
          if (urlCid) return urlCid;
        }
      } catch {}
      try {
        var selRow = doc.querySelector('[data-testid="conversation-row-sidebar"][data-selected="true"]');
        var rowCid = cleanCid(selRow && (selRow.getAttribute('data-cascade-id') || (selRow.dataset && selRow.dataset.cascadeId)));
        if (rowCid) return rowCid;
      } catch {}
      var winCid = cleanCid((win && win.__agPrismActiveCascadeId) || (doc.documentElement && doc.documentElement.getAttribute('data-ag-prism-active-cid')));
      return winCid;
    }

    function publishTerrainGeom(force) {
      if (!win) return;
      var geom = { visible: false, left: 0, right: 0, top: 0, bottom: 0, width: 0, anchorLeft: 0, anchorWidth: 0, reserve: 0 };
      var sig = '0';
      if (!destroyed && active && rootEl && sVisible) {
        try {
          var rowEl = elStageRow || rootEl;
          var r = rowEl.getBoundingClientRect();
          if (r && r.width > 10) {
            var aLeft = lastCompRect ? lastCompRect.left : r.left;
            var aWidth = lastCompRect ? lastCompRect.width : 0;
            var res = Math.round(r.right - aLeft + 14);
            if (res <= 0) res = 0;
            else if (aWidth > 0 && res >= aWidth) res = Math.max(0, Math.round(aWidth) - 1);
            geom = { visible: true, left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, anchorLeft: aLeft, anchorWidth: aWidth, reserve: res };
            sig = '1:' + Math.round(res / 4);
          }
        } catch {}
      }
      try { win.__agPrismOcStudioGeom = geom; } catch {}
      if (!force && sig === lastReportedGeom) return;
      lastReportedGeom = sig;
      if (!isFn(win.dispatchEvent)) return;
      try {
        var ev = typeof CustomEvent === 'function'
          ? new CustomEvent('ag-prism-oc-studio-geom', { detail: { sig: sig, geom: geom } })
          : { type: 'ag-prism-oc-studio-geom', detail: { sig: sig, geom: geom } };
        win.dispatchEvent(ev);
      } catch {}
    }

    function scheduleTerrainNotify(force) {
      if (force || destroyed || !active || !sVisible) {
        if (terrainRaf) {
          if (isFn(win.cancelAnimationFrame)) {
            try { win.cancelAnimationFrame(terrainRaf); } catch {}
          }
          terrainRaf = 0;
        }
        publishTerrainGeom(force);
        return;
      }
      if (terrainRaf) return;
      var raf = win.requestAnimationFrame;
      if (isFn(raf)) {
        terrainRaf = raf(function () {
          terrainRaf = 0;
          publishTerrainGeom(false);
        });
      } else {
        publishTerrainGeom(false);
      }
    }

    function syncConversationScope(compEl, explicitCid) {
      var nextCid = explicitCid !== undefined ? cleanCid(explicitCid) : resolveConversationId(compEl || activeCompEl);
      if (nextCid === sConvId) return false;
      reqEpoch += 1;
      pollInFlight = false;
      toggleInFlight = false;
      modelInFlight = false;
      sConvId = nextCid;
      var cached = nextCid ? convCache.get(nextCid) : null;
      if (cached) {
        sEnabled = cached.enabled;
        sModelId = cached.modelId;
        sEffort = cached.effort;
        sOcRunning = cached.opencodeRunning;
        sStateStatus = cached.stateStatus;
        sTask = cached.task;
        sModel = cached.model;
        sBranch = cached.branch;
        sStartedAt = cached.startedAt;
        sLastError = cached.lastError;
        sTasks = cached.tasks || {
          active: [],
          queued: [],
          recent: [],
          todayTokens: (sTasks && sTasks.todayTokens) || 0,
          updatedAt: 0,
        };
      } else {
        sOcRunning = false;
        sStateStatus = '';
        sTask = '';
        sModel = '';
        sBranch = '';
        sStartedAt = null;
        sLastError = '';
        sTasks = {
          active: [],
          queued: [],
          recent: [],
          todayTokens: (sTasks && sTasks.todayTokens) || 0,
          updatedAt: 0,
        };
      }
      sExpTaskId = '';
      fallbackStartedAt = 0;
      lastLiveFeedSig = '';
      lastTasksPaneSig = '';
      resetStreamState();
      render();
      return true;
    }

    function getVisibleRect(el) {
      if (!el || !el.isConnected) return null;
      try {
        var rect = el.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return null;
        var cs = win.getComputedStyle ? win.getComputedStyle(el) : null;
        if (cs) {
          if (cs.display === 'none' || cs.visibility === 'hidden') return null;
          if (parseFloat(cs.opacity || '1') <= 0.05) return null;
        }
        return rect;
      } catch {
        return null;
      }
    }

    function pickVisibleCard(sel) {
      var list;
      try { list = doc.querySelectorAll(sel); } catch { return null; }
      var best = null;
      var bestArea = 0;
      for (var i = 0; i < list.length; i++) {
        var el = list[i];
        if (!el || (rootEl && rootEl.contains(el))) continue;
        var rect = getVisibleRect(el);
        if (!rect) continue;
        if (rect.width > 180 && rect.height > 30) {
          var area = rect.width * rect.height;
          if (area > bestArea) {
            bestArea = area;
            best = { el: el, rect: rect };
          }
        }
      }
      return best;
    }

    function findActiveComposer() {
      return pickVisibleCard(PRIMARY_COMPOSER_SEL) || pickVisibleCard(FALLBACK_COMPOSER_SEL);
    }

    function resolveAnchorTop(cRect) {
      var top = cRect.top;
      try {
        var cards = doc.querySelectorAll(TOP_CARDS_SEL);
        for (var i = 0; i < cards.length; i++) {
          var card = cards[i];
          if (!card || (rootEl && rootEl.contains(card))) continue;
          var r = getVisibleRect(card);
          if (!r) continue;
          if (r.right > cRect.left + 8 && r.left < cRect.right - 8 && r.bottom <= cRect.top + 14 && (cRect.top - r.bottom) < 220) {
            if (r.top < top) top = r.top;
          }
        }
      } catch {}
      return top;
    }

    function positionPopover() {
      if (!elPopover || !rootEl) return;
      var vw = win.innerWidth || (doc.documentElement && doc.documentElement.clientWidth) || 1200;
      var rootLeft = parseFloat(rootEl.style.left) || 0;
      var popLeft = Math.max(0, lastRobotW + 4);
      if (rootLeft + popLeft + 340 > vw) {
        popLeft = Math.max(0, vw - rootLeft - 340);
      }
      setStyle(elPopover, 'left', Math.round(popLeft) + 'px');
    }

    function hideRoot() {
      var wasVis = lastPos.vis || sVisible;
      lastCompRect = null;
      lastPos.vis = false;
      setDisp(rootEl, 'none');
      hideStreamEl();
      sVisible = false;
      if (wasVis || lastReportedGeom !== '0') scheduleTerrainNotify(false);
    }

    function syncResizeTargets() {
      if (!resizeObs || destroyed) return;
      var want = [];
      if (doc.documentElement) want.push(doc.documentElement);
      if (activeCompEl && activeCompEl.isConnected) {
        want.push(activeCompEl);
        if (activeCompEl.parentElement) want.push(activeCompEl.parentElement);
        try {
          var box = isFn(activeCompEl.closest) ? activeCompEl.closest('[data-testid="agent-input-box"]') : null;
          if (box) want.push(box);
        } catch {}
      }
      try {
        var sels = [
          '[data-testid="aux-pane-split"]',
          '[data-testid="aux-pane-split"] > div',
          '[data-testid="sidebar-split"]',
          '[data-testid="sidebar-split"] > div',
          '[data-ag-cs-conv-seat="1"]',
        ];
        for (var si = 0; si < sels.length; si++) {
          var nodes = doc.querySelectorAll(sels[si]);
          for (var ni = 0; ni < nodes.length; ni++) want.push(nodes[ni]);
        }
      } catch {}
      var wantSet = new Set(want);
      observedEls.forEach(function (el) {
        if (!wantSet.has(el) || !el.isConnected) {
          try { resizeObs.unobserve(el); } catch {}
          observedEls.delete(el);
        }
      });
      wantSet.forEach(function (el) {
        if (!observedEls.has(el)) {
          try {
            resizeObs.observe(el);
            observedEls.add(el);
          } catch {}
        }
      });
    }

    function measureAndPosition() {
      if (destroyed || !rootEl) return;
      var prevCompEl = activeCompEl;
      var comp = findActiveComposer();
      activeCompEl = comp ? comp.el : null;
      if (activeCompEl !== prevCompEl || observedEls.size <= 1) syncResizeTargets();
      if (!comp) {
        hideRoot();
        return;
      }
      var cRect = comp.rect;
      var vh = win.innerHeight || (doc.documentElement && doc.documentElement.clientHeight) || 0;
      if (!(cRect.bottom > 0 && cRect.top < vh) || cRect.width < 280) {
        hideRoot();
        return;
      }
      var anchorTop = resolveAnchorTop(cRect);
      if (anchorTop < 76) {
        hideRoot();
        return;
      }
      var robotW = Math.round(Math.min(216, Math.max(cRect.width < 520 ? 120 : 148, cRect.width * 0.30)));
      lastRobotW = robotW;
      lastStripMaxW = Math.floor(cRect.width - robotW - 210);
      var prevCompRect = lastCompRect;
      lastCompRect = { left: cRect.left, width: cRect.width, top: cRect.top, bottom: cRect.bottom };

      var left = Math.max(8, Math.round(cRect.left + 8));
      var bottom = Math.max(10, Math.round(vh - anchorTop - 3));
      var posChanged = !lastPos.vis || lastPos.left !== left || lastPos.bottom !== bottom || lastPos.robotW !== robotW;
      var compWChanged = !prevCompRect || Math.abs(prevCompRect.width - cRect.width) >= 2;

      if (lastPos.robotW !== robotW) {
        if (elRobotWrap) setStyle(elRobotWrap, 'width', robotW + 'px');
        lastPos.robotW = robotW;
      }
      if (lastPos.left !== left) {
        setStyle(rootEl, 'left', left + 'px');
        lastPos.left = left;
      }
      if (lastPos.bottom !== bottom) {
        setStyle(rootEl, 'bottom', bottom + 'px');
        lastPos.bottom = bottom;
      }
      if (!lastPos.vis) {
        setDisp(rootEl, 'block');
        lastPos.vis = true;
      }
      sVisible = true;
      if (sPopOpen) positionPopover();
      var prevFeedSig = lastLiveFeedSig;
      renderLiveFeed();
      syncStream(false);
      if (posChanged || compWChanged || prevFeedSig !== lastLiveFeedSig) {
        scheduleTerrainNotify(false);
      }
    }

    function scheduleMeasure() {
      if (destroyed || !active || measureRaf) return;
      var raf = win.requestAnimationFrame;
      if (isFn(raf)) {
        measureRaf = raf(function () {
          measureRaf = 0;
          measureAndPosition();
        });
      } else {
        measureAndPosition();
      }
    }

    function detectAgyBusy() {
      var compEl = activeCompEl && activeCompEl.isConnected ? activeCompEl : (findActiveComposer()?.el || null);
      if (compEl) {
        try {
          if (compEl.querySelector(BUSY_SEL)) return true;
        } catch {}
        var cardBusy = isFn(compEl.getAttribute) ? compEl.getAttribute('data-ag-prism-card-busy') : null;
        if (cardBusy === '1') return true;
        if (cardBusy === '0') return false;
        try {
          var cv = isFn(compEl.closest) ? compEl.closest('[data-testid="conversation-view"]') : null;
          if (cv) return Boolean(cv.querySelector(BUSY_SEL));
        } catch {}
        return false;
      }
      if (sConvId) return false;
      var html = doc.documentElement;
      if (!html) return false;
      if (html.getAttribute('data-ag-cs-stream-active') === '1') return true;
      if (html.getAttribute('data-ag-hp-streaming') === '1') return true;
      try {
        return Boolean(doc.querySelector(BUSY_SEL));
      } catch {
        return false;
      }
    }

    function setOpenCodeRobot(robotState, receivingSignal) {
      var isC = robotState === 'coding', isS = robotState === 'standby', isZ = !isC && !isS;
      setDisp(elOcFaceCode, isC ? '' : 'none');
      setDisp(elOcFaceStandby, isS ? '' : 'none');
      setDisp(elOcFaceSleep, isZ ? '' : 'none');
      setDisp(elOcSparks, isC ? '' : 'none');
      setDisp(elOcSleepFx, isZ ? '' : 'none');
      setDisp(elOcSig1, receivingSignal ? '' : 'none');
      setDisp(elOcSig2, receivingSignal ? '' : 'none');
      setStyle(elOcConsole, 'opacity', isC ? '1' : (isS ? '0.45' : '0.12'));
      var c = isC
        ? ['1', 'oc-body-breath', 'oc-head-focus', 'oc-arm-l-type', 'oc-arm-r-type', '#fbbf24', 'beacon-pulse', '0.95', '0.95']
        : (isS
          ? ['0.94', '', 'oc-head-watch', '', '', '#22d3ee', '', '0.5', '0.5']
          : [sEnabled ? '0.72' : '0.44', '', 'oc-head-rest', '', '', '#475569', '', '0.15', '0.18']);
      setStyle(elBotOc, 'opacity', c[0]);
      setAttr(elOcBody, 'class', c[1]);
      setAttr(elOcHead, 'class', c[2]);
      setAttr(elOcArmL, 'class', c[3]);
      setAttr(elOcArmR, 'class', c[4]);
      setAttr(elOcAntLed, 'fill', c[5]);
      setAttr(elOcAntLed, 'class', c[6]);
      setAttr(elOcBaseLed, 'opacity', c[7]);
      setAttr(elOcChestBar, 'opacity', c[8]);
    }

    function computeElapsedLabel() {
      var startTs = sStartedAt || fallbackStartedAt;
      if (!startTs) return '00:00';
      return formatDuration((Date.now() - startTs) / 1000);
    }

    function updatePillTasksLabel() {
      if (!elPillTasksBtn || !elPillTasksText) return;
      var t = sTasks;
      var liveCount = t.active.length + t.queued.length;
      if (liveCount > 0) {
        var firstStart = (t.active[0] && t.active[0].startedAt) || sStartedAt || fallbackStartedAt;
        setText(
          elPillTasksText,
          firstStart
            ? ('任务 ' + liveCount + ' · ' + formatDuration((Date.now() - firstStart) / 1000))
            : ('任务 ' + liveCount)
        );
        setCls(elPillTasksBtn, 'oc-pill-btn oc-pill-tasks is-live');
      } else if (sOcRunning) {
        setText(elPillTasksText, '任务 · ' + computeElapsedLabel());
        setCls(elPillTasksBtn, 'oc-pill-btn oc-pill-tasks is-live');
      } else {
        setText(elPillTasksText, '任务');
        setCls(elPillTasksBtn, 'oc-pill-btn oc-pill-tasks');
      }
    }

    function updateElapsedOnly() {
      if (destroyed || !rootEl) return;
      var nowTs = Date.now();
      if (sOcRunning && elPopBadge) {
        var prefix = sMode === 'collab' ? '双机协同 · ' : '反重力 → OpenCode · ';
        setText(elPopBadge, prefix + computeElapsedLabel());
      }
      updatePillTasksLabel();
      var timers = rootEl.querySelectorAll('[data-oc-started-at]');
      for (var i = 0; i < timers.length; i++) {
        var el = timers[i];
        var st = Number(el.getAttribute('data-oc-started-at'));
        if (Number.isFinite(st) && st > 0) setText(el, formatDuration((nowTs - st) / 1000));
      }
      if (stPosV && stMeta) {
        var stT = resolveStreamTarget();
        if (stT) {
          var stOk = stData && stFetched === stT.id ? stData : null;
          var stSess = stOk && stOk.session;
          if (stT.active && (!stSess || stSess.active !== false)) updateStreamMeta(stT, true, stSess, nowTs);
        }
      }
    }

    function syncElapsedTimer() {
      var need = active && !destroyed && !doc.hidden && (sOcRunning || sTasks.active.length > 0);
      if (need && !elapsedTimer) {
        elapsedTimer = setI(updateElapsedOnly, 1000);
      } else if (!need && elapsedTimer) {
        clrI(elapsedTimer);
        elapsedTimer = 0;
      }
    }

    function openPopoverTab(tabName) {
      sActiveTab = tabName;
      sPopOpen = true;
      render();
    }

    function togglePopoverTab(tabName) {
      if (sPopOpen && sActiveTab === tabName) {
        sPopOpen = false;
      } else {
        sActiveTab = tabName;
        sPopOpen = true;
      }
      render();
    }

    function renderLiveFeed() {
      if (destroyed || !elLiveFeed) return;
      var t = sTasks;
      var allLive = t.active.concat(t.queued);
      var show = allLive.length > 0 && lastStripMaxW >= 150;
      var shown = show ? allLive.slice(0, 3) : [];
      var sigParts = [show ? lastStripMaxW : 0, allLive.length];
      for (var si = 0; si < shown.length; si++) {
        var sItem = shown[si];
        sigParts.push(
          (sItem.id || '') + '|' + (sItem.status || '') + '|' + (sItem.title || '') + '|' +
          (sItem.repo || '') + '|' + (sItem.phase || '') + '|' + (sItem.phaseKind || '') + '|' + (sItem.startedAt || 0)
        );
      }
      var sig = sigParts.join('~');
      if (sig === lastLiveFeedSig) return;
      lastLiveFeedSig = sig;

      var feed = elLiveFeed;
      while (feed.firstChild) feed.removeChild(feed.firstChild);
      if (!show) {
        feed.style.display = 'none';
        return;
      }
      feed.style.display = 'flex';
      var nowTs = Date.now();
      var extraCount = allLive.length - shown.length;
      for (var i = 0; i < shown.length; i++) {
        var item = shown[i];
        var chip = mk('button', 'oc-live-chip', null, feed);
        chip.type = 'button';
        chip.style.maxWidth = lastStripMaxW + 'px';
        chip.addEventListener('click', function (ev) { killEv(ev); openPopoverTab('tasks'); });
        var dotInfo = phaseDotInfo(item.status === 'queued' ? 'queued' : item.phaseKind);
        mk('span', dotInfo.pulse ? 'oc-led oc-led-pulse' : 'oc-led', null, chip).style.background = dotInfo.color;
        mk('span', 'oc-chip-title', item.title || item.repo || 'OpenCode 任务', chip);
        mk('span', 'oc-chip-phase oc-muted', item.phase || (item.status === 'queued' ? '排队中' : '执行中'), chip);
        if (item.status !== 'queued' && item.startedAt) {
          var durEl = mk('span', 'oc-chip-dur oc-mono', formatDuration((nowTs - item.startedAt) / 1000), chip);
          durEl.setAttribute('data-oc-started-at', String(item.startedAt));
        }
        if (extraCount > 0 && i === shown.length - 1) mk('span', 'oc-chip-more oc-mono', '+' + extraCount, chip);
      }
    }

    function appendTaskRow(parent, item, idx, bucket, nowTs) {
      var key = taskRowKey(item, idx, bucket);
      var canStream = isDbTask(item);
      var isOpen = !canStream && sExpTaskId === key;
      var row = mk('div', isOpen ? 'oc-task-row is-open' : 'oc-task-row', null, parent);
      row.setAttribute('role', 'button');
      row.tabIndex = 0;
      if (canStream) row.title = '点击在浮窗查看思维与代码流';
      var openRow = function (ev) {
        stopEv(ev);
        if (canStream) { openStreamForTask(item); return; }
        sExpTaskId = sExpTaskId === key ? '' : key;
        renderTasksPane();
      };
      row.addEventListener('click', openRow);
      row.addEventListener('keydown', function (ev) {
        if (ev && ev.target === row && (ev.key === 'Enter' || ev.key === ' ')) {
          if (isFn(ev.preventDefault)) ev.preventDefault();
          openRow(ev);
        }
      });

      var top = mk('div', 'oc-task-top', null, row);
      if (bucket === 'recent') {
        var failed = item.status === 'failed';
        mk('span', 'oc-task-ico', failed ? '✗' : '✓', top).style.color = failed ? '#fbbf24' : '#34d399';
      } else {
        var dotInfo = phaseDotInfo(item.status === 'queued' ? 'queued' : item.phaseKind);
        mk('span', dotInfo.pulse ? 'oc-led oc-led-pulse' : 'oc-led', null, top).style.background = dotInfo.color;
      }
      mk('span', 'oc-task-title', item.title || item.repo || 'OpenCode 任务', top);

      var durTxt = bucket === 'recent'
        ? formatShortDur(item.durationMs)
        : (item.status === 'queued'
          ? '排队中'
          : (item.startedAt ? formatDuration((nowTs - item.startedAt) / 1000) : formatDuration((item.durationMs || 0) / 1000)));
      var dur = mk('span', 'oc-task-dur oc-mono oc-muted', durTxt, top);
      if (bucket !== 'recent' && item.status !== 'queued' && item.startedAt) dur.setAttribute('data-oc-started-at', String(item.startedAt));

      if (bucket === 'live' && item.status !== 'queued') {
        var sbKey = item.id || '__conv__';
        var sbBusy = Boolean(stoppingSids[sbKey]);
        var sb = mk('button', 'oc-task-stop', sbBusy ? '停止中' : '停止', top);
        sb.type = 'button';
        sb.title = '停止当前 OpenCode 任务';
        sb.disabled = sbBusy;
        sb.addEventListener('click', function (ev) {
          stopEv(ev);
          stopTask(item.id || '', sb);
        });
      }

      var meta = mk('div', 'oc-task-meta oc-muted');
      if (bucket !== 'recent') mk('span', 'oc-phase-tag', item.phase || (item.status === 'queued' ? '排队中' : '执行中'), meta);
      if (item.repo && item.repo !== item.title) mk('span', null, item.repo, meta);
      if (item.branch) mk('span', 'oc-mono', '[' + item.branch + ']', meta);
      if (item.totalTokens > 0) mk('span', 'oc-mono', formatTokensShort(item.totalTokens), meta);
      if (bucket === 'recent' && item.updatedAt) {
        var rel = formatRelativeTime(item.updatedAt);
        if (rel) mk('span', null, rel, meta);
      }
      if (canStream) mk('span', 'oc-st-rk', bucket === 'recent' ? '回放 ↗' : '实时流 ↗', meta);
      if (meta.firstChild) row.appendChild(meta);

      if (isOpen) {
        var detailBox = mk('div', 'oc-task-detail', null, row);
        detailBox.addEventListener('click', stopEv);
        if (item.directory) mk('div', 'oc-detail-dir oc-mono', '目录: ' + item.directory, detailBox);
        if (item.detail) mk('div', 'oc-detail-txt', '最新进展: ' + item.detail, detailBox);
        if (!item.directory && !item.detail) mk('div', 'oc-muted', '暂无更多执行详情', detailBox);
      }
    }

    function renderTasksPane() {
      if (destroyed || !elPaneTasks) return;
      if (!sPopOpen || sActiveTab !== 'tasks') return;
      var t = sTasks;
      var nowTs = Date.now();
      var relBucket = t.recent.length > 0 ? Math.floor(nowTs / 30000) : 0;
      var sigArr = [sExpTaskId, relBucket];
      var pushSig = function (arr, prefix) {
        sigArr.push(prefix + ':' + arr.length);
        for (var i = 0; i < arr.length; i++) {
          var it = arr[i];
          sigArr.push(
            (it.id || '') + '|' + (it.status || '') + '|' + (it.title || '') + '|' + (it.repo || '') + '|' +
            (it.directory || '') + '|' + (it.branch || '') + '|' + (it.startedAt || 0) + '|' + (it.durationMs || 0) + '|' +
            (it.updatedAt || 0) + '|' + (it.phase || '') + '|' + (it.phaseKind || '') + '|' + (it.detail || '') + '|' + (it.totalTokens || 0) + '|' +
            (stoppingSids[it.id || '__conv__'] ? 1 : 0)
          );
        }
      };
      pushSig(t.active, 'a');
      pushSig(t.queued, 'q');
      pushSig(t.recent.slice(0, 5), 'r');
      var sig = sigArr.join('~');
      if (sig === lastTasksPaneSig) return;
      lastTasksPaneSig = sig;

      var pane = elPaneTasks;
      var prevScroll = pane.scrollTop || 0;
      while (pane.firstChild) pane.removeChild(pane.firstChild);

      var liveList = t.active.concat(t.queued);
      var scopeSuffix = sConvId ? ' · 本会话' : '';
      var sec1 = doc.createElement('div');
      sec1.className = 'oc-task-sec-hd oc-muted';
      sec1.textContent = (t.queued.length > 0 ? '进行中 / 排队中' : '进行中') + scopeSuffix;
      pane.appendChild(sec1);

      if (liveList.length === 0) {
        var emptyEl = doc.createElement('div');
        emptyEl.className = 'oc-task-empty oc-muted';
        emptyEl.textContent = sConvId ? '本会话当前空闲，无执行中任务' : '当前空闲，无执行中任务';
        pane.appendChild(emptyEl);
      } else {
        for (var li = 0; li < liveList.length; li++) {
          appendTaskRow(pane, liveList[li], li, 'live', nowTs);
        }
      }

      var recentList = t.recent.slice(0, 5);
      if (recentList.length > 0) {
        var sec2 = doc.createElement('div');
        sec2.className = 'oc-task-sec-hd oc-muted';
        sec2.textContent = '最近完成' + scopeSuffix;
        pane.appendChild(sec2);
        for (var ri = 0; ri < recentList.length; ri++) {
          appendTaskRow(pane, recentList[ri], ri, 'recent', nowTs);
        }
      }

      pane.scrollTop = prevScroll;
    }

    function stopEv(ev) { if (ev && isFn(ev.stopPropagation)) ev.stopPropagation(); }
    function killEv(ev) { if (ev && isFn(ev.preventDefault)) ev.preventDefault(); stopEv(ev); }
    function updateStreamMeta(t, live, sess, nowTs) {
      if (!stMeta || !t) return;
      var tk = t.task || {}, durStr = '';
      if (live) {
        var stAt = Number(tk.startedAt || (sess && sess.startedAt) || 0);
        var liveMs = stAt > 0 ? Math.max(0, nowTs - stAt) : Number((sess && sess.durationMs) || tk.durationMs || 0);
        if (stAt > 0 || liveMs > 0) {
          var sec = Math.max(0, Math.floor(liveMs / 1000));
          durStr = sec < 60 ? (sec + 's') : formatShortDur(sec * 1000);
        }
      } else {
        var dMs = Number((sess && sess.durationMs) || tk.durationMs || 0);
        if (dMs > 0) durStr = formatShortDur(dMs);
      }
      var tok = Number((sess && sess.totalTokens) || tk.totalTokens || 0);
      setText(stMeta, durStr && tok > 0 ? (durStr + ' · ' + formatTokensShort(tok)) : (durStr || (tok > 0 ? formatTokensShort(tok) : '')));
    }
    function stopTask(sid, btn) {
      if (destroyed || !active) return;
      var key = sid || '__conv__';
      if (stoppingSids[key]) return;
      stoppingSids[key] = 1;
      if (btn) { btn.disabled = true; setText(btn, '停止中'); }
      if (stBtnStp && stFetched === sid) { stBtnStp.disabled = true; setText(stBtnStp, '停止中'); }
      var done = function (res) {
        delete stoppingSids[key];
        if (destroyed) return;
        if (btn && btn.isConnected) { btn.disabled = false; setText(btn, '停止'); }
        if (res && res.ok) applyStatusPayload(res);
        pollStatus({ fast: false });
        if (stPosV) syncStream(true);
      };
      callBridge('stop-task', { conversationId: sConvId, sessionId: sid || '' }).then(done, function () { done(null); });
    }
    function mk(tag, cls, txt, p) {
      var e = doc.createElement(tag);
      if (cls) e.className = cls;
      if (txt != null) e.textContent = txt;
      if (p) p.appendChild(e);
      return e;
    }
    function isDbTask(it) {
      return Boolean(it && typeof it.id === 'string' && it.id.length >= 4 && !it.id.startsWith('state:') && !it.id.startsWith('job:'));
    }
    function getActiveDbTasks() {
      var a = (sTasks && sTasks.active) || [];
      return a.filter(isDbTask);
    }
    function clrTr() { clrT(stTrTimer); stTrTimer = stTrTries = 0; }
    function hideStreamEl() {
      clrTr();
      stPosV = false;
      setDisp(streamEl, 'none');
    }
    function resetStreamState() {
      clrT(stSteerTimer); stSteerTimer = 0;
      stSel = stPin = stFetched = stErr = stSteerErr = stInFltId = stBodySig = stTabsSig = '';
      stPinMeta = stData = null;
      stWasAct = stLoad = stInFlt = stSteerBusy = false;
      if (stIn) stIn.disabled = false;
      if (stGo) stGo.disabled = false;
      stFetchAt = 0;
      stDism = Object.create(null);
      stOpen = Object.create(null);
      hideStreamEl();
    }
    function resolveStreamTarget() {
      var adb = getActiveDbTasks(), i;
      if (!adb.length) {
        stDism = Object.create(null);
      } else {
        var aset = Object.create(null), hasNew = false, dk = Object.keys(stDism);
        for (i = 0; i < adb.length; i++) { aset[adb[i].id] = 1; if (!stDism[adb[i].id]) hasNew = true; }
        for (i = 0; i < dk.length; i++) if (!aset[dk[i]]) delete stDism[dk[i]];
        if (hasNew && dk.length) {
          stDism = Object.create(null);
          for (i = 0; i < adb.length; i++) if (dk.indexOf(adb[i].id) < 0) { stSel = adb[i].id; break; }
        }
      }
      if (stPin) {
        for (i = 0; i < adb.length; i++) if (adb[i].id === stPin) return { id: stPin, active: true, task: adb[i], adb: adb };
        var rec = (sTasks && sTasks.recent) || [];
        for (i = 0; i < rec.length; i++) if (rec[i] && rec[i].id === stPin) return { id: stPin, active: false, task: rec[i], adb: adb };
        return { id: stPin, active: false, task: stPinMeta, adb: adb };
      }
      if (!adb.length) return null;
      var ch = adb.find(function (x) { return x.id === stSel; }) || adb[0];
      if (stDism[ch.id]) return null;
      stSel = ch.id;
      return { id: ch.id, active: true, task: ch, adb: adb };
    }
    function positionStream(tgt) {
      if (destroyed || !streamEl) return;
      var t = tgt !== undefined ? tgt : (sVisible ? resolveStreamTarget() : null);
      if (!t || !lastCompRect) { hideStreamEl(); return; }
      var vw = win.innerWidth || (doc.documentElement && doc.documentElement.clientWidth) || 1200;
      var vh = win.innerHeight || (doc.documentElement && doc.documentElement.clientHeight) || 800;
      var w = Math.max(260, Math.min(Math.round(lastCompRect.width - 16), vw - 16));
      var l = Math.max(8, Math.min(Math.round(lastCompRect.left + 8), vw - w - 8));
      var sh = 0;
      try { var sr = elStageRow && elStageRow.getBoundingClientRect(); if (sr && sr.height > 0) sh = sr.height; } catch {}
      var b = Math.max(10, lastPos.bottom + Math.round(sh || (lastRobotW * 0.42 + 6)) + 8);
      if (vh - b - 56 < 48) b = Math.max(10, vh - 104);
      var av = Math.max(48, vh - b - 56) - (t.adb.length >= 2 ? 102 : 74);
      var mh = stMode === 'collapsed' ? 0 : (stMode === 'expanded' ? Math.max(96, Math.min(Math.round(vh * 0.58), av)) : Math.max(64, Math.min(210, av)));
      if (stPosL !== l) { setStyle(streamEl, 'left', l + 'px'); stPosL = l; }
      if (stPosW !== w) { setStyle(streamEl, 'width', w + 'px'); stPosW = w; }
      if (stPosB !== b) { setStyle(streamEl, 'bottom', b + 'px'); stPosB = b; }
      if (stBody && stPosH !== mh) { setStyle(stBody, 'maxHeight', mh > 0 ? mh + 'px' : ''); stPosH = mh; }
      if (!stPosV) { setDisp(streamEl, 'flex'); stPosV = true; }
    }
    function firstLine(s) {
      s = typeof s === 'string' ? s.trim() : '';
      var n = s.indexOf('\n');
      if (n > 0) s = s.slice(0, n).trim();
      return s.length > 90 ? s.slice(0, 89) + '…' : s;
    }
    function renderStream(t) {
      if (destroyed || !streamEl || !t) return;
      var col = stMode === 'collapsed', exp = stMode === 'expanded';
      setCls(streamEl, col ? 'is-col' : '');
      setCls(stBtnTr, stTr ? 's-b is-on' : 's-b');
      setText(stBtnCol, col ? '▸' : '▾');
      setText(stBtnExp, exp ? '⤡' : '⤢');
      setCls(stBtnExp, exp ? 's-b is-on' : 's-b');
      var okD = stData && stFetched === t.id ? stData : null;
      var sess = okD && okD.session, items = (okD && Array.isArray(okD.items)) ? okD.items : [], tk = t.task || {};
      var live = Boolean(t.active && (!sess || sess.active !== false));
      var err = !live && ((sess && sess.idleOutcome === 'error') || tk.status === 'failed');
      var tr = !!(stTr && okD && okD.translating);
      setText(stTitle, (sess && sess.title) || tk.title || tk.repo || t.id);
      var dot = live ? phaseDotInfo(tk.phaseKind || 'tool') : { color: err ? '#f87171' : '#34d399', pulse: false };
      setCls(stLed, dot.pulse ? 'oc-led oc-led-pulse' : 'oc-led');
      setStyle(stLed, 'background', dot.color);
      setText(stBadge, live ? ((tk.phase || '实时') + (tr ? '·译中' : '')) : (err ? '异常' : (tr ? '翻译中…' : '回放')));
      setCls(stBadge, live ? 's-bg' : (err ? 's-bg is-err' : 's-bg is-done'));
      updateStreamMeta(t, live, sess, Date.now());
      if (stBtnStp) {
        setDisp(stBtnStp, live ? 'inline-flex' : 'none');
        var stpBusy = Boolean(stoppingSids[t.id || '__conv__']);
        stBtnStp.disabled = stpBusy;
        setText(stBtnStp, stpBusy ? '停止中' : '停止');
      }
      var seTip = stSteerErr ? ('发送失败: ' + stSteerErr) : '';
      if (stIn) {
        setAttr(stIn, 'placeholder', live ? '中途纠偏（将暂停并续跑当前会话）…' : '继续追问或补充修改要求…');
        if (stIn.disabled !== stSteerBusy) stIn.disabled = stSteerBusy;
      }
      if (stGo) {
        if (stGo.disabled !== stSteerBusy) stGo.disabled = stSteerBusy;
        setText(stGo, stSteerBusy ? '发送中' : (live ? '纠偏' : '续跑'));
        setCls(stGo, stSteerErr ? 's-b s-go is-err' : 's-b s-go');
        setAttr(stGo, 'title', seTip || (live ? '发送纠偏' : '继续追问'));
      }
      var tkr = '';
      if (col) {
        if (items.length) {
          var l = items[items.length - 1];
          tkr = l.type === 'reasoning' ? ('思考 · ' + ((stTr && l.titleZh) || l.title || firstLine((stTr && l.bodyZh) || l.body))) : (l.type === 'tool' ? ((l.phase || l.toolName || '工具') + (l.target ? ' · ' + l.target : '')) : ('输出 · ' + firstLine(l.body)));
        } else tkr = stLoad ? '正在读取实时流…' : (stErr ? '读取失败' : (tk.detail || tk.phase || ''));
      } else if (seTip) {
        tkr = seTip;
      }
      setText(stTicker, tkr);
      var adb = t.adb, ts = adb.length >= 2 ? adb.map(function (a) { return a.id + (a.id === t.id ? 1 : 0) + (a.title || a.repo || ''); }).join('|') : '';
      if (ts !== stTabsSig && stTabs) {
        stTabsSig = ts;
        stTabs.textContent = '';
        setDisp(stTabs, adb.length >= 2 ? 'flex' : 'none');
        if (adb.length >= 2) adb.forEach(function (a) {
          var b = mk('button', a.id === t.id ? 's-tb is-on' : 's-tb', null, stTabs);
          b.type = 'button';
          var d = phaseDotInfo(a.phaseKind || 'tool');
          mk('span', d.pulse ? 'oc-led oc-led-pulse' : 'oc-led', null, b).style.background = d.color;
          mk('span', 's-tbt', a.title || a.repo || a.id.slice(0, 10), b);
          b.addEventListener('click', function (ev) {
            stopEv(ev);
            stPin = ''; stPinMeta = null; stSel = a.id; stBodySig = '';
            syncStream(true);
          });
        });
      }
      positionStream(t);
      if (col || !stBody) return;
      var sig = [t.id, stLoad ? 1 : 0, stErr, stTr ? 1 : 0, tr ? 1 : 0, items.length].concat(items.map(function (x, i) {
        var xb = x.body || '', xo = x.outputPreview || '';
        return (x.key || i) + x.type + (x.status || '') + (x.target || '') + xb.length + xb.slice(-12) + xo.length + (x.updatedAt || 0) + ':' + ((x.titleZh || '').length + (x.bodyZh || '').length);
      })).join('~');
      if (sig === stBodySig) return;
      var nearB = !stBodySig || (stBody.scrollHeight - stBody.scrollTop - stBody.clientHeight) <= 36, prevT = stBody.scrollTop || 0;
      stBodySig = sig;
      stBody.textContent = '';
      if (!items.length) {
        mk('div', 's-em oc-muted', stLoad ? '正在读取实时流…' : (stErr ? '读取失败: ' + stErr : '暂无思维或工具输出'), stBody);
        return;
      }
      var lastR = -1;
      for (var ri = items.length - 1; ri >= 0; ri--) if (items[ri].type === 'reasoning') { lastR = ri; break; }
      items.forEach(function (it, idx) {
        var k = it.type === 'reasoning' ? 'kr' : (it.type === 'text' ? '' : (it.status === 'error' ? 'kx' : (it.phaseKind === 'edit' ? 'ke' : (it.phaseKind === 'read' ? 'kd' : (it.phaseKind === 'test' ? 'kt' : 'kl')))));
        var card = mk('div', k ? 's-it ' + k : 's-it', null, stBody), ik = t.id + ':' + (it.key || idx);
        if (it.type === 'reasoning') {
          var d = mk('details', null, null, card);
          d.open = stOpen[ik] !== undefined ? Boolean(stOpen[ik]) : idx === lastR;
          d.addEventListener('toggle', function () { stOpen[ik] = d.open; });
          var sm = mk('summary', 's-sm', null, d), rb = (stTr && it.bodyZh) || it.body;
          mk('span', 's-tg', '思考', sm);
          mk('span', 's-tt', (stTr && it.titleZh) || it.title || firstLine(rb) || '推理中…', sm);
          if (rb) mk('div', 's-tx', rb, d);
        } else if (it.type === 'tool') {
          var hc = Boolean(it.body || it.outputPreview), c = hc ? mk('details', null, null, card) : card;
          if (hc) {
            c.open = stOpen[ik] !== undefined ? Boolean(stOpen[ik]) : (it.status === 'running' || it.status === 'error');
            c.addEventListener('toggle', function () { stOpen[ik] = c.open; });
          }
          var row = mk(hc ? 'summary' : 'div', 's-sm', null, c);
          mk('span', 's-tg', it.phase || it.toolName || '工具', row);
          mk('span', 's-tt oc-mono', it.target || it.toolName || '', row);
          var sEl = mk('span', 's-st', it.status === 'error' ? '✗' : (it.status === 'running' ? '●' : '✓'), row);
          sEl.style.color = it.status === 'error' ? '#f87171' : (it.status === 'running' ? '#22d3ee' : '#34d399');
          if (it.body) mk('pre', 's-pr oc-mono', it.body, c);
          if (it.outputPreview) mk('pre', 's-pr s-ou oc-mono', it.outputPreview, c);
        } else {
          mk('span', 's-tg', '摘要', mk('div', 's-sm', null, card));
          if (it.body) mk('div', 's-tx', it.body, card);
        }
      });
      stBody.scrollTop = nearB ? stBody.scrollHeight : prevT;
    }
    function fetchSessionStream(sid) {
      if (destroyed || !active || doc.hidden || !sid || (stInFlt && stInFltId === sid)) return;
      clrT(stTrTimer); stTrTimer = 0;
      stInFlt = true; stInFltId = sid; stFetchAt = Date.now();
      if (stFetched !== sid) { stTrTries = 0; stLoad = true; stErr = ''; stBodySig = ''; }
      var ep = reqEpoch;
      var done = function (res) {
        if (ep !== reqEpoch || destroyed || !active) return;
        stInFlt = false; stInFltId = '';
        var cur = resolveStreamTarget();
        if (!cur || cur.id !== sid) return;
        stFetched = sid; stLoad = false;
        if (res && res.ok) { stData = res; stErr = ''; } else { stErr = (res && res.error) || 'rpc_error'; }
        renderStream(cur);
        var okTr = !!(res && res.ok && stTr && res.translating);
        if (okTr && !cur.active && !doc.hidden && stTrTries < 24) {
          stTrTries++;
          stTrTimer = setT(function () { stTrTimer = 0; fetchSessionStream(sid); }, 1200);
        } else if (!okTr || cur.active) clrTr();
      };
      callBridge('get-session-stream', { sessionId: sid, conversationId: sConvId, limit: 24, translate: stTr }).then(done, function () { done(null); });
    }
    function syncStream(force) {
      if (destroyed || !streamEl) return;
      var t = sVisible ? resolveStreamTarget() : null;
      if (!t) { hideStreamEl(); return; }
      var sw = stFetched !== t.id, fin = !sw && stWasAct && !t.active;
      stWasAct = t.active;
      if (sw) { clrTr(); clrT(stSteerTimer); stSteerTimer = 0; stLoad = true; stErr = stSteerErr = ''; stBodySig = ''; }
      renderStream(t);
      if (!doc.hidden && active && (sw || fin || (t.active && (force || Date.now() - stFetchAt >= 1350)))) {
        fetchSessionStream(t.id);
      }
    }
    function openStreamForTask(it) {
      if (!isDbTask(it)) return;
      if (stErr) stFetched = '';
      stPin = it.id; stPinMeta = it; stDism = Object.create(null);
      if (stMode === 'collapsed') stMode = 'normal';
      sPopOpen = false;
      render();
      syncStream(true);
    }
    function onSteerKeyDown(ev) {
      stopEv(ev);
      if (ev && ev.key === 'Enter' && (ev.isComposing || ev.keyCode === 229) && isFn(ev.preventDefault)) ev.preventDefault();
    }
    function onSteerSubmit(ev) {
      killEv(ev);
      if (destroyed || !active || stSteerBusy || !stIn) return;
      var text = String(stIn.value || '').trim();
      if (!text) return;
      var cur = resolveStreamTarget();
      if (!cur || !cur.id) return;
      var ep = reqEpoch, sid = cur.id;
      stSteerBusy = true;
      stSteerErr = '';
      clrT(stSteerTimer); stSteerTimer = 0;
      stIn.disabled = true;
      if (stGo) { stGo.disabled = true; setText(stGo, '发送中'); }
      var done = function (res) {
        if (ep !== reqEpoch || destroyed || !active) return;
        stSteerBusy = false;
        if (stIn) stIn.disabled = false;
        if (stGo) stGo.disabled = false;
        if (res && res.ok) {
          if (stIn) stIn.value = '';
          stErr = stSteerErr = '';
          stDism = Object.create(null);
          stPin = ''; stPinMeta = null;
          stSel = sid;
          if (stData && stData.session && stFetched === sid) stData.session.active = true;
          applyStatusPayload(res);
          pollStatus({ fast: false });
          syncStream(true);
        } else {
          var errMsg = String((res && (res.error || res.message)) || 'rpc_error');
          stErr = stSteerErr = errMsg;
          var t = resolveStreamTarget();
          if (t) renderStream(t);
          else if (stGo) { setText(stGo, cur.active ? '纠偏' : '续跑'); setAttr(stGo, 'title', '发送失败: ' + errMsg); }
          clrT(stSteerTimer);
          stSteerTimer = setT(function () {
            stSteerTimer = 0;
            if (stErr === errMsg) stErr = '';
            stSteerErr = '';
            var t2 = resolveStreamTarget();
            if (!destroyed && active && t2) renderStream(t2);
          }, 3000);
        }
      };
      callBridge('steer-task', { conversationId: sConvId, sessionId: sid, instruction: text }).then(done, function () { done(null); });
    }

    function render() {
      if (destroyed || !rootEl) return;
      var isAgyBusy = detectAgyBusy();
      var mode = 'idle';
      if (sOcRunning) {
        if (!sStartedAt && !fallbackStartedAt) fallbackStartedAt = Date.now();
        mode = (sStateStatus === 'collab' || (!sStateStatus && isAgyBusy)) ? 'collab' : 'handoff';
      } else {
        fallbackStartedAt = 0;
        mode = isAgyBusy ? 'agy' : 'idle';
      }
      sMode = mode;

      // Model & effort selector state
      var hasEffort = sModelId !== 'gemini-3.5-flash-lite';
      var shortName = MODEL_SHORT[sModelId] || 'Neon';
      var effortTxt = EFFORT_CN[sEffort] || '极高';
      setText(elPillModel, hasEffort ? (shortName + ' · ' + effortTxt) : shortName);
      setDisp(elEffortSec, hasEffort ? '' : 'none');
      setText(elEffortNote, EFFORT_NOTE[sEffort] || '满血深度思考');

      for (var mi = 0; mi < elModelBtns.length; mi++) {
        var mb = elModelBtns[mi];
        setCls(mb, mb.getAttribute('data-oc-model') === sModelId ? 'oc-opt-btn is-model-on' : 'oc-opt-btn');
      }
      for (var ei = 0; ei < elEffortBtns.length; ei++) {
        var eb = elEffortBtns[ei];
        setCls(eb, eb.getAttribute('data-oc-effort') === sEffort ? 'oc-opt-btn oc-opt-center is-effort-on' : 'oc-opt-btn oc-opt-center');
      }
      setCls(elPopover, sPopOpen ? 'oc-popover is-open' : 'oc-popover');
      if (sPopOpen) positionPopover();

      // Dual-tab bar & pane visibility
      var liveCount = sTasks.active.length + sTasks.queued.length;
      if (elTabTasks) {
        setText(elTabTasks, liveCount > 0 ? ('任务 · ' + liveCount) : '任务');
        setCls(elTabTasks, sActiveTab === 'tasks' ? 'oc-tab is-active' : 'oc-tab');
        setAttr(elTabTasks, 'aria-selected', String(sActiveTab === 'tasks'));
      }
      if (elTabConfig) {
        setCls(elTabConfig, sActiveTab === 'config' ? 'oc-tab is-active' : 'oc-tab');
        setAttr(elTabConfig, 'aria-selected', String(sActiveTab === 'config'));
      }
      setDisp(elPaneTasks, sActiveTab === 'tasks' ? 'flex' : 'none');
      setDisp(elPaneConfig, sActiveTab === 'config' ? 'flex' : 'none');

      // Pill task indicator, live feed strips, and tasks pane
      updatePillTasksLabel();
      var prevFeedSig = lastLiveFeedSig;
      renderLiveFeed();
      renderTasksPane();

      // Switch state
      setAttr(elSwitchBtn, 'aria-checked', String(sEnabled));
      setText(elSwitchText, sEnabled ? 'ON' : 'OFF');
      setStyle(elSwitchText, 'color', sEnabled ? '#22d3ee' : '');
      setCls(elSwitchTrack, sEnabled ? 'oc-switch-track is-on' : 'oc-switch-track');

      // Quota UI (clear 30-day breakdown)
      var q = sQuota;
      var limited = Boolean(q && q.quotaLimited);
      var totalTokens = q && Number.isFinite(Number(q.totalTokens)) ? Number(q.totalTokens) : 0;
      var cacheRead = q && Number.isFinite(Number(q.cacheRead)) ? Number(q.cacheRead) : 0;
      var netTokens = q ? (Number(q.input || 0) + Number(q.output || 0) + Number(q.reasoning || 0)) : 0;
      var cachePct = q && Number.isFinite(Number(q.cacheHitPct)) ? Number(q.cacheHitPct) : 0;

      if (limited) {
        setText(elPillQuota, '429');
        setStyle(elPillQuota, 'color', '#fbbf24');
        setText(elPopHealth, '额度受限 (429)');
        setStyle(elPopHealth, 'color', '#fbbf24');
      } else if (sOcRunning) {
        setText(elPillQuota, q && (q.ok || totalTokens > 0) ? formatTokensShort(totalTokens) : '运行中');
        setStyle(elPillQuota, 'color', '#22d3ee');
        setText(elPopHealth, '消耗中 · 正常');
        setStyle(elPopHealth, 'color', '#22d3ee');
      } else if (!sEnabled) {
        setText(elPillQuota, q && (q.ok || totalTokens > 0) ? formatTokensShort(totalTokens) : '已关');
        setStyle(elPillQuota, 'color', '');
        setText(elPopHealth, '自动派发已关闭');
        setStyle(elPopHealth, 'color', '#94a3b8');
      } else if (q && q.ok) {
        setText(elPillQuota, formatTokensShort(totalTokens));
        setStyle(elPillQuota, 'color', '');
        setText(elPopHealth, '状态正常');
        setStyle(elPopHealth, 'color', '#34d399');
      } else {
        setText(elPillQuota, '--');
        setStyle(elPillQuota, 'color', '');
        setText(elPopHealth, '待同步');
        setStyle(elPopHealth, 'color', '#94a3b8');
      }
      if (elPopToday) {
        var todayTok = Number(sTasks && sTasks.todayTokens);
        setText(
          elPopToday,
          Number.isFinite(todayTok) && todayTok > 0
            ? formatTokens(todayTok)
            : (sTasks && sTasks.updatedAt > 0 ? '0' : '--')
        );
      }
      setText(elPopTotal, q && (q.ok || totalTokens > 0) ? formatTokens(totalTokens) : '--');
      setText(
        elPopBreakdown,
        q && (q.ok || totalTokens > 0)
          ? ('缓存命中 ' + formatTokens(cacheRead) + ' (' + cachePct + '%) · 净新增 ' + formatTokens(netTokens))
          : '缓存命中 -- · 净新增 --'
      );

      // 4-state robot choreography (memoized by robotSig to avoid restarting SVG animations)
      var robotSig = mode + '|' + (sEnabled ? 1 : 0) + '|' + (limited ? 1 : 0);
      if (robotSig !== lastRobotSig) {
        lastRobotSig = robotSig;
        var rc = mode === 'idle'
          ? ['', limited ? '#f59e0b' : (sEnabled ? '#34d399' : '#71717a'), limited, sEnabled ? '双机休眠待命' : '反重力待命', '', 0, 0, 0, 'agy-fin-r', '', 'agy-rest', 0, '0.4', '0.24', 'sleep', false]
          : (mode === 'agy'
            ? ['rgba(139,92,246,0.5)', '#a78bfa', 1, sEnabled ? '反重力规划审查中' : '反重力直接执行中', '#a78bfa', 0, 0, 1, 'agy-fin-r', 'agy-look-scan', 'agy-work', 1, '1', '0.85', sEnabled ? 'standby' : 'sleep', false]
            : (mode === 'handoff'
              ? ['rgba(34,211,238,0.55)', '#22d3ee', 1, null, '#22d3ee', 1, 0, 0, 'agy-fin-emit', 'agy-look-right', 'agy-dispatch', 1, '0.9', '0.7', 'coding', true]
              : ['rgba(192,132,252,0.6)', '#c084fc', 1, null, '#c084fc', 0, 1, 1, 'agy-fin-r', 'agy-look-scan', 'agy-work', 1, '1', '0.95', 'coding', true]));
        setStyle(elPill, 'borderColor', rc[0]);
        setStyle(elLed, 'background', rc[1]);
        setCls(elLed, rc[2] ? 'oc-led oc-led-pulse' : 'oc-led');
        if (rc[3] !== null) setText(elPopBadge, rc[3]);
        setStyle(elPopBadge, 'color', rc[4]);
        setDisp(elFxHandoff, rc[5] ? '' : 'none');
        setDisp(elFxCollab, rc[6] ? '' : 'none');
        setDisp(elAgyHolo, rc[7] ? '' : 'none');
        setAttr(elAgyFinR, 'class', rc[8]);
        setAttr(elAgyEyeTrack, 'class', rc[9]);
        setAttr(elBotAgy, 'class', rc[10]);
        setDisp(elAgyEyesActive, rc[11] ? '' : 'none');
        setDisp(elAgyEyesRest, rc[11] ? 'none' : '');
        setAttr(elAgyCoreGem, 'opacity', rc[12]);
        setAttr(elAgyHalo, 'opacity', rc[13]);
        setOpenCodeRobot(rc[14], rc[15]);
      }
      if (mode === 'handoff') {
        setText(elPopBadge, '反重力 → OpenCode · ' + computeElapsedLabel());
      } else if (mode === 'collab') {
        setText(elPopBadge, '双机协同 · ' + computeElapsedLabel());
      }

      syncElapsedTimer();
      syncStream(false);
      if (prevFeedSig !== lastLiveFeedSig) {
        scheduleTerrainNotify(false);
      }
    }

    function applySelectedModel(sel) {
      if (!sel || typeof sel !== 'object') return;
      if (typeof sel.modelId === 'string' && MODEL_SHORT[sel.modelId]) sModelId = sel.modelId;
      if (typeof sel.effort === 'string' && EFFORT_CN[sel.effort]) sEffort = sel.effort;
    }

    function applyStatusPayload(res) {
      if (!res || typeof res !== 'object') return;
      if (typeof res.conversationId === 'string' && res.conversationId !== sConvId) return;
      if (typeof res.enabled === 'boolean' && !toggleInFlight) sEnabled = res.enabled;
      if (res.selectedModel && !modelInFlight) applySelectedModel(res.selectedModel);
      if (typeof res.opencodeRunning === 'boolean') sOcRunning = res.opencodeRunning;
      if (typeof res.stateStatus === 'string') sStateStatus = res.stateStatus;
      if (typeof res.task === 'string') sTask = res.task;
      if (typeof res.model === 'string') sModel = res.model;
      if (typeof res.branch === 'string') sBranch = res.branch;
      if (res.startedAt !== undefined) sStartedAt = Number.isFinite(Number(res.startedAt)) && Number(res.startedAt) > 0 ? Number(res.startedAt) : null;
      if (typeof res.lastError === 'string') sLastError = res.lastError;
      if (res.quota && typeof res.quota === 'object') sQuota = res.quota;
      if (res.tasks && typeof res.tasks === 'object') {
        sTasks = {
          active: Array.isArray(res.tasks.active) ? res.tasks.active : [],
          queued: Array.isArray(res.tasks.queued) ? res.tasks.queued : [],
          recent: Array.isArray(res.tasks.recent) ? res.tasks.recent : [],
          todayTokens: Number.isFinite(Number(res.tasks.todayTokens)) ? Number(res.tasks.todayTokens) : 0,
          updatedAt: Number.isFinite(Number(res.tasks.updatedAt)) ? Number(res.tasks.updatedAt) : 0,
        };
      }
      if (sConvId) {
        if (convCache.has(sConvId)) {
          convCache.delete(sConvId);
        } else if (convCache.size >= 32) {
          var oldestKey = convCache.keys().next().value;
          if (oldestKey !== undefined) convCache.delete(oldestKey);
        }
        convCache.set(sConvId, {
          enabled: sEnabled,
          modelId: sModelId,
          effort: sEffort,
          opencodeRunning: sOcRunning,
          stateStatus: sStateStatus,
          task: sTask,
          model: sModel,
          branch: sBranch,
          startedAt: sStartedAt,
          lastError: sLastError,
          tasks: sTasks,
        });
      }
      render();
    }

    function pollStatus(pollOpts) {
      if (destroyed || !active || doc.hidden) return;
      var fast = Boolean(pollOpts && typeof pollOpts === 'object' && pollOpts.fast);
      if (!sVisible || !activeCompEl || !activeCompEl.isConnected) {
        scheduleMeasure();
      } else if (!fast) {
        try {
          var cr = activeCompEl.getBoundingClientRect();
          if (
            !lastCompRect ||
            !cr ||
            Math.abs(cr.left - lastCompRect.left) >= 2 ||
            Math.abs(cr.top - lastCompRect.top) >= 2 ||
            Math.abs(cr.width - lastCompRect.width) >= 2 ||
            Math.abs(cr.bottom - lastCompRect.bottom) >= 2
          ) {
            scheduleMeasure();
          }
        } catch {}
      }
      if (!fast) syncConversationScope(activeCompEl);
      if (pollInFlight) {
        render();
        return;
      }
      pollInFlight = true;
      var myEpoch = reqEpoch;
      var cid = sConvId;
      callBridge('get-status', { conversationId: cid, fast: fast }).then(function (res) {
        if (myEpoch !== reqEpoch) return;
        pollInFlight = false;
        if (destroyed || !active) return;
        if (res && res.ok) applyStatusPayload(res);
        else render();
      }).catch(function () {
        if (myEpoch !== reqEpoch) return;
        pollInFlight = false;
        if (!destroyed && active) render();
      });
    }

    function saveModelSelection(nextModelId, nextEffort) {
      if (destroyed || !active) return;
      syncConversationScope(activeCompEl);
      var myEpoch = reqEpoch;
      var cid = sConvId;
      var prevModel = sModelId;
      var prevEffort = sEffort;
      sModelId = nextModelId;
      if (nextEffort) sEffort = nextEffort;
      modelInFlight = true;
      render();
      callBridge('set-model', { modelId: sModelId, effort: sEffort, conversationId: cid }).then(function (res) {
        if (myEpoch !== reqEpoch) return;
        modelInFlight = false;
        if (destroyed || !active) return;
        if (res && res.ok) applyStatusPayload(res);
        else {
          sModelId = prevModel;
          sEffort = prevEffort;
          render();
        }
      }).catch(function () {
        if (myEpoch !== reqEpoch) return;
        modelInFlight = false;
        if (!destroyed && active) {
          sModelId = prevModel;
          sEffort = prevEffort;
          render();
        }
      });
    }

    function onSwitchClick(ev) {
      if (ev && isFn(ev.preventDefault)) ev.preventDefault();
      if (ev && isFn(ev.stopPropagation)) ev.stopPropagation();
      if (destroyed || !active || toggleInFlight) return;
      syncConversationScope(activeCompEl);
      var myEpoch = reqEpoch;
      var cid = sConvId;
      var prev = sEnabled;
      var next = !prev;
      sEnabled = next;
      toggleInFlight = true;
      render();
      callBridge('set-enabled', { enabled: next, conversationId: cid }).then(function (res) {
        if (myEpoch !== reqEpoch) return;
        toggleInFlight = false;
        if (destroyed || !active) return;
        if (res && res.ok) applyStatusPayload(res);
        else {
          sEnabled = prev;
          render();
        }
      }).catch(function () {
        if (myEpoch !== reqEpoch) return;
        toggleInFlight = false;
        if (!destroyed && active) {
          sEnabled = prev;
          render();
        }
      });
    }

    function onPillModelClick(ev) {
      killEv(ev);
      if (destroyed || !active) return;
      togglePopoverTab('config');
    }

    function onPillTasksClick(ev) {
      killEv(ev);
      if (destroyed || !active) return;
      togglePopoverTab('tasks');
    }

    function onRobotClick(ev) {
      killEv(ev);
      if (destroyed || !active) return;
      if (ev && ev.target && isFn(ev.target.closest) && ev.target.closest('[data-oc-el="bot-oc"]')) {
        if (stPosV) {
          stPin = ''; stPinMeta = null;
          getActiveDbTasks().forEach(function (a) { stDism[a.id] = 1; });
          hideStreamEl();
          return;
        }
        var adb = getActiveDbTasks();
        if (adb[0]) {
          stDism = Object.create(null);
          if (stErr) stFetched = '';
          stSel = adb[0].id; stPin = ''; stPinMeta = null;
          if (stMode === 'collapsed') { stMode = 'normal'; stPosH = -1; }
          if (sPopOpen) { sPopOpen = false; render(); }
          syncStream(true);
          return;
        }
        var recent = ((sTasks && sTasks.recent) || []).find(isDbTask);
        if (recent) {
          stDism = Object.create(null);
          if (stErr) stFetched = '';
          stPin = recent.id; stPinMeta = recent;
          if (stMode === 'collapsed') { stMode = 'normal'; stPosH = -1; }
          if (sPopOpen) { sPopOpen = false; render(); }
          syncStream(true);
          return;
        }
        togglePopoverTab('tasks');
        return;
      }
      if (sPopOpen) {
        sPopOpen = false;
        render();
      } else {
        var hasLive = (sTasks.active.length + sTasks.queued.length) > 0 || sOcRunning;
        openPopoverTab(hasLive ? 'tasks' : 'config');
      }
    }

    function onDocPointerDown(ev) {
      if (!sPopOpen || !rootEl) return;
      if (ev && ev.target && rootEl.contains(ev.target)) return;
      sPopOpen = false;
      render();
    }

    function onDocKeyDown(ev) {
      if (sPopOpen && ev && ev.key === 'Escape') {
        sPopOpen = false;
        render();
      }
    }

    function startPolling() {
      if (pollTimer || destroyed || !active || doc.hidden) return;
      pollTimer = setI(pollStatus, POLL_MS);
    }

    function stopPolling() {
      if (pollTimer) { clrI(pollTimer); pollTimer = 0; }
      if (elapsedTimer) { clrI(elapsedTimer); elapsedTimer = 0; }
    }

    function onVisibilityChange() {
      if (destroyed || !active || !rootEl) return;
      if (doc.hidden) {
        rootEl.setAttribute('data-paused', '1');
        if (streamEl) streamEl.setAttribute('data-paused', '1');
        stopPolling();
      } else {
        rootEl.removeAttribute('data-paused');
        if (streamEl) streamEl.removeAttribute('data-paused');
        measureAndPosition();
        pollStatus();
        startPolling();
        syncElapsedTimer();
      }
    }

    function mountDom() {
      var prevCss = doc.getElementById(STYLE_ID);
      if (prevCss) prevCss.remove();
      styleEl = doc.createElement('style');
      styleEl.id = STYLE_ID;
      styleEl.textContent = CSS_TEXT;
      (doc.head || doc.documentElement).appendChild(styleEl);

      var prevRoot = doc.getElementById(ROOT_ID);
      if (prevRoot) prevRoot.remove();
      rootEl = doc.createElement('div');
      rootEl.id = ROOT_ID;
      rootEl.setAttribute('data-ag-prism-oc-studio', '1');
      rootEl.innerHTML = WIDGET_HTML;
      if (doc.hidden) rootEl.setAttribute('data-paused', '1');
      (doc.body || doc.documentElement).appendChild(rootEl);

      var prevStream = doc.getElementById(STREAM_ID);
      if (prevStream) prevStream.remove();
      streamEl = doc.createElement('div');
      streamEl.id = STREAM_ID;
      streamEl.setAttribute('data-ag-prism-oc-stream', '1');
      streamEl.innerHTML = STREAM_HTML;
      if (doc.hidden) streamEl.setAttribute('data-paused', '1');
      (doc.body || doc.documentElement).appendChild(streamEl);

      var q = function (name) { return rootEl.querySelector('[data-oc-el="' + name + '"]'); };
      var qs = function (name) { return streamEl.querySelector('[data-s="' + name + '"]'); };
      elStageRow = rootEl.querySelector('.oc-stage-row');
      elPopover = q('popover');
      elPopBadge = q('pop-badge');
      elTabTasks = rootEl.querySelector('[data-oc-tab="tasks"]');
      elTabConfig = rootEl.querySelector('[data-oc-tab="config"]');
      elPaneTasks = rootEl.querySelector('[data-oc-pane="tasks"]');
      elPaneConfig = rootEl.querySelector('[data-oc-pane="config"]');
      elEffortSec = q('effort-sec');
      elEffortNote = q('effort-note');
      elPopToday = q('pop-today');
      elPopTotal = q('pop-total');
      elPopHealth = q('pop-health');
      elPopBreakdown = q('pop-breakdown');
      elRobotWrap = q('robot-wrap');
      elLiveFeed = q('live-feed');
      elPill = q('pill');
      elPillBtn = q('pill-btn');
      elPillTasksBtn = q('pill-tasks-btn');
      elPillTasksText = q('pill-tasks-text');
      elLed = q('led');
      elPillModel = q('pill-model');
      elPillQuota = q('pill-quota');
      elSwitchBtn = q('switch');
      elSwitchText = q('switch-text');
      elSwitchTrack = q('switch-track');
      elModelBtns = Array.from(rootEl.querySelectorAll('[data-oc-model]'));
      elEffortBtns = Array.from(rootEl.querySelectorAll('[data-oc-effort]'));
      elFxHandoff = q('fx-handoff');
      elFxCollab = q('fx-collab');
      elBotAgy = q('bot-agy');
      elAgyFinR = q('agy-fin-r');
      elAgyCoreGem = q('agy-core-gem');
      elAgyHalo = q('agy-halo');
      elAgyEyesActive = q('agy-eyes-active');
      elAgyEyeTrack = q('agy-eye-track');
      elAgyEyesRest = q('agy-eyes-rest');
      elAgyHolo = q('agy-holo');
      elBotOc = q('bot-oc');
      elOcSparks = q('oc-sparks');
      elOcSleepFx = q('oc-sleep-fx');
      elOcBaseLed = q('oc-base-led');
      elOcBody = q('oc-body');
      elOcChestBar = q('oc-chest-bar');
      elOcHead = q('oc-head');
      elOcSig1 = q('oc-sig-1');
      elOcSig2 = q('oc-sig-2');
      elOcAntLed = q('oc-ant-led');
      elOcFaceCode = q('oc-face-code');
      elOcFaceStandby = q('oc-face-standby');
      elOcFaceSleep = q('oc-face-sleep');
      elOcConsole = q('oc-console');
      elOcArmL = q('oc-arm-l');
      elOcArmR = q('oc-arm-r');
      stHead = qs('h'); stLed = qs('l'); stTitle = qs('t'); stBadge = qs('g'); stMeta = qs('m'); stTicker = qs('k');
      stBtnStp = qs('stp'); stBtnTr = qs('tr'); stBtnCol = qs('c'); stBtnExp = qs('e'); stBtnCls = qs('x'); stTabs = qs('w'); stBody = qs('b'); stForm = qs('f'); stIn = qs('in'); stGo = qs('go');

      var bindEv = function (el, type, fn) {
        if (!el) return;
        el.addEventListener(type, fn);
        cleanups.push(function () { try { el.removeEventListener(type, fn); } catch {} });
      };
      var bindClick = function (el, fn) { bindEv(el, 'click', fn); };
      var onStCol = function (ev) { stopEv(ev); stMode = stMode === 'collapsed' ? 'normal' : 'collapsed'; stPosH = -1; syncStream(false); };
      bindClick(elSwitchBtn, onSwitchClick);
      bindClick(elPillBtn, onPillModelClick);
      bindClick(elPillTasksBtn, onPillTasksClick);
      bindClick(elPillQuota, onPillModelClick);
      bindClick(elRobotWrap, onRobotClick);
      bindClick(elTabTasks, function (ev) { stopEv(ev); openPopoverTab('tasks'); });
      bindClick(elTabConfig, function (ev) { stopEv(ev); openPopoverTab('config'); });
      bindClick(stHead, onStCol);
      bindClick(stBtnStp, function (ev) {
        stopEv(ev);
        var cur = resolveStreamTarget();
        if (cur && cur.active) stopTask(cur.id, stBtnStp);
      });
      bindClick(stBtnTr, function (ev) {
        stopEv(ev); stTr = !stTr; stBodySig = ''; clrTr();
        setCls(stBtnTr, stTr ? 's-b is-on' : 's-b');
        var cur = resolveStreamTarget();
        if (cur) { renderStream(cur); if (stTr) fetchSessionStream(cur.id); }
      });
      bindClick(stBtnCol, onStCol);
      bindClick(stBtnExp, function (ev) { stopEv(ev); stMode = stMode === 'expanded' ? 'normal' : 'expanded'; stPosH = -1; syncStream(false); });
      bindClick(stBtnCls, function (ev) {
        stopEv(ev);
        var cur = resolveStreamTarget();
        stPin = ''; stPinMeta = null;
        if (cur && cur.adb) cur.adb.forEach(function (a) { stDism[a.id] = 1; });
        hideStreamEl();
      });
      bindEv(stForm, 'submit', onSteerSubmit);
      bindEv(stIn, 'keydown', onSteerKeyDown);

      elModelBtns.forEach(function (btn) {
        bindClick(btn, function (ev) {
          stopEv(ev);
          var mid = btn.getAttribute('data-oc-model');
          if (mid) saveModelSelection(mid, sEffort);
        });
      });

      elEffortBtns.forEach(function (btn) {
        bindClick(btn, function (ev) {
          stopEv(ev);
          var eff = btn.getAttribute('data-oc-effort');
          if (eff) saveModelSelection(sModelId, eff);
        });
      });
    }

    function unmountDom() {
      while (cleanups.length) {
        try { cleanups.pop()(); } catch {}
      }
      if (measureRaf) {
        if (isFn(win.cancelAnimationFrame)) {
          try { win.cancelAnimationFrame(measureRaf); } catch {}
        }
        measureRaf = 0;
      }
      if (terrainRaf) {
        if (isFn(win.cancelAnimationFrame)) {
          try { win.cancelAnimationFrame(terrainRaf); } catch {}
        }
        terrainRaf = 0;
      }
      if (resizeObs) {
        try { resizeObs.disconnect(); } catch {}
        resizeObs = null;
      }
      observedEls.clear();
      if (rootEl) { try { rootEl.remove(); } catch {} rootEl = null; }
      if (streamEl) { try { streamEl.remove(); } catch {} streamEl = null; }
      if (styleEl) { try { styleEl.remove(); } catch {} styleEl = null; }
      elStageRow = elPopover = elPopBadge = elTabTasks = elTabConfig = elPaneTasks = elPaneConfig = elEffortSec = null;
      elEffortNote = elPopToday = elPopTotal = elPopHealth = elPopBreakdown = elRobotWrap = elLiveFeed = elPill = null;
      elPillBtn = elPillTasksBtn = elPillTasksText = elLed = elPillModel = elPillQuota = elSwitchBtn = elSwitchText = null;
      elSwitchTrack = elModelBtns = elEffortBtns = elFxHandoff = elFxCollab = elBotAgy = elAgyFinR = elAgyCoreGem = null;
      elAgyHalo = elAgyEyesActive = elAgyEyeTrack = elAgyEyesRest = elAgyHolo = elBotOc = elOcSparks = elOcSleepFx = null;
      elOcBaseLed = elOcBody = elOcChestBar = elOcHead = elOcSig1 = elOcSig2 = elOcAntLed = elOcFaceCode = null;
      elOcFaceStandby = elOcFaceSleep = elOcConsole = elOcArmL = elOcArmR = null;
      stHead = stLed = stTitle = stBadge = stMeta = stTicker = stBtnStp = stBtnTr = stBtnCol = stBtnExp = stBtnCls = stTabs = stBody = stForm = stIn = stGo = null;
      stoppingSids = Object.create(null);
      lastLiveFeedSig = '';
      lastTasksPaneSig = '';
      lastStripMaxW = 0;
      lastCompRect = null;
      lastPos = { vis: false, left: -1, bottom: -1, robotW: -1 };
      stPosV = false; stPosL = stPosW = stPosB = stPosH = -1;
      resetStreamState();
      lastRobotSig = '';
      sVisible = false;
      sPopOpen = false;
      scheduleTerrainNotify(true);
    }

    function start() {
      if (destroyed || active) return;
      active = true;
      mountDom();

      var onResize = function () { scheduleMeasure(); };
      var onActiveConv = function (ev) {
        if (destroyed || !active) return;
        var nextCid = ev && ev.detail && typeof ev.detail.cascadeId === 'string' ? ev.detail.cascadeId : undefined;
        var changed = syncConversationScope(activeCompEl, nextCid);
        scheduleMeasure();
        if (changed) pollStatus({ fast: true });
      };
      if (isFn(win.addEventListener)) {
        win.addEventListener('resize', onResize, { passive: true });
        win.addEventListener('ag-prism-composer-geom-dirty', onResize);
        win.addEventListener('ag-prism-active-conv', onActiveConv);
        win.addEventListener('popstate', onActiveConv, { passive: true });
        win.addEventListener('hashchange', onActiveConv, { passive: true });
        cleanups.push(function () {
          try { win.removeEventListener('resize', onResize); } catch {}
          try { win.removeEventListener('ag-prism-composer-geom-dirty', onResize); } catch {}
          try { win.removeEventListener('ag-prism-active-conv', onActiveConv); } catch {}
          try { win.removeEventListener('popstate', onActiveConv); } catch {}
          try { win.removeEventListener('hashchange', onActiveConv); } catch {}
        });
      }
      if (isFn(doc.addEventListener)) {
        doc.addEventListener('visibilitychange', onVisibilityChange);
        doc.addEventListener('pointerdown', onDocPointerDown, true);
        doc.addEventListener('keydown', onDocKeyDown);
        cleanups.push(function () {
          try { doc.removeEventListener('visibilitychange', onVisibilityChange); } catch {}
          try { doc.removeEventListener('pointerdown', onDocPointerDown, true); } catch {}
          try { doc.removeEventListener('keydown', onDocKeyDown); } catch {}
        });
      }
      var RO = win.ResizeObserver || G.ResizeObserver;
      if (isFn(RO) && doc.documentElement) {
        try {
          resizeObs = new RO(function () { scheduleMeasure(); });
          syncResizeTargets();
        } catch {
          resizeObs = null;
        }
      }

      render();
      measureAndPosition();
      if (!doc.hidden) {
        pollStatus();
        startPolling();
      }
    }

    function stop() {
      active = false;
      stopPolling();
      unmountDom();
    }

    function isCfgOn(cfg) {
      return !cfg || (cfg.opencodeStudio !== 'off' && cfg.opencodeStudio !== false);
    }

    function sync(nextCfg) {
      if (destroyed) return getStatus();
      var cfg = nextCfg || opts.config || null;
      if (cfg && !isCfgOn(cfg)) {
        stop();
        return getStatus();
      }
      if (!active) start();
      else {
        measureAndPosition();
        render();
      }
      return getStatus();
    }

    function applyExternalUpdate(patch) {
      if (destroyed || !patch || typeof patch !== 'object') return;
      if (typeof patch.conversationId === 'string' && patch.conversationId !== sConvId) return;
      if (typeof patch.enabled === 'boolean') sEnabled = patch.enabled;
      if (patch.selectedModel) applySelectedModel(patch.selectedModel);
      if (typeof patch.opencodeRunning === 'boolean') sOcRunning = patch.opencodeRunning;
      if (typeof patch.stateStatus === 'string') sStateStatus = patch.stateStatus;
      if (patch.quota && typeof patch.quota === 'object') sQuota = patch.quota;
      render();
    }

    function getStatus() {
      return { status: destroyed ? 'destroyed' : (active ? 'active' : 'idle') };
    }

    function getDebugState() {
      return {
        destroyed: destroyed,
        active: active,
        visible: sVisible,
        conversationId: sConvId,
        mode: sMode,
        enabled: sEnabled,
        modelId: sModelId,
        effort: sEffort,
        popoverOpen: sPopOpen,
        opencodeRunning: sOcRunning,
        activeTab: sActiveTab,
        activeTaskCount: sTasks.active.length,
        recentTaskCount: sTasks.recent.length,
      };
    }

    function destroy() {
      if (destroyed) return;
      stop();
      destroyed = true;
      if (ownedBridge) ownedBridge.dispose();
    }

    if (isCfgOn(opts.config)) start();

    return {
      sync: sync,
      destroy: destroy,
      applyExternalUpdate: applyExternalUpdate,
      measureAndPosition: measureAndPosition,
      pollStatus: pollStatus,
      getStatus: getStatus,
      getDebugState: getDebugState,
      __prismCodeHash: '',
    };
  }

  G.__agPrismOpenCodeStudioFactory = createRuntime;
  if (typeof window !== 'undefined' && window && window !== G) window.__agPrismOpenCodeStudioFactory = createRuntime;
  if (typeof module === 'object' && module.exports) {
    module.exports = {
      createRuntime: createRuntime,
      formatDuration: formatDuration,
      formatTokens: formatTokens,
      formatTokensShort: formatTokensShort,
    };
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
