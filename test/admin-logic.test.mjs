import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as L from "../admin-logic.js";

const A = { name: "A", price: 100 };
const B = { name: "B", price: 200, hidden: true };
const C = { name: "C", price: 300 };
const base = () => [A, B, C];

const F = [{ id: "x", name: "えっくす" }, { id: "y", name: "わい" }];
const cat = () => ({ folders: F.map((f) => ({ ...f })), items: [{ ...A, folder: "x" }, { ...B, folder: "x" }, { ...C, folder: "y" }] });

test("normalizeItems", () => {
  assert.deepEqual(L.normalizeItems([A, C]), [A, C]);
  assert.deepEqual(L.normalizeItems([B]), [B]);
  assert.deepEqual(L.normalizeItems([{ name: "X", price: 1, hidden: false, extra: 1 }]), [{ name: "X", price: 1 }]);
  assert.deepEqual(L.normalizeItems([{ name: "X", price: 1, folder: "f1" }]), [{ name: "X", price: 1, folder: "f1" }]);
  assert.throws(() => L.normalizeItems({}));
  assert.throws(() => L.normalizeItems([{ name: "", price: 1 }]));
  assert.throws(() => L.normalizeItems([{ name: "X", price: "1" }]));
});

test("normalizeCatalog：古い形（配列だけ）は名前からフォルダを決める", () => {
  const c = L.normalizeCatalog([{ name: "マフィン抹茶", price: 1 }, { name: "ビスケット", price: 2, hidden: true }, { name: "シナモンロール", price: 3 }]);
  assert.deepEqual(c.folders.map((f) => f.id), ["muffin", "baked", "scone", "dog", "other"]);
  assert.deepEqual(c.items, [
    { name: "マフィン抹茶", price: 1, folder: "muffin" },
    { name: "ビスケット", price: 2, folder: "scone", hidden: true },
    { name: "シナモンロール", price: 3, folder: "other" },
  ]);
  assert.throws(() => L.normalizeCatalog({}));
  assert.throws(() => L.normalizeCatalog({ folders: [], items: [{ name: "", price: 1 }] }));
});

test("normalizeCatalog：新しい形はフォルダとその順番をそのまま使う", () => {
  const raw = { folders: [{ id: "f1", name: "季節" }, { id: "muffin", name: "マフィン" }], items: [{ name: "マフィン抹茶", price: 1, folder: "f1" }, { name: "マフィン紅茶", price: 2 }, { name: "なぞ", price: 3, folder: "消えた" }] };
  const c = L.normalizeCatalog(raw);
  assert.deepEqual(c.folders.map((f) => f.id), ["f1", "muffin", "other"]);
  assert.deepEqual(c.items.map((it) => it.folder), ["f1", "muffin", "other"]);
  assert.deepEqual(L.normalizeCatalog(JSON.parse(L.serializeCatalog(c))), c);
});

test("toggleHidden", () => {
  const c = cat();
  assert.equal(L.toggleHidden(c, 0).items[0].hidden, true);
  assert.equal("hidden" in L.toggleHidden(c, 1).items[1], false);
  assert.deepEqual(c, cat());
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
  const { items } = L.normalizeCatalog(JSON.parse(readFileSync(new URL("../item.json", import.meta.url), "utf8")));
  items.forEach((it, i) => {
    const r = L.validateItemInput({ name: it.name, price: String(it.price) }, items, i);
    assert.equal(r.ok, true, it.name);
  });
});

test("addItem / updateItem / removeItem / moveItemToFolder", () => {
  const c = cat();
  const added = L.addItem(c, { name: "D", price: 5 }, "y");
  assert.deepEqual(added.items[3], { name: "D", price: 5, folder: "y" });
  const upd = L.updateItem(c, 1, { name: "B2", price: 999 });
  assert.deepEqual(upd.items[1], { name: "B2", price: 999, hidden: true, folder: "x" });
  assert.deepEqual(L.removeItem(c, 0).items.map((i) => i.name), ["B", "C"]);
  assert.deepEqual(L.moveItemToFolder(c, 0, "y").items.map((i) => i.folder), ["y", "x", "y"]);
  assert.equal(L.moveItemToFolder(c, 0, "ない"), c);
  assert.deepEqual(c, cat());
});

