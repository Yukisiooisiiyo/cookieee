// 商品管理画面の純粋ロジック（DOM・fetch・localStorage には触れない）
import { readCatalog, compareNames } from "./register-shared.js?v=5";

export const API_URL = "https://api.github.com/repos/Yukisiooisiiyo/cookieee/contents/item.json";
export const COMMIT_MESSAGE = "管理画面から商品を更新";

export function normalizeItems(raw) {
  if (!Array.isArray(raw)) throw new Error("not an array");
  return raw.map((it) => {
    if (!it || typeof it.name !== "string" || it.name === "") throw new Error("invalid name");
    if (typeof it.price !== "number" || !Number.isFinite(it.price)) throw new Error("invalid price");
    const out = { name: it.name, price: it.price };
    if (typeof it.folder === "string" && it.folder !== "") out.folder = it.folder;
    if (it.hidden === true) out.hidden = true;
    return out;
  });
}

// item.json（古い形＝配列だけ／新しい形＝フォルダつき）を { folders, items } にそろえる。
// どの商品にも必ずフォルダが入った状態で返す
export function normalizeCatalog(raw) {
  const legacy = Array.isArray(raw);
  if (!legacy && !(raw && Array.isArray(raw.items))) throw new Error("not a catalog");
  const items = normalizeItems(legacy ? raw : raw.items);
  return readCatalog(legacy ? items : { folders: raw.folders, items });
}

const withItems = (cat, items) => ({ folders: cat.folders, items });

export function toggleHidden(cat, index) {
  return withItems(cat, cat.items.map((it, i) => {
    if (i !== index) return it;
    if (it.hidden === true) {
      const { hidden, ...rest } = it;
      return rest;
    }
    return { ...it, hidden: true };
  }));
}

export function normalizeDigits(str) {
  return String(str)
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/　/g, " ");
}

export function validateItemInput({ name, price }, items, editingIndex = -1) {
  const n = String(name ?? "").trim();
  if (n === "") return { ok: false, field: "name", message: "商品名を入れてください" };
  if (n.length > 30) return { ok: false, field: "name", message: "商品名は30文字までにしてください" };
  const key = n.normalize("NFKC");
  const dup = items.some((it, i) => i !== editingIndex && it.name.trim().normalize("NFKC") === key);
  if (dup) {
    return { ok: false, field: "name", message: "同じ名前の商品がもうあります（お休み中の商品もふくみます）" };
  }
  const rawPrice = String(price ?? "").trim();
  if (rawPrice === "") return { ok: false, field: "price", message: "値段を入れてください" };
  const p = normalizeDigits(rawPrice).replace(/[,，\s]/g, "");
  if (!/^\d+$/.test(p)) {
    return { ok: false, field: "price", message: "値段は数字だけで入れてください" };
  }
  const num = parseInt(p, 10);
  if (num <= 0) return { ok: false, field: "price", message: "値段は1円以上にしてください" };
  if (num >= 100000) {
    return { ok: false, field: "price", message: "値段が大きすぎます。もう一度たしかめてください" };
  }
  return { ok: true, value: { name: n, price: num } };
}

export function addItem(cat, value, folderId) {
  return withItems(cat, [...cat.items, { name: value.name, price: value.price, folder: folderId }]);
}

export function updateItem(cat, index, value) {
  return withItems(cat, cat.items.map((it, i) => (i === index ? { ...it, name: value.name, price: value.price } : it)));
}

export function removeItem(cat, index) {
  return withItems(cat, cat.items.filter((_, i) => i !== index));
}

export function moveItemToFolder(cat, index, folderId) {
  if (!cat.folders.some((f) => f.id === folderId)) return cat;
  return withItems(cat, cat.items.map((it, i) => (i === index ? { ...it, folder: folderId } : it)));
}

// ---- フォルダ ----
export function validateFolderName(name, folders, editingId = null) {
  const n = String(name ?? "").trim();
  if (n === "") return { ok: false, message: "フォルダの名前を入れてください" };
  if (n.length > 12) return { ok: false, message: "名前は12文字までにしてください" };
  const key = n.normalize("NFKC");
  if (key === "すべて") return { ok: false, message: "「すべて」は使えません。別の名前にしてください" };
  if (folders.some((f) => f.id !== editingId && f.name.trim().normalize("NFKC") === key)) {
    return { ok: false, message: "同じ名前のフォルダがもうあります" };
  }
  return { ok: true, value: n };
}

export function addFolder(cat, name) {
  const used = new Set(cat.folders.map((f) => f.id));
  let n = 1;
  while (used.has("f" + n)) n++;
  const id = "f" + n;
  return { catalog: { folders: [...cat.folders, { id, name }], items: cat.items }, id };
}

export function renameFolder(cat, id, name) {
  return { folders: cat.folders.map((f) => (f.id === id ? { ...f, name } : f)), items: cat.items };
}

// 中に商品があるフォルダは消さない（商品ごと消える事故を防ぐ）
export function removeFolder(cat, id) {
  if (cat.items.some((it) => it.folder === id)) return cat;
  return { folders: cat.folders.filter((f) => f.id !== id), items: cat.items };
}

export function moveFolder(cat, from, to) {
  const folders = cat.folders.slice();
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || from >= folders.length) return cat;
  const [f] = folders.splice(from, 1);
  folders.splice(Math.max(0, Math.min(folders.length, to)), 0, f);
  return { folders, items: cat.items };
}

export function itemsInFolder(cat, id) {
  return cat.items.map((it, index) => ({ it, index })).filter((x) => x.it.folder === id)
    .sort((a, b) => compareNames(a.it.name, b.it.name) || a.index - b.index);
}

export function serializeCatalog(cat) {
  const line = (obj) => "    " + obj;
  const folders = cat.folders.map((f) => line(`{ "id": ${JSON.stringify(f.id)}, "name": ${JSON.stringify(f.name)} }`));
  const items = cat.items.map((it) => {
    let s = `{ "name": ${JSON.stringify(it.name)}, "price": ${JSON.stringify(it.price)}, "folder": ${JSON.stringify(it.folder)}`;
    if (it.hidden === true) s += ', "hidden": true';
    return line(s + " }");
  });
  const block = (lines) => (lines.length ? "[\n" + lines.join(",\n") + "\n  ]" : "[]");
  return `{\n  "folders": ${block(folders)},\n  "items": ${block(items)}\n}\n`;
}

export function isDirty(original, current) {
  return serializeCatalog(original) !== serializeCatalog(current);
}

export function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  const CHUNK = 8192;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

export function base64ToUtf8(b64) {
  const bin = atob(String(b64).replace(/[\r\n\s]/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder("utf-8").decode(bytes);
}

export function isValidTokenFormat(token) {
  return /^[\x21-\x7E]+$/.test(String(token ?? "").trim());
}

function baseHeaders(token) {
  return {
    Authorization: "Bearer " + token,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

export function buildGetRequest(token) {
  return { url: API_URL, options: { method: "GET", cache: "no-store", headers: baseHeaders(token) } };
}

export function buildPutRequest(token, catalog, sha) {
  return {
    url: API_URL,
    options: {
      method: "PUT",
      headers: { ...baseHeaders(token), "Content-Type": "application/json" },
      body: JSON.stringify({
        message: COMMIT_MESSAGE,
        content: utf8ToBase64(serializeCatalog(catalog)),
        sha,
      }),
    },
  };
}

export function classifyStatus(status) {
  if (status === 409) return "conflict";
  if (status === 401 || status === 403 || status === 404) return "auth";
  return "other";
}
