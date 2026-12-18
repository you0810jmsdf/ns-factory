// お客様用「色えらび」（color.html）：オーダー作品の立体を回して、パーツごとに革と糸の色を選び、選んだ組み合わせを文とリンクで持ち帰ってもらう。
// 事業主の依頼（2026-12-17）：「立体化データから、カラーシミュレーションをできるようにして、お客様に案内し、革と色を決めてもらう」→ 方式A：作品ごとのひな形＋見るだけのリンク。
// 見るだけ：図面の保存・送信はしない。選んだ結果は、お客様が注文や相談のメッセージに貼り付けて事業主に届ける（リンクを開くと同じ組み合わせが出る）。
// 革は ns-factory の在庫表（手元・仕入れ先）で絞る：最初は「すぐ作れる革（手元にある革）」、切り替えで「取り寄せの革も（2〜4週）」。表が読めなければ全部を出す。
import { coinboxParts, coinboxMesh } from './coinbox_refill.js';
import { bifoldParams, bifoldParts, bifoldMesh } from './wallet_bifold.js';
import { gateParams, gateParts, gateMesh } from './cardcase_gate.js';
import { triParams, triParts, triMesh } from './cardcase_tri.js';
import { npadParts, npadMesh } from './npad.js';
import { ncaseParts, ncaseMesh } from './ncase.js';
import { nthroughParts, nthroughMesh } from './nthrough.js';
import { nwalletParts, nwalletMesh } from './nwallet.js';
import { nclassicParts, nclassicMesh } from './nclassic.js';
import { createWalletRenderer, WALLET_MATERIALS } from './wallet_gl.js';
import { groupLeathers, leatherMaker, stockBadge, stockAvail, loadStock } from './patch_arrange.js';

export const COLOR_STOCK_URLS = ['https://you0810jmsdf.github.io/ns-factory/order_estimate/leather-stock.csv', 'https://you0810jmsdf.github.io/ns-factory/order_estimate/leather-site-stock.csv'];
export const COLOR_PAGE_URL = 'https://you0810jmsdf.github.io/ns-factory/nscad/color.html';
/** 金具の色（ホック・リングなど）：立体の色と、事業主に届く文の名前 */
export const COLOR_METALS = [
  { id: 'silver', name: 'シルバー', tint: [0.78, 0.78, 0.80] },
  { id: 'brass', name: 'ゴールド（真鍮）', tint: [0.83, 0.62, 0.28] },
  { id: 'black', name: 'ブラック', tint: [0.10, 0.10, 0.11] },
];
/* 二つ折り財布の土台（財布の画面の最初の値と同じ）。ひな形ごとに set を重ねる */
const BIFOLD_BASE = { panelW: 93.5, height: 100, spineOut: 28, corner: 5, bulgeTop: 0, bulgeBottom: 0, bulgeSide: 0, spineBlend: 40, coinType: 'flap', boxDir: 'v', boxDepth: 12, slots: 4, coin: true, cards: true };
const bifold = (name, set) => { const input = { ...BIFOLD_BASE, ...set }; return { name, parts: bifoldParts(input), mesh: th => bifoldMesh(input, th), cardColors: bifoldParams(input).cardColors, metal: !!input.coin, defMetal: 'silver', closed: 180, defLeather: 'mano01', defThread: 'sc_4', cam: { yaw: 0.35, pitch: 0.7, fit: 0.9, fov: 0.5 } }; };
/** 色えらびに出す作品（作品ごとに 1 件足す・どの作品も同じ形）：
 *  name・parts（[{key,name}]・key は立体の材料の名前と同じ）・mesh(theta ラジアン)・closed（閉じた角度・度）・metal（金具の色を選べるか）・cardColors（カード等の色）・defLeather・defThread・defMetal・cam */