test("フォルダ：名前の検証・追加・名前変更・削除・並べ替え", () => {
  const c = cat();
  assert.deepEqual(L.validateFolderName("  新しい ", c.folders), { ok: true, value: "新しい" });
  assert.equal(L.validateFolderName("", c.folders).ok, false);
  assert.equal(L.validateFolderName("あ".repeat(13), c.folders).ok, false);
  assert.equal(L.validateFolderName("すべて", c.folders).ok, false);
  assert.equal(L.validateFolderName("わい", c.folders).ok, false);
  assert.equal(L.validateFolderName("わい", c.folders, "y").ok, true);

  const a1 = L.addFolder(c, "季節");
  assert.equal(a1.id, "f1");
  assert.deepEqual(a1.catalog.folders.map((f) => f.name), ["えっくす", "わい", "季節"]);
  assert.equal(L.addFolder(a1.catalog, "もう1つ").id, "f2");

  assert.equal(L.renameFolder(c, "y", "ワイ").folders[1].name, "ワイ");
  assert.equal(L.removeFolder(c, "x"), c);                      // 中身があるので消えない
  assert.deepEqual(L.removeFolder(a1.catalog, "f1").folders.map((f) => f.id), ["x", "y"]);
  assert.deepEqual(L.moveFolder(c, 1, 0).folders.map((f) => f.id), ["y", "x"]);
  assert.deepEqual(L.moveFolder(a1.catalog, 0, 2).folders.map((f) => f.id), ["y", "f1", "x"]);
  assert.equal(L.moveFolder(c, 9, 0), c);
  assert.deepEqual(c, cat());
});

test("itemsInFolder：五十音順、元の番号つき", () => {
  const c = { folders: F, items: [{ name: "スコーン", price: 1, folder: "x" }, { name: "紫芋", price: 1, folder: "x" }, { name: "あんこ", price: 1, folder: "x" }, { name: "べつ", price: 1, folder: "y" }] };
  assert.deepEqual(L.itemsInFolder(c, "x").map((r) => [r.it.name, r.index]), [["あんこ", 2], ["スコーン", 0], ["紫芋", 1]]);
});

test("serializeCatalog", () => {
  const s = L.serializeCatalog(cat());
  assert.equal(
    s,
    '{\n  "folders": [\n    { "id": "x", "name": "えっくす" },\n    { "id": "y", "name": "わい" }\n  ],\n  "items": [\n    { "name": "A", "price": 100, "folder": "x" },\n    { "name": "B", "price": 200, "folder": "x", "hidden": true },\n    { "name": "C", "price": 300, "folder": "y" }\n  ]\n}\n'
  );
  assert.deepEqual(JSON.parse(s), cat());
  const q = { folders: [{ id: "x", name: 'a"b' }], items: [{ name: 'a"b\\c', price: 1, folder: "x" }] };
  assert.deepEqual(JSON.parse(L.serializeCatalog(q)), q);
  assert.equal(L.serializeCatalog({ folders: [], items: [] }), '{\n  "folders": [],\n  "items": []\n}\n');
});

test("isDirty", () => {
  const o = cat();
  assert.equal(L.isDirty(o, cat()), false);
  const moved = L.moveFolder(o, 0, 1);
  assert.equal(L.isDirty(o, moved), true);
  assert.equal(L.isDirty(o, L.moveFolder(moved, 1, 0)), false);
  assert.equal(L.isDirty(o, L.toggleHidden(L.toggleHidden(o, 0), 0)), false);
  assert.equal(L.isDirty(o, L.moveItemToFolder(o, 0, "y")), true);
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
  const c = cat();
  const r = L.buildPutRequest("dummy_token", c, "sha123");
  assert.equal(r.url, L.API_URL);
  assert.equal(r.options.method, "PUT");
  assert.equal(r.options.headers.Authorization, "Bearer dummy_token");
  assert.equal(r.options.headers.Accept, "application/vnd.github+json");
  assert.equal(r.options.headers["X-GitHub-Api-Version"], "2022-11-28");
  assert.equal(r.options.headers["Content-Type"], "application/json");
  const body = JSON.parse(r.options.body);
  assert.equal(body.message, "管理画面から商品を更新");
  assert.equal(body.sha, "sha123");
  assert.equal(L.base64ToUtf8(body.content), L.serializeCatalog(c));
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
