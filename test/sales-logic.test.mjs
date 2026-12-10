import test from "node:test";
import assert from "node:assert/strict";
import * as S from "../sales-logic.js";

const items = [{ name: "A", price: 100 }, { name: "B", price: 250 }, { name: "C", price: 30 }];
const base = [{ name: "A", qty: 15, amount: 1500 }, { name: "B", qty: 2, amount: 500 }, { name: "お休み中", qty: 4, amount: 800 }];

test("cartToDelta：個数が入った商品だけ、値段つきで", () => {
  assert.deepEqual(S.cartToDelta(items, [3, 0, 1]), [{ name: "A", qty: 3, price: 100 }, { name: "C", qty: 1, price: 30 }]);
  assert.deepEqual(S.cartToDelta(items, [0, 0, 0]), []);
});

test("buildTarget：今までの送信内容と同じ形（レジの商品の順、そのあとにそれ以外）", () => {
  const t = S.buildTarget(items, base, [S.cartToDelta(items, [3, 0, 1])]);
  assert.deepEqual(t, [
    { name: "A", qty: 18, amount: 1800 },
    { name: "B", qty: 2, amount: 500 },
    { name: "C", qty: 1, amount: 30 },
    { name: "お休み中", qty: 4, amount: 800 },
  ]);
});

test("buildTarget：同じ土台と同じ会計からは、何回作っても同じ数字（押し直しても二重にならない）", () => {
  const deltas = [S.cartToDelta(items, [3, 0, 0]), S.cartToDelta(items, [2, 1, 0])];
  const a = S.buildTarget(items, base, deltas);
  const b = S.buildTarget(items, base, deltas);
  assert.deepEqual(a, b);
  assert.equal(a[0].qty, 20);   // 15 +3 +2
  assert.equal(a[1].qty, 3);
});

test("落とし穴の再現：保存できていたのに失敗に見えた場合でも、退避した土台を使えば二重にならない", () => {
  const delta = S.cartToDelta(items, [3, 0, 0]);
  const pending = S.addDelta(S.emptyPending(), delta, base);
  const sent = S.buildTarget(items, pending.base, pending.deltas);          // 18 を送った。実はGASに保存された
  // ここでリロード。GASを読み直すと 18 だが、退避した土台（15）を使い続ける
  const restored = S.parsePending(S.serializePending(pending));
  const again = S.buildTarget(items, restored.base, restored.deltas);
  assert.deepEqual(again, sent);
  assert.equal(again[0].qty, 18);
  // もし読み直した 18 を土台にしてしまうと 21 になる（これを防いでいる）
  assert.equal(S.buildTarget(items, sent, restored.deltas)[0].qty, 21);
});

test("buildTarget：会計のあとでお休み・削除になった商品の分も失わない", () => {
  const delta = [{ name: "お休み中", qty: 1, price: 200 }, { name: "消した商品", qty: 2, price: 50 }];
  const t = S.buildTarget(items, base, [delta]);
  assert.deepEqual(t.slice(3), [{ name: "お休み中", qty: 5, amount: 1000 }, { name: "消した商品", qty: 2, amount: 100 }]);
});

test("addDelta：土台は最初に決まったものを使い続ける。空の会計は足さない", () => {
  let p = S.addDelta(S.emptyPending(), [{ name: "A", qty: 3, price: 100 }], base, "20261210");
  assert.equal(p.base, base);
  assert.equal(p.date, "20261210");
  const other = [{ name: "A", qty: 99, amount: 9900 }];
  p = S.addDelta(p, [{ name: "A", qty: 2, price: 100 }], other, "20261211");
  assert.equal(p.base, base);
  assert.equal(p.date, "20261210");   // 日付も最初に足した日のまま
  assert.equal(p.deltas.length, 2);
  assert.equal(S.addDelta(p, [], other), p);
  // 累計を読めなかったときは土台なしで退避し、あとで決める
  const offline = S.addDelta(S.emptyPending(), [{ name: "A", qty: 1, price: 100 }], null);
  assert.equal(offline.base, null);
  assert.equal(S.hasPending(offline), true);
});