export const COLOR_MODELS = {
  'coinbox-refill': { name: 'N-Coin（コインボックスリフィル・Micro5・BOX 型）', parts: coinboxParts(), mesh: (th) => coinboxMesh({}, th), closed: 180, metal: true, defMetal: 'brass', defLeather: 'mano01', defThread: 'sc_4', cam: { yaw: -0.65, pitch: 0.55, fit: 0.86, fov: 0.5 } },
  'npad-micro5': { name: 'N-Pad（Micro5 のシステム手帳）', parts: npadParts({}), mesh: th => npadMesh({ dims: false }, th), closed: 180, metal: true, defMetal: 'silver', defLeather: 'mano01', defThread: 'sc_4', cam: { yaw: 0.35, pitch: 0.65, fit: 0.9, fov: 0.5 } },
  'ncase2': { name: 'N-case2（ラウンドジップ・Micro5）', parts: ncaseParts(), mesh: th => ncaseMesh({}, th), closed: 180, metal: true, defMetal: 'brass', defLeather: 'mano01', defThread: 'sc_4', cam: { yaw: -0.65, pitch: 0.55, fit: 0.9, fov: 0.5 } },
  'nthrough-mini6': { name: 'N-through（mini6・窓つき）', parts: nthroughParts(), mesh: th => nthroughMesh({}, th), closed: 180, metal: true, defMetal: 'silver', defLeather: 'mano01', defThread: 'sc_4', cam: { yaw: -0.6, pitch: 0.6, fit: 0.9, fov: 0.5 } },
  'nwallet-micro5': { name: 'N-wallet（Micro5・フラップ）', parts: nwalletParts(), mesh: th => nwalletMesh({}, th), closed: 180, metal: true, defMetal: 'brass', defLeather: 'mano01', defThread: 'sc_4', cam: { yaw: 0.6, pitch: 0.85, fit: 0.95, fov: 0.5 } },
  'nclassic-a6': { name: 'N-Classic（A6）', parts: nclassicParts(), mesh: th => nclassicMesh({}, th), closed: 180, metal: true, defMetal: 'silver', defLeather: 'mano01', defThread: 'sc_4', cam: { yaw: 0.5, pitch: 0.6, fit: 0.9, fov: 0.5 } },
  'nclassic-mini6': { name: 'N-Classic（mini6）', parts: nclassicParts(), mesh: th => nclassicMesh({ size: 'mini6' }, th), closed: 180, metal: true, defMetal: 'silver', defLeather: 'mano01', defThread: 'sc_4', cam: { yaw: 0.5, pitch: 0.6, fit: 0.9, fov: 0.5 } },
  'card4-coin': bifold('二つ折り財布（カード 4 段＋小銭入れ）', { slots: 4, coin: true, coinType: 'flap' }),
  'card4-box': bifold('二つ折り財布（カード 4 段＋箱型の小銭入れ）', { slots: 4, coin: true, coinType: 'box' }),
  'card4': bifold('二つ折り財布（カード 4 段・小銭入れなし）', { slots: 4, coin: false }),
  'gate-card6': { name: '観音開きのカード入れ（4 面）', parts: gateParts(), mesh: th => gateMesh({}, th), cardColors: gateParams({}).cardColors, closed: 180, metal: false, defLeather: 'mano01', defThread: 'sc_4', cam: { yaw: 0.35, pitch: 0.7, fit: 0.9, fov: 0.5 } },
  'tri-card3': { name: '三つ折りのカード入れ（3 面）', parts: triParts(), mesh: th => triMesh({}, th), cardColors: triParams({}).cardColors, closed: 180, metal: true, defMetal: 'silver', defLeather: 'mano01', defThread: 'sc_4', cam: { yaw: 0.35, pitch: 0.7, fit: 0.9, fov: 0.5 } },
};
export const COLOR_DEFAULT_MODEL = 'coinbox-refill';
/** あとから作品を足す（新しい作品の部品が自分で登録するとき用・同じ形の項目を渡す） */
export function registerColorModel(id, model) { COLOR_MODELS[id] = model; }

