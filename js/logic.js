// 画面やブラウザAPIに依存しない計算だけを置く（node --test で検証できる）

const DAY = 86400000;

export function toDateString(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

const toUTC = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

export const daysBetween = (from, to) => Math.round((toUTC(to) - toUTC(from)) / DAY);
export const addDays = (s, n) => new Date(toUTC(s) + n * DAY).toISOString().slice(0, 10);

export function parseTags(text) {
  return [...new Set(String(text).split(/[,、\s]+/).map((t) => t.replace(/^#/, '')).filter(Boolean))];
}

// 全角/半角・大文字/小文字・ひらがな/カタカナの違いを無視して比較する
export function normalize(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
}

export function filterItems(items, query = '', tag = '') {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    if (tag && !item.tags.includes(tag)) return false;
    const hay = normalize([item.name, item.barcode, item.location, item.note, ...item.tags].join(' '));
    return words.every((w) => hay.includes(w));
  });
}

export const sortedPurchases = (item) => [...item.purchases].sort((a, b) => a.date.localeCompare(b.date));

export function priceSummary(item) {
  const list = sortedPurchases(item);
  if (!list.length) return null;
  const prices = list.map((p) => p.price);
  const latest = prices.at(-1);
  return {
    latest,
    min: Math.min(...prices),
    max: Math.max(...prices),
    diff: list.length > 1 ? latest - prices.at(-2) : null,
  };
}

// 在庫数（使用中の1個を含む）× 消耗サイクル から、なくなる目安日を出す
export function forecast(item, today = toDateString()) {
  if (!item.isConsumable) return null;
  if (item.quantity <= 0) return { status: 'out', runOutDate: null, daysLeft: 0 };
  if (!item.cycleDays || !item.startedAt) return null;
  const runOutDate = addDays(item.startedAt, item.cycleDays * item.quantity);
  const daysLeft = daysBetween(today, runOutDate);
  const status = daysLeft <= (item.noticeDays ?? 7) ? 'soon' : 'ok';
  return { status, runOutDate, daysLeft };
}

export function addPurchase(item, purchase, addToStock) {
  const next = { ...item, purchases: [...item.purchases, purchase] };
  if (addToStock) {
    if (item.quantity <= 0) next.startedAt = purchase.date;
    next.quantity = Math.max(item.quantity, 0) + purchase.qty;
  }
  return next;
}

export function useOne(item, today = toDateString()) {
  return { ...item, quantity: Math.max(item.quantity - 1, 0), startedAt: today };
}

export function isValidJan(code) {
  if (!/^(\d{8}|\d{13})$/.test(code)) return false;
  const digits = [...code].map(Number);
  const check = digits.pop();
  const sum = digits.reverse().reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

export const safeUrl = (url) => (/^https?:\/\//i.test(String(url ?? '')) ? String(url) : '');

// formatVersion=1（Items[].Item）と 2（Items[] 直下）の両方を受け付ける
export function parseRakutenItems(json) {
  return (json?.Items ?? json?.items ?? []).map((entry) => {
    const it = entry.Item ?? entry.item ?? entry;
    const image = it.mediumImageUrls?.[0] ?? it.smallImageUrls?.[0];
    return {
      name: it.itemName ?? '',
      price: Number(it.itemPrice) || 0,
      url: safeUrl(it.itemUrl),
      imageUrl: safeUrl(typeof image === 'string' ? image : image?.imageUrl),
      shop: it.shopName ?? '',
    };
  }).filter((it) => it.name);
}

const str = (v) => (typeof v === 'string' ? v : '');
const num = (v, fallback = 0) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : fallback);
const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');

// 読み込んだファイルは信用せず、使う項目だけを型をそろえて取り出す
export function sanitizeItem(raw) {
  if (!raw || !str(raw.id) || !str(raw.name)) return null;
  return {
    id: raw.id,
    name: raw.name,
    barcode: str(raw.barcode),
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t) => typeof t === 'string') : [],
    location: str(raw.location),
    quantity: num(raw.quantity),
    isConsumable: Boolean(raw.isConsumable),
    cycleDays: num(raw.cycleDays),
    noticeDays: num(raw.noticeDays, 7),
    startedAt: date(raw.startedAt),
    note: str(raw.note),
    url: safeUrl(raw.url),
    imageUrl: safeUrl(raw.imageUrl),
    purchases: (Array.isArray(raw.purchases) ? raw.purchases : [])
      .filter((p) => p && str(p.id) && date(p.date) && Number.isFinite(Number(p.price)))
      .map((p) => ({ id: p.id, date: p.date, price: num(p.price), qty: num(p.qty, 1), shop: str(p.shop) })),
    updatedAt: num(raw.updatedAt),
  };
}

// 同じIDは更新日時が新しいほうを残す。戻り値は書き込みが必要な品目だけ
export function mergeItems(current, incoming) {
  const byId = new Map(current.map((i) => [i.id, i]));
  return incoming
    .map(sanitizeItem)
    .filter((i) => i && (!byId.has(i.id) || i.updatedAt > byId.get(i.id).updatedAt));
}
