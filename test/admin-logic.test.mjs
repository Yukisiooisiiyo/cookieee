import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as L from "../admin-logic.js";

const A = { name: "A", price: 100 };
const B = { name: "B", price: 200, hidden: true };
const C = { name: "C", price: 300 };
const base = () => [A, B, C];

test("normalizeItems", () => {
  assert.deepEqual(L.normalizeItems([A, C]), [A, C]);
  assert.deepEqual(L.normalizeItems([B]), [B]);
  assert.deepEqual(L.normalizeItems([{ name: "X", price: 1, hidden: false, extra: 1 }]), [{ name: "X", price: 1 }]);
  assert.throws(() => L.normalizeItems({}));
  assert.throws(() => L.normalizeItems([{ name: "", price: 1 }]));
  assert.throws(() => L.normalizeItems([{ name: "X", price: "1" }]));
});

test("moveItem", () => {
  const items = base();
  assert.deepEqual(L.moveItem(items, 1, -1).map((i) => i.name), ["B", "A", "C"]);
  assert.deepEqual(L.moveItem(items, 1, 1).map((i) => i.name), ["A", "C", "B"]);
  assert.deepEqual(L.moveItem(items, 0, -1), items);
  assert.deepEqual(L.moveItem(items, 2, 1), items);
  assert.deepEqual(L.moveItem(items, 9, 1), items);
  assert.deepEqual(L.moveItem(items, -1, 1), items);
  assert.deepEqual(items, base());
});

test("toggleHidden", () => {
  const items = base();
  assert.equal(L.toggleHidden(items, 0)[0].hidden, true);
  const t = L.toggleHidden(items, 1)[1];
  assert.equal("hidden" in t, false);
  assert.deepEqual(items, base());
});

test("validateItemInput", () => {
  const items = base();
  const ok = L.validateItemInput({ name: "  新商品 ", price: " 250 " }, items);
  assert.deepEqual(ok, { ok: true, value: { name: "新商品", price: 250 } });

  let r = L.validateItemInput({ name: "  ", price: "1" }, items);
  assert.deepEqual(r, { ok: false, field: "name", message: "商品名を入れてください" });
  r = L.validateItemInput({ name: "あ".repeat(31), price: "1" }, items);
  assert.deepEqual(r, { ok: false, field: "name", message: "商品名は30文字までにしてください" });
  assert.equal(L.validateItemInput({ name: "あ".repeat(30), price: "1" }, items).ok, true);

  const dupMsg = "同じ名前の商品がもうあります（お休み中の商品もふくみます）";
  for (const n of ["A", "B", " A "]) {
    assert.deepEqual(L.validateItemInput({ name: n, price: "1" }, items), { ok: false, field: "name", message: dupMsg });
  }
  const paren = [{ name: "クッキー(10枚)", price: 1 }];
  assert.equal(L.validateItemInput({ name: "クッキー（10枚）", price: "1" }, paren).ok, false);
  assert.equal(L.validateItemInput({ name: "A", price: "1" }, items, 0).ok, true);

  const pm = (price, msg) =>
    assert.deepEqual(L.validateItemInput({ name: "新", price }, items), { ok: false, field: "price", message: msg });
  pm("", "値段を入れてください");
  pm("abc", "値段は数字だけで入れてください");
  pm("1.5", "値段は数字だけで入れてください");
  pm("-100", "値段は数字だけで入れてください");
  pm("0", "値段は1円以上にしてください");
  pm("100000", "値段が大きすぎます。もう一度たしかめてください");

  assert.equal(L.validateItemInput({ name: "新", price: "１２０" }, items).value.price, 120);
  assert.equal(L.validateItemInput({ name: "新", price: "1,200" }, items).value.price, 1200);
});

test("既存の全商品を自分の行の編集として検証するとOK", () => {
  const items = L.normalizeItems(JSON.parse(readFileSync(new URL("../item.json", import.meta.url), "utf8")));
  items.forEach((it, i) => {
    const r = L.validateItemInput({ name: it.name, price: String(it.price) }, items, i);
    assert.equal(r.ok, true, it.name);
  });
});

