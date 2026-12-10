// 売上の一時保存と、GASに送る累計の組み立て（DOM・fetch・localStorage には触れない）
//
// 考え方
//   ・GASには「足す数」ではなく「この累計にする」という数字を送る。同じ数字は何回送っても結果が同じ。
//   ・まだ保存できていない会計（deltas）は端末に退避する。
//   ・そのとき、足す前の累計（base）も一緒に退避して、保存が通るまで土台として使い続ける。
//     土台を途中でGASから読み直すと、「実は保存できていた分」にもう一度足してしまうため。
export const PENDING_KEY = "cookieee.pendingSales";

const isCount = (n) => Number.isInteger(n) && n > 0;
const isAmount = (n) => typeof n === "number" && Number.isFinite(n);

export function emptyPending() {
  return { base: null, deltas: [], date: null };
}

// 端末の時計での「今日」。GASは日付ごとのファイル（uriagekosuu20261210.json）に保存するので、
// 退避した会計がどの日のものかを覚えておく。日付が変わった分は、次の日のファイルに混ぜない
export function dayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}
export function dayLabel(key) {
  return /^\d{8}$/.test(key || "") ? `${+key.slice(4, 6)}/${+key.slice(6, 8)}` : "前";
}

// 退避してある会計が、今日のものではない（日付が無い古い形もふくむ）
export function isStale(p, today) {
  return p.deltas.length > 0 && p.date !== today;
}

// 保存できなかった会計の中身を、商品ごとにまとめる（控え用）
export function summarize(deltas) {
  const m = new Map();
  for (const delta of deltas) for (const d of delta) m.set(d.name, (m.get(d.name) || 0) + d.qty);
  return [...m].map(([name, qty]) => ({ name, qty }));
}

// GASから読んだ累計を、使う項目だけにそろえる。形がおかしければ例外
export function normalizeBase(raw) {
  if (!Array.isArray(raw)) throw new Error("累計が配列ではありません");
  return raw.filter((u) => u && typeof u.name === "string" && u.name !== "").map((u) => ({
    name: u.name,
    qty: Number.isFinite(u.qty) ? u.qty : 0,
    amount: Number.isFinite(u.amount) ? u.amount : 0,
  }));
}

// いまのカゴ（個数の配列）を、1回の会計の記録にする
export function cartToDelta(items, qtys) {
  return items.map((it, i) => ({ name: it.name, qty: qtys[i], price: it.price })).filter((d) => isCount(d.qty));
}

function cleanDelta(delta) {
  if (!Array.isArray(delta)) return null;
  const out = delta.filter((d) => d && typeof d.name === "string" && d.name !== "" && isCount(d.qty) && isAmount(d.price))
    .map((d) => ({ name: d.name, qty: d.qty, price: d.price }));
  return out.length ? out : null;
}

// 端末に退避してあった文字列を読む。壊れていたら「何もない」として扱う
export function parsePending(text) {
  try {
    const p = JSON.parse(text);
    if (!p || !Array.isArray(p.deltas)) return emptyPending();
    const deltas = p.deltas.map(cleanDelta).filter(Boolean);
    if (!deltas.length) return emptyPending();
    return {
      base: p.base === null || p.base === undefined ? null : normalizeBase(p.base),
      deltas,
      date: typeof p.date === "string" && /^\d{8}$/.test(p.date) ? p.date : null,
    };
  } catch (e) {
    return emptyPending();
  }
}

export function serializePending(p) {
  return JSON.stringify({ base: p.base, deltas: p.deltas, date: p.date });
}

export function hasPending(p) {
  return p.deltas.length > 0;
}

// 会計を1件足す。土台がまだ決まっていなければ、いま分かっている累計を土台にする
export function addDelta(p, delta, knownBase, today = dayKey()) {
  const clean = cleanDelta(delta);
  if (!clean) return p;
  return { base: p.base ?? knownBase ?? null, deltas: [...p.deltas, clean], date: p.date ?? today };
}

