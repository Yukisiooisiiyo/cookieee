// 商品管理画面の純粋ロジック（DOM・fetch・localStorage には触れない）

export const API_URL = "https://api.github.com/repos/Yukisiooisiiyo/cookieee/contents/item.json";
export const COMMIT_MESSAGE = "管理画面から商品を更新";

export function normalizeItems(raw) {
  if (!Array.isArray(raw)) throw new Error("not an array");
  return raw.map((it) => {
    if (!it || typeof it.name !== "string" || it.name === "") throw new Error("invalid name");
    if (typeof it.price !== "number" || !Number.isFinite(it.price)) throw new Error("invalid price");
    const out = { name: it.name, price: it.price };
    if (it.hidden === true) out.hidden = true;
    return out;
  });
}

export function moveItem(items, index, delta) {
  const copy = items.slice();
  const to = index + delta;
  if (!Number.isInteger(index) || index < 0 || index >= copy.length || to < 0 || to >= copy.length) {
    return copy;
  }
  const [it] = copy.splice(index, 1);
  copy.splice(to, 0, it);
  return copy;
}

export function toggleHidden(items, index) {
  return items.map((it, i) => {
    if (i !== index) return it;
    if (it.hidden === true) {
      const { hidden, ...rest } = it;
      return rest;
    }
    return { ...it, hidden: true };
  });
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

export function addItem(items, value) {
  return [...items, { name: value.name, price: value.price }];
}

export function updateItem(items, index, value) {
  return items.map((it, i) => (i === index ? { ...it, name: value.name, price: value.price } : it));
}

export function serializeItems(items) {
  if (items.length === 0) return "[]\n";
  const lines = items.map((it, i) => {
    let s = `  { "name": ${JSON.stringify(it.name)}, "price": ${JSON.stringify(it.price)}`;
    if (it.hidden === true) s += ', "hidden": true';
    s += " }";
    return s + (i < items.length - 1 ? "," : "");
  });
  return "[\n" + lines.join("\n") + "\n]\n";
}

export function isDirty(originalItems, items) {
  return serializeItems(originalItems) !== serializeItems(items);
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

export function buildPutRequest(token, items, sha) {
  return {
    url: API_URL,
    options: {
      method: "PUT",
      headers: { ...baseHeaders(token), "Content-Type": "application/json" },
      body: JSON.stringify({
        message: COMMIT_MESSAGE,
        content: utf8ToBase64(serializeItems(items)),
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