/** URL（?m=…&body=…&thread=…&metal=…）から選んだもの { model, picks:{部品:革の id}, thread, metal } を読む。知らない id は捨てる */
export function colorPicksFromQuery(search, textures, stitchColors) {
  const q = new URLSearchParams(search || ''), mid = COLOR_MODELS[q.get('m')] ? q.get('m') : COLOR_DEFAULT_MODEL, model = COLOR_MODELS[mid];
  const ids = new Set((textures || []).map(t => t.id)), picks = {};
  for (const p of model.parts) { const v = q.get(p.key); if (v && ids.has(v)) picks[p.key] = v; }
  const th = q.get('thread'), thread = (stitchColors || []).some(s => s.id === th) ? th : null;
  const mt = q.get('metal'), metal = model.metal && COLOR_METALS.some(m => m.id === mt) ? mt : null;
  return { model: mid, picks, thread, metal };
}
/** どこから来たか（2026-12-18 事業主「作品集からオーダーしてもらう形」「販売サイトの説明欄にはカラーシミュレーションのためと補足し、サイト内での購入を前提」）
 *  work＝作品集の作品番号（NF2026_574 など）：この色で作品集の相談ページ（特別オーダー）へ進める。
 *  from＝販売サイトの印：色の見本として使い、ご購入は元のサイトで（このページから外へ誘わない）。 */
export const COLOR_SITES = { minne: 'minne', creema: 'Creema', base: 'BASE', stores: 'STORES', mercari: 'メルカリ', rakuma: 'ラクマ', paypay: 'Yahoo!フリマ', pinkoi: 'Pinkoi' };
/** 販売サイトから来た人への案内（BASE・STORES は取引メッセージが無いので、ご注文のあとのメールで受ける・2026-12-18 説明欄に載せたのと同じ言い方） */
/* いま色を付けている所の名前（立体と一緒に画面の上に残す・2026-12-18 事業主「A」） */
export function colorTabName(mid, tab) {
  const m = COLOR_MODELS[mid]; if (!m) return '';
  if (tab === 'all') return '全部の革';
  if (tab === 'thread') return '糸';
  if (tab === 'metal') return m.metal ? '金具' : '';
  const p = m.parts.find(x => x.key === tab); return p ? p.name.replace(/（.*）/, '') : '';
}

