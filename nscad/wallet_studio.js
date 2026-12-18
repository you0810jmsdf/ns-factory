// 財布の型紙づくりの画面：① ひな形 → ② 大きさ → ③ パーツ → ④ パーツごとの革と色 → ⑤ パーツごとの厚み → ⑥ 立体で開け閉め → ⑦ 型紙。
// 形の計算は wallet_bifold.js、描くのは wallet_gl.js。この画面は入れ物（root）の中だけに作る。
import { bifoldParams, bifoldParts, bifoldChecks, bifoldMesh, fitSpine, bifoldSection } from './wallet_bifold.js';
import { createWalletRenderer, WALLET_MATERIALS } from './wallet_gl.js';
import { buildBifoldPatternDoc, buildGatePatternDoc, buildTriPatternDoc, buildNpadPatternDoc } from './wallet_pattern.js';
import { gateParams, gateParts, gateMesh, GATE_SIZE } from './cardcase_gate.js';
import { triParams, triParts, triMesh, TRI_SIZE } from './cardcase_tri.js';
import { npadParams, npadParts, npadMesh, NPAD_SIZE, npadDefaults } from './npad.js';
import { coinboxParams, coinboxParts, coinboxMesh, coinboxSizeFields, buildCoinboxPatternDoc } from './coinbox_refill.js';
import { ncaseParams, ncaseParts, ncaseMesh, ncaseSizeFields, buildNcasePatternDoc } from './ncase.js';
import { nthroughParams, nthroughParts, nthroughMesh, nthroughSizeFields, buildNthroughPatternDoc } from './nthrough.js';
import { nclassicParams, nclassicParts, nclassicMesh, nclassicSizeFields, buildNclassicPatternDoc } from './nclassic.js';
import { nwalletParams, nwalletParts, nwalletMesh, nwalletSizeFields, buildNwalletPatternDoc } from './nwallet.js';

/** お客様用の色えらび（color.html）にもあるひな形（id は color_view.js の COLOR_MODELS と同じ・2026-12-18 事業主決定A「財布の画面に入口を置く」） */
export const WS_COLOR_SIM_IDS = ['coinbox-refill', 'npad-micro5', 'ncase2', 'nthrough-mini6', 'nwallet-micro5', 'nclassic-a6', 'nclassic-mini6', 'card4-coin', 'card4-box', 'card4', 'gate-card6', 'tri-card3'];
/** 色えらびを開く URL（無いひな形は null）。公開中のページなら同じ場所の color.html、手元のファイルで開いているときは公開中の色えらび */
export function wsColorUrl(tplId, loc) {
  if (!WS_COLOR_SIM_IDS.includes(tplId)) return null;
  const q = 'color.html?m=' + encodeURIComponent(tplId);
  return loc && /^https?:$/.test(loc.protocol) ? q : 'https://you0810jmsdf.github.io/ns-factory/nscad/' + q;
}
/* N シリーズを同じ仕組みで動かす（2026-12-18 事業主「寸法は変更できるように作り込んでいるか？型紙にへんかんできるようにしているか？」）。
 *  params／parts／mesh は各部品の書き出しそのまま。fields＝寸法欄の一覧（[{key,label,min,max,step,note}]）、pattern＝型紙を作る関数。無いものは null（欄・型紙は「準備中」）。
 *  preset は判型の違い（N-Classic の A6／mini6）。 */
export const WS_GEN = {
  'coinbox-refill': { params: coinboxParams, parts: coinboxParts, mesh: coinboxMesh, fields: coinboxSizeFields, pattern: buildCoinboxPatternDoc },
  'ncase2': { params: ncaseParams, parts: ncaseParts, mesh: ncaseMesh, fields: ncaseSizeFields, pattern: buildNcasePatternDoc },
  'nthrough-mini6': { params: nthroughParams, parts: nthroughParts, mesh: nthroughMesh, fields: nthroughSizeFields, pattern: buildNthroughPatternDoc },
  'nclassic-a6': { params: nclassicParams, parts: nclassicParts, mesh: nclassicMesh, fields: nclassicSizeFields, pattern: buildNclassicPatternDoc, preset: { size: 'a6' } },
  'nclassic-mini6': { params: nclassicParams, parts: nclassicParts, mesh: nclassicMesh, fields: nclassicSizeFields, pattern: buildNclassicPatternDoc, preset: { size: 'mini6' } },
  'nwallet-micro5': { params: nwalletParams, parts: nwalletParts, mesh: nwalletMesh, fields: nwalletSizeFields, pattern: buildNwalletPatternDoc },
};

export const WS_TEMPLATES = [
  { id: 'card4-coin', name: '二つ折り：カード4段＋小銭入れ', note: '手本：N\'s factory のハーフウォレット', set: { slots: 4, coin: true, coinType: 'flap' } },
  { id: 'card3-coin', name: '二つ折り：カード3段＋小銭入れ', note: 'カードを減らして薄く', set: { slots: 3, coin: true, coinType: 'flap' } },
  { id: 'card4-box', name: '二つ折り：カード4段＋箱型の小銭入れ', note: 'コインボックスリフィルと同じ作り。縦・横を選べる', set: { slots: 4, coin: true, coinType: 'box' } },
  { id: 'card4', name: '二つ折り：カード4段（小銭入れなし）', note: '右の面は札入れだけ', set: { slots: 4, coin: false } },
  { id: 'gate-card6', kind: 'gate', name: '観音開きのカード入れ（4面）', note: '名刺の窓6つ・紙の窓1つ・パスポート2冊。立体・革の色・型紙まで（面の幅と高さを変えられる）', set: {} },
  { id: 'tri-card3', kind: 'tri', name: '三つ折りのカード入れ（3 面）', note: 'カード 3 枚（左右は窓付き・真ん中は IC）・ベルトとホック。立体・革の色・型紙まで（面の幅と高さを変えられる）', set: {} },
  { id: 'npad-micro5', kind: 'npad', name: 'N-Pad（Micro5 のシステム手帳）', note: 'フラップ・リング・ペン差し（外側／内側／なし）。立体と PNG まで（型紙は準備中）', set: {} },
  { id: 'coinbox-refill', kind: 'coinbox', name: 'N-Coin（コインボックスリフィル・Micro5・BOX 型）', note: '本体（底・背・ふた）・前板（リング穴の帯つき）・左右のマチ・ホック 2 つ。立体・革の色・寸法・型紙まで', set: {} },
  { id: 'ncase2', kind: 'gen', name: 'N-case2（ラウンドジップ・Micro5）', note: '表革・内装・マチ（ファスナー）。立体・革の色・寸法・型紙まで', set: {} },
  { id: 'nthrough-mini6', kind: 'gen', name: 'N-through（mini6・窓つき）', note: '表革・内装・窓の透明シート。立体・革の色・寸法・型紙まで', set: {} },
  { id: 'nclassic-a6', kind: 'gen', name: 'N-Classic（A6）', note: '表革・内装・ポケット・スポンジの芯材 3 mm。立体・革の色・寸法・型紙まで', set: {} },
  { id: 'nclassic-mini6', kind: 'gen', name: 'N-Classic（mini6）', note: '表革・内装・ポケット・スポンジの芯材 3 mm。立体・革の色・寸法・型紙まで', set: {} },
  { id: 'nwallet-micro5', kind: 'gen', name: 'N-wallet（Micro5・フラップ）', note: '表革・内装・ホック。立体・革の色・寸法・型紙まで', set: {} },
];
const CSS = `
.ws{display:flex;height:100%;min-height:560px;background:#16171a;color:#e8e4dc;font:13px/1.5 system-ui,'Yu Gothic UI',sans-serif}
.ws *{box-sizing:border-box}
.ws-steps{width:400px;flex:none;overflow-y:auto;overflow-x:hidden;padding:10px 12px;border-right:1px solid #2c2d31;background:#1c1d21}
.ws-step{margin:0 0 12px;padding:10px;border:1px solid #2f3035;border-radius:10px;background:#212226}
.ws-step h3{margin:0 0 8px;font-size:14px;color:#e2c48e;font-weight:700}
.ws-step h3 small{color:#9a958c;font-weight:400;margin-left:6px}
.ws-tpl{display:block;width:100%;text-align:left;margin:0 0 6px;padding:7px 9px;border:1px solid #3a3b40;border-radius:8px;background:#26272c;color:#e8e4dc;cursor:pointer;height:auto}
.ws-tpl b{display:block;font-size:13px}.ws-tpl span{color:#9a958c;font-size:12px}
.ws-tpl.on{border-color:#c9a96e;background:#2f2a20}
.ws-row{display:flex;align-items:center;gap:8px;margin:4px 0}
.ws-row label{flex:1;color:#cfc9bf;min-width:0}.ws-row select{max-width:62%}
.ws-row input[type=number]{width:74px;padding:3px 5px;background:#111;color:#eee;border:1px solid #444;border-radius:5px}
.ws-row select{padding:3px;background:#111;color:#eee;border:1px solid #444;border-radius:5px}
.ws-note{color:#9a958c;font-size:12px;margin:2px 0 0}
.ws-parts{width:100%;border-collapse:collapse;table-layout:fixed}.ws-parts td:first-child{width:38px}.ws-parts td:last-child{width:96px}
.ws-parts td{padding:4px 3px;border-bottom:1px solid #2c2d31;vertical-align:middle}
.ws-parts tr{cursor:pointer}.ws-parts tr.on td{background:#2f2a20}
.ws-parts tr:hover td{background:#2a2b30}
.ws-sw{width:30px;height:22px;border-radius:4px;background:#555 center/cover;border:1px solid #000}
.ws-parts input{width:56px;padding:2px 4px;background:#111;color:#eee;border:1px solid #444;border-radius:5px}
.ws-pick{margin-top:8px;padding:8px;border:1px solid #c9a96e;border-radius:8px;background:#1a1914}
.ws-pick input[type=search]{width:100%;padding:4px 6px;margin:0 0 6px;background:#111;color:#eee;border:1px solid #444;border-radius:5px}
.ws-grid{display:grid;grid-template-columns:repeat(6,1fr);gap:4px;max-height:220px;overflow:auto}
.ws-grid button{aspect-ratio:1;padding:0;border:2px solid transparent;border-radius:5px;background:#333 center/cover;cursor:pointer;height:auto;min-height:0}
.ws-grid button.on{border-color:#e2c48e}
.ws-btn{padding:5px 10px;border:1px solid #555;border-radius:6px;background:#2a2b30;color:#eee;cursor:pointer;height:auto}
.ws-btn.main{background:#c9a96e;color:#1a1a1a;border-color:#c9a96e;font-weight:700}
.ws-btn:disabled{opacity:.45;cursor:default}
a.ws-btn{display:inline-block;text-decoration:none}
.ws-view{flex:1;display:flex;flex-direction:column;min-width:0}
.ws-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:8px 10px;border-bottom:1px solid #2c2d31}
.ws-bar input[type=range]{width:180px}
.ws-cv{flex:1;position:relative;min-height:300px}
.ws-cv canvas{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:grab}
.ws-tip{position:absolute;left:10px;bottom:8px;color:#9a958c;font-size:12px;pointer-events:none}
.ws-info{padding:8px 12px;border-top:1px solid #2c2d31;display:flex;flex-wrap:wrap;gap:6px 16px}
.ws-info span b{color:#e2c48e}
.ws-sec{position:absolute;inset:0;overflow:auto;background:#f7f4ee;color:#222;padding:14px 18px;z-index:2}
.ws-sec h4{margin:0 0 4px;font-size:15px}.ws-sec p{margin:2px 0 8px;color:#555;font-size:12.5px}
.ws-sec table{border-collapse:collapse;margin-top:8px;font-size:12.5px}.ws-sec td,.ws-sec th{border:1px solid #ccc;padding:3px 8px;text-align:right}.ws-sec th{background:#eee}
.ws-sec tr.cur td{background:#fff3cf;font-weight:700}
.ws-ok{color:#8fd19e}.ws-ng{color:#ff8a7a}.ws-warn{color:#f0c674}
`;

