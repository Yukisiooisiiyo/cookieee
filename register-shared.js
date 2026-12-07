// レジ（index.html）とお客さん向け表示（sub.html）の共通処理。
// 読み込んだだけでは画面に触らない（Node のテストから読み込めるようにするため）。

// 判定の順番がそのまま決まり。犬用は必ず先頭（「犬用クッキー」は犬用）。
// 2つにまたがる名前（例：クッキーマフィン）は、先に当たったほう（マフィン）に入る。
export const GENRE_RULES = [
  { key: "dog",    label: "犬用",               words: ["犬用"] },
  { key: "muffin", label: "マフィン",           words: ["マフィン"] },
  { key: "scone",  label: "スコーン",           words: ["スコーン", "ビスケット"] },
  { key: "baked",  label: "クッキー・焼き菓子", words: ["クッキー", "サブレ", "スノーボール", "クリスタルボール", "アイシング", "焼き菓子", "マドレーヌ", "フィナンシェ", "ラスク"] },
];
export const OTHER = { key: "other", label: "その他" };
export const ALL = { key: "all", label: "すべて" };
export const TAB_ORDER = ["all", "muffin", "baked", "scone", "dog", "other"];

// 半角カナなどの表記ゆれをそろえる
const normalize = s => String(s ?? "").normalize("NFKC");

export function genreOf(name) {
  const n = normalize(name);
  const rule = GENRE_RULES.find(r => r.words.some(w => n.includes(normalize(w))));
  return rule ? rule.key : OTHER.key;
}

// 1件以上あるジャンルだけを、タブの並び順で返す（「すべて」はいつも出す）
export function presentTabs(genreKeys) {
  const known = [ALL, OTHER, ...GENRE_RULES];
  return TAB_ORDER
    .filter(key => key === ALL.key || genreKeys.includes(key))
    .map(key => {
      const { label } = known.find(g => g.key === key);
      return { key, label };
    });
}

// ---- フォルダ（管理画面で作るジャンル分け）----
// item.json は2通りを読む。
//   古い形：商品の配列だけ。ジャンルは商品名から決める
//   新しい形：{ folders: [{ id, name }], items: [{ name, price, folder, hidden? }] }
export const DEFAULT_FOLDERS = TAB_ORDER.filter(key => key !== ALL.key).map(key => {
  const { label } = [OTHER, ...GENRE_RULES].find(g => g.key === key);
  return { id: key, name: label };
});

export function readCatalog(raw) {
  const legacy = Array.isArray(raw);
  const rawItems = legacy ? raw : (raw && Array.isArray(raw.items) ? raw.items : null);
  if (!rawItems) throw new Error("item.json has no items");
  const folders = [];
  const ids = new Set();
  const source = !legacy && Array.isArray(raw.folders) ? raw.folders : DEFAULT_FOLDERS;
  for (const f of source) {
    if (!f || typeof f.id !== "string" || f.id === "" || f.id === ALL.key || ids.has(f.id)) continue;
    if (typeof f.name !== "string" || f.name === "") continue;
    folders.push({ id: f.id, name: f.name });
    ids.add(f.id);
  }
  const items = rawItems.filter(Boolean).map(it => {
    // フォルダが書かれていない・消えたフォルダを指している商品は、名前から決める
    let folder = typeof it.folder === "string" && ids.has(it.folder) ? it.folder : genreOf(it.name);
    if (!ids.has(folder)) {
      folder = OTHER.key;
      if (!ids.has(folder)) { folders.push({ id: OTHER.key, name: OTHER.label }); ids.add(folder); }
    }
    return { ...it, folder };
  });
  return { folders, items };
}

