// 型紙ギャラリー：「ギャラリーに登録」ボタン1つで、タイトル・著作権表示・説明・利用条件を自動で整え、個人情報の疑いを調べる（事業主 2026-11-02）。
// この部品は、整える計算だけ（画面にも通信にも触れない）。保存先・公開・審査はまだ無い：いまは「整形のプレビュー」まで。
export const GALLERY_LICENSES = ['personal', 'commercial'];   /* personal＝個人で楽しむ用（作った物の販売はしない）・commercial＝作った革製品の販売まで可（型紙そのものの再配布はしない） */
export const GALLERY_LIMITS = { title: 60, author: 30, description: 400, url: 200 };
/** 登録の受け口（Cloudflare Worker leather-cad-gallery・保存先は D1。gallery-worker/README.md）。承認待ちで受け、運営者が承認すると公開される。 */
export const GALLERY_ENDPOINT = 'https://leather-cad-gallery.bouncy-xenoposeidon.workers.dev';

/** 図面タブの名前（ファイル名のことが多い）から、ギャラリーのタイトルの初期値を作る：拡張子と日付の頭（20261101_）を外し、_ を空白にする。空なら ''。 */
export function galleryTitleFrom(name) {
  let s = String(name ?? '').trim().replace(/\.(lcc|json|svg|dxf|ncad)$/i, '');
  s = s.replace(/^\d{8}[_\-\s]+/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s.slice(0, GALLERY_LIMITS.title);
}
/** 著作権表示：「© 2026 作者名」。作者名が空なら ''。 */
export function galleryCopyright(author, year) {
  const a = String(author ?? '').trim();
  return a ? `© ${year} ${a}` : '';
}
/** 登録する図面の数え方（説明文と画面の「出るもの」で使う）。shapes は登録する図形、holes は縫い穴。外接矩形が無ければ null。 */
export function galleryStats(shapes, holes, bbox) {
  if (!bbox) return null;
  return { shapes: shapes.length, holes: holes.length, w: +(bbox.maxX - bbox.minX).toFixed(1), h: +(bbox.maxY - bbox.minY).toFixed(1) };
}
/** https:// で始まる 1 行の宛先だけ通す（作者のページ＝販売先のリンク）。空は「なし」で通す。 */
export function galleryUrlOk(s) {
  const u = String(s ?? '').trim();
  if (!u) return true;
  return u.length <= GALLERY_LIMITS.url && /^https:\/\/[^\s<>"']+$/.test(u);
}

/* 個人情報の疑い：図面の文字・計算メモ・タブ名・タイトル・説明の中から、メール・電話・郵便番号・住所・リンクらしき文字を探す。人名は見分けられない（画面でそう断る）。 */
const PII_PATTERNS = [
  ['email', /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g],
  ['url', /https?:\/\/[^\s<>"']+/g],
  ['postal', /(?<![\d\-ー−‐])〒?\s?\d{3}[-ー−‐]\d{4}(?![\d\-ー−‐])/g],   /* 電話番号の後ろ 123-4567 を郵便番号と取り違えない */
  ['phone', /(?<![\d.])0\d{1,4}[-ー−‐ ]\d{1,4}[-ー−‐ ]\d{3,4}(?![\d.])|(?<![\d.])0[5789]0\d{8}(?!\d)/g],
  ['address', /(?:北海道|東京都|京都府|大阪府|[一-龥]{2,3}県)[一-龥ぁ-んァ-ヶー0-9０-９]{1,10}[市区町村郡]/g],
];
/** 作者が「作者のページ」欄に自分で書いたURL（公開前提）と、同じ場所のリンクか。ownUrl 自身、またはその下（ownUrl の末尾に / を足した続き）だけ。例：ownUrl が .../ns-factory/ なら .../ns-factory/JHCS.html も同じ場所。 */
function isOwnPageLink(link, ownUrl) {
  const own = String(ownUrl ?? '').normalize('NFKC').trim();
  if (!galleryUrlOk(own)) return false;
  const l = link.replace(/[。、，．,.)）」』】]+$/u, '');   /* 文の終わりの句読点・閉じ括弧はリンクに含めない */
  const base = own.replace(/\/+$/, '');
  return l === base || l.startsWith(base + '/') || l.startsWith(base + '?') || l.startsWith(base + '#');
}
/** texts：[{ where: 'text'|'memo'|'name'|'title'|'desc', text }]。返すのは [{ kind, where, text }]（同じ場所・同じ文字は1件）。
 *  opts.ownUrl：作者のページ（自分で公開するリンク）。同じ場所のリンクは疑いにしない（他の場所のリンク・メール・電話などは今までどおり）。 */
export function galleryPiiScan(texts, opts = {}) {
  const out = [], seen = new Set();
  for (const { where, text } of texts) {
    const src = String(text ?? '').normalize('NFKC');
    if (!src) continue;
    for (const [kind, re] of PII_PATTERNS) {
      for (const m of src.matchAll(re)) {
        if (kind === 'url' && isOwnPageLink(m[0], opts.ownUrl)) continue;
        const key = `${kind}|${where}|${m[0]}`;
        if (seen.has(key)) continue;
        seen.add(key); out.push({ kind, where, text: m[0].slice(0, 40) });
      }
    }
  }
  return out;
}
/** 受け口へ送る（text/plain＝事前確認の往復が要らない）。戻りは { status, out }。つながらないときは throw。 */
export async function galleryPost(path, body) {
  const res = await globalThis.fetch(GALLERY_ENDPOINT + path, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), credentials: 'omit' });
  return { status: res.status, out: await res.json().catch(() => ({})) };
}
/** 図面の中の文字（文字図形・計算メモ）を、個人情報の調べ用にまとめる。 */
export function galleryDocTexts(doc) {
  const list = [];
  for (const s of doc.shapes ?? []) if (s.type === 'text' && s.text) list.push({ where: 'text', text: s.text });
  for (const m of doc.calcMemos ?? []) { if (m.note) list.push({ where: 'memo', text: m.note }); if (m.expr) list.push({ where: 'memo', text: m.expr }); }
  return list;
}

/** 送る図面：図面の全部から、写真（画像の図形）と計算メモ（本人のメモ）を除いたもの。もとの図面は変えない。 */
export function galleryPayloadDoc(doc) {
  const { calcMemos, ...rest } = doc;
  return { ...rest, shapes: (doc.shapes ?? []).filter(s => s.type !== 'image') };
}

/** 入力の点検。返すのは { ok, errors:[コード] }：title / author / license / url / description / empty（登録する図形が無い）。 */
export function galleryCheck({ title, author, license, url, description, stats }) {
  const errors = [];
  if (!stats) errors.push('empty');
  if (!String(title ?? '').trim()) errors.push('title');
  else if (String(title).trim().length > GALLERY_LIMITS.title) errors.push('title');
  if (!String(author ?? '').trim() || String(author).trim().length > GALLERY_LIMITS.author) errors.push('author');
  if (!GALLERY_LICENSES.includes(license)) errors.push('license');
  if (!galleryUrlOk(url)) errors.push('url');
  if (String(description ?? '').length > GALLERY_LIMITS.description) errors.push('description');
  return { ok: !errors.length, errors };
}
/** 整形の結果（登録する中身のひな形）。保存先ができたら、これをそのまま送る。 */
export function galleryEntry({ title, author, license, url, description, stats, year }) {
  return { title: String(title).trim(), author: String(author).trim(), copyright: galleryCopyright(author, year), license, authorUrl: String(url ?? '').trim(), description: String(description ?? '').trim(), stats };
}

/* ── 利用者の設計（事業主 2026-12-15「利用者がどんな設計をしたのか、今後の機能改善のために、保存時に私も見れるようにしたい」・同意は不要と決定）。
   保存のたびに、図面（JSON）を運営者の保管庫（leather-cad-gallery の /design・D1・公開しない）へ送る。送るのは公開版（https://you0810jmsdf.github.io）だけ。
   作家の端末（nsf_ga_optout=1）・作家本人の登録では送らない。送れなくても保存は止めない（待たない・知らせない）。写真・下絵の絵・元に戻す履歴は外して送る。 */
export const DESIGN_HOST = 'you0810jmsdf.github.io', DESIGN_DEVICE_KEY = 'ncad_design_device', DESIGN_MAX_CHARS = 900_000;
/** 送り先。公開版でなければ null（手元の file://・localhost からは送らない） */
export const designShareUrl = loc => loc && loc.protocol === 'https:' && loc.hostname === DESIGN_HOST ? GALLERY_ENDPOINT + '/design' : null;
/** 送る図面：写真・下絵の絵（data: で始まる長い文字）・元に戻す履歴・下絵の絵の束を外した複製。元の図面は変えない */
export function designShareDoc(doc) {
  const { undoHistory, carveImages, ...rest } = doc || {};
  return JSON.parse(JSON.stringify(rest, (k, v) => typeof v === 'string' && v.length > 200 && v.startsWith('data:') ? '' : v));
}
/** 端末の印（端末ごとのランダム文字24字）。はじめて送るときに作り、ブラウザに覚える。覚えられなければ毎回作る */
export function designDevice(storage, rand = globalThis.crypto) {
  try { const v = storage?.getItem(DESIGN_DEVICE_KEY); if (/^[A-Za-z0-9_-]{24,64}$/.test(v || '')) return v; } catch { /* 読めないブラウザ */ }
  const a = new Uint8Array(24); if (rand?.getRandomValues) rand.getRandomValues(a); else for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256);
  const v = [...a].map(b => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'[b % 64]).join('');
  try { storage?.setItem(DESIGN_DEVICE_KEY, v); } catch { /* 覚えられない */ }
  return v;
}
/** 保存した図面を送る。戻りは送ったかどうかの理由（'sent' / 'off'（公開版でない）/ 'owner' / 'empty' / 'big' / 'dup'（この画面で前に送ったものと同じ）/ 'error'）。例外は投げない */
export async function shareDesign({ doc, name = '', ver = '', reg = null, owner = false, stats = null, loc = globalThis.location, storage = null, fetchFn = globalThis.fetch, last = null, info = null } = {}) {
  try {
    const url = designShareUrl(loc); if (!url || typeof fetchFn !== 'function') return 'off';
    if (owner) return 'owner';
    try { if (storage?.getItem('nsf_ga_optout') === '1') return 'owner'; } catch { /* 読めない */ }
    if (!doc?.shapes?.length) return 'empty';
    const d = designShareDoc(doc), text = JSON.stringify(d); if (text.length > DESIGN_MAX_CHARS) return 'big';
    if (last && last.text === text) return 'dup';
    const body = { token: designDevice(storage), doc: d, name: String(name || '').slice(0, 120), ver: String(ver || '').slice(0, 40), ...(reg?.pid ? { pid: reg.pid, kind: reg.kind || '' } : {}), ...(stats ? { stats } : {}) };
    const bodyText = JSON.stringify(body), ka = designBytes(bodyText) < DESIGN_KEEPALIVE_BYTES;
    const post = keepalive => fetchFn(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: bodyText, credentials: 'omit', keepalive });
    let res = null;
    try { res = await post(ka); }
    catch { if (ka) { try { res = await post(false); if (info) info.why = 'retry'; } catch { res = null; } } }   /* 閉じても送り切る送り方は、ほかの送信と合わせて 64KB まで。断られたら、普通の送り方でもう一度 */
    if (!res) { designKeep(storage, bodyText); if (info) info.why = 'net'; return 'error'; }
    if (res.status !== 200) {
      const s = Number(res.status) || 0; if (info) info.why = 'h' + s;
      if (s === 429 || s >= 500) designKeep(storage, bodyText);   /* 混雑・一時の故障：次に開いたときに送り直す。図面そのものが断られた（400・413）ときは覚えない */
      return 'error';
    }
    designForget(storage);
    if (last) last.text = text;   /* 届いたものだけ覚える（届かなければ、次の保存でもう一度送る） */
    return 'sent';
  } catch { if (info) info.why = 'ex'; return 'error'; }
}
/* 2026-12-25：保存した図面が届かないことがあった。「閉じても送り切る送り方（keepalive）」は 64KB までなのに、文字数（6万字）で判定していて、
   日本語（1字3バイト）の多い図面は 6万字未満でも送れなかった → バイト数で判定する。届かなかった図面は1件だけ端末に覚え、次に開いたときに送り直す。 */