export function colorFromMessage(from) {
  const s = COLOR_SITES[from]; if (!s) return null;
  const where = from === 'base' || from === 'stores' ? 'ご注文のあと、こちらからお送りするメールへのご返信' : `${s} の取引メッセージ`;
  return `このページは色の見本（カラーシミュレーション）用です。ご購入は ${s} の商品ページからお願いします。選んだ組み合わせは「組み合わせをコピー」を押して、${where}に貼り付けてお送りください。`;
}
export function colorOriginFromQuery(search) {
  const q = new URLSearchParams(search || ''), w = q.get('work') || '', fr = (q.get('from') || '').toLowerCase();
  return { work: /^NF\d{4}_\d{1,5}$/.test(w) ? w : null, from: Object.prototype.hasOwnProperty.call(COLOR_SITES, fr) ? fr : null };
}
/** 作品集の相談ページ（order_estimate/hearing-ai.html）へ渡す控え。作品集の色のシミュレーターと同じ形（sessionStorage nsf_hearing_sim） */
export function colorHearingPayload(mid, picks, thread, metal, textures, stitchColors, workId, imageDataUrl = '', now = Date.now()) {
  const model = COLOR_MODELS[mid] || COLOR_MODELS[COLOR_DEFAULT_MODEL], byId = new Map((textures || []).map(t => [t.id, t]));
  const parts = model.parts.map(p => ({ label: p.name, leatherName: colorLeatherName(byId.get(picks[p.key] || model.defLeather)) }));
  const sc = (stitchColors || []).find(c => c.id === thread);
  if (sc) parts.push({ label: '糸', leatherName: sc.jp ? `${sc.jp}（${sc.label || ''}）`.replace('（）', '') : (sc.label || sc.id) });
  if (imageDataUrl && parts.length) parts[0].imageDataUrl = imageDataUrl;
  const mt = model.metal ? COLOR_METALS.find(m => m.id === metal) : null;
  return { workId, at: now, metalColor: mt ? mt.name : '', parts, model: mid, source: 'nscad-color' };
}
/** 選んだものを URL の ? 以降にする（作品・部品の順・糸・金具） */
export function colorQueryOf(mid, picks, thread, metal) {
  const model = COLOR_MODELS[mid] || COLOR_MODELS[COLOR_DEFAULT_MODEL], q = new URLSearchParams({ m: mid });
  for (const p of model.parts) if (picks[p.key]) q.set(p.key, picks[p.key]);
  if (thread) q.set('thread', thread);
  if (metal && model.metal) q.set('metal', metal);
  return '?' + q.toString();
}
/** 革の呼び名：「BULGARO ブラウン（Lo Stivale）」 */
export function colorLeatherName(t) {
  if (!t) return '（未選択）';
  const maker = leatherMaker(t); return t.name + (maker ? `（${maker}）` : '');
}
/** 糸の呼び名：「ビニモMBT #2 スカーレット」 */
export function colorThreadName(s) { return s ? [s.name, s.jp].filter(Boolean).join(' ') : '（未選択）'; }
/** 事業主に届ける文（お客様が貼り付ける）：作品名・部品ごとの革・糸・金具・同じ画面を開くリンク */
export function colorChoiceText(mid, picks, thread, textures, stitchColors, pageUrl = COLOR_PAGE_URL, metal = null) {
  const model = COLOR_MODELS[mid] || COLOR_MODELS[COLOR_DEFAULT_MODEL], byId = new Map((textures || []).map(t => [t.id, t]));
  const lines = [`【色えらび】${model.name}`];
  for (const p of model.parts) lines.push(`${p.name}：${colorLeatherName(byId.get(picks[p.key]))}`);
  lines.push(`糸：${colorThreadName((stitchColors || []).find(s => s.id === thread))}`);
  if (model.metal) lines.push(`金具：${(COLOR_METALS.find(m => m.id === metal) || { name: '（未選択）' }).name}`);
  lines.push(pageUrl + colorQueryOf(mid, picks, thread, metal));
  return lines.join('\n');
}
/** 選べる革（在庫で絞る）：filter は own（手元にある革だけ）か order（取り寄せできる革まで）。種類ごとにまとめ、手元にある種類を先に */
export function colorLeatherGroups(textures, stock, filter) {
  const list = (textures || []).filter(t => stockAvail(stock, t.id, filter));
  const g = groupLeathers(list);
  const ownN = x => x.colors.filter(c => { const k = stockBadge(stock, c.id).kind; return k === 'own' || k === 'low'; }).length;
  return g.sort((a, b) => ownN(b) - ownN(a) || a.key.localeCompare(b.key, 'ja'));
}