// 五十音順。ひらがなとカタカナは区別しない。先頭が漢字の名前は後ろにまとめる
const toHiragana = s => normalize(s).replace(/[\u30A1-\u30F6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
const startsWithKanji = s => /^\p{Script=Han}/u.test(normalize(s).trim());
const kanaCollator = new Intl.Collator("ja");
export function compareNames(a, b) {
  const ka = startsWithKanji(a);
  const kb = startsWithKanji(b);
  if (ka !== kb) return ka ? 1 : -1;
  return kanaCollator.compare(toHiragana(a), toHiragana(b)) || (a < b ? -1 : a > b ? 1 : 0);
}

// 画面に並べる順番（商品の番号の配列）。フォルダの順、その中は五十音順
export function displayOrder(items, folders) {
  const rank = new Map(folders.map((f, i) => [f.id, i]));
  return items.map((_, i) => i).sort((x, y) =>
    (rank.get(items[x].folder) ?? folders.length) - (rank.get(items[y].folder) ?? folders.length)
    || compareNames(items[x].name, items[y].name) || x - y);
}

// 商品が1つ以上あるフォルダだけをタブにする（「すべて」はいつも出す）
export function tabsFor(folders, items) {
  const used = new Set(items.map(it => it.folder));
  return [{ key: ALL.key, label: ALL.label }, ...folders.filter(f => used.has(f.id)).map(f => ({ key: f.id, label: f.name }))];
}

export function countsByGenre(genreKeys, qtys) {
  const counts = { all: 0 };
  genreKeys.forEach((key, i) => {
    counts[key] = (counts[key] || 0) + qtys[i];
    counts.all += qtys[i];
  });
  return counts;
}

export function isVisible(genreKeys, i, current) {
  return current === "all" || genreKeys[i] === current;
}

// ここから下は、呼んだときだけ画面に触る

export function mountGenreTabs(barEl, tabs, onSelect) {
  const strip = barEl.querySelector(".genre-tabs");
  const pill = strip.querySelector(".genre-pill");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const buttons = new Map();
  let current = "all";
  let pillX = null;
  let pillW = null;

  tabs.forEach(({ key, label }) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "genre-tab";
    btn.dataset.genre = key;
    btn.setAttribute("aria-pressed", "false");
    const name = document.createElement("span");
    name.textContent = label;
    const badge = document.createElement("span");
    badge.className = "genre-badge";
    badge.hidden = true;
    btn.append(name, badge);
    btn.addEventListener("click", () => onSelect(key));
    strip.appendChild(btn);
    buttons.set(key, btn);
  });

  // 白い錠剤を選んだタブに合わせる。位置も幅も変わらなければ何もしない（動いている途中を止めない）
  function place(animate) {
    const btn = buttons.get(current);
    if (!btn) return;
    const x = btn.offsetLeft;
    const w = btn.offsetWidth;
    if (x === pillX && w === pillW) return;
    strip.classList.toggle("anim", animate && !reduce.matches);
    pill.style.width = w + "px";
    pill.style.transform = `translateX(${x}px)`;
    pillX = x;
    pillW = w;
  }

  function updateMore() {
    barEl.dataset.moreLeft = strip.scrollLeft >= 2 ? "1" : "";
    barEl.dataset.moreRight = strip.scrollWidth - strip.clientWidth - strip.scrollLeft >= 2 ? "1" : "";
  }

  // 選んだタブが隠れていたら、帯の中だけを横に送る
  function reveal(btn) {
    const margin = 40;
    const left = btn.offsetLeft - margin;
    const right = btn.offsetLeft + btn.offsetWidth + margin;
    if (left < strip.scrollLeft) strip.scrollTo({ left });
    else if (right > strip.scrollLeft + strip.clientWidth) strip.scrollTo({ left: right - strip.clientWidth });
  }

  function select(key, animate) {
    strip.classList.remove("anim");
    current = key;
    buttons.forEach((b, k) => b.setAttribute("aria-pressed", String(k === key)));
    place(animate);
    const btn = buttons.get(key);
    if (btn) reveal(btn);
    updateMore();
  }

  function setCounts(counts) {
    let changed = false;
    buttons.forEach((btn, key) => {
      if (key === "all") return;
      const badge = btn.querySelector(".genre-badge");
      const text = counts[key] > 0 ? counts[key] + "点" : "";
      if (badge.textContent === text) return;
      badge.textContent = text;
      badge.hidden = text === "";
      changed = true;
    });
    if (!changed) return;
    place(false);
    updateMore();
  }

  const endAnim = () => strip.classList.remove("anim");
  pill.addEventListener("transitionend", endAnim);
  pill.addEventListener("transitioncancel", endAnim);
  strip.addEventListener("scroll", updateMore, { passive: true });

  if (tabs.length) {
    barEl.hidden = false;
    select("all", false);
  }
  if (window.ResizeObserver) {
    new ResizeObserver(() => { place(false); updateMore(); }).observe(strip);
  }

  return { select, setCounts };
}

// 「選んだ商品」の下に隠れている行があることを知らせる
export function watchPickedMore(pickedEl, moreEl) {
  function update() {
    let hidden = 0;
    // 閉じているとき（高さ0）は知らせない
    if (pickedEl.clientHeight > 0 && pickedEl.scrollHeight - pickedEl.clientHeight > 1) {
      const bottom = pickedEl.getBoundingClientRect().bottom;
      pickedEl.querySelectorAll("li:not(.empty)").forEach(li => {
        if (li.getBoundingClientRect().bottom > bottom + 2) hidden++;
      });
    }
    moreEl.textContent = hidden ? `▼ 下にあと${hidden}品あります` : "";
    moreEl.hidden = hidden === 0;
    pickedEl.classList.toggle("more", hidden > 0);
  }
  pickedEl.addEventListener("scroll", update, { passive: true });
  if (window.ResizeObserver) new ResizeObserver(update).observe(pickedEl);
  return { update };
}