/**
 * root：入れ物の要素。opts.textures：革の質感の一覧（data/textures.json の textures）。opts.base：画像のある所（'./' など）。
 * opts.stitchColors：糸の色の一覧（{ jp, label, hex }）。opts.isOwner()：オーナーか（N-Pad の型紙はオーナーだけ）。opts.onPattern(state)：⑦ を押したとき（無ければボタンは準備中）。
 */
export function createWalletStudio(root, opts = {}) {
  const doc = root.ownerDocument, el = (tag, attrs = {}, ...kids) => { const e = doc.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v; else if (k.startsWith('on')) e[k] = v; else e.setAttribute(k, v); } for (const c of kids) e.append(c); return e; };
  const textures = opts.textures || [], base = opts.base || './', stitchColors = (opts.stitchColors || []).filter(c => c.hex);
  const defTex = textures.find(t => t.id === 'kw163434683') ? 'kw163434683' : (textures[0] && textures[0].id);
  const state = { tpl: WS_TEMPLATES[0].id, params: { panelW: 93.5, height: 100, spineOut: 28, corner: 5, bulgeTop: 0, bulgeBottom: 0, bulgeSide: 0, spineBlend: 40, coinType: 'flap', boxDir: 'v', boxDepth: 12, slots: 4, coin: true, cards: true }, gate: { panelW: 105, height: 141 }, tri: { W: 70, height: 95 }, gen: {}, npad: { penHolder: 'out', ...Object.fromEntries(Object.keys(NPAD_SIZE).map(k => [k, npadDefaults()[k]])) }   /* 大きさの欄に初めから手本の数字を出す（無いと欄が空になる） */, thick: {}, leather: {}, thread: '#F0EADE', theta: 45, selected: null, cam: { yaw: 0.2, pitch: 0.75, fit: 0.8, fov: 0.5 } };
  if (!doc.getElementById('ws-css')) doc.head.append(el('style', { id: 'ws-css' }, CSS));

  /* ---- 左：手順 ---- */
  const tplBox = el('div'), sizeBox = el('div'), partsBox = el('div'), listBox = el('div'), pickBox = el('div'), patBox = el('div');
  const step = (n, title, sub, body) => el('section', { class: 'ws-step' }, el('h3', {}, `${n} ${title}`, el('small', {}, sub)), body);
  const steps = el('aside', { class: 'ws-steps' },
    step('①', 'ひな形を選ぶ', '作りの土台', tplBox),
    step('②', '大きさを決める', 'mm', sizeBox),
    step('③', 'パーツを決める', 'カードの段数・小銭入れ', partsBox),
    step('④⑤', 'パーツごとの革・色と厚み', '行か立体のパーツを押す', el('div', {}, listBox, pickBox)),
    step('⑦', '型紙を描く', '縫い穴つき', patBox));
  /* ---- 右：立体 ---- */
  const cv = el('canvas'), range = el('input', { type: 'range', min: '0', max: '180', value: String(state.theta) }), info = el('div', { class: 'ws-info' });
  const view = (label, th, cam, key) => el('button', { class: 'ws-btn', 'data-ws': 'view-' + key, onclick: () => { state.theta = th; range.value = String(th); state.cam = { ...state.cam, ...cam, fit: (isGate() || isTri()) && th === 0 ? 1.05 : cam.fit }; redraw(); } }, label);   /* 観音開き・三つ折りは見開きが横に長いので、平らのときは引いて映す */
  const bar = el('div', { class: 'ws-bar' }, el('b', { style: 'color:#e2c48e' }, '⑥ 立体で開け閉め'), ' 開き', range,
    view('開いた', 45, { yaw: 0.2, pitch: 0.75, fit: 0.8 }, 'open'), view('平ら', 0, { yaw: 0, pitch: 1.0, fit: 0.74 }, 'flat'), view('閉じた', 180, { yaw: -0.65, pitch: 0.5, fit: 0.95 }, 'closed'), view('背の側', 180, { yaw: -2.35, pitch: 0.42, fit: 0.95 }, 'back'));   /* data-ws＝画面内チュートリアル（やってみせる）の台本が押す目印 */
  const secBox = el('div', { class: 'ws-sec', style: 'display:none' }), ovBox = secBox;
  const secBtn = el('button', { class: 'ws-btn', 'data-ws': 'section', onclick: () => showOverlay(state.overlay === 'section' ? null : 'section') }, '断面図');
  const pngBtn = el('button', { class: 'ws-btn', 'data-ws': 'png', title: '今の立体を PNG で保存します（下に寸法と革の名前を書き込みます）', onclick: () => savePng() }, 'PNG で保存');
  const penView = view('ペンの側', 180, { yaw: 1.05, pitch: 0.38, fit: 0.95 }, 'pen');   /* N-Pad：小口の側から、ペンが本体の上から出る所が見える向き */
  bar.append(penView, secBtn, pngBtn);
  function showOverlay(kind) { state.overlay = kind; state.section = kind === 'section'; secBtn.classList.toggle('main', kind === 'section'); secBox.style.display = kind ? 'block' : 'none'; if (kind === 'section') renderSection(); if (kind === 'pattern') renderPattern(); }
  const cvBox = el('div', { class: 'ws-cv' }, cv, secBox, el('div', { class: 'ws-tip' }, 'ドラッグで回す・ホイールで寄る・パーツを押すと革と厚みを選べる'));
  root.innerHTML = ''; root.append(el('div', { class: 'ws' }, steps, el('div', { class: 'ws-view' }, bar, cvBox, info)));
  const R = createWalletRenderer(cv);
  if (!R) { cvBox.append(el('p', { style: 'padding:20px' }, 'この端末では立体を表示できません（WebGL2 が使えません）')); }

  /* ---- 画像 ---- */
  const imgs = new Map();
  const texOf = id => textures.find(t => t.id === id);
  const loadImg = id => { if (imgs.has(id)) return imgs.get(id); const t = texOf(id); const pr = new Promise(res => { if (!t) return res(null); const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = base + t.file; }); imgs.set(id, pr); return pr; };
  const texUrl = id => { const t = texOf(id); return t ? base + t.file : ''; };
  const leatherOf = key => state.leather[key] || defTex;
  /* ひな形の作り：gate＝観音開きのカード入れ（cardcase_gate.js）、それ以外は二つ折り財布（wallet_bifold.js） */
  const isGate = () => (WS_TEMPLATES.find(t => t.id === state.tpl) || {}).kind === 'gate';
  const isTri = () => (WS_TEMPLATES.find(t => t.id === state.tpl) || {}).kind === 'tri';   /* 三つ折りのカード入れ（cardcase_tri.js）・自分の大きさ（state.tri：面の幅と高さ）と厚みだけ */
  const triIn = () => ({ ...state.tri, ...state.thick });
  const isNpad = () => (WS_TEMPLATES.find(t => t.id === state.tpl) || {}).kind === 'npad';   /* N-Pad（npad.js）。型紙は wallet_pattern.js の buildNpadPatternDoc（手本：N-Pad W の 11 枚） */
  const npadIn = () => ({ ...state.npad, ...state.thick });
  const isCoinbox = () => (WS_TEMPLATES.find(t => t.id === state.tpl) || {}).kind === 'coinbox';   /* コインボックスリフィル（coinbox_refill.js）・大きさは手本のまま、厚みだけ */
  const genOf = () => WS_GEN[state.tpl] || null;
  const isGen = () => (WS_TEMPLATES.find(t => t.id === state.tpl) || {}).kind === 'gen';   /* N シリーズ（WS_GEN）：寸法は state.gen[ひな形]（変えたものだけ）＋判型＋厚み */
  const genIn = () => ({ ...((genOf() || {}).preset || {}), ...(state.gen[state.tpl] || {}), ...state.thick });
  const cbIn = () => genIn();
  const partsOf = () => isGen() ? genOf().parts(genIn()) : isCoinbox() ? coinboxParts() : isNpad() ? npadParts(npadIn()) : isTri() ? triParts() : isGate() ? gateParts() : bifoldParts(state.params);
  const gateIn = () => ({ ...state.gate, ...state.thick });   /* 観音開きは自分の大きさ（state.gate）と厚みだけ（財布の大きさを混ぜない） */
  const paramsOf = input => isGen() ? genOf().params(genIn()) : isCoinbox() ? coinboxParams(cbIn()) : isNpad() ? npadParams(npadIn()) : isTri() ? triParams(triIn()) : isGate() ? gateParams(gateIn()) : bifoldParams(input);
  const meshOf = (input, th) => isGen() ? genOf().mesh(genIn(), th) : isCoinbox() ? coinboxMesh(cbIn(), th) : isNpad() ? npadMesh(npadIn(), th) : isTri() ? triMesh(triIn(), th) : isGate() ? gateMesh(gateIn(), th) : bifoldMesh(input, th);

  /* ---- ① ひな形 ---- */
  function buildTemplates() {
    tplBox.innerHTML = '';
    for (const t of WS_TEMPLATES) tplBox.append(el('button', { class: 'ws-tpl' + (state.tpl === t.id ? ' on' : ''), 'data-ws': 'tpl-' + t.id, onclick: () => { state.tpl = t.id; Object.assign(state.params, t.set); state.selected = null; buildAll(); } }, el('b', {}, t.name), el('span', {}, t.note)));
    const cu = wsColorUrl(state.tpl, doc.defaultView && doc.defaultView.location);   /* お客様用の色えらびの入口（2026-12-18 事業主決定A） */
    if (cu) tplBox.append(el('div', { class: 'ws-row' }, el('a', { class: 'ws-btn', 'data-ws': 'colorSim', href: cu, target: '_blank', rel: 'noopener' }, 'お客様用の色えらびを開く')), el('p', { class: 'ws-note' }, 'お客様に見せる色えらび（見るだけ・相談のボタンは出ません）を新しいタブで開きます'));
  }
  /* ---- ② 大きさ ---- */
  const num = (label, key, min, max, stepv, obj = state.params, note) => {
    const inp = el('input', { type: 'number', 'data-ws': key, min: String(min), max: String(max), step: String(stepv), value: String(obj[key]) });
    inp.onchange = () => { const v = Number(inp.value); if (!(v >= min && v <= max)) { inp.value = String(obj[key]); return; } obj[key] = v;
      if (obj === state.gate) { state.cam = { ...state.cam, fit: 0 }; recenter = true; }   /* 観音開き：大きさを変えたら自動で引かない（引くと大きくしても同じ大きさに見える・事業主 2026-12-16「最初だけ図が変化して、それ以降変わらない」）。距離はそのまま・中心だけ合わせる */
      if (obj === state.tri) { state.cam = { ...state.cam, fit: 0 }; recenter = true; }   /* 三つ折りも同じ（大きさを変えたら引かない・中心だけ合わせる） */
      buildAll(); const again = sizeBox.querySelector(`[data-ws="${key}"]`); if (again) again.focus();   /* 欄は作り直されるので、入力の場所を戻す（矢印・↑↓を続けて使える） */ };
    return el('div', {}, el('div', { class: 'ws-row' }, el('label', {}, label), inp), note ? el('p', { class: 'ws-note' }, note) : '');
  };
  function buildSize() {
    sizeBox.innerHTML = '';
    if (genOf()) {   /* N シリーズ・コインボックス：寸法欄は各部品の xxxSizeFields()。欄の数字は今の寸法（変えたものだけ覚える・ほかは手本から求めた値のまま） */
      const g = genOf(), fields = g.fields ? g.fields() : null, q = g.params(genIn());
      if (!fields) { sizeBox.append(el('p', { class: 'ws-note', 'data-ws': 'genSizeLater' }, '寸法を変える欄は準備中です（いまは手本の寸法のまま・厚みは③で変えられる）')); return; }
      const mine = state.gen[state.tpl] || (state.gen[state.tpl] = {});
      for (const fd of fields) {
        const cur = Number(q[fd.key]), shown = Number.isFinite(cur) ? Math.round(cur * 100) / 100 : '';
        const inp = el('input', { type: 'number', 'data-ws': fd.key, min: String(fd.min), max: String(fd.max), step: String(fd.step || 0.5), value: String(shown) });
        inp.onchange = () => { const v = Number(inp.value); if (!(v >= fd.min && v <= fd.max)) { inp.value = String(shown); return; } mine[fd.key] = v; state.cam = { ...state.cam, fit: 0 }; recenter = true;
          buildAll(); const again = sizeBox.querySelector(`[data-ws="${fd.key}"]`); if (again) again.focus(); };
        sizeBox.append(el('div', {}, el('div', { class: 'ws-row' }, el('label', {}, fd.label), inp), fd.note ? el('p', { class: 'ws-note' }, fd.note) : ''));
      }
      sizeBox.append(el('div', { class: 'ws-row' }, el('button', { class: 'ws-btn', 'data-ws': 'genReset', onclick: () => { state.gen[state.tpl] = {}; state.cam = { ...state.cam, fit: 0 }; recenter = true; buildAll(); } }, '手本の寸法に戻す')));
      return;
    }
    if (isNpad()) {   /* N-Pad：手本は Micro5 N-Pad W の型紙（高さ 125・表表紙 78・背 40・裏表紙 82・フラップ 67） */
      const q = npadParams(npadIn()), o = state.npad, R = k => NPAD_SIZE[k];
      sizeBox.append(num('高さ', 'height', ...R('height'), 0.5, o, '手本の型紙は 125 mm。ペンが上に出る長さは、ペンの長さ − 高さ'),
        num('表表紙の幅', 'frontW', ...R('frontW'), 0.5, o), num('裏表紙の幅', 'backW', ...R('backW'), 0.5, o, '手本は 78／82 mm（閉じると裏表紙の小口がフラップの付け根になる）'),
        num('背の長さ', 'spineW', ...R('spineW'), 0.5, o, `閉じた厚み ${q.closedThickness} mm を U の字で包む（角の丸み 半径 ${q.rSpine.toFixed(1)} mm）`),
        num('フラップの長さ', 'flapLen', ...R('flapLen'), 0.5, o, `ホックはフラップの先から ${q.snapFromTip} mm、表表紙の小口から ${q.studFromEdge} mm。この長さで小口を回る丸み 半径 ${q.rFlap.toFixed(1)} mm`),
        num('リングの内径', 'ringIn', ...R('ringIn'), 1, o, '外径は内径 ＋ 3 mm とみる。リングで閉じた厚みが決まる'),
        num('中に入れるノートの幅', 'refillW', ...R('refillW'), 0.5, o, 'Micro5 のリフィルは 62 mm。ほかのノートを入れるときはその幅にする（ペン差しを内側にしたときに当たるかが分かる）'));
      return;
    }
    if (isTri()) {   /* 三つ折り：面の幅と高さを大きくできる（事業主 2026-12-17「変えられるようにする」）。最小は手本 */
      const t = triParams(triIn()), [w0, w1] = TRI_SIZE.W, [h0, h1] = TRI_SIZE.height;
      sizeBox.append(num('面の幅', 'W', w0, w1, 0.5, state.tri), num('高さ', 'height', h0, h1, 0.5, state.tri, `手本は 70 × 95 mm（これより小さくはできない）。3 枚目の面は面の幅 − 4 mm で一緒に広がる。カードは縦向きのまま、奥（外側の縫いの 2 mm 手前）と上下の真ん中にそろえ、取り出し用の窓とベルトも上下の真ん中`),
        el('p', { class: 'ws-note' }, `見開き ${(t.W + t.L1mid + t.W + t.L2mid + t.W3).toFixed(1)} × ${t.height} mm（面 ${t.W}／${t.W}／${t.W3} mm・背 ${t.L1mid}／${t.L2mid} mm（表革の厚みの中心）・角 R${t.corner}）`));
      return;
    }
    if (isGate()) {   /* 観音開き：面の幅と高さを大きくできる（事業主 2026-12-15 A）。最小は手本の型紙 */
      const g = gateParams(gateIn()), [w0, w1] = GATE_SIZE.panelW, [h0, h1] = GATE_SIZE.height;
      sizeBox.append(num('面の幅', 'panelW', w0, w1, 0.5, state.gate), num('高さ', 'height', h0, h1, 0.5, state.gate, `手本の型紙は 105 × 141 mm（これより小さくはできない）。名刺の窓は 85 × 49 mm のまま、左右は真ん中・上下は端から 12 mm。P4 の紙の窓は、周りの余白を保って広がる`),
        el('p', { class: 'ws-note' }, `見開き ${g.s.end.toFixed(1)} × ${g.height} mm（面 ${g.panelW} mm × 4・背 ${g.spineSide}／${g.spineCenter}／${g.spineSide} mm・角 R${g.corner}）`));
      return;
    }
    const p = bifoldParams(state.params);
    sizeBox.append(num('片面の幅（外装の折り線から端）', 'panelW', 90, 130, 0.5), num('高さ', 'height', 85, 130, 0.5),
      num('角の丸み（半径）', 'corner', 2, 15, 0.5, state.params, '手本の型紙は 5 mm。内側のパーツ・小銭入れのかぶせの角も一緒に変わる'),
      el('p', { class: 'ws-note', style: 'margin-top:8px;font-weight:700' }, '外形のふくらみ（辺の真ん中で外へ出す量・片面ごと）'),
      num('上の辺', 'bulgeTop', 0, 10, 0.5), num('下の辺', 'bulgeBottom', 0, 10, 0.5), num('外の端', 'bulgeSide', 0, 10, 0.5, state.params, '0＝手本どおりのまっすぐな辺。背の折り線はまっすぐのまま。角の丸みは、ふくらんだ辺どうしに接する円で付く。内装・ポケットと縫い線も一緒に'),
      num('背の所のつなぎ（半径）', 'spineBlend', 5, 150, 5, state.params, '面のふくらみと背のまっすぐな所をつなぐ円の半径。大きいほどゆるやか（既定 40 mm）'),
      num('背の長さ（外装）', 'spineOut', 15, 90, 0.5, state.params, `内装の背は 5 mm 短い ${p.spineIn} mm。外装の全長 ${(2 * p.panelW + p.spineOut).toFixed(1)} mm／内装 ${(2 * p.panelW + p.spineIn).toFixed(1)} mm`));
  }
  /* ---- ③ パーツ ---- */
  function buildParts() {
    partsBox.innerHTML = '';
    if (isGen()) { partsBox.append(el('p', { class: 'ws-note' }, '革の厚みは下の一覧で変えられます。部品ごとに革の色を選べます')); return; }
    if (isCoinbox()) { partsBox.append(el('p', { class: 'ws-note' }, '本体 1 枚が底→背→ふたと続き、前板（リング穴の帯つき）を底の前の端に重ねて縫う。左右のマチは両わきと下の 5 mm を外へ折って縫い、閉じると真ん中で内へ V に折れる。開け閉めのつまみの前半で前板と背、後半でふたが動く')); return; }
    if (isNpad()) {
      const ph = el('select', { 'data-ws': 'penHolder' });
      for (const [v, t] of [['out', '外側（フラップの付け根）'], ['in', '内側（裏表紙の小口の角）'], ['none', 'なし']]) ph.add(new Option(t, v, false, v === (state.npad.penHolder || 'out')));
      ph.onchange = () => { state.npad.penHolder = ph.value; state.selected = null; buildAll(); };
      const q = npadParams(npadIn()), o = state.npad;
      partsBox.append(el('div', { class: 'ws-row' }, el('label', {}, 'ペン差し'), ph),
        num('ペンの長さ', 'penL', ...NPAD_SIZE.penL, 0.5, o), num('ペンの太さ', 'penD', ...NPAD_SIZE.penD, 0.1, o, `ペン先を本体の下の端にそろえると、上に ${q.protrude} mm 出る（立体に赤い寸法の印）`),
        el('p', { class: 'ws-note' }, 'ペン差しは H の形（65 × 97.3 mm・真ん中の帯 52.2 mm）。両端を縫い付け、真ん中の輪にペンを差す。表紙の外にパッチ（ひし形の格子の縫い）、背の外の上下に D カン'));
      return;
    }
    if (isTri()) { partsBox.append(el('p', { class: 'ws-note' }, '3 枚目の面（P3）を内へ折り、その上から左の面（P1）をかぶせて閉じる。カード 3 枚はすべて縦向き・内側から入れる：左と 3 枚目は窓の面（取り出し用の窓）、真ん中は IC カードのポケット（6 mm 出てつまめる）。ベルトは真ん中の面の外側から背 2 を回り、ホックで留める')); return; }
    if (isGate()) { const g = gateParams(gateIn()); partsBox.append(el('p', { class: 'ws-note' }, `P1・P4 を内へ折ってから、中央の背で閉じる。重なり（下から）P3・P4・P1・P2。名刺の窓 6 つ（P1〜P3）・紙の窓 1 つ（P4）・パスポートのポケット 2 つ（P1・P4 のしきりの下）。入口は全部背の側。窓のフィルム（${g.tFilm} mm）は厚みに入れてあるが、立体には描いていない`)); return; }
    const sel = el('select', { 'data-ws': 'slots' }); for (let n = 1; n <= 5; n++) sel.add(new Option(n + ' 段', String(n), false, n === state.params.slots));
    sel.onchange = () => { state.params.slots = Number(sel.value); buildAll(); };
    const chk = (label, key) => { const c = el('input', { type: 'checkbox' }); c.checked = !!state.params[key]; c.onchange = () => { state.params[key] = c.checked; buildAll(); }; return el('div', { class: 'ws-row' }, el('label', {}, label), c); };
    partsBox.append(el('div', { class: 'ws-row' }, el('label', {}, 'カードポケット（左の面）'), sel), chk('小銭入れ（右の面）', 'coin'));
    if (state.params.coin) {
      const ty = el('select', { 'data-ws': 'coinType' }), cur = state.params.coinType === 'box' ? 'box-' + state.params.boxDir : 'flap';
      for (const [v, t] of [['flap', 'かぶせ型（マチは三角・閉じると薄くなる）'], ['box-v', '箱型・縦（ふたは上から下へ・ホック 2 つ）'], ['box-h', '箱型・横（ふたは外の端から背の側へ）']]) ty.add(new Option(t, v, false, v === cur));
      ty.onchange = () => { if (ty.value === 'flap') state.params.coinType = 'flap'; else { state.params.coinType = 'box'; state.params.boxDir = ty.value.slice(4); } buildAll(); };
      partsBox.append(el('div', { class: 'ws-row' }, el('label', {}, '小銭入れの形'), ty));
      if (state.params.coinType === 'box') partsBox.append(num('箱の高さ（ふたを閉じたとき）', 'boxDepth', 8, 22, 0.5, state.params, 'コインボックスリフィルと同じ作り（底〜背〜ふたが一続き・前板・左右のマチ）。マチの高さはリフィルと同じ（前 29.1・背 25.6 mm）で、開けると深い器になり小銭がこぼれにくい。閉じた高さを上げると閉じた厚みが増え、背も長くなる。底の奥行き・ふたの長さはこれに合わせて変わる'));
    }
    const cc = el('select'); for (let n = 0; n <= 5; n++) cc.add(new Option(n ? n + ' 枚' : '入れない', String(n), false, n === (state.params.cards ? (state.params.cardsPerSlot ?? 1) : 0)));
    cc.onchange = () => { const n = Number(cc.value); state.params.cards = n > 0; state.params.cardsPerSlot = Math.max(1, n); buildAll(); };
    partsBox.append(el('div', { class: 'ws-row' }, el('label', {}, '1 段に入れるカード'), cc), el('p', { class: 'ws-note' }, '枚数で閉じた厚みが変わる。上の「断面図」で層ごとに見られる'));
  }
  /* ---- ④⑤ パーツごと ---- */
  const thickVal = (part, p) => { if (part.thick.startsWith('tPockets.')) { const k = Number(part.thick.split('.')[1]); return (state.thick.tPockets && state.thick.tPockets[k]) || p.tPocket; } return state.thick[part.thick] ?? p[part.thick] ?? (part.thick === 'tCoinFront' ? p.tCoin : part.thick === 'tGusset' ? 0.6 : 1); };
  const setThick = (part, v) => { if (part.thick.startsWith('tPockets.')) { const k = Number(part.thick.split('.')[1]); state.thick.tPockets = state.thick.tPockets || []; state.thick.tPockets[k] = v; } else state.thick[part.thick] = v; };
  function buildList() {
    const p = paramsOf({ ...state.params, ...state.thick }), parts = partsOf();
    listBox.innerHTML = '';
    const tb = el('table', { class: 'ws-parts' });
    for (const part of parts) {
      const t = texOf(leatherOf(part.key)), inp = el('input', { type: 'number', min: '0.3', max: '4', step: '0.1', value: thickVal(part, p).toFixed(1) });
      inp.onclick = e => e.stopPropagation(); inp.onchange = () => { const v = Number(inp.value); if (v >= 0.3 && v <= 4) { setThick(part, v); redraw(); } else inp.value = thickVal(part, p).toFixed(1); };
      const tr = el('tr', { class: state.selected === part.key ? 'on' : '', onclick: () => selectPart(part.key) },
        el('td', {}, el('div', { class: 'ws-sw', style: `background-image:url('${texUrl(leatherOf(part.key))}')` })),
        el('td', {}, el('div', {}, part.name), el('div', { class: 'ws-note' }, t ? t.name : '')),
        el('td', { style: 'white-space:nowrap' }, inp, ' mm'));
      tb.append(tr);
    }
    const thread = el('select'); for (const c of stitchColors) thread.add(new Option(`${c.label} ${c.jp}`, c.hex, false, c.hex.toLowerCase() === state.thread.toLowerCase()));
    thread.onchange = () => { state.thread = thread.value; redraw(); };
    listBox.append(tb, el('div', { class: 'ws-row', style: 'margin-top:8px' }, el('label', {}, '糸の色'), thread));
    buildPicker();
  }
  function selectPart(key) { state.selected = state.selected === key ? null : key; buildList(); R && R.setHighlight(state.selected); redraw(false); }
  function buildPicker() {
    pickBox.innerHTML = ''; const key = state.selected; if (!key) return;
    const part = partsOf().find(x => x.key === key); if (!part) return;
    const q = el('input', { type: 'search', placeholder: '革の名前・色で探す（例：ブラウン、ヌメ）', value: state.query || '' }), grid = el('div', { class: 'ws-grid' });
    const fill = () => { grid.innerHTML = ''; const w = q.value.trim(); for (const t of textures.filter(t => !w || (t.name + ' ' + (t.sub || '') + ' ' + (t.tags || []).join(' ')).includes(w))) grid.append(el('button', { class: leatherOf(key) === t.id ? 'on' : '', title: t.name + (t.sub ? '（' + t.sub + '）' : ''), style: `background-image:url('${base + t.file}')`, onclick: () => { state.leather[key] = t.id; buildList(); redraw(); } })); };
    q.oninput = () => { state.query = q.value; fill(); }; fill();
    const all = el('button', { class: 'ws-btn', onclick: () => { const id = leatherOf(key); for (const x of partsOf()) state.leather[x.key] = id; buildList(); redraw(); } }, 'この革を全部のパーツに');
    pickBox.append(el('div', { class: 'ws-pick' }, el('div', { style: 'margin:0 0 6px;color:#e2c48e' }, `「${part.name}」の革`), q, grid, el('div', { class: 'ws-row', style: 'margin-top:6px' }, all)));
  }
  /* ---- ⑦ 型紙 ---- */
  function buildPattern() {
    patBox.innerHTML = '';
    secBtn.style.display = isGate() || isTri() ? 'none' : ''; if (isNpad()) secBtn.style.display = 'none'; penView.style.display = isNpad() ? '' : 'none'; if ((isGate() || isTri() || isNpad()) && state.overlay === 'section') showOverlay(null);
    if (genOf()) {   /* N シリーズ・コインボックス：型紙は各部品の buildXxxPatternDoc。型紙は N-Pad と同じくオーナーだけ（2026-12-16 事業主決定A「型紙だけすぐ隠す」にならう） */
      secBtn.style.display = 'none'; penView.style.display = 'none'; if (state.overlay === 'section') showOverlay(null);
      if (!genOf().pattern || !opts.isOwner?.()) { if (state.overlay === 'pattern') showOverlay(null); patBox.append(el('p', { class: 'ws-note', 'data-ws': 'genPatLater' }, 'この作品の型紙は準備中です（いまは立体と革の色・PNG）')); return; }
      patBox.append(el('div', { class: 'ws-row' }, el('button', { class: 'ws-btn main', 'data-ws': 'patView', onclick: () => showOverlay(state.overlay === 'pattern' ? null : 'pattern') }, '型紙を見る')));
      if (opts.onPattern) patBox.append(el('div', { class: 'ws-row' }, el('button', { class: 'ws-btn', 'data-ws': 'patOpen', onclick: () => opts.onPattern(patternDoc(), snapshot()) }, "N's CAD の新しいタブで開く")));
      const q = paramsOf(state.params); patBox.append(el('p', { class: 'ws-note' }, '部品ごとの輪郭・折り線・縫い線と穴（菱目 ' + (q.stitchPitch || 3.95) + ' mm）。②で寸法を変えると型紙も変わる'));
      return;
    }
    /* 観音開き・三つ折り・N-Pad は断面図がまだ無い（型紙の下見は出せる） */
    if (isNpad() && !opts.isOwner?.()) { if (state.overlay === 'pattern') showOverlay(null); patBox.append(el('p', { class: 'ws-note', 'data-ws': 'npadPatLater' }, 'N-Pad の型紙は準備中です（いまは立体と PNG だけ）')); return; }   /* 型紙は応援の金額で分ける仕組みができてから出す（事業主 2026-12-16 決定A「型紙だけすぐ隠す」）。オーナーには出す（同日「自分は使いたい」） */
    const view = el('button', { class: 'ws-btn main', 'data-ws': 'patView', onclick: () => showOverlay(state.overlay === 'pattern' ? null : 'pattern') }, '型紙を見る');
    patBox.append(el('div', { class: 'ws-row' }, view));
    if (opts.onPattern) patBox.append(el('div', { class: 'ws-row' }, el('button', { class: 'ws-btn', 'data-ws': 'patOpen', onclick: () => opts.onPattern(patternDoc(), snapshot()) }, "N's CAD の新しいタブで開く")));
    patBox.append(el('p', { class: 'ws-note' }, '部品ごとの輪郭・折り線・縫い線と穴（菱目 ' + paramsOf(state.params).stitchPitch + ' mm・縁から ' + (isNpad() ? 2 : 2.5) + ' mm）。重ねて縫う部品どうしで穴の位置がそろう' + (isNpad() ? '。手本は N-Pad W の型紙。格子（N-Patch）は緑の線。ペン差し（H）は両端を重ねて、裏表紙の小口の縫いに一緒に縫い込む' : isGate() ? '。内装の窓は、内装の中の線（一緒に抜く）' : isTri() ? '。三つ折りの縫いは縁から 3 mm。取り出し用の窓は、窓の面の中の線（一緒に抜く）' : '')));
  }
  const patternDoc = () => genOf() && genOf().pattern ? genOf().pattern(genIn(), { tools: opts.tools }) : isNpad() ? buildNpadPatternDoc(npadIn(), { tools: opts.tools }) : isTri() ? buildTriPatternDoc(triIn(), { tools: opts.tools }) : isGate() ? buildGatePatternDoc(gateIn(), { tools: opts.tools }) : buildBifoldPatternDoc({ ...state.params, ...state.thick }, { tools: opts.tools });   /* 観音開きは手本の寸法のまま・厚みだけ渡す（立体と同じ） */
  /* 型紙の下見（SVG）：輪郭＝黒、折り線＝黄の破線、縫い線＝灰、穴＝赤の短い線（菱目の向き）、ホック＝丸 */
  function renderPattern() {
    const r = patternDoc(), d = r.doc, ns = 'http://www.w3.org/2000/svg';
    const all = d.shapes.flatMap(sh => sh.type === 'path' ? sh.nodes.map(n => [n.x, n.y]) : sh.type === 'polyline' ? sh.points.map(q => [q.x, q.y]) : sh.type === 'fold' ? [[sh.x1, sh.y1], [sh.x2, sh.y2]] : []);
    const minX = Math.min(...all.map(q => q[0])) - 4, minY = Math.min(0, ...all.map(q => q[1])) - 4, maxX = Math.max(...all.map(q => q[0])) + 4, maxY = Math.max(...all.map(q => q[1])) + 4;
    const svg = doc.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', `${minX} ${minY} ${maxX - minX} ${maxY - minY}`); svg.setAttribute('width', '100%'); svg.style.background = '#fff'; svg.style.maxWidth = ((maxX - minX) * 3.6) + 'px';
    const E = (tag, a, txt) => { const e = doc.createElementNS(ns, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); if (txt != null) e.textContent = txt; svg.append(e); return e; };
    for (const sh of d.shapes) {
      if (sh.type === 'path') { const n = sh.nodes; let dd = `M${n[0].x} ${n[0].y}`; for (let i = 1; i <= n.length - (sh.closed ? 0 : 1); i++) { const a = n[i - 1], b = n[i % n.length]; dd += ` C${a.outX} ${a.outY} ${b.inX} ${b.inY} ${b.x} ${b.y}`; } if (sh.closed) dd += 'Z'; E('path', sh.layer === 'guide' ? { d: dd, fill: 'none', stroke: '#2a6', 'stroke-width': 0.2 } : { d: dd, fill: '#fbf7f0', stroke: '#222', 'stroke-width': 0.35 }); }   /* guide＝目印・格子（裁たない線） */
      else if (sh.type === 'polyline') E('polyline', { points: sh.points.map(q => q.x + ',' + q.y).join(' '), fill: 'none', stroke: '#aaa', 'stroke-width': 0.2 });
      else if (sh.type === 'fold') E('line', { x1: sh.x1, y1: sh.y1, x2: sh.x2, y2: sh.y2, stroke: '#d4a017', 'stroke-width': 0.35, 'stroke-dasharray': '2 1.2' });
      else if (sh.type === 'circle') E('circle', { cx: sh.cx, cy: sh.cy, r: sh.r, fill: 'none', stroke: '#2a6', 'stroke-width': 0.35 });
      else if (sh.type === 'text') E('text', { x: sh.x, y: sh.y, 'font-size': sh.sizeMm, fill: '#333', transform: `rotate(${sh.angleDeg || 0} ${sh.x} ${sh.y})` }, sh.text);
    }
    for (const h of d.holes) { const a = (h.angleDeg || 0) * Math.PI / 180, c = Math.cos(a) * 0.9, s2 = Math.sin(a) * 0.9; E('line', { x1: h.x - c, y1: h.y - s2, x2: h.x + c, y2: h.y + s2, stroke: '#d22', 'stroke-width': 0.45 }); }
    ovBox.innerHTML = '';
    ovBox.append(el('h4', {}, `型紙（${r.summary.length} 部品・穴 ${r.holes} 個）`), el('p', {}, '黒＝裁つ線、黄の破線＝折り線、赤＝菱目の穴（向きつき）、灰＝縫い線、緑の丸＝ホック。寸法は実寸（mm）。'), svg);
    const tb = el('table'); tb.append(el('tr', {}, ...['部品', '大きさ（mm）', '厚み', '穴'].map(h => el('th', {}, h))));
    for (const q of r.summary) tb.append(el('tr', {}, el('td', { style: 'text-align:left' }, q.name), el('td', {}, `${q.w} × ${q.h}`), el('td', {}, q.t + ' mm'), el('td', {}, q.holes + ' 個')));
    ovBox.append(tb); for (const n of r.notes) ovBox.append(el('p', {}, '・' + n));
  }


  /* ---- 断面図：閉じた財布を高さの真ん中で、背に直角に切った所。層の厚みは数字のとおり、横は縮めて描く ---- */
  const COL = { outer: '#b8642f', inner: '#efdcc0', coin: '#d9a679', pocket: '#e8d2b0', card: '#4a78c2', space: '#fff', gap: '#fff' };
  function renderSection() {
    const input = { ...state.params, ...state.thick }, S = bifoldSection(input), ns = 'http://www.w3.org/2000/svg';
    /* 全体図：縦と横を同じ縮尺（k mm→px）で描く＝実際の形。層の名前と厚みは、口の側を同じ倍率で拡大した図に付ける */
    const PW = S.layers.length ? Math.max(...S.layers.map(l => l.x1)) : 93.5, total = S.layers.reduce((a, b) => a + b.t, 0);
    const k = 7, W = PW * k, H = total * k, x0 = 130 + H / 2, top = 46;
    const kz = Math.max(10, Math.min(16, 360 / Math.max(total, 10))), zw = 14, zx0 = PW - zw + 1, Hz = total * kz, zLeft = 70, zTop = top + H + 70;
    const svgW = Math.max(x0 + W + 150, zLeft + zw * kz + 380), svgH = zTop + Math.max(Hz, S.layers.length * 14) + 30;
    const svg = doc.createElementNS(ns, 'svg'); svg.setAttribute('width', svgW); svg.setAttribute('height', svgH); svg.setAttribute('viewBox', `0 0 ${svgW} ${svgH}`);
    const E = (tag, a, txt) => { const e = doc.createElementNS(ns, tag); for (const [kk, v] of Object.entries(a)) e.setAttribute(kk, v); if (txt != null) e.textContent = txt; svg.append(e); return e; };
    const isSp = l => l.kind === 'space' || l.kind === 'gap';
    /* 層を描く：ox,oy＝左上、kk＝縮尺、xa..xb＝描く範囲（mm） */
    const stack = (ox, oy, kk, xa, xb, thin) => {
      let y = oy + total * kk; const mids = [];
      for (const l of S.layers) {
        const h = l.t * kk, yy = y - h, a = Math.max(l.x0, xa), b = Math.min(l.x1, xb);
        if (b > a) E('rect', { x: ox + (a - xa) * kk, y: yy, width: (b - a) * kk, height: h, fill: COL[l.kind] || '#ddd', stroke: isSp(l) ? '#bbb' : '#5b4636', 'stroke-width': thin ? 0.35 : 0.8, 'stroke-dasharray': isSp(l) ? (thin ? '' : '3 2') : '', 'fill-opacity': isSp(l) && thin ? 0 : 1, 'stroke-opacity': isSp(l) && thin ? 0 : 1 });
        mids.push({ y: yy + h / 2, l }); y = yy;
      }
      return mids;
    };
    E('text', { x: 10, y: 20, 'font-size': 13, 'font-weight': 700 }, '全体（縦横とも同じ縮尺＝実際の形）');
    stack(x0, top, k, 0, PW, true);
    const r = H / 2; E('path', { d: `M ${x0} ${top} A ${r} ${r} 0 0 0 ${x0} ${top + H}`, fill: 'none', stroke: COL.outer, 'stroke-width': Math.max(1.5, S.layers[0].t * k) });
    E('text', { x: x0 - r - 6, y: top + H / 2 + 4, 'text-anchor': 'end', 'font-size': 12 }, '背');
    /* 幅と厚みの寸法 */
    E('line', { x1: x0, y1: top - 10, x2: x0 + W, y2: top - 10, stroke: '#333', 'stroke-width': 0.8 }); E('text', { x: x0 + W / 2, y: top - 14, 'text-anchor': 'middle', 'font-size': 11.5 }, `片面の幅 ${PW} mm`);
    E('line', { x1: x0 + W + 14, y1: top, x2: x0 + W + 14, y2: top + H, stroke: '#333', 'stroke-width': 0.8 }); E('text', { x: x0 + W + 20, y: top + H / 2 + 4, 'font-size': 12, 'font-weight': 700 }, `口の側 ${S.mouth} mm`);
    if (S.spine) E('text', { x: x0 - r - 6, y: top + H / 2 + 20, 'text-anchor': 'end', 'font-size': 11 }, `背の側 ${S.spine} mm`);
    /* 拡大する所の枠と引き出し */
    const fx = x0 + (zx0 - 0) * k;
    E('rect', { x: fx, y: top - 3, width: zw * k, height: H + 6, fill: 'none', stroke: '#c0392b', 'stroke-width': 1, 'stroke-dasharray': '4 2' });
    E('line', { x1: fx + zw * k / 2, y1: top + H + 3, x2: zLeft + zw * kz / 2, y2: zTop - 8, stroke: '#c0392b', 'stroke-width': 0.8, 'stroke-dasharray': '4 2' });
    E('text', { x: 10, y: zTop - 14, 'font-size': 13, 'font-weight': 700 }, `口の側の拡大（縦横とも同じ ${(kz / k).toFixed(1)} 倍）`);
    const mids = stack(zLeft, zTop, kz, zx0, zx0 + zw, false);
    E('rect', { x: zLeft, y: zTop, width: zw * kz, height: Hz, fill: 'none', stroke: '#c0392b', 'stroke-width': 1, 'stroke-dasharray': '4 2' });
    let last = -Infinity; const lx = zLeft + zw * kz + 40;
    for (const m of [...mids].sort((a, b) => a.y - b.y)) { const ty = Math.max(m.y + 4, last + 14); last = ty; E('line', { x1: zLeft + zw * kz + 2, y1: m.y, x2: lx - 2, y2: ty - 4, stroke: '#999', 'stroke-width': 0.6 }); E('text', { x: lx, y: ty, 'font-size': 11.5 }, `${m.l.name}  ${m.l.t} mm`); }
    E('line', { x1: zLeft + zw * kz + 20, y1: zTop, x2: zLeft + zw * kz + 20, y2: zTop + Hz, stroke: '#333', 'stroke-width': 0.8 });
    secBox.innerHTML = '';
    const closes = S.rows.find(r => r.cards === S.cardsPerSlot)?.closes;
    secBox.append(el('h4', {}, `断面図：閉じた財布を高さの真ん中で切った所（1 段に ${S.cardsPerSlot} 枚・全部で ${S.cardsPerSlot * S.slots} 枚）`),
      el('p', {}, `上は実際の形（縦横同じ縮尺）、下は口の側の赤い枠の中を縦横とも同じ倍率で拡大した図。口の側の厚み＝層の合計。背の側の厚み＝背の長さ ${S.spineOut} mm で決まる（半径 ${S.spineR} mm の半円）。` + (closes ? '層の合計が背の内側に収まるので、閉じきれる。' : '層の合計が背の内側に収まらないので、閉じきれず口の側が開く。')));
    secBox.append(svg);
    const tb = el('table'); tb.append(el('tr', {}, ...['1 段の枚数', '合計の枚数', '口の側の厚み', '閉じきれるか', '閉じるのに要る背の長さ'].map(h => el('th', {}, h))));
    for (const r of S.rows) tb.append(el('tr', { class: r.cards === S.cardsPerSlot ? 'cur' : '' }, el('td', {}, r.cards + ' 枚'), el('td', {}, r.total + ' 枚'), el('td', {}, r.mouth + ' mm'), el('td', {}, r.closes ? '○' : `× 口が ${r.openDeg}° 開く`), el('td', {}, r.closes ? `いまの ${S.spineOut} mm で足りる` : (r.needSpine ? r.needSpine + ' mm' : '—'))));
    secBox.append(el('p', { style: 'margin-top:10px' }, `カードを 1 段に 1 枚足すごとに、口の側は ${(0.78 * S.slots).toFixed(1)} mm（カード 0.76 mm＋すき間 × ${S.slots} 段）厚くなる。`), tb);
  }
  /* ---- 立体 ---- */
  const hexLin = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => Math.pow(v / 255, 2.2)); };
  let busy = false, again = false, recenter = false;
  /* 寸法の字（mesh.marks）：立体の上に重ねて出す（PNG にも同じ字を書く） */
  const markBox = el('div', { style: 'position:absolute;inset:0;pointer-events:none' }); cvBox.append(markBox);
  const markPos = mesh => (mesh.marks || []).map(m => { const xy = R && R.project(m.at); return xy ? { ...m, xy } : null; }).filter(Boolean);
  function drawMarks(mesh) {
    markBox.innerHTML = ''; const k = cv.width / (cv.getBoundingClientRect().width || cv.width || 1);
    for (const m of markPos(mesh)) markBox.append(el('div', { style: `position:absolute;left:${m.xy[0] / k}px;top:${m.xy[1] / k}px;transform:translate(-50%,-100%);background:#e0342a;color:#fff;font-weight:700;font-size:13px;padding:2px 7px;border-radius:4px;white-space:nowrap` }, m.label));
  }
  async function redraw(rebuild = true) {
    if (!R) return; if (busy) { again = true; return; } busy = true;
    const r = cvBox.getBoundingClientRect(), dpr = Math.min(2, (doc.defaultView && doc.defaultView.devicePixelRatio) || 1);
    cv.width = Math.max(1, Math.round(r.width * dpr)); cv.height = Math.max(1, Math.round(r.height * dpr));
    const input = { ...state.params, ...state.thick }, mesh = meshOf(input, state.theta * Math.PI / 180);
    const parts = partsOf(), looks = { thread: { ...WALLET_MATERIALS.thread, tint: hexLin(state.thread) }, metal: WALLET_MATERIALS.metal, paper: { tint: hexLin('#f7f5ef'), spec: 0.2, gloss: 10 }, passport: { tint: hexLin('#22304f'), spec: 0.3, gloss: 20 },
      pen: { tint: hexLin('#d9dde4'), spec: 1.2, gloss: 60 }, penGrip: { tint: hexLin('#2b2f36'), spec: 0.4, gloss: 20 }, dim: { tint: hexLin('#e0342a'), spec: 0, gloss: 4 } };
    const p = paramsOf(input); (p.cardColors || []).forEach((h, i) => { looks['card' + i] = { tint: hexLin(h), spec: 0.6, gloss: 50 }; });
    for (const part of parts) {
      const im = await loadImg(leatherOf(part.key));
      looks[part.key] = { img: im, tint: [1, 1, 1], mm: 40, bump: 0.12, spec: 0.4, gloss: 24 };
      looks['edge:' + part.key] = { img: im, tint: [0.55, 0.5, 0.46], mm: 40, bump: 0, spec: 0.6, gloss: 26 };
    }
    looks.default = looks.inner || looks.face;
    if (recenter && !state.cam.fit) { const b = mesh.bounds; state.cam = { ...state.cam, target: [0, 1, 2].map(k => (b.min[k] + b.max[k]) / 2) }; }
    recenter = false;
    if (state.cam.fit) { const b = mesh.bounds, c = [0, 1, 2].map(k => (b.min[k] + b.max[k]) / 2), span = Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]), asp = cv.width / cv.height; state.cam = { ...state.cam, target: c, dist: span / 2 / Math.tan(state.cam.fov / 2) / Math.min(1, asp) * state.cam.fit }; }
    if (rebuild || !lastMesh) { R.setScene(mesh, looks); lastMesh = mesh; } else R.setScene(lastMesh, looks);
    range.value = String(state.theta); R.setHighlight(state.selected); R.render(state.cam);
    info.innerHTML = ''; drawMarks(mesh);
    if (isNpad()) {
      const c = npadMesh(npadIn(), Math.PI).info, q = npadParams(npadIn());
      info.append(el('span', {}, '閉じた厚み ', el('b', {}, c.closedThickness + ' mm')), el('span', {}, '背の丸み 半径 ', el('b', {}, c.rSpine + ' mm')), el('span', {}, 'フラップの丸み 半径 ', el('b', {}, c.rFlap + ' mm')));
      if (c.penHolder !== 'none') {
        info.append(el('span', { class: q.protrude > 0 ? 'ws-warn' : 'ws-ok' }, q.protrude > 0 ? `ペンが本体の上から ${q.protrude} mm 出る` : 'ペンは本体の高さに収まる'), el('span', {}, 'ペン差しの帯の長さ（縫い付ける棒を含む） ', el('b', {}, c.strapLen + ' mm'), '（型紙の H は 65 mm）'));
        if (c.fit) info.append(el('span', { class: c.fit.ok ? 'ws-ok' : 'ws-ng' }, c.fit.ok ? `✓ ノートとペンのすき間 ${c.fit.gap} mm` : `✗ ペンがノートと当たる（${-c.fit.gap} mm 重なる・ノートの幅 ${q.refillW} mm）`));
      }
      if (c.refillOver > 0) info.append(el('span', { class: 'ws-ng' }, `✗ ノートが裏表紙の小口から ${c.refillOver} mm はみ出す`));
      if (state.overlay === 'pattern') renderPattern();   /* 大きさを変えたら型紙の下見も作り直す */
      busy = false; if (again) { again = false; redraw(); } return;
    }
    if (isGen()) {
      const c = genOf().mesh(genIn(), Math.PI).info;
      info.append(el('span', {}, '閉じた厚み ', el('b', {}, c.closedThickness + ' mm')));
      if (c.closedWidth) info.append(el('span', {}, '閉じた幅 ', el('b', {}, c.closedWidth + ' mm')));
      if (c.width && c.height) info.append(el('span', {}, '表革を開いた大きさ ', el('b', {}, `${c.width} × ${c.height} mm`)));
      if (state.overlay === 'pattern') renderPattern();
      busy = false; if (again) { again = false; redraw(); } return;
    }
    if (isCoinbox()) {
      const c = coinboxMesh(cbIn(), Math.PI).info;
      if (state.overlay === 'pattern') renderPattern();
      info.append(el('span', {}, '閉じた厚み ', el('b', {}, c.closedThickness + ' mm')), el('span', {}, '閉じた所：前板の起き上がり ', el('b', {}, c.frontDeg + '°'), '・背の倒れ ', el('b', {}, c.backDeg + '°')), el('span', {}, 'マチの V の折れ ', el('b', {}, c.gussetDent + ' mm'), '（閉じた所・内へ）'), el('span', { class: 'ws-note' }, '開け閉め：つまみの前半で前板と背、後半でふたが動く。マチは革の幅のまま、上の端が近づいた分だけ内へ折れる'));
      busy = false; if (again) { again = false; redraw(); } return;
    }
    if (isTri()) {
      const c = triMesh(triIn(), Math.PI).info;
      info.append(el('span', {}, '閉じた厚み ', el('b', {}, c.closedThickness + ' mm')), el('span', {}, 'ベルトとホックまで ', el('b', {}, c.allThickness + ' mm')), el('span', {}, '背の丸み 半径 ', el('b', {}, c.r1 + '／' + c.r2 + ' mm')), el('span', { class: 'ws-note' }, '開け閉め：つまみの前半で 3 枚目の面を折り、後半で左の面をかぶせる'));
      if (state.overlay === 'pattern') renderPattern();
      busy = false; if (again) { again = false; redraw(); } return;
    }
    if (isGate()) {
      const g = gateMesh(gateIn(), Math.PI).info;
      info.append(el('span', {}, '閉じた厚み ', el('b', {}, g.closedThickness + ' mm')), el('span', {}, '背の角の丸み 半径 ', el('b', {}, g.rSide + '／' + g.rCenter + ' mm')), el('span', { class: 'ws-note' }, '開け閉め：つまみの前半で P1・P4 を折り、後半で中央の背を閉じる'));
      busy = false; if (again) { again = false; redraw(); } return;
    }
    const closed = bifoldMesh(input, Math.PI).info, checks = bifoldChecks(input);
    info.append(el('span', {}, '閉じた厚み ', el('b', {}, closed.closeDeg >= 179 ? closed.closedThickness + ' mm' : '—（閉じきれない）')), el('span', {}, '背の丸み 半径 ', el('b', {}, closed.spineR + ' mm')),
      el('span', { class: closed.closeDeg >= 179 ? 'ws-ok' : 'ws-ng' }, closed.closeDeg >= 179 ? '閉じきれる' : `中身が厚く閉じきれない（口の側が ${(180 - closed.closeDeg).toFixed(0)}° 開く）`));
    for (const c of checks) info.append(el('span', { class: c.ok ? 'ws-ok' : c.warn ? 'ws-warn' : 'ws-ng' }, `${c.ok ? '✓' : c.warn ? '⚠ 注意：' : '✗'} ${c.label} ${c.value}`));
    if (closed.closeDeg < 179) {
      const need = fitSpine(input);
      if (need) info.append(el('button', { class: 'ws-btn main', 'data-ws': 'fixSpine', onclick: () => { state.params.spineOut = need; buildAll(); } }, `背を ${need} mm にして閉じられるようにする（内装の背は ${need - 5} mm）`));
    }
    if (state.overlay === 'section') renderSection(); else if (state.overlay === 'pattern') renderPattern();
    busy = false; if (again) { again = false; redraw(); }
  }
  let lastMesh = null;
  /* ---- PNG で保存：今の立体の下に、寸法・革・糸を書いた帯を付ける（事業主 2026-12-15「イメージ図を PNG で保存」「寸法情報も伝えたい」） ---- */
  function pngLines() {
    const tpl = WS_TEMPLATES.find(t => t.id === state.tpl) || WS_TEMPLATES[0], input = { ...state.params, ...state.thick }, lines = [];
    if (isNpad()) { const q = npadParams(npadIn()), c = npadMesh(npadIn(), Math.PI).info; lines.push(`寸法：開いた表革 ${q.s.end.toFixed(1)} × ${q.height} mm ／ 表表紙 ${q.frontW}・背 ${q.spineW}・裏表紙 ${q.backW}・フラップ ${q.flapLen} mm ／ 閉じた厚み ${c.closedThickness} mm ／ リング ${q.ringIn} mm`);
      if (q.penHolder !== 'none') lines.push(`ペン差し：${q.penHolder === 'out' ? '外側（フラップの付け根）' : '内側（裏表紙の小口の角）'} ／ ペン 長さ ${q.penL} mm・太さ ${q.penD} mm ／ 本体の高さ ${q.height} mm なので、ペンは上に約 ${Math.round(q.protrude)} mm 出ます`);
      if (c.fit && !c.fit.ok) lines.push(`注意：内側のペンは、幅 ${q.refillW} mm のノートと約 ${Math.round(-c.fit.gap)} mm 重なります（当たる）`); }
    else if (isGen()) { const g = genOf(), q = g.params(genIn()), c = g.mesh(genIn(), Math.PI).info, fs = g.fields ? g.fields() : [];
      lines.push('寸法：' + [...fs.slice(0, 6).map(fd => `${fd.label} ${Math.round(Number(q[fd.key]) * 10) / 10}`), `閉じた厚み ${c.closedThickness}`].join(' ／ ') + ' mm'); }
    else if (isCoinbox()) { const q = coinboxParams(cbIn()), c = coinboxMesh(cbIn(), Math.PI).info; lines.push(`寸法：箱の長さ ${q.L} mm ／ 本体の全長 ${q.bodyLen} mm（底 ${q.base}・背 ${q.back}）／ 閉じた厚み ${c.closedThickness} mm ／ リング穴 ${q.rings} つ（Micro5）`); }
    else if (isTri()) { const t = triParams(triIn()), c = triMesh(triIn(), Math.PI).info; lines.push(`寸法：面 ${t.W} × ${t.height} mm（3 枚目 ${t.W3} mm）／ 背 ${t.L1mid}・${t.L2mid} mm ／ 閉じた厚み ${c.closedThickness} mm（ベルトとホックまで ${c.allThickness} mm）`); }
    else if (isGate()) { const g = gateParams(gateIn()), c = gateMesh(gateIn(), Math.PI).info; lines.push(`寸法：見開き ${g.s.end.toFixed(1)} × ${g.height} mm ／ 面 ${g.panelW} × ${g.height} mm × 4 ／ 背 ${g.spineSide}・${g.spineCenter}・${g.spineSide} mm ／ 閉じた厚み ${c.closedThickness} mm`); }
    else { const p = bifoldParams(input), c = bifoldMesh(input, Math.PI).info; lines.push(`寸法：開いた外装 ${(2 * p.panelW + p.spineOut).toFixed(1)} × ${p.height} mm ／ 片面 ${p.panelW} × ${p.height} mm ／ 閉じた厚み ${c.closeDeg >= 179 ? c.closedThickness + ' mm' : '—（閉じきれない）'}`); }
    const p = paramsOf(input), thick = part => { const v = Number(thickVal(part, p)); return Number.isFinite(v) ? `（${v.toFixed(1)} mm）` : ''; };   /* 厚みは一覧表と同じ求め方 */
    lines.push('革：' + partsOf().map(x => `${x.name} ${(texOf(leatherOf(x.key)) || {}).name || ''}${thick(x)}`).join(' ／ '));
    const th = stitchColors.find(c => c.hex.toLowerCase() === state.thread.toLowerCase());
    lines.push(`糸：${th ? th.label + ' ' + th.jp : state.thread} ／ 開き ${state.theta}° ／ 色と質感は画面の見え方です（実物の革とは違うことがあります）`);
    return { title: tpl.name + "（N's CAD）", lines };
  }
  async function savePng() {
    if (!R) return; await redraw(false);
    const W = cv.width, H = cv.height, k = Math.max(1, W / 1100), { title, lines } = pngLines(), off = doc.createElement('canvas'), g = off.getContext('2d');
    const font = (px, b) => `${b ? '700 ' : ''}${Math.round(px * k)}px system-ui,'Yu Gothic UI','Meiryo',sans-serif`, pad = 16 * k, maxW = W - pad * 2;
    g.font = font(14); const rows = []; for (const t of lines) { let cur = ''; for (const piece of t.split(' ／ ')) { const next = cur ? cur + ' ／ ' + piece : piece; if (cur && g.measureText(next).width > maxW) { rows.push(cur); cur = '　' + piece; } else cur = next; } rows.push(cur); }
    const band = Math.round((40 + 22 * rows.length) * k); off.width = W; off.height = H + band;
    g.drawImage(cv, 0, 0);
    for (const m of markPos(lastMesh || {})) { g.font = font(15, true); const tw = g.measureText(m.label).width, bx = m.xy[0] - tw / 2 - 7 * k, by = m.xy[1] - 24 * k; g.fillStyle = '#e0342a'; g.fillRect(bx, by, tw + 14 * k, 22 * k); g.fillStyle = '#fff'; g.fillText(m.label, bx + 7 * k, by + 16 * k); }
    g.fillStyle = '#16171a'; g.fillRect(0, H, W, band);
    g.fillStyle = '#e2c48e'; g.font = font(17, true); g.fillText(title, pad, H + 28 * k);
    g.fillStyle = '#e8e4dc'; g.font = font(14); rows.forEach((t, i) => g.fillText(t, pad, H + (28 + 22 * (i + 1)) * k));
    const blob = await new Promise(r => off.toBlob(r, 'image/png')); if (!blob) return;
    const name = `${(WS_TEMPLATES.find(t => t.id === state.tpl) || {}).name || 'wallet'}_開き${state.theta}度.png`.replace(/[\\/:*?"<>|（）\s]+/g, '_');
    if (opts.onSavePng) return opts.onSavePng(blob, name);
    const url = URL.createObjectURL(blob), a = doc.createElement('a'); a.href = url; a.download = name; doc.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  range.oninput = () => { state.theta = Number(range.value); redraw(); };
  let drag = null;
  cv.onpointerdown = e => { drag = { x: e.clientX, y: e.clientY, c: { ...state.cam }, moved: false }; cv.setPointerCapture && cv.setPointerCapture(e.pointerId); };
  cv.onpointermove = e => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true; if (!drag.moved) return; state.cam = { ...drag.c, fit: 0, yaw: drag.c.yaw - dx * 0.01, pitch: Math.max(-1.5, Math.min(1.5, drag.c.pitch + dy * 0.01)) }; R && R.render(state.cam); lastMesh && drawMarks(lastMesh); };
  cv.onpointerup = e => { const d = drag; drag = null; if (!d || d.moved || !R) return; const r = cv.getBoundingClientRect(), k = cv.width / r.width; const m = R.pick((e.clientX - r.left) * k, (e.clientY - r.top) * k); const key = m && m.replace(/^edge:/, ''); if (key && partsOf().some(x => x.key === key)) selectPart(key); };
  cv.onwheel = e => { e.preventDefault(); state.cam = { ...state.cam, fit: 0, dist: state.cam.dist * (e.deltaY > 0 ? 1.1 : 0.9) }; R && R.render(state.cam); lastMesh && drawMarks(lastMesh); };
  const snapshot = () => ({ template: state.tpl, params: paramsOf({ ...state.params, ...state.thick }), leather: Object.fromEntries(partsOf().map(x => [x.key, leatherOf(x.key)])), thread: state.thread });
  function buildAll() { buildTemplates(); buildSize(); buildParts(); buildList(); buildPattern(); redraw(); }
  buildAll();
  return { state, redraw, renderSection, showOverlay, patternDoc, rebuild: buildAll, selectPart, snapshot, renderer: R, savePng, pngLines };
}
