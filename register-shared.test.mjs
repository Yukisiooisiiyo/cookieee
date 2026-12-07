import { test } from "node:test";
import assert from "node:assert/strict";
import { genreOf, presentTabs, countsByGenre, isVisible, TAB_ORDER } from "./register-shared.js";

// item.json は読まない（商品が足されてもテストが壊れないように、固定の一覧を使う）
const PRODUCTS = {
  muffin: ["マフィンプレーン", "マフィン抹茶", "マフィンチョコチップ", "マフィンキャラメルバナナ", "マフィン紅茶", "マフィンココア", "マフィンさつまいも", "マフィン生チョコバナナ", "マフィンオレオクリーム"],
  baked: ["クッキーパック", "しぼりクッキー", "チョコチップクッキー", "アイシングクッキー", "紫芋クッキー", "お月見クッキー", "スノーボールクッキー", "さつまいもクッキー", "骨アイシング", "クリスタルボール", "ビスケット", "チョコ付きクッキー", "スノーボール(15個入)", "ジンジャークッキー(10枚)", "ココアサブレ"],
  scone: ["スコーンプレーン", "スコーン黒糖", "スコーンチョコチップ"],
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
