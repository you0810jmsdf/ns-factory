// めぐり手帳の集計（バッジ・区分ごとの進み具合）。画面の描画は map.js 側。
const GROUPS = ['国指定', '国選定', '国選択', '国登録', '県指定', '市指定'];
const COUNT_BADGES = [1, 5, 10, 25, 50, 100];

export function regionOf(designation) {
  return GROUPS.includes(designation) ? designation : 'その他';
}

// items: 掲載中の文化財の配列、visited: 訪問ずみの文化財 ID の集合
export function summarize(items, visited) {
  const total = items.length, done = items.filter((s) => visited.has(s.id)).length;
  const regions = GROUPS.map((name) => ({ name, label: name, total: 0, done: 0 }));
  items.forEach((s) => {
    const r = regions.find((x) => x.name === regionOf(s.designation));
    if (!r) return;
    r.total++; if (visited.has(s.id)) r.done++;
  });
  const badges = [];
  COUNT_BADGES.filter((n) => n <= total).forEach((n) => badges.push({
    key: 'n' + n, label: n === 1 ? 'はじめの一件' : n + '件 めぐり', got: done >= n, remain: Math.max(0, n - done),
  }));
  regions.filter((r) => r.total > 0).forEach((r) => badges.push({
    key: 'r' + r.name, label: r.name + ' ぜんぶ', got: r.done >= r.total, remain: r.total - r.done, sub: r.done + '／' + r.total,
  }));
  const next = badges.filter((b) => !b.got).sort((a, b) => a.remain - b.remain)[0] || null;
  return { total, done, regions, badges, next };
}
