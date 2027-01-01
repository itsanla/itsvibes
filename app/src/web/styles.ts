// CSS global untuk antarmuka desktop (hanya dimuat di web). Semua kelas berawalan iv-.
export const CSS = `
:root {
  --bg: #1a1a1a; --panel: #202020; --panel2: #2b2b2b; --card: #262626; --hover: #2e2e2e; --border: #333;
  --text: #ececec; --dim: #a3a3a3; --faint: #717171; --accent: #d97757; --blue: #5b9cf5; --ok: #4ade80;
  --warn: #fbbf24; --err: #f87171; --link: #8ab4ff; --code: #141414; --add: #1f3d2a; --del: #4a1f24;
  --sans: Inter, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif;
  --mono: ui-monospace, 'SF Mono', 'JetBrains Mono', Menlo, Consolas, monospace;
  --round: 14px; /* sudut tabel, blok kode, kutipan, dan gambar di jawaban */
  color-scheme: dark;
}
html, body { height: 100%; margin: 0; background: var(--bg); color: var(--text); font-family: var(--sans); overflow: hidden; }
#root { display: flex; height: 100%; }
* { box-sizing: border-box; scrollbar-width: thin; scrollbar-color: #3d3d3d transparent; }
*::-webkit-scrollbar { width: 10px; height: 10px; }
*::-webkit-scrollbar-thumb { background: #3d3d3d; border-radius: 6px; border: 2px solid transparent; background-clip: content-box; }
*::-webkit-scrollbar-thumb:hover { background: #555; background-clip: content-box; border: 2px solid transparent; }
button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; }
button:disabled { cursor: default; }
input, textarea { font: inherit; color: inherit; }
:focus-visible { outline: 2px solid var(--blue); outline-offset: 1px; }
::selection { background: #3b5b8a; }

.iv-app { flex: 1; display: flex; min-width: 0; height: 100%; font-size: 14px; line-height: 1.5; }
.iv-center { flex: 1; display: flex; align-items: center; justify-content: center; color: var(--dim); }

/* ---------- sidebar ---------- */
.iv-side { position: relative; display: flex; flex-direction: column; background: var(--panel); border-right: 1px solid var(--border); flex: none; min-height: 0; }
.iv-side-head { display: flex; align-items: center; gap: 8px; padding: 14px 14px 8px; }
.iv-brand { font-weight: 700; font-size: 16px; letter-spacing: .2px; }
.iv-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--faint); flex: none; }
.iv-dot.ok { background: var(--ok); } .iv-dot.warn { background: var(--warn); } .iv-dot.err { background: var(--err); }
.iv-dot.run { background: var(--accent); animation: iv-pulse 1.2s ease-in-out infinite; }
@keyframes iv-pulse { 50% { opacity: .35; } }
.iv-icon-btn { width: 30px; height: 30px; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; color: var(--dim); flex: none; }
.iv-icon-btn:hover { background: var(--hover); color: var(--text); }
.iv-icon-btn.on { color: var(--text); background: var(--hover); }
.iv-new { display: flex; align-items: center; gap: 8px; margin: 4px 12px 8px; padding: 9px 12px; border-radius: 10px; background: var(--accent); color: #1a1a1a; font-weight: 700; }
.iv-new:hover { filter: brightness(1.08); }
.iv-kbd { margin-left: auto; font-size: 11px; font-weight: 600; opacity: .65; font-family: var(--sans); }
.iv-search { margin: 0 12px 6px; display: flex; align-items: center; gap: 8px; background: var(--bg); border: 1px solid var(--border); border-radius: 10px; padding: 0 10px; color: var(--faint); }
.iv-search:focus-within { border-color: #4a4a4a; }
.iv-search input { flex: 1; min-width: 0; background: none; border: 0; outline: 0; padding: 8px 0; color: var(--text); }
.iv-search .iv-kbd { color: var(--faint); opacity: 1; }
.iv-list { flex: 1; overflow-y: auto; padding: 4px 8px 12px; min-height: 0; }
.iv-group { padding: 12px 8px 4px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .6px; color: var(--faint); }
.iv-item { display: flex; align-items: center; gap: 10px; width: 100%; text-align: left; padding: 8px 10px; border-radius: 10px; }
.iv-item:hover { background: var(--hover); }
.iv-item.active { background: var(--panel2); }
.iv-side .iv-item:focus-visible, .iv-side .iv-tree-row:focus-visible { outline-offset: -2px; }
.iv-nth { flex: none; margin: 0; }
.iv-item-main { flex: 1; min-width: 0; }
.iv-item-edit { width: 100%; font: inherit; font-weight: 600; color: var(--text); background: var(--bg); border: 1px solid var(--accent); border-radius: 6px; padding: 1px 6px; outline: none; }
.iv-item-rename { display: none; flex: none; width: 24px; height: 24px; border-radius: 6px; align-items: center; justify-content: center; color: var(--dim); }
.iv-item-rename:hover { background: var(--panel2); color: var(--text); }
.iv-item:hover .iv-item-rename { display: inline-flex; }
.iv-item-title { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.iv-item-sub { font-size: 12px; color: var(--faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.iv-badge { min-width: 20px; height: 20px; padding: 0 6px; border-radius: 10px; background: var(--warn); color: #1a1a1a; font-size: 11px; font-weight: 800; display: inline-flex; align-items: center; justify-content: center; }
.iv-tag { font-size: 11px; font-weight: 600; color: var(--link); flex: none; }
.iv-side-foot { display: flex; align-items: center; gap: 4px; padding: 8px 10px; border-top: 1px solid var(--border); color: var(--dim); }
.iv-side-foot .iv-grow { flex: 1; font-size: 12px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.iv-restart { display: inline-flex; align-items: center; gap: 7px; padding: 5px 9px; border-radius: 8px; font-size: 12px; color: var(--dim); max-width: 100%; }
.iv-restart:hover { background: var(--hover); color: var(--text); }
.iv-resizer { position: absolute; top: 0; right: -3px; width: 6px; height: 100%; cursor: col-resize; z-index: 5; }
.iv-resizer:hover, .iv-resizer.drag { background: rgba(91,156,245,.35); }

.iv-bulk { display: flex; align-items: center; gap: 4px; margin: 0 12px 6px; padding: 5px 8px; border-radius: 10px; background: var(--panel2); font-size: 12.5px; animation: iv-pop .16s cubic-bezier(.2,.9,.3,1.15); }
.iv-bulk span { flex: 1; color: var(--dim); white-space: nowrap; } .iv-bulk button { padding: 3px 7px; border-radius: 7px; font-weight: 600; white-space: nowrap; } .iv-bulk button:hover { background: var(--hover); }
.iv-bulk .del { color: var(--err); } .iv-bulk .del:disabled { opacity: .4; }
.iv-check { width: 18px; height: 18px; flex: none; border-radius: 5px; border: 1.5px solid var(--faint); display: inline-flex; align-items: center; justify-content: center; }
.iv-check.on { background: var(--accent); border-color: var(--accent); }

/* ---------- sidebar: tab Sesi | Folder dan pohon folder ---------- */
.iv-tabs { display: flex; gap: 2px; margin: 0 12px 8px; padding: 3px; border-radius: 10px; background: var(--bg); border: 1px solid var(--border); }
.iv-tabs button { flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 5px 8px; border-radius: 7px; font-size: 13px; font-weight: 600; color: var(--dim); }
.iv-tabs button:hover { color: var(--text); }
.iv-tabs button.on { background: var(--panel2); color: var(--text); }
.iv-tabs-ico { gap: 2px; padding: 3px; }
.iv-tabs-ico button { position: relative; flex-direction: column; gap: 2px; padding: 6px 0 5px; min-width: 0; font-size: 11px; letter-spacing: .1px; }
.iv-tabs-ico button span:not(.iv-tab-badge) { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.iv-tabs-ico button.on svg { color: var(--accent); }
.iv-tabs-ico .iv-tab-badge { position: absolute; top: 2px; right: 4px; min-width: 15px; height: 15px; font-size: 10px; padding: 0 4px; }
.iv-term-ico { flex: none; width: 28px; height: 28px; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; background: var(--panel2); color: var(--accent); }
.iv-item:hover .iv-item-rename + .iv-item-rename { display: inline-flex; }
.iv-term.iv-term-full { flex: 1; height: auto; min-height: 0; border-top: 0; }
.iv-tab-badge { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: var(--ok); color: #0d1f12; font-size: 11px; font-weight: 800; display: inline-flex; align-items: center; justify-content: center; }
.iv-tab-badge.run { background: var(--accent); color: #1a1a1a; } .iv-tab-badge.warn { background: var(--warn); color: #1a1a1a; }
.iv-folder-bar { display: flex; align-items: center; gap: 2px; margin: 0 12px 4px; }
.iv-btn-mini { display: inline-flex; align-items: center; gap: 5px; padding: 5px 9px; border-radius: 8px; font-size: 12.5px; font-weight: 600; color: var(--dim); border: 1px solid var(--border); background: var(--card); }
.iv-btn-mini:hover { color: var(--text); background: var(--hover); }
.iv-btn-mini.primary { background: var(--accent); border-color: var(--accent); color: #1a1a1a; } .iv-btn-mini:disabled { opacity: .45; }
.iv-folder-add { display: flex; flex-direction: column; gap: 6px; margin: 2px 12px 8px; padding: 8px; border-radius: 10px; background: var(--panel2); animation: iv-pop .16s cubic-bezier(.2,.9,.3,1.15); }
.iv-folder-add input { width: 100%; padding: 6px 9px; background: var(--bg); border: 1px solid var(--border); border-radius: 7px; outline: 0; font-size: 13px; }
.iv-folder-add input:focus { border-color: #4a4a4a; }
.iv-folder-err { color: var(--err); font-size: 12px; }
.iv-tree { padding-top: 2px; }
.iv-tree-row { display: flex; align-items: center; gap: 4px; min-height: 26px; padding-right: 4px; border-radius: 7px; font-size: 13px; cursor: pointer; user-select: none; }
.iv-tree-row:hover { background: var(--hover); }
.iv-tree-row.dim { opacity: .5; }
.iv-tree-chev { width: 14px; flex: none; display: inline-flex; color: var(--faint); }
.iv-tree-ico { flex: none; display: inline-flex; color: var(--faint); }
.iv-tree-name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.iv-tree-link { color: var(--faint); font-size: 11px; }
.iv-tree-count { flex: none; font-size: 11px; color: var(--faint); font-variant-numeric: tabular-nums; }
.iv-tree-act { flex: none; display: inline-flex; }
.iv-tree-act .iv-icon-btn { width: 22px; height: 22px; opacity: 0; }
.iv-tree-row:hover .iv-tree-act .iv-icon-btn, .iv-tree-act .iv-icon-btn.on, .iv-tree-act .iv-icon-btn:focus-visible { opacity: 1; }
.iv-tree-note { display: flex; align-items: center; gap: 8px; width: 100%; text-align: left; min-height: 24px; padding-right: 8px; font-size: 12px; color: var(--faint); }
.iv-tree-note.err { color: var(--err); } .iv-tree-note.link:hover { color: var(--text); }
.iv-tree-note code { font-family: var(--mono); font-size: 11.5px; color: var(--dim); }
.iv-short { min-height: 34px; padding-left: 4px; margin-top: 2px; }
.iv-short .iv-tree-name { display: flex; align-items: baseline; gap: 7px; }
.iv-short-label { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: none; max-width: 70%; }
.iv-short-path { font-size: 11.5px; color: var(--faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.iv-short.dragging { opacity: .4; }
.iv-short.active { background: var(--hover); }
.iv-fv-crumbs { display: flex; align-items: center; gap: 2px; min-width: 0; overflow: hidden; font-size: 14px; }
.iv-fv-crumb { padding: 4px 8px; border-radius: 7px; color: var(--dim); white-space: nowrap; max-width: 260px; overflow: hidden; text-overflow: ellipsis; flex: 0 1 auto; }
button.iv-fv-crumb:hover { background: var(--hover); color: var(--text); }
.iv-fv-crumb.cur { color: var(--text); font-weight: 700; }
.iv-fv-body { flex: 1; min-height: 0; overflow-y: auto; padding: 10px 16px 28px; }
.iv-fv-list { max-width: 980px; margin: 0 auto; }
.iv-fv-body { user-select: none; }
.iv-fv-row.sel, .iv-fv-row.sel:hover, .iv-fv-card.sel, .iv-fv-card.sel:hover { background: rgba(217,119,87,.2); opacity: 1; }
.iv-marquee { position: fixed; z-index: 20; border: 1px solid var(--accent); border-radius: 3px; background: rgba(217,119,87,.14); pointer-events: none; }
.iv-selbar { position: sticky; bottom: 0; z-index: 5; display: flex; align-items: center; gap: 10px; width: max-content; margin: 12px auto 0; padding: 7px 8px 7px 16px; border-radius: 12px; border: 1px solid var(--border); background: var(--panel2); box-shadow: 0 8px 28px #000a; font-size: 13px; font-weight: 600; }
.iv-fv-row { display: flex; align-items: center; gap: 12px; min-height: 40px; padding: 0 8px 0 12px; border-bottom: 1px solid var(--border); font-size: 14px; cursor: pointer; user-select: none; }
.iv-fv-row:hover { background: var(--hover); }
.iv-fv-row.dim { opacity: .5; }
.iv-fv-row:hover .iv-tree-act .iv-icon-btn { opacity: 1; }
.iv-fv-name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.iv-fv-note { display: flex; align-items: center; gap: 8px; width: 100%; padding: 14px 12px; font-size: 13px; color: var(--faint); text-align: left; }
.iv-fv-note.err { color: var(--err); } .iv-fv-note.link:hover { color: var(--text); }
.iv-fv-head { gap: 6px; }
.iv-fv-bar { display: flex; align-items: center; gap: 6px; flex: 1; min-width: 0; height: 34px; padding: 0 6px 0 12px; border: 1px solid transparent; border-radius: 10px; background: var(--panel2); }
.iv-fv-bar .iv-fv-crumbs { flex: 1; }
.iv-fv-bar.path { cursor: text; }
.iv-fv-bar.search:focus-within { border-color: #4a6fa5; }
.iv-fv-bar input { flex: 1; min-width: 0; background: none; border: 0; outline: 0; color: var(--text); font-size: 14px; }
.iv-field { padding: 8px 10px; background: var(--bg); border: 1px solid var(--border); border-radius: 8px; outline: 0; color: var(--text); font-size: 13.5px; }
.iv-field:focus { border-color: #4a4a4a; }
.iv-code-root { display: flex; flex-direction: column; min-width: 0; line-height: 1.25; padding-left: 4px; }
.iv-code-root b { font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.iv-code-root small { font-size: 11px; color: var(--faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.iv-dirpick-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.iv-dirpick-chips .iv-chip.on { background: var(--hover); color: var(--text); }
.iv-dirpick-crumbs { display: flex; align-items: center; flex-wrap: wrap; gap: 0; margin-bottom: 6px; font-size: 13px; }
.iv-dirpick-crumbs .iv-fv-crumb:disabled { color: var(--text); }
.iv-dirpick-list { height: 260px; overflow-y: auto; border: 1px solid var(--border); border-radius: 12px; background: var(--card); transition: opacity .15s; }
.iv-dirpick-row { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 40px; padding: 0 12px; text-align: left; border-bottom: 1px solid var(--border); color: var(--dim); }
.iv-dirpick-row:last-child { border-bottom: 0; }
.iv-dirpick-row:hover { background: var(--hover); color: var(--text); }
.iv-dirpick-row .nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text); font-size: 14px; }
.iv-dirpick-empty { padding: 16px; color: var(--dim); font-size: 13px; text-align: center; }
.iv-dirpick-foot { display: flex; align-items: center; gap: 12px; margin-top: 10px; }
.iv-dirpick-foot .cur { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dim); font-size: 12.5px; }
.iv-code-row.active { background: var(--hover); color: var(--text); }
.iv-code-tabs { display: flex; flex: none; overflow-x: auto; border-bottom: 1px solid var(--border); background: var(--panel); }
.iv-code-tab { display: inline-flex; align-items: center; gap: 6px; flex: none; max-width: 220px; padding: 0 6px 0 14px; height: 36px; font-size: 13px; color: var(--dim); border-right: 1px solid var(--border); cursor: pointer; user-select: none; }
.iv-code-tab > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.iv-code-tab:hover { color: var(--text); }
.iv-code-tab.on { background: var(--bg); color: var(--text); box-shadow: inset 0 -2px 0 var(--accent); }
.iv-code-tab .iv-icon-btn { width: 20px; height: 20px; opacity: .6; }
.iv-code-tab:hover .iv-icon-btn, .iv-code-tab.on .iv-icon-btn { opacity: 1; }
.iv-term { flex: none; height: 50%; min-height: 160px; display: flex; flex-direction: column; border-top: 1px solid var(--border); background: #1a1a1a; }
.iv-term-head { flex: none; display: flex; align-items: center; gap: 8px; height: 34px; padding: 0 8px 0 12px; background: var(--panel); border-bottom: 1px solid var(--border); font-size: 13px; color: var(--dim); }
.iv-term-head b { color: var(--text); font-weight: 600; }
.iv-term-cwd { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 12px; }
.iv-term-frame { flex: 1; min-height: 0; width: 100%; border: 0; background: #1a1a1a; }
.iv-edit-frame { width: 100%; height: 100%; border: 0; background: #1a1a1a; display: block; }
.iv-code-body { flex: 1; min-height: 0; overflow: auto; }
.iv-code { min-width: max-content; padding: 10px 0 40px; font: 12.5px/1.6 ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace; color: var(--text); background: none; }
.iv-code-line { display: flex; min-height: 1.6em; content-visibility: auto; contain-intrinsic-size: auto 20px; }
.iv-code-line:hover { background: var(--hover); }
.iv-code-ln { flex: none; box-sizing: content-box; width: calc(var(--ln) * 1ch); padding: 0 16px 0 18px; text-align: right; color: var(--faint); user-select: none; }
.iv-code-tx { white-space: pre; padding-right: 24px; }
.iv-fv-sep { color: var(--faint); padding: 0 2px; flex: none; }
.iv-fv-vdots { display: inline-flex; transform: rotate(90deg); }
.iv-fv-sbtn { width: 34px; height: 34px; border-radius: 10px; display: inline-flex; align-items: center; justify-content: center; flex: none; background: var(--panel2); color: var(--text); }
.iv-fv-sbtn:hover, .iv-fv-sbtn.on { background: var(--hover); }
.iv-fv-sub { flex: none; font-size: 11.5px; color: var(--faint); white-space: nowrap; font-variant-numeric: tabular-nums; }
.iv-fv-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(116px, 1fr)); gap: 10px; padding: 6px 2px 0; }
.iv-fv-card { display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 14px 8px 10px; border: 1px solid var(--border); border-radius: 12px; background: var(--card); text-align: center; }
.iv-fv-card:hover { background: var(--hover); }
.iv-fv-card.dim { opacity: .5; }
.iv-fv-card-ico { display: inline-flex; }
.iv-fv-card-name { width: 100%; font-size: 12.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.iv-fv-card .iv-fv-sub { max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.iv-short-wrap.over > .iv-short { box-shadow: inset 0 2px 0 var(--blue); }
.iv-git { flex: none; min-width: 14px; text-align: center; font-size: 10.5px; font-weight: 800; font-family: var(--mono); }
.iv-git.gM { color: var(--warn); } .iv-git.gA, .iv-git.gu { color: var(--ok); } .iv-git.gD, .iv-git.gU { color: var(--err); } .iv-git.gR { color: var(--link); }
.iv-git.dot { min-width: 0; width: 6px; height: 6px; margin: 0 4px; border-radius: 50%; background: var(--warn); opacity: .8; }

/* ---------- main ---------- */
.iv-main { flex: 1; display: flex; min-width: 0; min-height: 0; position: relative; }
.iv-col { flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; position: relative; }
.iv-head { display: flex; align-items: center; gap: 10px; height: 52px; padding: 0 16px; border-bottom: 1px solid var(--border); flex: none; }
.iv-head-title { font-weight: 700; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 90px; flex: 0 1 auto; }
.iv-spacer { flex: 1; }
.iv-side-show { position: absolute; top: 10px; left: 10px; z-index: 5; background: var(--card); border: 1px solid var(--border); }
.iv-pill { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; border-radius: 999px; background: var(--panel2); color: var(--dim); font-size: 12px; font-weight: 600; flex: none; white-space: nowrap; }
.iv-pill.shrink { flex: 0 1 auto; min-width: 0; max-width: 300px; } .iv-pill.shrink > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.iv-pill.ok { color: var(--ok); } .iv-pill.warn { color: var(--warn); } .iv-pill.run { color: var(--accent); } .iv-pill.blue { color: var(--link); }
.iv-chip { display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; line-height: 18px; box-sizing: border-box; border-radius: 8px; background: var(--card); border: 1px solid var(--border); color: var(--text); font-size: 13px; font-weight: 600; white-space: nowrap; max-width: 260px; }
.iv-chip:hover { background: var(--hover); }
.iv-seg { display: flex; gap: 4px; padding: 3px; border-radius: 10px; background: var(--panel2); }
.iv-seg button { flex: 1; padding: 6px 4px; border: 0; border-radius: 8px; background: transparent; color: var(--dim); font-size: 13px; font-weight: 600; cursor: pointer; }
.iv-seg button:hover { color: var(--text); } .iv-seg button.on { background: var(--card); color: var(--text); } .iv-seg button.off { opacity: .5; }
.iv-seg.iv-seg3 { display: grid; grid-template-columns: repeat(3, 1fr); }
.iv-seg-note { margin: 6px 2px 0; color: var(--dim); font-size: 12px; line-height: 1.4; overflow-wrap: anywhere; }
.iv-chip > span { overflow: hidden; text-overflow: ellipsis; }
.iv-banner { padding: 8px 16px; background: #1d2a3f; color: var(--link); font-size: 13px; flex: none; }
.iv-banner.err { background: #3a1f1f; color: var(--err); display: flex; align-items: center; gap: 10px; }

.iv-scroll { flex: 1; overflow-y: auto; min-height: 0; padding: 24px 0 16px; }
.iv-stream { width: 100%; max-width: 820px; margin: 0 auto; padding: 0 24px; }
.iv-msg { position: relative; margin: 6px 0 14px; }
.iv-msg.user { display: flex; flex-direction: column; align-items: flex-end; }
.iv-time { margin-top: 4px; font-size: 11.5px; color: var(--faint); font-variant-numeric: tabular-nums; }
.iv-user { background: var(--panel2); border-radius: 16px; padding: 9px 14px; max-width: 80%; white-space: pre-wrap; word-break: break-word; }
.iv-user small { display: block; color: var(--dim); margin-top: 2px; }
.iv-copy { position: absolute; top: -4px; right: -4px; opacity: 0; transition: opacity .12s; background: var(--card); border: 1px solid var(--border); border-radius: 8px; width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; color: var(--dim); }
.iv-msg:hover .iv-copy { opacity: 1; }
.iv-copy:hover { color: var(--text); }
.iv-doc { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; width: 64px; height: 64px; padding: 4px; font-size: 10px; line-height: 1.2; text-align: center; word-break: break-all; overflow: hidden; border-radius: 10px; background: var(--card); }
.iv-thumbs { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.iv-thumb { width: 88px; height: 88px; padding: 0; border: 1px solid var(--border); border-radius: 8px; overflow: hidden; background: var(--code); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }
.iv-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.iv-thumb:hover { border-color: var(--link); }
.iv-filelink { color: var(--link); text-decoration: underline dotted; cursor: pointer; }
.iv-filelink:hover { text-decoration: underline; }
.iv-file-bar { display: flex; gap: 14px; font-size: 12.5px; }
.iv-file-bar a { color: var(--link); text-decoration: none; display: inline-flex; align-items: center; gap: 5px; }
.iv-file-img { width: 100%; height: auto; border-radius: 8px; border: 1px solid var(--border); background: #111; align-self: flex-start; }
.iv-file-doc { flex: 1; min-height: 60vh; width: 100%; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); }
.iv-zoomable { cursor: zoom-in; }
.iv-lightbox { position: fixed; inset: 0; z-index: 90; background: rgba(0,0,0,.92); display: flex; align-items: center; justify-content: center; overflow: hidden; touch-action: none; user-select: none; animation: iv-fade 180ms ease-out; }
.iv-lightbox img { max-width: 100vw; max-height: 100vh; object-fit: contain; transform-origin: center; will-change: transform; }
.iv-docfull { position: fixed; inset: 0; z-index: 90; background: #1a1a1a; animation: iv-fade 180ms ease-out; }
.iv-docfull iframe { width: 100%; height: 100%; border: 0; display: block; }
.iv-lightbox-close { position: absolute; top: 14px; right: 14px; background: rgba(0,0,0,.55); }
.iv-lightbox-bar { position: absolute; bottom: 18px; left: 50%; transform: translateX(-50%); display: flex; gap: 2px; background: rgba(32,32,32,.9); border: 1px solid var(--border); border-radius: 10px; padding: 3px; }
.iv-lightbox-bar button { min-width: 36px; height: 30px; padding: 0 8px; border-radius: 7px; color: var(--text); font-size: 15px; font-variant-numeric: tabular-nums; }
.iv-lightbox-bar button:hover { background: var(--hover); }
.iv-sys { text-align: center; color: var(--faint); font-size: 12px; margin: 10px 0; }
.iv-gen { display: block; max-width: min(100%, 480px); max-height: 480px; border-radius: 10px; margin: 8px 0; }
.iv-think { color: var(--faint); font-style: italic; font-size: 13px; margin: 4px 0 10px; }
.iv-think summary { cursor: pointer; list-style: none; }
.iv-think summary::-webkit-details-marker { display: none; }
.iv-think[open] summary { margin-bottom: 4px; }
.iv-think[open] summary span { display: none; }
.iv-think div { white-space: pre-wrap; }
.iv-working { display: flex; align-items: center; gap: 8px; color: var(--dim); margin: 8px 0; }
.iv-work-time { color: var(--faint); font-size: 12.5px; font-variant-numeric: tabular-nums; }
.iv-dots span { display: inline-block; width: 5px; height: 5px; margin-right: 3px; border-radius: 50%; background: var(--accent); animation: iv-bounce 1.2s infinite ease-in-out; }
.iv-dots span:nth-child(2) { animation-delay: .15s; } .iv-dots span:nth-child(3) { animation-delay: .3s; }
@keyframes iv-bounce { 0%, 60%, 100% { transform: translateY(0); opacity: .5; } 30% { transform: translateY(-4px); opacity: 1; } }
.iv-top-note { text-align: center; color: var(--faint); font-size: 12px; margin: 4px 0 12px; }
.iv-jump { position: absolute; left: 50%; bottom: 150px; transform: translateX(-50%); background: var(--card); border: 1px solid var(--border); border-radius: 999px; padding: 6px 14px; font-size: 12px; font-weight: 600; box-shadow: 0 6px 20px #0008; z-index: 4; }
.iv-jump:hover { background: var(--hover); }

/* ---------- tool block ---------- */
.iv-tools { margin: 4px 0 12px; }
.iv-tools-head { display: inline-flex; align-items: center; gap: 6px; color: var(--dim); padding: 3px 6px 3px 2px; border-radius: 8px; }
.iv-tools-head:hover { color: var(--text); background: var(--hover); }
.iv-chev { transition: transform .12s; flex: none; } .iv-chev.open { transform: rotate(90deg); }
.iv-steps { margin: 6px 0 0 8px; border-left: 1.5px solid var(--border); padding-left: 14px; }
.iv-step { margin: 2px 0; }
.iv-step-head { display: flex; align-items: center; gap: 8px; width: 100%; text-align: left; padding: 4px 6px; border-radius: 8px; color: var(--dim); }
.iv-step-head:hover { background: var(--hover); }
.iv-step-head b { color: var(--text); font-weight: 600; flex: none; }
.iv-step-head .t { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.iv-step-head.file .t { font-family: var(--mono); font-size: 12.5px; }
.iv-took { margin-left: auto; padding-left: 8px; flex: none; font-size: 12px; color: var(--faint); font-variant-numeric: tabular-nums; }
.iv-step-head.err b { color: var(--err); }
.iv-diff { display: inline-flex; border-radius: 6px; overflow: hidden; font-size: 12px; font-weight: 700; flex: none; }
.iv-diff i { font-style: normal; padding: 0 6px; } .iv-diff .a { background: var(--add); color: var(--ok); } .iv-diff .d { background: var(--del); color: var(--err); }
.iv-spin { width: 12px; height: 12px; border: 2px solid var(--border); border-top-color: var(--accent); border-radius: 50%; animation: iv-rot .8s linear infinite; flex: none; }
@keyframes iv-rot { to { transform: rotate(360deg); } }
.iv-detail { margin: 4px 0 8px 26px; }
.iv-pre { position: relative; margin: 6px 0; }
.iv-pre pre { margin: 0; background: var(--code); border: 1px solid var(--border); border-radius: var(--round); padding: 12px 16px; overflow-x: auto; max-height: 360px; overflow-y: auto; font: 12.5px/1.55 var(--mono); white-space: pre; color: #d4d4d4; }
.iv-pre pre.err { color: var(--err); }
.iv-pre .iv-copy { top: 6px; right: 6px; opacity: 0; }
.iv-pre:hover .iv-copy { opacity: 1; }
.iv-pre .lbl { position: absolute; top: 7px; left: 16px; font-size: 11px; color: var(--faint); font-family: var(--sans); pointer-events: none; }
/* label di luar area gulir, supaya isi tidak lewat di belakangnya */
.iv-pre.has-lbl { padding-top: 26px; background: var(--code); border: 1px solid var(--border); border-radius: var(--round); }
.iv-pre.has-lbl pre { padding-top: 2px; border: 0; }

/* ---------- request cards ---------- */
.iv-req { border: 1px solid var(--warn); background: #2a2618; border-radius: 14px; padding: 14px 16px; margin: 10px 0 14px; }
.iv-req h4 { margin: 0 0 6px; color: var(--warn); font-size: 14px; }
.iv-req p { margin: 0 0 8px; }
.iv-req textarea, .iv-req input[type=text] { width: 100%; background: var(--bg); border: 1px solid var(--border); border-radius: 8px; padding: 7px 10px; margin: 6px 0; outline: 0; resize: vertical; }
.iv-req-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top: 8px; }
.iv-btn { padding: 7px 14px; border-radius: 8px; border: 1px solid var(--border); background: var(--card); font-weight: 600; }
.iv-btn:hover { background: var(--hover); }
.iv-btn.primary { background: var(--accent); border-color: var(--accent); color: #1a1a1a; }
.iv-btn.primary:hover { filter: brightness(1.08); }
.iv-btn.ok { background: var(--ok); border-color: var(--ok); color: #0d1f12; }
.iv-btn.danger { color: var(--err); border-color: #5a2a2a; }
.iv-btn:disabled { opacity: .45; }
.iv-opt { display: block; width: 100%; text-align: left; border: 1px solid var(--border); background: var(--card); border-radius: 10px; padding: 9px 12px; margin: 6px 0; }
.iv-opt:hover { background: var(--hover); }
.iv-opt.on { border-color: var(--accent); background: #2b211c; }
.iv-opt small { display: block; color: var(--dim); }
.iv-qhead { font-size: 11px; font-weight: 700; text-transform: uppercase; color: var(--accent); margin-top: 8px; }

/* ---------- composer ---------- */
.iv-compose-wrap { flex: none; padding: 0 24px 16px; }
.iv-compose { width: 100%; max-width: 820px; margin: 0 auto; background: var(--panel2); border: 1px solid var(--border); border-radius: 18px; padding: 10px 12px 8px; transition: border-color .12s; }
.iv-compose:focus-within { border-color: #4d4d4d; }
.iv-compose.drag { border-color: var(--blue); background: #22304a; }
.iv-compose textarea { display: block; width: 100%; background: none; border: 0; outline: 0; resize: none; padding: 4px 4px 8px; max-height: 260px; line-height: 1.55; font-size: 15px; }
.iv-compose-bar { display: flex; align-items: center; gap: 6px; }
.iv-compose-scroll { display: flex; align-items: center; gap: 6px; flex: 1; min-width: 0; overflow-x: auto; padding-bottom: 4px; margin-bottom: -4px; scrollbar-width: thin; scrollbar-color: #3d3d3d transparent; }
.iv-compose-scroll > * { flex: none; }
.iv-compose-bar > .iv-icon-btn, .iv-compose-bar > .iv-send { flex: none; }
.iv-chip.tab { font-variant-numeric: tabular-nums; }
.iv-send { width: 34px; height: 34px; border-radius: 50%; background: var(--accent); color: #1a1a1a; display: inline-flex; align-items: center; justify-content: center; flex: none; }
.iv-send:disabled { opacity: .35; } .iv-send.stop { background: var(--err); }
.iv-hint { text-align: center; font-size: 11.5px; color: var(--faint); margin: 6px 0 0; }
.iv-send-err { display: flex; align-items: flex-start; gap: 8px; margin: 0 0 8px; padding: 8px 10px; border-radius: 10px; background: #3a1d1d; border: 1px solid #7a2e2e; color: #ffb4b4; font-size: 13px; line-height: 1.45; }
.iv-send-err span { flex: 1; }
.iv-send-err button { flex: none; background: none; border: 0; color: inherit; cursor: pointer; padding: 2px; }
.iv-attach-row { display: flex; gap: 8px; flex-wrap: wrap; padding: 2px 2px 8px; }
.iv-thumb { position: relative; } .iv-thumb img { width: 64px; height: 64px; object-fit: cover; border-radius: 10px; display: block; background: var(--card); }
.iv-thumb button { position: absolute; top: -6px; right: -6px; width: 20px; height: 20px; border-radius: 50%; background: var(--err); color: #1a1a1a; display: flex; align-items: center; justify-content: center; }
.iv-dropmask { position: absolute; inset: 0; background: #1a1a1acc; border: 2px dashed var(--blue); border-radius: 14px; margin: 8px; display: flex; align-items: center; justify-content: center; font-size: 16px; font-weight: 700; color: var(--link); z-index: 20; pointer-events: none; }

/* ---------- popover & dialog ---------- */
@keyframes iv-fade { from { opacity: 0; } }
@keyframes iv-pop { from { opacity: 0; transform: scale(.94) translateY(6px); } }
@keyframes iv-toast { from { opacity: 0; transform: translate(-50%, 10px) scale(.96); } }
.iv-scrim { animation: iv-fade .16s ease-out; }
.iv-dialog { animation: iv-pop .22s cubic-bezier(.2,.9,.3,1.15); }
.iv-pop { animation: iv-pop .16s cubic-bezier(.2,.9,.3,1.15); }
.iv-toast { animation: iv-toast .2s cubic-bezier(.2,.9,.3,1.15); }
@media (prefers-reduced-motion: reduce) { .iv-scrim, .iv-dialog, .iv-pop, .iv-toast, .iv-bulk { animation: none; } }
.iv-pop-wrap { position: relative; display: inline-flex; }
.iv-pop { position: absolute; z-index: 30; min-width: 300px; max-width: 380px; background: var(--card); border: 1px solid #3d3d3d; border-radius: 14px; padding: 6px; box-shadow: 0 14px 44px #000a; max-height: 70vh; overflow-y: auto; }
.iv-pop.up { bottom: calc(100% + 8px); left: 0; } .iv-pop.down { top: calc(100% + 8px); left: 0; } .iv-pop.down.right { left: auto; right: 0; }
.iv-ctx { min-width: 230px; }
.iv-pop-title { padding: 8px 10px 4px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .5px; color: var(--faint); }
.iv-pop-item { display: flex; align-items: flex-start; gap: 10px; width: 100%; text-align: left; padding: 8px 10px; border-radius: 9px; }
.iv-pop-item:hover { background: var(--hover); }
.iv-pop-item .n { font-weight: 600; } .iv-pop-item small { display: block; color: var(--dim); font-size: 12px; }
.iv-pop-item .ck { margin-left: auto; color: var(--blue); flex: none; margin-top: 2px; }
.iv-agent-row { display: flex; align-items: center; gap: 6px; } .iv-agent-row .iv-pop-item { flex: 1; min-width: 0; } .iv-agent-row .iv-btn-mini { flex: none; margin-right: 6px; color: var(--err); }
.iv-pop hr { border: 0; border-top: 1px solid var(--border); margin: 6px 4px; }
.iv-seg { display: flex; gap: 4px; padding: 4px 6px 8px; flex-wrap: wrap; }
.iv-seg button { padding: 5px 10px; border-radius: 8px; background: var(--bg); border: 1px solid var(--border); font-size: 12.5px; font-weight: 600; color: var(--dim); }
.iv-seg button.on { background: #2b211c; border-color: var(--accent); color: var(--text); }
.iv-pop input.iv-pop-search { width: calc(100% - 12px); margin: 4px 6px 6px; padding: 7px 10px; background: var(--bg); border: 1px solid var(--border); border-radius: 8px; outline: 0; }
.iv-scrim, .iv-toast { font-size: 14px; line-height: 1.5; font-family: var(--sans); }
.iv-scrim { position: fixed; inset: 0; background: #000a; z-index: 50; display: flex; align-items: center; justify-content: center; padding: 24px; }
.iv-dialog { width: 100%; max-width: 560px; max-height: 88vh; overflow-y: auto; background: var(--panel); border: 1px solid #3d3d3d; border-radius: 18px; box-shadow: 0 24px 80px #000c; }
.iv-dialog-head { display: flex; align-items: center; padding: 16px 20px 8px; }
.iv-dialog-head h3 { margin: 0; font-size: 17px; flex: 1; }
.iv-dialog-body { padding: 4px 20px 20px; }
.iv-sec { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 14px 16px; margin: 10px 0; }
/* Pengaturan: dua kolom di layar lebar, bagian panjang (sumber AI, akun, perangkat) memakai seluruh lebar */
.iv-settings-grid { display: grid; grid-template-columns: 1fr 1fr; column-gap: 14px; align-items: start; }
.iv-settings-grid .iv-sec.full { grid-column: 1 / -1; }
@media (max-width: 860px) { .iv-settings-grid { grid-template-columns: 1fr; } }
.iv-settings-grid .iv-seg.iv-seg3 { grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); }
.iv-acc-list { display: flex; flex-direction: column; gap: 2px; border-radius: 12px; overflow: hidden; }
.iv-acc { display: flex; align-items: center; gap: 12px; padding: 10px 12px; background: var(--panel2); }
.iv-acc-main { flex: 1; min-width: 0; }
.iv-acc-name { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; font-weight: 600; }
.iv-acc-type { padding: 1px 8px; border-radius: 10px; background: var(--card); font-size: 11px; font-weight: 600; color: var(--dim); }
.iv-acc-state { font-size: 12px; font-weight: 600; color: var(--err); } .iv-acc-state.ok { color: var(--ok); }
.iv-acc-sub { margin-top: 2px; font-size: 12px; color: var(--dim); overflow-wrap: anywhere; }
.iv-acc-act { display: flex; align-items: center; gap: 6px; flex: none; }
.iv-acc-ask { font-size: 12.5px; color: var(--dim); }
.iv-acc-flow { margin-top: 12px; padding: 14px; border-radius: 12px; background: var(--bg); border: 1px solid var(--border); }
.iv-acc-flowhead { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 8px; }
.iv-acc-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.iv-acc-grow { flex: 1; min-width: 180px; }
.iv-acc-form { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 12px; margin-bottom: 12px; }
.iv-acc-form label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--dim); }
.iv-acc-form p { grid-column: 1 / -1; margin: 0; }
@media (max-width: 640px) { .iv-acc-form { grid-template-columns: 1fr; } .iv-acc { flex-wrap: wrap; } }
.iv-acc-err { color: var(--err) !important; }
.iv-acc-flow a.iv-btn { display: inline-block; text-decoration: none; color: inherit; }
.iv-acc-flow a.iv-btn.primary { color: #1a1a1a; }
.iv-sec h5 { margin: 0 0 8px; font-size: 11px; text-transform: uppercase; letter-spacing: .6px; color: var(--accent); }
.iv-sec p { margin: 0 0 8px; color: var(--dim); font-size: 13px; }
.iv-line { display: flex; justify-content: space-between; gap: 16px; padding: 3px 0; } .iv-line span:first-child { color: var(--dim); } .iv-line span:last-child { text-align: right; word-break: break-all; }
.iv-bigcode { font: 700 40px/1.2 var(--mono); letter-spacing: 10px; text-align: center; margin: 12px 0; user-select: all; }
.iv-table { width: 100%; border-collapse: collapse; } .iv-table td { padding: 5px 0; } .iv-table td:first-child { color: var(--dim); width: 150px; }
.iv-key { font: 600 11px var(--mono); background: var(--bg); border: 1px solid var(--border); border-bottom-width: 2px; border-radius: 6px; padding: 1px 6px; color: var(--text); margin-right: 3px; }

/* ---------- penggunaan ---------- */
.iv-panel { width: 340px; flex: none; border-left: 1px solid var(--border); background: var(--panel); overflow-y: auto; min-height: 0; padding: 14px 16px 24px; }
.iv-meter { height: 9px; border-radius: 5px; background: #3a3a3a; display: flex; overflow: hidden; }
.iv-meter.plan { background: #0f2747; } .iv-meter.plan i { background: var(--blue); }
.iv-card { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 12px 14px; margin-bottom: 12px; }
.iv-card .row { display: flex; justify-content: space-between; margin-bottom: 8px; } .iv-card .row span:last-child { color: var(--dim); }
.iv-card small { display: block; color: var(--dim); margin-top: 8px; font-size: 12.5px; }
.iv-cat { display: flex; align-items: center; gap: 8px; padding: 3px 0; font-size: 13px; } .iv-cat .n { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .iv-cat .v { color: var(--dim); width: 56px; text-align: right; } .iv-cat .p { color: var(--dim); width: 48px; text-align: right; }
.iv-cat i { width: 10px; height: 10px; border-radius: 50%; flex: none; }

/* ---------- selamat datang / pairing ---------- */
.iv-welcome { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 24px; min-height: 0; overflow-y: auto; }
.iv-welcome h1 { font-size: 30px; margin: 0 0 6px; font-weight: 700; text-align: center; }
.iv-welcome p.sub { color: var(--dim); margin: 0 0 26px; text-align: center; }
.iv-welcome .iv-compose-wrap { width: 100%; padding: 0; }
.iv-welcome-opts { display: flex; gap: 8px; justify-content: center; margin-top: 14px; flex-wrap: wrap; }
.iv-pair { width: 100%; max-width: 440px; background: var(--panel); border: 1px solid var(--border); border-radius: 20px; padding: 28px; }
.iv-pair h2 { margin: 0 0 6px; font-size: 22px; } .iv-pair p { color: var(--dim); margin: 0 0 14px; }
.iv-pair label { display: block; font-size: 12px; font-weight: 700; color: var(--dim); margin: 14px 0 6px; text-transform: uppercase; letter-spacing: .5px; }
.iv-pair input { width: 100%; background: var(--bg); border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px; outline: 0; }
.iv-pair input:focus { border-color: #5a5a5a; }
.iv-pair input.code { font: 700 28px var(--mono); letter-spacing: 10px; text-align: center; }
.iv-pair .err { color: var(--err); margin: 10px 0 0; font-size: 13px; }
.iv-pair code { background: var(--code); padding: 2px 7px; border-radius: 6px; font-family: var(--mono); color: var(--accent); }

.iv-toast { position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); background: var(--card); border: 1px solid #444; border-radius: 12px; padding: 10px 16px; box-shadow: 0 10px 40px #000a; z-index: 80; max-width: 520px; }

/* ---------- markdown ---------- */
.iv-md { word-break: break-word; }
.iv-md > :first-child { margin-top: 0; } .iv-md > :last-child { margin-bottom: 0; }
.iv-md p { margin: .55em 0; font-size: 15px; line-height: 1.65; }
.iv-md h1, .iv-md h2, .iv-md h3, .iv-md h4 { margin: 1.1em 0 .4em; line-height: 1.3; } .iv-md h1 { font-size: 21px; } .iv-md h2 { font-size: 18px; } .iv-md h3 { font-size: 16px; } .iv-md h4 { font-size: 15px; }
.iv-md ul, .iv-md ol { margin: .4em 0; padding-left: 1.5em; } .iv-md li { margin: .2em 0; font-size: 15px; line-height: 1.6; } .iv-md li > p { margin: .2em 0; }
.iv-md a { color: var(--link); text-decoration: none; } .iv-md a:hover { text-decoration: underline; }
.iv-md blockquote { margin: .6em 0; padding: 8px 16px; background: var(--card); border: 1px solid var(--border); border-radius: var(--round); color: var(--dim); }
.iv-md hr { border: 0; border-top: 1px solid var(--border); margin: 1.2em 0; }
.iv-md code { font: 13px var(--mono); background: var(--code); border: 1px solid #2c2c2c; border-radius: 7px; padding: 1px 6px; }
.iv-md .iv-pre code { background: none; border: 0; padding: 0; }
.iv-md .iv-pre pre { padding-top: 30px; }
.iv-md .iv-pre.has-lbl pre { padding-top: 4px; }
.iv-md .iv-pre .lbl { font-size: 11.5px; }
.iv-md .tbl { width: fit-content; max-width: 100%; overflow-x: auto; margin: .8em 0; border: 1px solid var(--border); border-radius: var(--round); }
.iv-md table { border-collapse: separate; border-spacing: 0; font-size: 14px; line-height: 1.55; }
.iv-md th, .iv-md td { padding: 9px 16px; text-align: left; vertical-align: top; } .iv-md td { border-top: 1px solid var(--border); }
.iv-md th { background: var(--panel2); font-weight: 600; } .iv-md tbody tr:hover td { background: #ffffff06; }
.iv-md img { max-width: 100%; border-radius: var(--round); }
.iv-md input[type=checkbox] { margin-right: 6px; }
.hljs-keyword, .hljs-selector-tag, .hljs-literal, .hljs-section, .hljs-link { color: #ff7b72; }
.hljs-string, .hljs-title.class_, .hljs-regexp, .hljs-addition { color: #a5d6ff; }
.hljs-built_in, .hljs-type, .hljs-number, .hljs-attr, .hljs-attribute { color: #79c0ff; }
.hljs-title, .hljs-title.function_, .hljs-name, .hljs-selector-id, .hljs-selector-class { color: #d2a8ff; }
.hljs-comment, .hljs-quote, .hljs-meta { color: #8b949e; font-style: italic; }
.hljs-variable, .hljs-template-variable, .hljs-params, .hljs-symbol, .hljs-bullet { color: #ffa657; }
.hljs-deletion { color: #ffa198; background: #490202; } .hljs-addition { background: #04260f; }
.hljs-path { color: #7ee787; } .hljs-lnum { color: var(--faint); } .hljs-bad { color: var(--err); } .hljs-good { color: var(--ok); }
.hljs-emphasis { font-style: italic; } .hljs-strong { font-weight: 700; }
.iv-dl { white-space: pre; padding: 0 4px; margin: 0 -4px; } .iv-dl.a { background: var(--add); color: #b7f0c8; } .iv-dl.d { background: var(--del); color: #ffc2c2; }

/* ---------- layar browser bersama (/browser) ---------- */
.iv-br { flex: 1; display: flex; flex-direction: column; min-width: 0; height: 100%; background: var(--bg); }
.iv-br-top { display: flex; align-items: center; gap: 8px; padding: 6px 10px; background: var(--panel); border-bottom: 1px solid var(--border); }
.iv-br-tabs { flex: 1; min-width: 0; display: flex; align-items: center; gap: 4px; overflow-x: auto; scrollbar-width: none; }
.iv-br-tab { display: flex; align-items: center; gap: 8px; max-width: 220px; min-width: 90px; padding: 6px 8px 6px 12px; border-radius: 9px; color: var(--dim); cursor: pointer; flex: none; transition: background .12s; }
.iv-br-tab:hover { background: var(--hover); }
.iv-br-tab.on { background: var(--panel2); color: var(--text); }
.iv-br-tab .n { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
.iv-br-tab .x { width: 18px; height: 18px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; color: var(--faint); flex: none; }
.iv-br-tab .x:hover { background: #444; color: var(--text); }
.iv-br-follow { padding: 5px 10px; border-radius: 999px; border: 1px solid var(--border); color: var(--dim); font-size: 12.5px; flex: none; }
.iv-br-follow.on { color: var(--accent); border-color: #5a3d31; }
.iv-br-bar { display: flex; align-items: center; gap: 4px; padding: 6px 10px; border-bottom: 1px solid var(--border); background: var(--panel); }
.iv-br-url { flex: 1; min-width: 0; height: 32px; border-radius: 16px; border: 1px solid var(--border); background: var(--bg); padding: 0 14px; outline: none; font-size: 13.5px; }
.iv-br-url:focus { border-color: var(--blue); }
.iv-br-fps { color: var(--faint); font-size: 11.5px; width: 48px; text-align: right; font-variant-numeric: tabular-nums; }
.iv-br-stage { position: relative; flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; background: #0d0d0d; overflow: hidden; }
.iv-br-canvas { max-width: 100%; max-height: 100%; touch-action: none; cursor: default; background: #fff; box-shadow: 0 0 0 1px #000; }
.iv-br-typer { position: absolute; left: 0; bottom: 0; width: 1px; height: 1px; opacity: 0; border: 0; padding: 0; pointer-events: none; }
.iv-br-note { position: absolute; inset: 0; display: flex; flex-direction: column; gap: 8px; align-items: center; justify-content: center; color: var(--dim); text-align: center; padding: 24px; }
.iv-br-note b { color: var(--err); }

.iv-cbadge { display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; line-height: 18px; box-sizing: border-box; border-radius: 8px; background: var(--card); border: 1px solid var(--border); color: var(--dim); font-size: 13px; font-weight: 600; white-space: nowrap; text-decoration: none; cursor: pointer; transition: border-color .15s, color .15s, background .15s; }
.iv-cbadge:hover { border-color: var(--accent); color: var(--text); background: var(--hover); }
.iv-cbadge.run { color: var(--text); }
.iv-drawer-scrim { position: fixed; inset: 0; z-index: 60; background: rgba(0,0,0,.45); display: flex; justify-content: flex-end; animation: iv-fade 420ms ease-out; }
.iv-drawer-scrim.out { animation: iv-fade-out 240ms ease-in forwards; pointer-events: none; }
.iv-drawer { width: min(440px, calc(100vw - 24px)); height: 100%; display: flex; flex-direction: column; background: var(--panel); border-left: 1px solid var(--border); box-shadow: -12px 0 40px rgba(0,0,0,.35); animation: iv-drawer-in 420ms cubic-bezier(.32,.72,0,1) both; will-change: transform; }
.iv-drawer-scrim.out .iv-drawer { animation: iv-drawer-out 240ms cubic-bezier(.4,0,1,1) forwards; }
.iv-drawer-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 18px 18px 14px; border-bottom: 1px solid var(--border); }
.iv-drawer-head h3 { margin: 0; font-size: 16px; }
.iv-drawer-head small { color: var(--faint); font-size: 12.5px; }
.iv-drawer-body { flex: 1; min-height: 0; overflow-y: auto; padding: 14px 18px 20px; display: flex; flex-direction: column; gap: 10px; }
.iv-shell { border: 1px solid var(--border); background: var(--card); border-radius: 12px; padding: 10px 12px; }
.iv-shell-top { display: flex; align-items: center; gap: 8px; color: var(--dim); font-size: 12.5px; }
.iv-shell-top b { color: var(--text); }
.iv-shell-top code { color: var(--faint); font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; flex: 1; }
.iv-shell pre { margin: 8px 0 0; padding: 8px 10px; border-radius: 8px; background: var(--bg); color: var(--text); font-family: var(--mono, monospace); font-size: 12.5px; white-space: pre-wrap; word-break: break-word; max-height: 220px; overflow: auto; }
.iv-compact { margin: 0 0 8px; padding: 10px 14px; border-radius: 12px; background: var(--card); border: 1px solid var(--border); animation: iv-pop .16s cubic-bezier(.2,.9,.3,1.15); }
.iv-compact-top { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.iv-compact-time { margin-left: auto; color: var(--accent); font-variant-numeric: tabular-nums; font-weight: 700; }
.iv-compact-track { position: relative; height: 5px; margin: 9px 0 7px; border-radius: 999px; background: var(--panel2); overflow: hidden; }
.iv-compact-fill { position: absolute; top: 0; bottom: 0; width: 38%; border-radius: 999px; background: linear-gradient(90deg, transparent, var(--accent), transparent); animation: iv-indet 1.4s ease-in-out infinite; }
.iv-compact small { color: var(--faint); font-size: 12px; }
@keyframes iv-fade-out { to { opacity: 0; } }
@keyframes iv-drawer-in { from { transform: translateX(calc(100% + 8px)); } }
@keyframes iv-drawer-out { to { transform: translateX(calc(100% + 8px)); } }
@keyframes iv-indet { from { left: -40%; } to { left: 102%; } }
@media (prefers-reduced-motion: reduce) { .iv-drawer, .iv-drawer-scrim, .iv-compact-fill { animation-duration: 1ms !important; } }
.iv-search-panel { width: min(880px, 94vw); height: min(86vh, 900px); margin: 6vh auto 0; display: flex; flex-direction: column; background: var(--panel); border: 1px solid var(--border); border-radius: 16px; box-shadow: 0 24px 60px #000a; overflow: hidden; animation: iv-pop .2s cubic-bezier(.2,.9,.3,1.15); }
.iv-search-head { display: flex; align-items: center; gap: 10px; padding: 14px 16px; border-bottom: 1px solid var(--border); color: var(--dim); }
.iv-search-head input { flex: 1; min-width: 0; background: var(--bg); border: 1px solid var(--border); border-radius: 10px; padding: 9px 12px; outline: 0; color: var(--text); font-size: 15px; }
.iv-search-body { flex: 1; min-height: 0; overflow-y: auto; padding: 10px 16px 20px; }
.iv-search-note { color: var(--dim); font-size: 13px; padding: 8px 2px; } .iv-search-note.err { color: var(--err); }
.iv-sr { border: 1px solid var(--border); border-radius: 12px; margin: 10px 0; overflow: hidden; }
.iv-sr-head { display: flex; align-items: center; gap: 10px; padding: 10px 14px; background: var(--card); } .iv-sr-head .t { flex: 1; font-weight: 700; } .iv-sr-head .n { color: var(--accent); font-weight: 700; font-size: 13px; }
.iv-sr-day { display: flex; align-items: center; gap: 8px; width: 100%; text-align: left; padding: 8px 14px; border-top: 1px solid var(--border); color: var(--text); } .iv-sr-day:hover { background: var(--hover); } .iv-sr-day small { margin-left: auto; color: var(--dim); }
.iv-sr-hit { display: block; width: 100%; text-align: left; padding: 8px 14px 9px 36px; border-top: 1px solid var(--border); font-size: 13px; line-height: 1.5; color: var(--dim); } .iv-sr-hit:hover { background: var(--hover); color: var(--text); }
.iv-sr-hit small { display: block; color: var(--faint); font-size: 11.5px; margin-bottom: 2px; } .iv-sr-hit mark { background: #e8a05833; color: var(--text); border-radius: 3px; padding: 0 1px; }
.iv-ph { display: flex; align-items: flex-start; gap: 8px; padding: 10px 8px 10px 14px; margin: 4px 0; border: 1px solid transparent; border-radius: 12px; cursor: pointer; } .iv-ph:hover { background: var(--hover); }
.iv-ph.on { background: var(--panel2); border-color: #4a4a4a; } .iv-ph-main { flex: 1; min-width: 0; }
.iv-ph small { display: block; color: var(--faint); font-size: 12px; } .iv-ph small b { font-weight: 600; color: var(--dim); } .iv-ph small b.draft { color: var(--blue); } .iv-ph small b.old { color: var(--warn); }
.iv-ph p { margin: 3px 0 0; font-size: 14px; line-height: 1.5; white-space: pre-wrap; word-break: break-word; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; } .iv-ph mark { background: #e8a05833; color: var(--text); border-radius: 3px; }
.iv-ph-del { flex: none; min-width: 30px; height: 30px; padding: 0 7px; border-radius: 8px; color: var(--faint); font-size: 12px; font-weight: 600; } .iv-ph-del:hover { background: var(--hover); color: var(--text); } .iv-ph-del.ask { color: var(--err); }
.iv-ph-foot { padding: 9px 16px; border-top: 1px solid var(--border); color: var(--faint); font-size: 12px; }
.iv-search-adv { display: flex; align-items: center; gap: 6px; margin: -2px 12px 8px; padding: 4px 6px; color: var(--dim); font-size: 12.5px; border-radius: 6px; } .iv-search-adv:hover { color: var(--text); background: var(--hover); }
.iv-jump-hl { animation: iv-jump-hl 2.4s ease-out; border-radius: 10px; }
@keyframes iv-jump-hl { 0%, 30% { background: #e8a0582e; box-shadow: 0 0 0 6px #e8a0582e; } 100% { background: transparent; box-shadow: 0 0 0 6px transparent; } }
.iv-agent-body { display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; }
.iv-agent-body .iv-md p, .iv-agent-body .iv-md li { font-size: 12.5px; line-height: 1.55; }
.iv-agent-body .iv-md h1, .iv-agent-body .iv-md h2, .iv-agent-body .iv-md h3, .iv-agent-body .iv-md h4 { font-size: 13.5px; }
.iv-agent-body .iv-md table { font-size: 12px; } .iv-agent-body .iv-md code { font-size: 11.5px; }
.iv-agent-body .iv-user { font-size: 12.5px; line-height: 1.5; max-width: 100%; padding: 8px 12px; }
.iv-agent-body .iv-msg { margin: 4px 0 10px; }
.iv-agent-body .iv-tools { font-size: 12px; margin: 2px 0 8px; }
.iv-agent-body .iv-working { font-size: 12px; }
.iv-drawer.wide { width: min(680px, calc(100vw - 24px)); }
.iv-drawer.half { width: min(max(50vw, 560px), calc(100vw - 24px)); }
.iv-drawer-actions { display: flex; align-items: center; gap: 8px; flex: none; }
.iv-drawer.browser { width: min(max(62vw, 640px), calc(100vw - 24px)); transition: width .28s cubic-bezier(.32,.72,0,1); }
.iv-drawer.browser.full { width: 100vw; border-left: 0; }
.iv-drawer.browser .iv-drawer-head { padding: 10px 14px; align-items: center; }
.iv-drawer.browser .iv-drawer-body { padding: 0; overflow: hidden; gap: 0; }
.iv-wrap .iv-pre pre { white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; overflow-x: hidden; max-height: 42vh; }
.iv-wait { display: flex; align-items: center; gap: 8px; color: var(--faint); font-size: 13px; margin-top: 6px; }
.iv-seg-dot { display: inline-block; width: 6px; height: 6px; margin-left: 6px; border-radius: 50%; background: var(--ok); vertical-align: middle; }
.iv-apply { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 8px 0 4px; padding: 10px 12px; border-radius: 12px; background: #2b211c; border: 1px solid var(--accent); font-size: 12.5px; color: var(--dim); }
.iv-apply .iv-btn { flex: none; }
.iv-cred { display: flex; flex-direction: column; gap: 10px; max-width: 760px; margin: 0 auto; padding-top: 8px; }
.iv-cred-hint { margin: 0; color: var(--dim); font-size: 13px; line-height: 1.55; }
.iv-cred-hint code, .iv-cred-var, .iv-cred-chips code { font-family: var(--mono); font-size: 12px; }
.iv-cred-label { margin-top: 6px; color: var(--faint); font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; }
.iv-cred-presets { display: flex; align-items: center; gap: 6px; color: var(--faint); font-size: 12.5px; }
.iv-cred-row { display: flex; align-items: center; gap: 8px; }
.iv-cred-key { width: 150px; flex: none; font-family: var(--mono); font-size: 12.5px; }
.iv-cred-val { flex: 1; min-width: 0; }
.iv-cred-var { flex: 0 1 230px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--link); }
.iv-cred-actions { display: flex; gap: 8px; margin-top: 4px; }
.iv-cred-reveal, .iv-cred-reveal-form { display: flex; max-width: 760px; margin: 0 auto; padding-top: 8px; }
.iv-cred-reveal { align-items: center; justify-content: flex-end; gap: 8px; }
.iv-cred-reveal-form { flex-direction: column; gap: 8px; padding: 12px; margin-top: 8px; border: 1px solid var(--border); border-radius: 10px; background: var(--panel2); }
.iv-cred-use { margin-top: 14px; padding-top: 6px; border-top: 1px solid var(--border); display: flex; flex-direction: column; gap: 8px; }
.iv-cred-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.iv-cred-check { width: 15px; height: 15px; flex: none; border: 1.5px solid var(--faint); border-radius: 4px; display: inline-flex; align-items: center; justify-content: center; color: transparent; opacity: 0; transition: opacity .12s; }
.iv-tree-row:hover .iv-cred-check, .iv-tree.picking .iv-cred-check { opacity: 1; } .iv-cred-check.on { background: var(--accent); border-color: var(--accent); color: #1a1a1a; opacity: 1; }
.iv-tree-row.sel { background: var(--hover); } .iv-tree-row.dragging { opacity: .4; }
.iv-cred-folder { border-radius: 8px; } .iv-cred-folder.drop { background: #d977571f; outline: 1.5px dashed var(--accent); outline-offset: -2px; }
.iv-cred-folder-del { flex: none; width: 22px; height: 22px; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; color: var(--faint); opacity: 0; } .iv-cred-folder-del:hover { color: var(--err); background: var(--hover); }
.iv-tree-row:hover .iv-cred-folder-del { opacity: 1; }
.iv-cred-bulk { display: flex; align-items: center; gap: 6px; margin: 0 8px 6px; padding: 6px 8px; border: 1px solid var(--border); border-radius: 10px; background: var(--card); font-size: 12px; color: var(--dim); } .iv-cred-bulk span { flex: 1; min-width: 0; }
.iv-cred-ghost { position: fixed; top: -100px; left: -100px; padding: 6px 12px; border-radius: 8px; background: var(--accent); color: #1a1a1a; font: 700 13px sans-serif; }
.iv-cred-search { display: flex; align-items: center; gap: 6px; margin: 0 8px 6px; padding: 0 6px 0 10px; height: 32px; border: 1px solid var(--border); border-radius: 9px; background: var(--panel2); color: var(--faint); }
.iv-cred-search input { flex: 1; min-width: 0; height: 100%; border: 0; outline: 0; background: transparent; color: var(--text); font-size: 13px; }
.iv-cred-search-head { margin: 0 0 0 auto; width: min(280px, 40vw); }
.iv-totp-list { max-width: 760px; margin: 0 auto; display: flex; flex-direction: column; gap: 8px; }
.iv-cred-global { max-width: 980px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }
.iv-cred-global-group { border: 1px solid var(--border); border-radius: 12px; background: var(--card); overflow: hidden; }
.iv-cred-global-head { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--border); }
.iv-cred-global-head b { font-size: 14px; }
.iv-cred-global-row { display: flex; align-items: center; gap: 10px; padding: 8px 14px; border-top: 1px solid var(--border); }
.iv-cred-global-row:first-of-type { border-top: 0; }
.iv-cred-global-key { flex: none; width: 130px; font-family: var(--mono); font-size: 12px; color: var(--dim); }
.iv-cred-global-val { flex: 1; min-width: 0; font-family: var(--mono); font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.iv-totp-row { display: flex; align-items: center; gap: 12px; min-height: 56px; padding: 0 10px 0 14px; border: 1px solid var(--border); border-radius: 10px; background: var(--card); cursor: pointer; }
.iv-totp-row:hover { background: var(--hover); }
.iv-totp-row-name { flex: 1; min-width: 0; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.iv-totp-row-code { flex: none; font-family: var(--mono); font-size: 18px; font-weight: 800; letter-spacing: 1px; color: var(--accent); font-variant-numeric: tabular-nums; } .iv-totp-row-code.low { color: var(--err); } .iv-totp-row-code.bad { font-size: 12px; font-weight: 500; letter-spacing: 0; color: var(--err); }
.iv-totp-row-left { flex: none; width: 34px; text-align: right; font-size: 12px; color: var(--faint); font-variant-numeric: tabular-nums; } .iv-totp-row-left.low { color: var(--err); }
.iv-totp-card { display: flex; align-items: center; gap: 16px; padding: 14px 16px; border: 1px solid var(--border); border-radius: 12px; background: var(--card); max-width: 760px; margin: 0 auto 4px; box-sizing: border-box; }
.iv-totp-code { font-family: var(--mono); font-size: 32px; font-weight: 800; letter-spacing: 2px; color: var(--accent); font-variant-numeric: tabular-nums; } .iv-totp-code.low { color: var(--err); }
.iv-totp-meta { flex: 1; min-width: 80px; display: flex; flex-direction: column; gap: 6px; color: var(--dim); font-size: 12px; }
.iv-totp-bar { height: 5px; border-radius: 3px; background: var(--border); overflow: hidden; } .iv-totp-bar span { display: block; height: 100%; background: var(--accent); transition: width 1s linear; } .iv-totp-bar span.low { background: var(--err); }
.iv-cred-sync-row { display: flex; align-items: center; gap: 8px; min-height: 30px; }
.iv-cred-sync-path { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
.iv-cred-picker { display: flex; flex-direction: column; gap: 6px; padding: 8px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); }
.iv-cred-crumbs { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; font-size: 12.5px; }
.iv-cred-crumb { padding: 2px 5px; border-radius: 6px; color: var(--link); font-weight: 600; } .iv-cred-crumb:disabled { color: var(--text); }
.iv-cred-crumb:not(:disabled):hover { background: var(--hover); }
.iv-cred-crumb-sep { color: var(--faint); }
.iv-cred-picker-list { max-height: 260px; overflow-y: auto; }
.iv-cred-folder { margin-top: 6px; }
.iv-cred-import { display: flex; flex-direction: column; gap: 10px; }
.iv-cred-import .iv-cred-hint, .iv-cred-import .iv-cred-label { margin: 0; }
.iv-cred-drop { display: flex; align-items: center; justify-content: center; gap: 10px; min-height: 64px; padding: 10px 14px; border: 1.5px dashed var(--border); border-radius: 10px; color: var(--dim); font-weight: 600; } .iv-cred-drop span { min-width: 0; overflow-wrap: anywhere; }
.iv-cred-drop:hover, .iv-cred-drop.over { border-color: var(--accent); color: var(--text); background: var(--hover); }
.iv-cred-import-list { max-height: 260px; overflow-y: auto; border: 1px solid var(--border); border-radius: 10px; background: var(--card); }
.iv-cred-import-list > div { padding: 8px 12px; border-top: 1px solid var(--border); } .iv-cred-import-list > div:first-child { border-top: 0; }
.iv-cred-import-list b { display: block; font-size: 13.5px; } .iv-cred-import-list span { font-family: var(--mono); font-size: 12px; color: var(--dim); overflow-wrap: anywhere; }
.iv-cred-code { margin: 0; padding: 10px 12px; border-radius: 8px; background: var(--code); color: var(--dim); font-family: var(--mono); font-size: 12px; overflow-x: auto; }
`
