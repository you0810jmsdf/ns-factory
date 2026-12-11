// 購入先のリンク（事業主 2026-11-08「それぞれのリングデータにどこで販売されていたものなのか、URLとリンクをセットで管理し、いつでも購入できるようにしたい。楽天であればアフィリエイトで誘導すること」）。純粋関数。
// リングごとに、店名（shopName）と商品ページの URL（shopUrl）を持ち、「買う」リンクを作る。楽天の商品ページの URL は、アフィリエイトのリンクに自動で直す。
//   楽天アフィリエイトの ID は、公開されるリンクの URL に必ず含まれる値（秘密の鍵ではない）。N's factory の楽天アフィリエイト（店舗名ごとのリンクではなく、アカウントの共通 ID）。
//   ⛔ ここに楽天の API キー・アクセスキーを書かない（それは保全部の .env だけ）。
export const RAKUTEN_AFFILIATE_ID = '1ce87d88.dc83ba0b.1ce87d89.6c18bd86';
const RAKUTEN_HOST = /(^|\.)rakuten\.co\.jp$/;
/** イントレチャートの切り込みを抜くパンチ（クラフト社 28400・幅 7mm と 9mm）を売っている楽天のお店。小窓で選んだ幅のものを、お店ごとの「買う」リンクにする（buyLinkOf で楽天アフィリエイトに直る）。
 *  事業主 2026-12-08「2種類の工具を使う。アフィリエイトも含めて連携させたい」→ A：7mm と 9mm ／「パレット以外に販売している店はない？」→「全て掲載」。
 *  12-08 に確かめた値段はどこも 2,145円（税込）。在庫は日々変わるので画面には出さない（売り切れでも、お店のページで再入荷の知らせを受け取れる）。お店の名前は文言（intreShop_<キー>）の側に書く（英語の画面に日本語を出さない）。 */
export const INTRE_SHOPS = Object.freeze(['palette', 'goodleather', 'dubro', 'mabashi']);   /* mabashi：まばし商店（アイランドパピーの打ち具セット 8mm・事業主 2026-12-11「8mmと10mmのパンチの購入リンクも探して」。クラフト社のパンチは 7mm・9mm だけ。10mm は 12-11 に楽天で見つからず） */
export const INTRE_PUNCHES = Object.freeze({
  7: Object.freeze({ palette: 'https://item.rakuten.co.jp/lc-palette/c28400-07/', goodleather: 'https://item.rakuten.co.jp/good-leather/10003497/', dubro: 'https://item.rakuten.co.jp/dubro-works/intrecciatopunch/' }),
  8: Object.freeze({ mabashi: 'https://item.rakuten.co.jp/mabashistore/59082696160/' }),   /* アイランドパピー IPIT008（打ち具・デザインマップ・製作ガイドのセット・12-11 に 3,644円 送料無料） */
  9: Object.freeze({ palette: 'https://item.rakuten.co.jp/lc-palette/c28400-09/', goodleather: 'https://item.rakuten.co.jp/good-leather/10003497/', dubro: 'https://item.rakuten.co.jp/dubro-works/intrecciatopunch/' }),
});   /* ぱれっとは幅ごとに別ページ。グッドレザー・ドゥブロは1ページで幅を選ぶ */
/** 編み込みの革ひもを通す針（クラフト社 21193 特製レース針 太）。事業主 2026-12-08「針のリンクも同じ形で足して」→ A。12-08 に売っていたのは INTRE_SHOPS のうち ぱれっと（715円）・ドゥブロ（528円）。グッドレザーには無い（キーが無いお店は出さない）。 */
export const INTRE_NEEDLE = Object.freeze({ palette: 'https://item.rakuten.co.jp/lc-palette/c21193/', dubro: 'https://item.rakuten.co.jp/dubro-works/tokuseilacebari/' });
/** リンクに付いてきた計測用の値（検索結果から開いたときなど）は、アフィリエイトの邪魔なので外す。 */
const TRACKING = /^(scid|sc2id|rafcid|s-id|l-id|iasid|utm_[a-z]+)$/i;
/** 入力された URL を検算して、買うためのリンクにする。戻り値 { ok, href, shop: 'rakuten'|'other', affiliate, host }。ok=false は、http・https でない・URL でないもの。
 *  楽天（item.rakuten.co.jp など）→ https://hb.afl.rakuten.co.jp/hgc/<ID>/?pc=<商品URL>&m=<商品URL>。すでにアフィリエイトのリンク（hb.afl.rakuten.co.jp・a.r10.to）はそのまま。ID が空なら変換しない。 */
export function buyLinkOf(raw, id = RAKUTEN_AFFILIATE_ID) {
  let u; try { u = new URL(String(raw ?? '').trim()); } catch { return { ok: false }; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false };
  const host = u.hostname.toLowerCase();
  if (host === 'hb.afl.rakuten.co.jp' || host === 'a.r10.to') return { ok: true, href: u.href, shop: 'rakuten', affiliate: true, host };
  if (RAKUTEN_HOST.test(host) && id) {
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    const enc = encodeURIComponent(u.href); return { ok: true, href: `https://hb.afl.rakuten.co.jp/hgc/${id}/?pc=${enc}&m=${enc}`, shop: 'rakuten', affiliate: true, host };
  }
  return { ok: true, href: u.href, shop: RAKUTEN_HOST.test(host) ? 'rakuten' : 'other', affiliate: false, host };
}
/** 保存する URL（正規の形）。空欄は ''、URL でないものは null。 */
export function cleanShopUrl(raw) { const s = String(raw ?? '').trim(); if (!s) return ''; if (s.length > 600) return null; const b = buyLinkOf(s, ''); return b.ok ? new URL(s).href : null; }