test("parsePending：壊れた中身や空は「何もない」として扱う", () => {
  assert.deepEqual(S.parsePending(null), S.emptyPending());
  assert.deepEqual(S.parsePending("こわれた"), S.emptyPending());
  assert.deepEqual(S.parsePending('{"base":[],"deltas":[]}'), S.emptyPending());
  assert.deepEqual(S.parsePending('{"base":null,"deltas":[[{"name":"A","qty":-1,"price":1}]]}'), S.emptyPending());
  const p = { base, deltas: [[{ name: "A", qty: 3, price: 100 }]], date: "20261210" };
  assert.deepEqual(S.parsePending(S.serializePending(p)), p);
  // 日付が無い古い形は date: null（＝今日のものとは扱わない）
  assert.deepEqual(S.parsePending('{"base":null,"deltas":[[{"name":"A","qty":3,"price":100}]]}'), { base: null, deltas: p.deltas, date: null });
});

test("normalizeBase", () => {
  assert.deepEqual(S.normalizeBase([{ name: "A", qty: 1, amount: 100, extra: 1 }, null, { name: "" }, { name: "B" }]),
    [{ name: "A", qty: 1, amount: 100 }, { name: "B", qty: 0, amount: 0 }]);
  assert.throws(() => S.normalizeBase({}));
});

test("salesRows：「15 +3 +2」の形。未保存の会計→今回のカゴの順", () => {
  const d1 = [{ name: "A", qty: 3, price: 100 }];
  const cart = [{ name: "A", qty: 2, price: 100 }, { name: "C", qty: 1, price: 30 }];
  const rows = S.salesRows(["A", "B", "C"], base, [d1], cart);
  assert.deepEqual(rows, [
    { name: "A", base: 15, adds: [3, 2], total: 20 },
    { name: "B", base: 2, adds: [], total: 2 },
    { name: "C", base: 0, adds: [1], total: 1 },
    { name: "お休み中", base: 4, adds: [], total: 4 },
  ]);
  // 累計を読めていないときは、足す分だけ分かる
  assert.deepEqual(S.salesRows(["A"], null, [d1], []), [{ name: "A", base: null, adds: [3], total: null }]);
});

test("日付：端末の時計で yyyymmdd。日付が変わった未保存分は今日のものとして扱わない", () => {
  assert.equal(S.dayKey(new Date(2026, 11, 10, 23, 59)), "20261210");
  assert.equal(S.dayKey(new Date(2027, 0, 5, 0, 0)), "20270105");
  assert.equal(S.dayLabel("20261210"), "12/10");
  assert.equal(S.dayLabel(null), "前");
  const p = S.addDelta(S.emptyPending(), [{ name: "A", qty: 3, price: 100 }], base, "20261210");
  assert.equal(S.isStale(p, "20261210"), false);
  assert.equal(S.isStale(p, "20261211"), true);
  assert.equal(S.isStale({ ...p, date: null }, "20261210"), true);   // 古い形
  assert.equal(S.isStale(S.emptyPending(), "20261211"), false);       // 未保存が無ければ関係ない
});

test("summarize：控え用に商品ごとにまとめる", () => {
  assert.deepEqual(S.summarize([[{ name: "A", qty: 3, price: 100 }], [{ name: "A", qty: 2, price: 100 }, { name: "C", qty: 1, price: 30 }]]),
    [{ name: "A", qty: 5 }, { name: "C", qty: 1 }]);
});

test("日付ごとの売上：一覧は新しい順、形のおかしいものは捨てる", () => {
  assert.deepEqual(S.parseDayList(["20261209", "20261211", "abc", "2026121", 20261210, "20261211"]), ["20261211", "20261210", "20261209"]);
  assert.deepEqual(S.parseDayList([]), []);
  assert.throws(() => S.parseDayList({}));
});

test("日付ごとの売上：見出しと合計", () => {
  assert.equal(S.dayTitle("20261210", 2026), "12月10日（木）");
  assert.equal(S.dayTitle("20270105", 2026), "2027年1月5日（火）");
  assert.equal(S.dayTitle("x"), "");
  assert.deepEqual(S.daySummary([{ name: "A", qty: 3, amount: 300 }, { name: "B", qty: 0, amount: 0 }, { name: "C", qty: 2, amount: 60 }]),
    { rows: [{ name: "A", qty: 3, amount: 300 }, { name: "C", qty: 2, amount: 60 }], qty: 5, amount: 360 });
  assert.deepEqual(S.daySummary([]), { rows: [], qty: 0, amount: 0 });
});