/* ---------------- 画面 ---------------- */
const hexLin = h => { const n = parseInt(String(h || '#f0eade').slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => Math.pow(v / 255, 2.2)); };
export function mountColorView(root, { textures = [], stitchColors = [], base = './', search = '', stockUrls = COLOR_STOCK_URLS, pageUrl = COLOR_PAGE_URL } = {}) {
  const doc = root.ownerDocument, el = (tag, attrs = {}, ...kids) => { const e = doc.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === 'class') e.className = v; else if (k.startsWith('on')) e[k] = v; else e.setAttribute(k, v); } for (const c of kids.flat()) if (c != null) e.append(c.nodeType ? c : doc.createTextNode(String(c))); return e; };
  const first = colorPicksFromQuery(search, textures, stitchColors), model = COLOR_MODELS[first.model];
  const st = { mid: first.model, picks: { ...first.picks }, thread: first.thread || model.defThread, metal: first.metal || model.defMetal || null, tab: 'all', theta: model.closed, cam: { ...model.cam }, stock: null, filter: 'own' };
  const byId = new Map(textures.map(t => [t.id, t])), origin = colorOriginFromQuery(search);
  root.innerHTML = '';
  const cv = el('canvas', { class: 'cv-canvas', 'aria-label': '立体（指でなぞると回ります）' });
  const range = el('input', { type: 'range', min: '0', max: '180', step: '2', value: '180', 'aria-label': '開け閉め' });
  const btn = (label, fn) => el('button', { type: 'button', onclick: fn }, label);
  const now = el('p', { class: 'cv-now', 'aria-live': 'polite' });
  const stage = el('div', { class: 'cv-stage' }, cv, el('div', { class: 'cv-ctl' }, btn('開ける', () => setTheta(0)), range, btn('閉じる', () => setTheta(180))), now);
  const tabs = el('div', { class: 'cv-tabs', role: 'tablist' }), filterBox = el('div', { class: 'cv-filter' }), list = el('div', { class: 'cv-list' });
  /* 作品を替える（同じ仕組みで全作品を選べる・替えると色は作品の既定に戻る） */
  const picker = el('select', { class: 'cv-model', 'aria-label': '作品', onchange: e => { try { const o = new URLSearchParams(colorQueryOf(e.target.value, {}, null, null)); if (origin.from) o.set('from', origin.from);   /* 作品を替えたら作品集の番号は外す（別の作品の番号で相談に進まない）・販売サイトの印は残す */ doc.defaultView.location.search = '?' + o.toString(); } catch { /* 開けないときは何もしない */ } } }, ...Object.entries(COLOR_MODELS).map(([id, m]) => { const o = el('option', { value: id }, m.name); if (id === first.model) o.selected = true; return o; }));
  const result = el('pre', { class: 'cv-result' }), copyMsg = el('span', { class: 'cv-copied', 'aria-live': 'polite' });
  root.append(el('header', { class: 'cv-head' }, el('div', { class: 'cv-eyebrow' }, "N's factory ・ 色えらび"), el('h1', {}, model.name), picker, el('p', {}, '指でなぞると回せます。下でパーツを選んでから、革と糸の色を押してください。')),
    stage,
    el('section', { class: 'cv-out' }, el('h2', {}, '選んだ組み合わせ'), result,
      originBox(),
      el('div', { class: 'cv-btns' }, origin.work ? el('button', { type: 'button', class: 'main', 'data-cv': 'order', onclick: () => toHearing() }, 'この色で特別オーダーを相談する') : null, btn('組み合わせをコピー', () => copy(colorChoiceText(st.mid, st.picks, st.thread, textures, stitchColors, pageUrl, st.metal), 'コピーしました。ご注文・ご相談のメッセージに貼り付けてお送りください')), copyMsg),
      el('p', { class: 'cv-note' }, 'コピーした文をご注文・ご相談のメッセージに貼り付けてお送りください。文の最後のリンクを開くと、同じ組み合わせの立体が出ます。画面の色と質感は見本の写真から作っていて、実物とは少し違います（画面のほうが明るく見えます）。')),
    tabs, filterBox, list);

  /* 来た所に合わせた案内：作品集から＝特別オーダーへ進める／販売サイトから＝色の見本・ご購入は元のサイトで */
  function originBox() {
    if (origin.work) return el('p', { class: 'cv-origin' }, `作品集の ${origin.work} をもとに、色を選んだ特別オーダーを相談できます。「この色で特別オーダーを相談する」を押すと、選んだ色と立体の絵を持ったまま相談のページへ進みます。`);
    if (origin.from) return el('p', { class: 'cv-origin' }, colorFromMessage(origin.from));
    return null;
  }
  function snapshot() {
    try { const w = 480, h = Math.max(1, Math.round(w * cv.height / Math.max(1, cv.width))), c = doc.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#26272c'; g.fillRect(0, 0, w, h); g.drawImage(cv, 0, 0, w, h); return c.toDataURL('image/png'); }   /* 相談ページは color_sim_N.png の名前でオーダー進捗へ送るので PNG にする */ catch { return ''; }
  }
  function toHearing() {
    const win = doc.defaultView, store = win.sessionStorage;
    let payload = colorHearingPayload(st.mid, st.picks, st.thread, st.metal, textures, stitchColors, origin.work, snapshot());
    try { store.setItem('nsf_hearing_sim', JSON.stringify(payload)); }
    catch { try { payload = colorHearingPayload(st.mid, st.picks, st.thread, st.metal, textures, stitchColors, origin.work, ''); store.setItem('nsf_hearing_sim', JSON.stringify(payload)); } catch { /* 置けなくても相談ページへは進む */ } }
    try { win.location.href = new URL('../order_estimate/hearing-ai.html?work=' + encodeURIComponent(origin.work), win.location.href).href; } catch { /* 開けないときは何もしない */ }
  }
  const R = createWalletRenderer(cv), imgs = new Map();
  if (!R) stage.prepend(el('p', { class: 'cv-note' }, 'この端末では立体を表示できません（WebGL2 が使えません）。下で色を選ぶことはできます。'));
  const loadImg = id => { if (imgs.has(id)) return imgs.get(id); const t = byId.get(id); const pr = new Promise(res => { if (!t) return res(null); const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = base + t.file; }); imgs.set(id, pr); return pr; };
  let mesh = null, meshTheta = null, busy = false, again = false;
  async function draw() {
    if (!R) return; if (busy) { again = true; return; } busy = true;
    const r = cv.getBoundingClientRect(), dpr = Math.min(2, (doc.defaultView && doc.defaultView.devicePixelRatio) || 1);
    cv.width = Math.max(1, Math.round(r.width * dpr)); cv.height = Math.max(1, Math.round(r.height * dpr));
    if (meshTheta !== st.theta) { mesh = COLOR_MODELS[st.mid].mesh(st.theta * Math.PI / 180); meshTheta = st.theta; }
    const sc = stitchColors.find(s => s.id === st.thread), looks = { thread: { ...WALLET_MATERIALS.thread, tint: hexLin(sc ? sc.hex : '#F0EADE') }, metal: { ...WALLET_MATERIALS.metal, tint: (COLOR_METALS.find(m => m.id === st.metal) || COLOR_METALS[0]).tint },
      paper: { tint: hexLin('#f7f5ef'), spec: 0.2, gloss: 10 }, passport: { tint: hexLin('#22304f'), spec: 0.3, gloss: 20 }, pen: { tint: hexLin('#d9dde4'), spec: 1.2, gloss: 60 }, penGrip: { tint: hexLin('#2b2f36'), spec: 0.4, gloss: 20 }, dim: { tint: hexLin('#e0342a'), spec: 0, gloss: 4 } };
    (COLOR_MODELS[st.mid].cardColors || []).forEach((h, i) => { looks['card' + i] = { tint: hexLin(h), spec: 0.6, gloss: 50 }; });
    for (const p of COLOR_MODELS[st.mid].parts) {
      const im = await loadImg(st.picks[p.key]);
      looks[p.key] = { img: im, tint: [1, 1, 1], mm: 40, bump: 0.12, spec: 0.4, gloss: 24 };
      looks['edge:' + p.key] = { img: im, tint: [0.55, 0.5, 0.46], mm: 40, bump: 0, spec: 0.6, gloss: 26 };
    }
    looks.default = looks[COLOR_MODELS[st.mid].parts[0].key];
    if (st.cam.fit) { const b = mesh.bounds, c = [0, 1, 2].map(k => (b.min[k] + b.max[k]) / 2), span = Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]), asp = cv.width / cv.height, fit = asp < 1 ? Math.max(st.cam.fit, 1.08) : st.cam.fit; st.cam = { ...st.cam, target: c, dist: span / 2 / Math.tan(st.cam.fov / 2) / Math.min(1, asp) * fit }; }   /* 縦長（スマホ）は横の幅で決まるので、少し引く */
    R.setScene(mesh, looks); R.render(st.cam);
    busy = false; if (again) { again = false; draw(); }
  }
  function setTheta(v) { st.theta = Math.max(0, Math.min(180, Math.round(+v / 2) * 2)); range.value = String(st.theta); st.cam = { ...st.cam, fit: st.cam.fit || 0 }; draw(); }
  range.oninput = () => setTheta(range.value);
  /* 回す（1 本指）・寄る（2 本指でつまむ・ホイール） */
  const ptr = new Map(); let pinch = null, drag = null;
  cv.onpointerdown = e => { ptr.set(e.pointerId, [e.clientX, e.clientY]); cv.setPointerCapture && cv.setPointerCapture(e.pointerId); if (ptr.size === 2) { const [a, b] = [...ptr.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), dist: st.cam.dist }; drag = null; } else drag = { x: e.clientX, y: e.clientY, c: { ...st.cam }, moved: false }; };
  cv.onpointermove = e => {
    if (!ptr.has(e.pointerId)) return; ptr.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch && ptr.size === 2) { const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); st.cam = { ...st.cam, fit: 0, dist: pinch.dist * pinch.d / Math.max(10, d) }; R && R.render(st.cam); return; }
    if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true; if (!drag.moved) return;
    st.cam = { ...drag.c, fit: 0, yaw: drag.c.yaw - dx * 0.01, pitch: Math.max(-1.5, Math.min(1.5, drag.c.pitch + dy * 0.01)) }; R && R.render(st.cam);
  };
  cv.onpointerup = cv.onpointercancel = e => {
    ptr.delete(e.pointerId); if (ptr.size < 2) pinch = null;
    const d = drag; drag = null; if (!d || d.moved || !R || e.type === 'pointercancel') return;
    const r = cv.getBoundingClientRect(), k = cv.width / r.width, m = R.pick((e.clientX - r.left) * k, (e.clientY - r.top) * k), key = m && m.replace(/^edge:/, '');
    if (key && COLOR_MODELS[st.mid].parts.some(p => p.key === key)) { st.tab = key; renderTabs(); renderList(); }   /* 立体のパーツを押すと、そのパーツを選ぶ */
  };
  cv.onwheel = e => { e.preventDefault(); st.cam = { ...st.cam, fit: 0, dist: st.cam.dist * (e.deltaY > 0 ? 1.1 : 0.9) }; R && R.render(st.cam); };

  function renderTabs() {
    now.textContent = 'いま色を付ける所：' + colorTabName(st.mid, st.tab);
    tabs.innerHTML = '';
    const items = [{ key: 'all', name: '全部の革' }, ...COLOR_MODELS[st.mid].parts.map(p => ({ key: p.key, name: p.name.replace(/（.*）/, '') })), { key: 'thread', name: '糸' }, ...(COLOR_MODELS[st.mid].metal ? [{ key: 'metal', name: '金具' }] : [])];
    for (const it of items) tabs.append(el('button', { type: 'button', role: 'tab', 'aria-selected': String(st.tab === it.key), class: st.tab === it.key ? 'on' : '', onclick: () => { st.tab = it.key; renderTabs(); renderList(); } }, it.name));
  }
  const badgeText = id => { const b = stockBadge(st.stock, id); return b.kind === 'low' ? '残りわずか' : b.kind === 'order' ? '取り寄せ 2〜4週' : ''; };
  function renderList() {
    list.innerHTML = ''; filterBox.innerHTML = '';
    const tex = id => byId.get(id), cur = st.tab === 'all' ? null : st.picks[st.tab];
    if (st.tab === 'thread') {
      const g = el('div', { class: 'cv-chips' });
      for (const s of stitchColors) g.append(el('button', { type: 'button', class: 'cv-chip' + (s.id === st.thread ? ' on' : ''), title: colorThreadName(s), onclick: () => { st.thread = s.id; renderList(); refresh(); } }, el('span', { class: 'cv-sw', style: `background:${s.hex}` }), el('span', { class: 'cv-cn' }, [s.label, s.jp].filter(Boolean).join(' '))));
      list.append(el('h3', {}, '糸の色（ビニモMBT）'), g); return;
    }
    if (st.tab === 'metal') {
      const g = el('div', { class: 'cv-chips' }), css = t => `rgb(${t.map(v => Math.round(Math.pow(v, 1 / 2.2) * 255)).join(',')})`;
      for (const m of COLOR_METALS) g.append(el('button', { type: 'button', class: 'cv-chip' + (m.id === st.metal ? ' on' : ''), title: m.name, onclick: () => { st.metal = m.id; renderList(); refresh(); } }, el('span', { class: 'cv-sw', style: `background:radial-gradient(circle at 35% 35%,#fff8,${css(m.tint)} 55%)` }), el('span', { class: 'cv-cn' }, m.name)));
      list.append(el('h3', {}, '金具の色（ホック・リングなど）'), g); return;
    }
    const ok = st.stock && st.stock.ok;
    if (ok) for (const [f, label] of [['own', 'すぐ作れる革'], ['order', '取り寄せの革も見る（2〜4週）']]) filterBox.append(el('button', { type: 'button', class: st.filter === f ? 'on' : '', onclick: () => { st.filter = f; renderList(); } }, label));
    else filterBox.append(el('span', { class: 'cv-note' }, st.stock ? '在庫の表が読めなかったので、すべての革を出しています（在庫はお問い合わせください）。' : '在庫を確かめています…'));
    const target = st.tab === 'all' ? '全部のパーツ' : COLOR_MODELS[st.mid].parts.find(p => p.key === st.tab).name;
    list.append(el('p', { class: 'cv-target' }, `押した革を「${target}」に使います`));
    for (const g of colorLeatherGroups(textures, st.stock, st.filter)) {
      const chips = el('div', { class: 'cv-chips' });
      for (const c of g.colors) {
        const t = tex(c.id), b = badgeText(c.id);
        chips.append(el('button', { type: 'button', class: 'cv-chip' + (c.id === cur ? ' on' : ''), title: colorLeatherName(t), onclick: () => pickLeather(c.id) },
          el('span', { class: 'cv-sw', style: `background:${c.avg || '#888'} url('${base}${t.file}') center/cover` }), el('span', { class: 'cv-cn' }, c.color), b ? el('span', { class: 'cv-badge' }, b) : null));
      }
      list.append(el('h3', {}, g.type + (g.maker ? `（${g.maker}）` : '')), chips);
    }
  }
  function pickLeather(id) {
    if (st.tab === 'all') for (const p of COLOR_MODELS[st.mid].parts) st.picks[p.key] = id; else st.picks[st.tab] = id;
    renderList(); refresh();
  }
  function refresh() {
    result.textContent = colorChoiceText(st.mid, st.picks, st.thread, textures, stitchColors, pageUrl, st.metal).split('\n').slice(0, -1).join('\n');
    try { const o = new URLSearchParams(colorQueryOf(st.mid, st.picks, st.thread, st.metal)); if (origin.work) o.set('work', origin.work); if (origin.from) o.set('from', origin.from); doc.defaultView.history.replaceState(null, '', '?' + o.toString()); }   /* 来た所（作品番号・販売サイトの印）は読み込み直しても残す（2026-12-18 本番で消えるのを確認して直した） */ catch { /* file:// などで履歴を書き換えられなくても続ける */ }
    draw();
  }
  async function copy(text, msg) {
    try { await doc.defaultView.navigator.clipboard.writeText(text); copyMsg.textContent = msg; }
    catch { result.textContent = text; copyMsg.textContent = 'コピーできなかったので、上の文を長押しして選んでコピーしてください'; }
  }
  /* 最初の革：URL に無いパーツは、作品の既定の革（手元に無ければ手元の革の 1 つ目） */
  function fillDefaults() {
    const ownFirst = textures.find(t => stockAvail(st.stock, t.id, 'own'))?.id, def = stockAvail(st.stock, model.defLeather, 'own') && byId.has(model.defLeather) ? model.defLeather : (ownFirst || textures[0]?.id);
    for (const p of model.parts) if (!st.picks[p.key]) st.picks[p.key] = def;
  }
  fillDefaults(); renderTabs(); renderList(); refresh();
  loadStock(stockUrls).then(s => { st.stock = s; if (!first.picks[model.parts[0].key]) { for (const p of model.parts) if (!first.picks[p.key]) delete st.picks[p.key]; fillDefaults(); } renderList(); refresh(); });
  doc.defaultView.addEventListener?.('resize', () => draw());
  return { st, draw, refresh, choiceText: () => colorChoiceText(st.mid, st.picks, st.thread, textures, stitchColors, pageUrl, st.metal) };
}