export const DESIGN_KEEPALIVE_BYTES = 60_000, DESIGN_PENDING_KEY = 'ncad_design_pending', DESIGN_PENDING_MAX = 1_000_000;
/** 送る本文の大きさ（UTF-8 のバイト数） */
export const designBytes = text => { try { return new TextEncoder().encode(String(text)).length; } catch { return String(text).length * 3; } };
function designKeep(storage, bodyText) { try { if (bodyText.length <= DESIGN_PENDING_MAX) storage?.setItem(DESIGN_PENDING_KEY, bodyText); } catch { /* 覚えられない（容量など）：あきらめる */ } }
function designForget(storage) { try { storage?.removeItem?.(DESIGN_PENDING_KEY); } catch { /* 消せなくても困らない */ } }
/** 届かなかった図面を送り直す（開いたときに1回）。戻りは 'none'（覚えていない）/ 'off' / 'owner' / 'sent' / 'drop'（図面そのものが断られた：捨てる）/ 'error'（まだ届かない：覚えたまま）。例外は投げない */
export async function resendDesign({ loc = globalThis.location, storage = null, fetchFn = globalThis.fetch, info = null } = {}) {
  try {
    const url = designShareUrl(loc); if (!url || typeof fetchFn !== 'function') return 'off';
    if (storage?.getItem('nsf_ga_optout') === '1') return 'owner';
    const bodyText = storage?.getItem(DESIGN_PENDING_KEY); if (!bodyText) return 'none';
    const res = await fetchFn(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: bodyText, credentials: 'omit', keepalive: false });
    const s = Number(res?.status) || 0;
    if (s === 200) { designForget(storage); return 'sent'; }
    if (info) info.why = 'h' + s;
    if (s >= 400 && s < 500 && s !== 429) { designForget(storage); return 'drop'; }
    return 'error';
  } catch { if (info) info.why = 'net'; return 'error'; }
}
