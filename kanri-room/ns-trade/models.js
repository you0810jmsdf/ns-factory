/* N's Trade のモデル（手法）と過去検証（2026-12-15 事業主「モデルとして登録して、ボタン一つで検証できるようにしたい」決定A＝サイトの画面）。
 * - 計算だけのファイル。通信・画面の操作はしない（index.html が足を渡して呼ぶ。node からも読める）。
 * - 検証は「過去にこのルールで売り買いしていたら」の数字を出すだけ。注文・練習売買にはつながらない。
 * - モデルを足すときは MODELS に1件足す（kind ごとの判定は KINDS に書く）。
 * 約束ごと（全モデル共通）：
 *   - 確定した足だけで判定し、合図の足の次の足の始値で入る。
 *   - 同じ足の中で損切りと利確の両方に届いたら、損切りとみなす（控えめ）。始値が損切り・利確を越えて始まったら始値で決済。
 *   - 建玉は1つずつ（持っている間の合図は見ない）。
 *   - 費用：売買の差 片道0.015%（往復0.03%）＋ 保有費 1日0.04%（保有時間で日割り）。GMO のレバレッジ取引に近い値。
 */
(function (root) {
  "use strict";
  const HOUR = 3600;
  const COST_ROUND = 0.03;      // 往復の売買の差（％）
  const HOLD_PER_DAY = 0.04;    // 保有費（％/日）
  const LEARN = { from: Date.UTC(2021, 11, 31, 15) / 1000, to: Date.UTC(2024, 11, 31, 15) / 1000 };   // 2022-01-01〜2024-12-31（日本時間）
  const CONFIRM_FROM = LEARN.to;                                                                     // 2025-01-01（日本時間）以降
  const T_BAR = 2.5;   // 確認の t値の基準（両側5% を試す形の数4で割った正規分布の値 ≒ 2.50）
  const MIN_N = 30, MIN_AVG = 0.05;

  // ---- 指標（画面のチャートと同じ作り方：EMA は最初の n 本の単純平均から・RSI はワイルダー式） ----
  function ema(vals, n) {
    const out = new Array(vals.length).fill(null), k = 2 / (n + 1); let e = null, sum = 0, cnt = 0;
    for (let i = 0; i < vals.length; i++) {
      if (e == null) { sum += vals[i]; cnt++; if (cnt === n) { e = sum / n; out[i] = e; } }
      else { e = vals[i] * k + e * (1 - k); out[i] = e; }
    }
    return out;
  }
  function rsi(c, n) {
    const out = new Array(c.length).fill(null); let ag = 0, al = 0;
    for (let i = 1; i < c.length; i++) {
      const d = c[i] - c[i - 1], g = Math.max(d, 0), l = Math.max(-d, 0);
      if (i <= n) { ag += g / n; al += l / n; if (i === n) out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al); }
      else { ag = (ag * (n - 1) + g) / n; al = (al * (n - 1) + l) / n; out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al); }
    }
    return out;
  }

  // ---- モデルの一覧 ----
  const MODELS = [
    {
      id: "ema200-rsi-pullback",
      name: "EMA200＋RSI 押し目買い・戻り売り（4時間足）",
      kind: "ema_rsi_pullback",
      interval: "4hour",
      source: { label: "X：あやさん（@mzgaangy）の投稿", url: "https://x.com/mzgaangy", note: "FX の手法として紹介されたもの。成績はご本人の申告で、ここでは確かめていません。" },
      added: "2026-12-15",
      rules: [
        "大きな流れ：終値が EMA200 より上なら買いだけ、下なら売りだけ。",
        "買い：RSI(14) が 40 を下回ったあと、40 を上抜けた足が陽線で確定 → 次の足の始値で買う。",
        "売り：RSI(14) が 60 を上回ったあと、60 を下抜けた足が陰線で確定 → 次の足の始値で売る。",
        "損切り：直近の安値の下（売りは直近の高値の上）。ここでは合図の足を含む直近10本（約40時間）の最安値・最高値。",
        "利確：損切り幅の 1.5倍／2倍（両方を出して比べる）。",
        "使わない場面「EMA200 が横ばい」は、EMA200 の直近30本（5日）の動きが ±1% 未満のときとし、この条件あり・なしの両方を出す。",
        "「重要な経済指標の前は入らない」は、指標の日程データが無いので入れていない。"
      ],
      params: { emaN: 200, rsiN: 14, buyLevel: 40, sellLevel: 60, swingBars: 10, flatBars: 30, flatPct: 1.0 },
      variants: [
        { id: "rr15", label: "利確1.5倍", rr: 1.5, flat: false },
        { id: "rr20", label: "利確2倍", rr: 2.0, flat: false },
        { id: "rr15f", label: "利確1.5倍＋横ばいは見送り", rr: 1.5, flat: true },
        { id: "rr20f", label: "利確2倍＋横ばいは見送り", rr: 2.0, flat: true }
      ]
    }
  ];

  // ---- 合図の判定（kind ごと）：足 i が確定した時点で、入るなら {side, stop} を返す ----
  const KINDS = {
    ema_rsi_pullback: {
      prepare(bars, p) {
        const c = bars.map((b) => b.c);
        return { e: ema(c, p.emaN), r: rsi(c, p.rsiN) };
      },
      warmup: (p) => Math.max(p.emaN, p.rsiN + 1, p.swingBars, p.flatBars + p.emaN),
      signal(bars, i, ind, p, v) {
        const b = bars[i], e = ind.e[i], r0 = ind.r[i - 1], r1 = ind.r[i];
        if (e == null || r0 == null || r1 == null) return null;
        if (v.flat) {
          const e0 = ind.e[i - p.flatBars];
          if (e0 == null || Math.abs(e / e0 - 1) * 100 < p.flatPct) return null;
        }
        let lo = Infinity, hi = -Infinity;
        for (let j = i - p.swingBars + 1; j <= i; j++) { lo = Math.min(lo, bars[j].l); hi = Math.max(hi, bars[j].h); }
        if (b.c > e && r0 < p.buyLevel && r1 >= p.buyLevel && b.c > b.o) return { side: 1, stop: lo };
        if (b.c < e && r0 > p.sellLevel && r1 <= p.sellLevel && b.c < b.o) return { side: -1, stop: hi };
        return null;
      }
    }
  };

  // ---- 売買の模擬 ----
  function simulate(bars, model, variant) {
    const K = KINDS[model.kind], p = model.params, ind = K.prepare(bars, p), trades = [];
    const sec = bars.length > 1 ? bars[1].t - bars[0].t : 4 * HOUR;
    let i = Math.max(K.warmup(p), 1);
    while (i < bars.length - 1) {
      const s = K.signal(bars, i, ind, p, variant);
      if (!s) { i++; continue; }
      const ei = i + 1, entry = bars[ei].o, risk = (entry - s.stop) * s.side;
      if (!(risk > 0)) { i++; continue; }   // 始値が損切りの位置を越えていたら入らない
      const target = entry + s.side * risk * variant.rr;
      let exit = null, xi = null, why = "";
      for (let k = ei; k < bars.length; k++) {
        const b = bars[k];
        const open = b.o, adverse = s.side > 0 ? b.l <= s.stop : b.h >= s.stop, favor = s.side > 0 ? b.h >= target : b.l <= target;
        if (k > ei && (s.side > 0 ? open <= s.stop : open >= s.stop)) { exit = open; xi = k; why = "損切り(窓)"; break; }
        if (k > ei && (s.side > 0 ? open >= target : open <= target)) { exit = open; xi = k; why = "利確(窓)"; break; }
        if (adverse) { exit = s.stop; xi = k; why = "損切り"; break; }
        if (favor) { exit = target; xi = k; why = "利確"; break; }
      }
      if (exit == null) break;   // まだ決済されていない建玉は数えない
      const holdH = ((bars[xi].t + sec) - bars[ei].t) / HOUR;   // 決済した足の終わりまで持ったとみなす（控えめ）
      const gross = (exit / entry - 1) * 100 * s.side;
      const net = gross - COST_ROUND - HOLD_PER_DAY * holdH / 24;
      trades.push({ side: s.side, sigT: bars[i].t, inT: bars[ei].t, outT: bars[xi].t, entry, stop: s.stop, target, exit, why, holdH, gross, net, riskPct: risk / entry * 100 });
      i = xi + 1;
    }
    return { trades };
  }

  function stats(trades) {
    const n = trades.length, r = trades.map((t) => t.net);
    if (!n) return { n: 0 };
    const sum = r.reduce((a, b) => a + b, 0), avg = sum / n;
    const sd = n > 1 ? Math.sqrt(r.reduce((a, b) => a + (b - avg) ** 2, 0) / (n - 1)) : 0;
    let run = 0, maxLoss = 0, cum = 0, peak = 0, dd = 0;
    for (const x of r) { run = x < 0 ? run + 1 : 0; maxLoss = Math.max(maxLoss, run); cum += x; peak = Math.max(peak, cum); dd = Math.min(dd, cum - peak); }
    const wins = r.filter((x) => x > 0).length;
    return {
      n, wins, winRate: wins / n * 100, avg, sum, t: sd > 0 ? avg / (sd / Math.sqrt(n)) : 0, maxLossStreak: maxLoss, maxDD: dd,
      longs: trades.filter((t) => t.side > 0).length, shorts: trades.filter((t) => t.side < 0).length,
      holdH: trades.reduce((a, t) => a + t.holdH, 0) / n
    };
  }

  // 合否（仮説の合否表と同じ考え方・結果を見る前に固定）：両期間で30件以上・平均+0.05%以上、確認の t値 ≥ 2.50
  function judge(learn, confirm) {
    const reasons = [];
    if ((learn.n || 0) < MIN_N) reasons.push(`学習の取引が${learn.n || 0}件（30件未満）`);
    if ((confirm.n || 0) < MIN_N) reasons.push(`確認の取引が${confirm.n || 0}件（30件未満）`);
    if (learn.n && learn.avg < MIN_AVG) reasons.push(`学習の平均が${learn.avg.toFixed(3)}%（+0.05%未満）`);
    if (confirm.n && confirm.avg < MIN_AVG) reasons.push(`確認の平均が${confirm.avg.toFixed(3)}%（+0.05%未満）`);
    if (confirm.n && confirm.t < T_BAR) reasons.push(`確認のt値が${confirm.t.toFixed(2)}（${T_BAR}未満）`);
    return { pass: reasons.length === 0, reasons };
  }

  // 1つのモデルを全部の形で検証する。bars は確定した足だけ（古い順・{t(秒),o,h,l,c}）
  function backtest(model, bars) {
    const out = [];
    for (const v of model.variants) {
      const { trades } = simulate(bars, model, v);
      const learn = stats(trades.filter((t) => t.inT >= LEARN.from && t.inT < LEARN.to));
      const confirm = stats(trades.filter((t) => t.inT >= CONFIRM_FROM));
      out.push({ variant: v, trades: trades.filter((t) => t.inT >= LEARN.from), learn, confirm, judge: judge(learn, confirm) });
    }
    return out;
  }

  const api = { MODELS, KINDS, ema, rsi, simulate, stats, judge, backtest, LEARN, CONFIRM_FROM, T_BAR, MIN_N, MIN_AVG, COST_ROUND, HOLD_PER_DAY };
  if (typeof module === "object" && module.exports) module.exports = api; else root.NST_MODELS = api;
})(typeof window !== "undefined" ? window : globalThis);
