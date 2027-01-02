// 利用登録：2026-11-24〜 最初に開いたとき、名前・メール・区分（受講生／それ以外）を1回だけ登録してもらう（確認メールなし・オーナーのメールだけ確認メール）。
// 以前（10-14〜）：印刷・ファイル保存・書き出しの前に、登録（メールの確認リンク）を求める。登録者の利用（いつ・どの機能か）だけを、運営者のサーバー（GAS のスプレッドシート）へ記録する（事業主指示 2026-10-14）。
// 送るのは、登録のときの「メール・名前・区分・同意」と、利用のときの「機能名（短い英数字）」だけ。図形・文字・ファイル名・寸法は送らない。
// ⛔ ブラウザの中で動くので、プログラムを書き換えられる人は外せる。「普通の利用者に登録を促し、利用を数える」ための仕組み。
/** 保存・書き出し・印刷のとき、利用登録（メール確認）を求めるか。false の間は、登録していなくても通す（登録済みの人の利用記録は、これまでどおり取る）。有料版の機能のロック（パッチワーク・三つ折り・三面図）には影響しない。
 *  一時解除（2026-10-22 事業主指示：初回の方に確認メールが届かないため）。戻すときは true にして公開する。 */
/* 2026-11-30 事業主決定A「登録も後回し」：最初に開いたときの登録の窓をやめ、保存・書き出し・印刷を初めて押したときに求める形へ戻した（確認メールは無く、その場で登録済みになる）。
   理由：登録を最初に必須にした 11-24 以降、未登録の人のほとんどが何も押さずに帰っていた（利用モニタ：直近の未登録 22 台のうち、道具まで使ったのは 1 台）。 */
export const REG_GATE_ON = true;
export const REG_ENDPOINT = 'https://script.google.com/macros/s/AKfycbx4nv5oEVFqb_kmamGFFEjqQwJs4Hl4h89TlzDJ0R_SaHp0AEdcX91ShU8E5Eo27slZbQ/exec';   /* 登録サーバー（GAS の /exec・ncad-registration）の URL。空にすると、登録を求めず誰でも使える（止めたいときはここを空にして公開する） */
const REG_KEY = 'leather-cad.reg', REG_QUEUE_KEY = 'leather-cad.reg.queue', REG_DAY = 24 * 3600 * 1000, REG_QUEUE_MAX = 50;
export const REG_FEATURE_RE = /^[a-z0-9_]{1,24}$/, REG_KIND_RE = /^[A-Za-z0-9_.-]{1,24}$/;
/** 有料版の機能のロック（パッチワーク・三つ折り・三面図）を外せる「オーナーのメール」の照合値。メールそのものは書かない（公開されるプログラムのため）。ブラウザの中だけの仕組みなので、書き換えられる人には外せる（利用の抑止が目的）。 */
export const OWNER_EMAIL_HASH = '1o98r71vhte';
export const regOwnerHash = email => { const str = String(email || '').trim().toLowerCase() + '|ncad-owner-2026'; let h1 = 0xdeadbeef, h2 = 0x41c6ce57; for (let i = 0; i < str.length; i++) { const ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); } h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507); h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909); h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507); h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909); return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36); };
/** 登録の状態 {status, email} が、確認済みのオーナーのものか。 */
export const regIsOwner = state => !!state && state.status === 'ok' && regOwnerHash(state.email) === OWNER_EMAIL_HASH;
/** 応援者（OFUSE で応援した人・最後の応援から1年・2026-12-07 事業主決定）：登録済みで、サーバーが返した期限（yyyy-MM-dd・日本時間）が今日以降。 */
const SUP_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const regJstDay = (ms = Date.now()) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
export const regIsSupporter = (state, ms = Date.now()) => !!state && state.status === 'ok' && SUP_DAY_RE.test(state.supporterUntil || '') && state.supporterUntil >= regJstDay(ms);
export const regIsEmail = s => typeof s === 'string' && s.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(s);
/** 区分（2026-11-24 事業主決定：生徒とそれ以外を分ける・本人が選ぶ）。student＝教室・講座の受講生／general＝それ以外。 */
export const REG_KINDS = ['student', 'general'];
const PID_RE = /^[0-9a-f]{8}$/;