function sumByName(deltas) {
  const m = new Map();
  for (const delta of deltas) for (const d of delta) {
    const cur = m.get(d.name) || { qty: 0, amount: 0 };
    m.set(d.name, { qty: cur.qty + d.qty, amount: cur.amount + d.qty * d.price });
  }
  return m;
}

// GASに送る累計。土台＋未保存の会計ぜんぶ。
// 並びと形は今までと同じ：いまレジに出ている商品の順、そのあとにそれ以外（お休み・消した商品）の記録
export function buildTarget(items, base, deltas) {
  const baseBy = new Map(base.map((u) => [u.name, u]));
  const add = sumByName(deltas);
  const names = new Set(items.map((it) => it.name));
  const out = items.map((it) => {
    const qty = (baseBy.get(it.name)?.qty || 0) + (add.get(it.name)?.qty || 0);
    return { name: it.name, qty, amount: it.price * qty };
  });
  for (const u of base) {
    if (names.has(u.name)) continue;
    const a = add.get(u.name);
    out.push({ name: u.name, qty: u.qty + (a ? a.qty : 0), amount: u.amount + (a ? a.amount : 0) });
  }
  for (const [name, a] of add) {
    if (names.has(name) || baseBy.has(name)) continue;
    out.push({ name, qty: a.qty, amount: a.amount });
  }
  return out;
}

// 売上の画面に出す行。「15 +3 +2」の 15 が base、+3 と +2 が adds。
// base が null のときは、累計をまだ読み込めていない
export function salesRows(names, base, deltas, cart) {
  const baseBy = base ? new Map(base.map((u) => [u.name, u.qty])) : null;
  const all = cart && cart.length ? [...deltas, cart] : deltas;
  const seen = new Set();
  const rows = [];
  const push = (name) => {
    if (seen.has(name)) return;
    seen.add(name);
    const adds = all.map((delta) => delta.find((d) => d.name === name)?.qty || 0).filter((q) => q > 0);
    const b = baseBy ? baseBy.get(name) || 0 : null;
    rows.push({ name, base: b, adds, total: b === null ? null : b + adds.reduce((s, q) => s + q, 0) });
  };
  names.forEach(push);
  for (const delta of all) for (const d of delta) push(d.name);
  if (base) for (const u of base) if (u.qty > 0) push(u.name);
  return rows;
}

// ---- 日付ごとの売上を見る（管理画面） ----
export const GAS_URL = "https://script.google.com/macros/s/AKfycbzh5KJPpKJdr-AblkWEz7BjDB2EAGeDaB0gLExhR3haYmgfy7mbPTdNJPOQYZ0EfCF7Aw/exec";

// GASが返す「売上ファイルのある日付」を、正しい形のものだけ、新しい順にそろえる
export function parseDayList(raw) {
  if (!Array.isArray(raw)) throw new Error("日付の一覧が配列ではありません");
  const ok = raw.map((d) => String(d)).filter((d) => /^\d{8}$/.test(d));
  return [...new Set(ok)].sort().reverse();
}

// "20261210" → "12月10日（木）"。年が今年と違うときは年も付ける
export function dayTitle(key, thisYear = new Date().getFullYear()) {
  if (!/^\d{8}$/.test(key || "")) return "";
  const y = +key.slice(0, 4), m = +key.slice(4, 6), d = +key.slice(6, 8);
  const w = "日月火水木金土"[new Date(y, m - 1, d).getDay()];
  return `${y === thisYear ? "" : y + "年"}${m}月${d}日（${w}）`;
}

// その日の売上を、売れた商品だけ・合計つきにする
export function daySummary(raw) {
  const rows = normalizeBase(raw).filter((u) => u.qty > 0);
  return {
    rows,
    qty: rows.reduce((s, u) => s + u.qty, 0),
    amount: rows.reduce((s, u) => s + u.amount, 0),
  };
}
