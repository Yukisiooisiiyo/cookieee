import { test } from "node:test";
import assert from "node:assert/strict";
import { genreOf, presentTabs, countsByGenre, isVisible, TAB_ORDER, readCatalog, compareNames, displayOrder, tabsFor } from "./register-shared.js";

// item.json は読まない（商品が足されてもテストが壊れないように、固定の一覧を使う）
const PRODUCTS = {
  muffin: ["マフィンプレーン", "マフィン抹茶", "マフィンチョコチップ", "マフィンキャラメルバナナ", "マフィン紅茶", "マフィンココア", "マフィンさつまいも", "マフィン生チョコバナナ", "マフィンオレオクリーム"],
  baked: ["クッキーパック", "しぼりクッキー", "チョコチップクッキー", "アイシングクッキー", "紫芋クッキー", "お月見クッキー", "スノーボールクッキー", "さつまいもクッキー", "骨アイシング", "クリスタルボール", "チョコ付きクッキー", "スノーボール(15個入)", "ジンジャークッキー(10枚)", "ココアサブレ"],
  scone: ["ビスケット", "スコーンプレーン", "スコーン黒糖", "スコーンチョコチップ"],
  dog: ["犬用クッキー", "犬用ジャーキー"],
  other: ["シナモンロール"],
};

test("今の30商品が表どおりのジャンルになる", () => {
  assert.equal(Object.values(PRODUCTS).flat().length, 30);
  for (const [key, names] of Object.entries(PRODUCTS)) {
    for (const name of names) assert.equal(genreOf(name), key, name);
  }
});

test("判定の順番", () => {
  assert.equal(genreOf("犬用クッキー"), "dog");
  assert.equal(genreOf("クッキーマフィン"), "muffin");
  assert.equal(genreOf("ココアサブレ"), "baked");
  assert.equal(genreOf("骨アイシング"), "baked");
});

test("どの規則にも当たらない名前は「その他」", () => {
  for (const name of ["シナモンロール", "パウンドケーキ", "ほげ", "", undefined, null]) {
    assert.equal(genreOf(name), "other", String(name));
  }
});

test("半角カナでも当たる", () => {
  assert.equal(genreOf("ﾏﾌｨﾝﾌﾟﾚｰﾝ"), "muffin");
});

test("presentTabs は並び順どおりで、商品のないジャンルは出さない", () => {
  const keys = presentTabs(["other", "scone", "muffin", "baked", "muffin"]).map(t => t.key);
  assert.deepEqual(keys, ["all", "muffin", "baked", "scone", "other"]);
  assert.deepEqual(presentTabs(["dog", "other", "scone", "baked", "muffin"]).map(t => t.key), TAB_ORDER);
  assert.deepEqual(presentTabs([]), [{ key: "all", label: "すべて" }]);
});

test("countsByGenre はジャンルごとと全体の点数を数える", () => {
  const counts = countsByGenre(["muffin", "dog", "muffin", "other"], [2, 1, 3, 0]);
  assert.deepEqual(counts, { all: 6, muffin: 5, dog: 1, other: 0 });
  const { all, ...rest } = counts;
  assert.equal(Object.values(rest).reduce((a, b) => a + b, 0), all);
});

test("isVisible は絞り込むだけで、番号は重ならず漏れない", () => {
  const genreKeys = Object.values(PRODUCTS).flat().map(genreOf);
  const indexes = genreKeys.map((_, i) => i);
  const shown = TAB_ORDER.filter(k => k !== "all")
    .flatMap(k => indexes.filter(i => isVisible(genreKeys, i, k)));
  assert.equal(shown.length, new Set(shown).size);
  assert.deepEqual([...shown].sort((a, b) => a - b), indexes);
  assert.deepEqual(indexes.filter(i => isVisible(genreKeys, i, "all")), indexes);
});

test("五十音順：かなは区別しない、先頭が漢字は後ろ", () => {
  const names = ["スコーン黒糖", "紫芋クッキー", "しぼりクッキー", "お月見クッキー", "アイシングクッキー", "骨アイシング", "さつまいもクッキー", "クッキーパック"];
  assert.deepEqual([...names].sort(compareNames),
    ["アイシングクッキー", "お月見クッキー", "クッキーパック", "さつまいもクッキー", "しぼりクッキー", "スコーン黒糖", "骨アイシング", "紫芋クッキー"].sort((a, b) => {
      // 漢字始まりの2つ（骨・紫）は後ろにあればよく、その2つの間の順は問わない
      const k = n => /^[骨紫]/.test(n);
      return k(a) && k(b) ? compareNames(a, b) : 0;
    }));
  assert.ok(compareNames("紫芋クッキー", "わらびもち") > 0);
  assert.ok(compareNames("ぱん", "ハム") > 0 === compareNames("パン", "はむ") > 0);
});

test("readCatalog：古い形でも新しい形でも、商品に必ずフォルダが入る", () => {
  const legacy = readCatalog([{ name: "マフィン抹茶", price: 1 }, { name: "ビスケット", price: 2 }, null]);
  assert.deepEqual(legacy.items.map(it => it.folder), ["muffin", "scone"]);
  assert.deepEqual(legacy.folders.map(f => f.id), ["muffin", "baked", "scone", "dog", "other"]);
  const modern = readCatalog({ folders: [{ id: "f1", name: "季節" }, { id: "all", name: "だめ" }, { id: "f1", name: "重複" }], items: [{ name: "マフィン抹茶", price: 1, folder: "f1" }, { name: "なぞ", price: 1 }] });
  assert.deepEqual(modern.folders, [{ id: "f1", name: "季節" }, { id: "other", name: "その他" }]);
  assert.deepEqual(modern.items.map(it => it.folder), ["f1", "other"]);
  assert.throws(() => readCatalog({}));
});

test("displayOrder / tabsFor：フォルダの順、その中は五十音順。番号は変えない", () => {
  const folders = [{ id: "b", name: "び" }, { id: "a", name: "えー" }, { id: "空", name: "から" }];
  const items = [{ name: "わ", folder: "a" }, { name: "か", folder: "b" }, { name: "あ", folder: "a" }, { name: "漢", folder: "b" }, { name: "イ", folder: "b" }];
  assert.deepEqual(displayOrder(items, folders), [4, 1, 3, 2, 0]);
  assert.deepEqual(tabsFor(folders, items), [{ key: "all", label: "すべて" }, { key: "b", label: "び" }, { key: "a", label: "えー" }]);
});