/** 登録の状態と通信をまとめた部品。storage は localStorage 相当、fetchFn は fetch 相当（どちらも差し替え可）。endpoint が空なら登録を求めない。
 *  状態 status：'none'（未登録）・'pending'（確認メール待ち）・'ok'（登録済み）。 */
export function createRegistration({ endpoint = REG_ENDPOINT, storage = null, fetchFn = null, now = () => Date.now(), rand = null, version = '' } = {}) {
  const read = key => { try { return JSON.parse(storage?.getItem(key) || 'null'); } catch { return null; } };
  const write = (key, value) => { try { storage?.setItem(key, JSON.stringify(value)); } catch { /* 保存できなくても今回の操作は続ける */ } };
  const token = () => { if (rand) return rand(); const a = new Uint8Array(16); (globalThis.crypto || { getRandomValues: v => v.map(() => Math.floor(Math.random() * 256)) }).getRandomValues(a); return [...a].map(b => b.toString(16).padStart(2, '0')).join(''); };
  let st = read(REG_KEY) || { status: 'none' };
  const save = () => write(REG_KEY, st);
  const post = body => fetchFn(endpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), credentials: 'omit', keepalive: true });
  let chain = Promise.resolve();
  const flush = async () => {
    const queue = read(REG_QUEUE_KEY) || [], sent = new Set();
    for (const q of queue) { try { const res = await post(q), json = await res.json(); if (json && json.ok === true) sent.add(q.rid); } catch { /* 次の機会に送り直す */ } }
    write(REG_QUEUE_KEY, (read(REG_QUEUE_KEY) || []).filter(q => !sent.has(q.rid)));   /* 送っている間に積まれた分は残す */
  };
  const api = {
    enabled: () => !!endpoint && typeof fetchFn === 'function',
    state: () => ({ status: st.status, email: st.email || '', nick: st.nick || '', kind: REG_KINDS.includes(st.kind) ? st.kind : '', pid: PID_RE.test(st.pid || '') ? st.pid : '', supporterUntil: SUP_DAY_RE.test(st.supporterUntil || '') ? st.supporterUntil : '', realName: st.rn === 1 }),
    allowed: () => !api.enabled() || st.status === 'ok',
    /** 最初に開いたとき、登録の窓を出すか（2026-11-24 事業主決定：最初に開いたとき必須・一度登録すれば2回目は不要）。
     *  未登録、または前の登録（10-14〜11-24）で名前・区分が無いとき true。確認メール待ち（オーナーのメールだけ）は出さない。 */
    needsProfile: () => api.enabled() && !regIsOwner(st) && (st.status === 'none' || !st.status || (st.status === 'ok' && (!REG_KINDS.includes(st.kind) || !String(st.nick || '').trim())) || api.stalePending() || api.needsRealName()),
    /** 受講生で登録済みなのに、本名での登録（2026-12-26 事業主決定A「生徒の方は本名で登録してほしい」）が済んでいないか。
     *  それより前に受講生で登録した端末は、次の保存・書き出し・印刷のときに1回だけ、名前の入れ直しを求める。入れ直したら端末に印（rn）を残し、次からは聞かない。
     *  登録済みのオーナーには、名前・区分の入れ直しも含めて求めない（2027-01-02 事業主指示：区分が受講生のオーナーに、保存のたびに窓が出ていた）。 */
    needsRealName: () => api.enabled() && !regIsOwner(st) && st.status === 'ok' && st.kind === 'student' && st.rn !== 1,
    /** 前の仕組み（10-14〜11-24：確認メール待ち）で止まったままの登録か。オーナーのメール以外は、もう確認メールを使わないので、窓を出して登録し直してもらう（同じ端末の合言葉で送れば、サーバーがその場で登録済みにする）。 */
    stalePending: () => st.status === 'pending' && regOwnerHash(st.email) !== OWNER_EMAIL_HASH,
    /** 登録。名前・メール・区分・同意を送る。ふつうはその場で登録済み（ok）。オーナーのメールだけは確認メールを待つ（pending）。
     *  同じメールでの登録し直し（名前・区分の書き直し）は、同じ端末の合言葉で送る（サーバーは行を増やさない）。 */
    async register({ email, name = '', nick = '', kind = '', consent = false } = {}) {
      const mail = String(email || '').trim(), cleanName = String(name || nick || '').replace(/\s+/g, ' ').trim().slice(0, 30);
      if (!regIsEmail(mail)) return { ok: false, error: 'email' };
      if (!cleanName) return { ok: false, error: 'name' };
      if (!REG_KINDS.includes(kind)) return { ok: false, error: 'kind' };
      if (consent !== true) return { ok: false, error: 'consent' };
      const same = st.token && String(st.email || '').toLowerCase() === mail.toLowerCase(), t = same ? st.token : token();
      try {
        const res = await post({ action: 'register', token: t, email: mail, name: cleanName, kind, consent: true, v: version }), json = await res.json();
        if (!json || json.ok !== true) return { ok: false, error: json?.error === 'limit' ? 'limit' : 'server' };
        const status = json.status === 'ok' ? 'ok' : 'pending';
        st = { status, token: t, email: mail, nick: cleanName, kind, pid: PID_RE.test(json.pid || '') ? json.pid : '', checkedAt: status === 'ok' ? now() : 0, rn: 1 }; save();   /* rn＝本名の案内を出した窓で登録した印 */ return { ok: true, status };
      } catch { return { ok: false, error: 'network' }; }
    },
    /** 確認メールのリンクを開いたか、サーバーに聞く。ok になれば登録済み。 */
    async check() {
      if (!st.token) return { status: 'none' };
      try {
        const res = await fetchFn(`${endpoint}?action=status&token=${encodeURIComponent(st.token)}`, { credentials: 'omit' }), json = await res.json(), s = json?.status;
        const more = { ...(PID_RE.test(json?.pid || '') ? { pid: json.pid } : {}), ...(REG_KINDS.includes(json?.kind) ? { kind: json.kind } : {}), supporterUntil: SUP_DAY_RE.test(json?.supporterUntil || '') ? json.supporterUntil : '' };   /* 利用者番号・区分（サーバーが返したら引き継ぐ。前の登録に番号を付けるのもここ） */
        if (s === 'ok') { st = { ...st, ...more, status: 'ok', checkedAt: now() }; save(); return { status: 'ok' }; }
        if (s === 'pending') { st = { ...st, ...more }; save(); return { status: 'pending' }; }
        if (s === 'revoked' || s === 'none') { st = { status: 'none' }; save(); return { status: 'none' }; }
        return { status: 'error' };
      } catch { return { status: 'error' }; }
    },
    /** 登録済みのとき、1日に1回だけ、まだ有効かをサーバーに聞く（取り消されたら未登録に戻る）。通信できなくても今までどおり使える。 */
    async refresh() { if (api.enabled() && st.status === 'ok' && now() - (st.checkedAt || 0) > REG_DAY) await api.check(); },
    /** 利用の記録。登録済みのときだけ、機能名を送る。送れなかった分は端末に残して、次の記録のときにまとめて送り直す（番号 rid で、サーバーが二重に数えない）。送信は1本ずつ順番に行う。 */
    track(feature, kind = '') {
      if (!api.enabled() || st.status !== 'ok' || !REG_FEATURE_RE.test(String(feature))) return Promise.resolve();
      const item = { action: 'use', token: st.token, feature: String(feature), v: version, rid: token() }; if (REG_KIND_RE.test(String(kind))) item.kind = String(kind);
      write(REG_QUEUE_KEY, [...(read(REG_QUEUE_KEY) || []), item].slice(-REG_QUEUE_MAX));
      chain = chain.then(flush).catch(() => {}); return chain;
    },
    /** この端末の登録を消す（共用のパソコンなど）。サーバーの登録は消えない。 */
    signOut() { st = { status: 'none' }; save(); write(REG_QUEUE_KEY, []); },
  };
  return api;
}