test("addItem / updateItem", () => {
  const items = base();
  const added = L.addItem(items, { name: "D", price: 5 });
  assert.deepEqual(added[3], { name: "D", price: 5 });
  assert.equal("hidden" in added[3], false);
  const upd = L.updateItem(items, 1, { name: "B2", price: 999 });
  assert.deepEqual(upd[1], { name: "B2", price: 999, hidden: true });
  assert.deepEqual(items, base());
});

test("serializeItems", () => {
  const s = L.serializeItems(base());
  assert.equal(
    s,
    '[\n  { "name": "A", "price": 100 },\n  { "name": "B", "price": 200, "hidden": true },\n  { "name": "C", "price": 300 }\n]\n'
  );
  assert.deepEqual(JSON.parse(s), base());
  const q = [{ name: 'a"b\\c', price: 1 }];
  assert.deepEqual(JSON.parse(L.serializeItems(q)), q);
  assert.equal(L.serializeItems([]), "[]\n");
});

test("isDirty", () => {
  const o = base();
  assert.equal(L.isDirty(o, base()), false);
  const moved = L.moveItem(o, 0, 1);
  assert.equal(L.isDirty(o, moved), true);
  assert.equal(L.isDirty(o, L.moveItem(moved, 1, -1)), false);
  assert.equal(L.isDirty(o, L.toggleHidden(L.toggleHidden(o, 0), 0)), false);
});

test("base64", () => {
  const s = "マフィン抹茶";
  assert.equal(L.utf8ToBase64(s), Buffer.from(s, "utf8").toString("base64"));
  const e = "😀 記号 ©&<>\"'";
  assert.equal(L.base64ToUtf8(L.utf8ToBase64(e)), e);
  const big = "あいう😀abc".repeat(3000);
  assert.ok(big.length > 20000);
  assert.equal(L.base64ToUtf8(L.utf8ToBase64(big)), big);
  assert.equal(L.utf8ToBase64(big), Buffer.from(big, "utf8").toString("base64"));
  const b64 = Buffer.from(big, "utf8").toString("base64").replace(/(.{60})/g, "$1\n");
  assert.equal(L.base64ToUtf8(b64), big);
});

test("isValidTokenFormat", () => {
  assert.equal(L.isValidTokenFormat("github_pat_ABC123_xyz"), true);
  assert.equal(L.isValidTokenFormat("  github_pat_ABC  "), true);
  for (const t of ["", "   ", "トークン", "ＡＢＣ１２３", "abc def"]) {
    assert.equal(L.isValidTokenFormat(t), false, t);
  }
});

test("buildPutRequest", () => {
  const items = base();
  const r = L.buildPutRequest("dummy_token", items, "sha123");
  assert.equal(r.url, L.API_URL);
  assert.equal(r.options.method, "PUT");
  assert.equal(r.options.headers.Authorization, "Bearer dummy_token");
  assert.equal(r.options.headers.Accept, "application/vnd.github+json");
  assert.equal(r.options.headers["X-GitHub-Api-Version"], "2022-11-28");
  assert.equal(r.options.headers["Content-Type"], "application/json");
  const body = JSON.parse(r.options.body);
  assert.equal(body.message, "管理画面から商品を更新");
  assert.equal(body.sha, "sha123");
  assert.equal(L.base64ToUtf8(body.content), L.serializeItems(items));
});

test("buildGetRequest", () => {
  const r = L.buildGetRequest("dummy_token");
  assert.equal(r.url, L.API_URL);
  assert.equal(r.options.method, "GET");
  assert.equal(r.options.cache, "no-store");
  assert.equal(r.options.headers.Authorization, "Bearer dummy_token");
});

test("classifyStatus", () => {
  assert.equal(L.classifyStatus(409), "conflict");
  for (const s of [401, 403, 404]) assert.equal(L.classifyStatus(s), "auth");
  assert.equal(L.classifyStatus(500), "other");
});
