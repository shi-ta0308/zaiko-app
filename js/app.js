import * as db from './db.js';
import * as logic from './logic.js';
import { priceChart } from './chart.js';
import { scanBarcode } from './scanner.js';
import { loadKeys, saveKeys, searchRakuten } from './rakuten.js';

const view = document.getElementById('view');
const yen = (n) => `¥${n.toLocaleString()}`;
const listState = { query: '', tag: '' };

// 要素作成。文字列は常にテキストとして入るので、商品名などにHTMLが混ざっても実行されない
function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.entries(props).forEach(([k, v]) => {
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  });
  node.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

function toast(message) {
  const box = document.getElementById('toast');
  box.textContent = message;
  box.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => box.classList.remove('show'), 4000);
}

async function scan() {
  try {
    return await scanBarcode();
  } catch (e) {
    toast(e.name === 'NotAllowedError' ? 'カメラの使用が許可されていません' : `読み取れませんでした: ${e.message}`);
    return null;
  }
}

function stockBadge(item) {
  const f = logic.forecast(item);
  if (f?.status === 'out' || (!f && item.quantity <= 0)) return h('span', { className: 'badge out' }, '在庫切れ');
  if (!f) return null;
  const text = f.daysLeft < 0 ? '使い切り予定日を過ぎています' : `あと約${f.daysLeft}日`;
  return h('span', { className: `badge ${f.status}` }, text);
}

const thumb = (item) => (item.imageUrl
  ? h('img', { src: item.imageUrl, alt: '', className: 'thumb', loading: 'lazy' })
  : h('div', { className: 'thumb' }));

function itemRow(item) {
  const price = logic.priceSummary(item);
  return h('li', {}, h('a', { href: `#/item/${item.id}`, className: 'row' },
    thumb(item),
    h('div', { className: 'grow' },
      h('strong', {}, item.name),
      h('small', {}, [item.location, `在庫 ${item.quantity}`, price && yen(price.latest)].filter(Boolean).join(' ・ ')),
      stockBadge(item))));
}

async function listView() {
  const items = (await db.allItems()).sort((a, b) => a.name.localeCompare(b.name, 'ja'));
  const tags = [...new Set(items.flatMap((i) => i.tags))].sort((a, b) => a.localeCompare(b, 'ja'));
  if (!tags.includes(listState.tag)) listState.tag = '';
  const list = h('ul', { className: 'items' });
  const chips = h('div', { className: 'chips' });
  const draw = () => {
    const found = logic.filterItems(items, listState.query, listState.tag);
    list.replaceChildren(...found.map(itemRow));
    if (!found.length) {
      list.append(h('li', { className: 'empty' },
        items.length ? '該当する品目がありません' : '「＋ 登録」か「読取」で最初の品目を追加してください'));
    }
    chips.replaceChildren(...tags.map((t) => h('button', {
      className: t === listState.tag ? 'chip on' : 'chip',
      onclick: () => { listState.tag = listState.tag === t ? '' : t; draw(); },
    }, t)));
  };
  draw();

  const alerts = items.filter((i) => ['out', 'soon'].includes(logic.forecast(i)?.status));
  return [
    h('input', {
      type: 'search', placeholder: '名前・場所・タグ・バーコードで検索', value: listState.query,
      oninput: (e) => { listState.query = e.target.value; draw(); },
    }),
    chips,
    alerts.length > 0 && h('section', { className: 'card warn' },
      h('h2', {}, `そろそろ買う物（${alerts.length}）`),
      h('ul', { className: 'items' }, alerts.map(itemRow))),
    list,
    h('div', { className: 'fab' },
      h('button', {
        onclick: async () => {
          const code = await scan();
          if (!code) return;
          const hit = items.find((i) => i.barcode === code);
          location.hash = hit ? `#/item/${hit.id}` : `#/new/${code}`;
        },
      }, '読取'),
      h('a', { href: '#/new', className: 'button primary' }, '＋ 登録')),
  ];
}

const field = (label, input) => h('label', {}, h('span', {}, label), input);
const input = (props) => h('input', props);

async function formView(id, barcode = '') {
  const existing = id ? await db.getItem(id) : null;
  if (id && !existing) return notFound();
  const item = existing ?? {
    id: crypto.randomUUID(), name: '', barcode, tags: [], location: '', quantity: 1, isConsumable: false,
    cycleDays: 0, noticeDays: 7, startedAt: logic.toDateString(), note: '', url: '', imageUrl: '', purchases: [],
  };
  const places = [...new Set((await db.allItems()).map((i) => i.location).filter(Boolean))];

  const f = {
    name: input({ required: true, value: item.name }),
    barcode: input({ inputMode: 'numeric', value: item.barcode }),
    tags: input({ value: item.tags.join(' '), placeholder: '例: 洗剤 キッチン' }),
    location: input({ value: item.location, placeholder: '例: 洗面所の下の棚' }),
    quantity: input({ type: 'number', min: 0, step: 1, value: item.quantity }),
    isConsumable: input({ type: 'checkbox', checked: item.isConsumable }),
    cycleDays: input({ type: 'number', min: 1, step: 1, value: item.cycleDays || '' }),
    noticeDays: input({ type: 'number', min: 0, step: 1, value: item.noticeDays }),
    startedAt: input({ type: 'date', value: item.startedAt }),
    url: input({ type: 'url', value: item.url }),
    note: h('textarea', { rows: 3, value: item.note }),
    price: input({ type: 'number', min: 0, step: 1 }),
    shop: input({}),
    date: input({ type: 'date', value: logic.toDateString() }),
  };
  f.location.setAttribute('list', 'places');
  let imageUrl = item.imageUrl;

  const cycle = h('div', {},
    field('1個を使い切る日数', f.cycleDays),
    field('使い始めた日', f.startedAt),
    field('何日前から知らせるか', f.noticeDays));
  cycle.hidden = !item.isConsumable;
  f.isConsumable.addEventListener('change', () => { cycle.hidden = !f.isConsumable.checked; });

  const results = h('ul', { className: 'items' });
  const searchButton = h('button', {
    type: 'button',
    onclick: async () => {
      const keyword = f.barcode.value.trim() || f.name.value.trim();
      if (!keyword) return toast('商品名かバーコードを入力してください');
      searchButton.disabled = true;
      try {
        const found = await searchRakuten(keyword);
        results.replaceChildren(...(found.length ? found.map((r) => h('li', {}, h('button', {
          type: 'button', className: 'row',
          onclick: () => {
            f.name.value = r.name;
            f.url.value = r.url;
            imageUrl = r.imageUrl;
            if (!existing) { f.price.value = r.price; f.shop.value = r.shop; }
            results.replaceChildren();
            toast('反映しました。名前と価格は自由に直せます');
          },
        }, thumb(r), h('div', { className: 'grow' }, h('strong', {}, r.name), h('small', {}, `${yen(r.price)} ・ ${r.shop}`)))))
          : [h('li', { className: 'empty' }, '見つかりませんでした。商品名でも試してください')]));
      } catch (e) {
        toast(e.message);
      } finally {
        searchButton.disabled = false;
      }
    },
  }, '楽天市場で検索');

  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      const name = f.name.value.trim();
      if (!name) return toast('商品名を入力してください');
      let next = {
        ...item, name, imageUrl,
        barcode: f.barcode.value.trim(),
        tags: logic.parseTags(f.tags.value),
        location: f.location.value.trim(),
        quantity: Number(f.quantity.value) || 0,
        isConsumable: f.isConsumable.checked,
        cycleDays: Number(f.cycleDays.value) || 0,
        noticeDays: f.noticeDays.value === '' ? 7 : Number(f.noticeDays.value),
        startedAt: f.startedAt.value,
        url: logic.safeUrl(f.url.value.trim()),
        note: f.note.value,
      };
      if (!existing && f.price.value !== '') {
        // 新規登録時の在庫数は入力欄の値をそのまま使う
        next = logic.addPurchase(next, {
          id: crypto.randomUUID(), date: f.date.value || logic.toDateString(), price: Number(f.price.value),
          qty: Math.max(next.quantity, 1), shop: f.shop.value.trim(),
        }, false);
      }
      await db.putItem(next);
      location.replace(`#/item/${next.id}`);
    },
  },
  h('h2', {}, existing ? '品目を編集' : '品目を登録'),
  field('商品名', f.name),
  field('バーコード（JAN）', f.barcode),
  h('div', { className: 'buttons' },
    h('button', { type: 'button', onclick: async () => { const c = await scan(); if (c) f.barcode.value = c; } }, 'バーコード読取'),
    searchButton),
  results,
  field('タグ（空白区切り）', f.tags),
  field('保管場所', f.location),
  h('datalist', { id: 'places' }, places.map((p) => h('option', { value: p }))),
  field('在庫数（使用中も含む）', f.quantity),
  h('label', { className: 'check' }, f.isConsumable, '消耗品（使い切る周期を管理する）'),
  cycle,
  !existing && h('fieldset', {}, h('legend', {}, '今回の購入（任意）'),
    field('単価（1個あたり・円）', f.price), field('購入日', f.date), field('購入店', f.shop)),
  field('商品ページURL', f.url),
  field('メモ', f.note),
  h('div', { className: 'buttons' },
    h('button', { type: 'submit', className: 'primary' }, '保存'),
    h('button', { type: 'button', onclick: () => history.back() }, 'やめる')));
  return [form];
}

const notFound = () => [h('p', { className: 'empty' }, '品目が見つかりません'), h('a', { href: '#/' }, '一覧へ戻る')];

async function detailView(id) {
  const item = await db.getItem(id);
  if (!item) return notFound();
  const summary = logic.priceSummary(item);
  const forecast = logic.forecast(item);
  const save = async (next) => { await db.putItem(next); render(); };

  const f = {
    price: input({ type: 'number', min: 0, step: 1, required: true, value: summary?.latest ?? '' }),
    qty: input({ type: 'number', min: 1, step: 1, required: true, value: 1 }),
    date: input({ type: 'date', required: true, value: logic.toDateString() }),
    shop: input({}),
    add: input({ type: 'checkbox', checked: true }),
  };

  const diffText = summary?.diff
    ? `前回より${yen(Math.abs(summary.diff))}の${summary.diff > 0 ? '値上げ' : '値下げ'}`
    : summary?.diff === 0 ? '前回と同じ価格' : '';

  return [
    h('section', { className: 'card' },
      h('div', { className: 'row' }, thumb(item), h('div', { className: 'grow' }, h('h2', {}, item.name), stockBadge(item))),
      h('dl', {},
        [['保管場所', item.location], ['バーコード', item.barcode], ['タグ', item.tags.join(' ')],
          ['なくなる目安', forecast?.runOutDate], ['メモ', item.note]]
          .filter(([, v]) => v).map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
      item.url && h('a', { href: item.url, target: '_blank', rel: 'noopener' }, '商品ページを開く'),
      h('div', { className: 'stepper' },
        h('button', { onclick: () => save({ ...item, quantity: Math.max(item.quantity - 1, 0) }), 'aria-label': '在庫を1減らす' }, '−'),
        h('strong', {}, `在庫 ${item.quantity}`),
        h('button', { onclick: () => save({ ...item, quantity: item.quantity + 1 }), 'aria-label': '在庫を1増やす' }, '＋')),
      item.isConsumable && h('button', {
        className: 'primary wide', disabled: item.quantity <= 0, onclick: () => save(logic.useOne(item)),
      }, '使い切った（次の1個を使い始める）')),

    h('section', { className: 'card' },
      h('h2', {}, '価格の推移'),
      summary
        ? [h('p', {}, `最新 ${yen(summary.latest)}（最安 ${yen(summary.min)} / 最高 ${yen(summary.max)}）${diffText}`), priceChart(item),
          h('ul', { className: 'history' }, logic.sortedPurchases(item).reverse().map((p) => h('li', {},
            h('span', { className: 'grow' }, `${p.date}　${yen(p.price)} × ${p.qty}　${p.shop}`),
            h('button', {
              className: 'link',
              onclick: () => {
                if (confirm(`${p.date} の購入記録を削除しますか？（在庫数は変わりません）`)) {
                  save({ ...item, purchases: item.purchases.filter((x) => x.id !== p.id) });
                }
              },
            }, '削除'))))]
        : h('p', { className: 'empty' }, '購入を記録するとグラフが表示されます')),

    h('form', {
      className: 'card',
      onsubmit: (e) => {
        e.preventDefault();
        save(logic.addPurchase(item, {
          id: crypto.randomUUID(), date: f.date.value, price: Number(f.price.value),
          qty: Number(f.qty.value), shop: f.shop.value.trim(),
        }, f.add.checked));
      },
    },
    h('h2', {}, '購入を記録'),
    field('単価（1個あたり・円）', f.price), field('個数', f.qty), field('購入日', f.date), field('購入店', f.shop),
    h('label', { className: 'check' }, f.add, '在庫数に足す'),
    h('button', { type: 'submit', className: 'primary wide' }, '記録する')),

    h('div', { className: 'buttons' },
      h('a', { href: `#/edit/${item.id}`, className: 'button' }, '編集'),
      h('button', {
        className: 'danger',
        onclick: async () => {
          if (!confirm(`「${item.name}」と購入履歴を削除しますか？元に戻せません。`)) return;
          await db.deleteItem(item.id);
          location.replace('#/');
        },
      }, '品目を削除')),
  ];
}

async function exportData() {
  const items = await db.allItems();
  const name = `zaiko-backup-${logic.toDateString()}.json`;
  const file = new File([JSON.stringify({ app: 'zaiko', version: 1, items })], name, { type: 'application/json' });
  // スマホでは共有メニューから「ファイル」やクラウドに保存できる
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(file);
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function importData(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'zaiko' || !Array.isArray(data.items)) throw new Error('このアプリの書き出しファイルではありません');
    const changes = logic.mergeItems(await db.allItems(), data.items);
    await db.importItems(changes);
    toast(`${changes.length}件を追加・更新しました`);
  } catch (e) {
    toast(`読み込めませんでした: ${e.message}`);
  }
}

async function settingsView() {
  const keys = loadKeys();
  const appId = input({ value: keys.applicationId ?? '', autocomplete: 'off' });
  const accessKey = input({ type: 'password', value: keys.accessKey ?? '', autocomplete: 'off' });
  const file = input({
    type: 'file', accept: '.json,application/json',
    onchange: (e) => { if (e.target.files[0]) importData(e.target.files[0]); e.target.value = ''; },
  });
  return [
    h('section', { className: 'card' },
      h('h2', {}, 'バックアップ'),
      h('p', {}, 'データはこの端末のブラウザ内だけに保存されます。定期的に書き出してください。'),
      h('button', { className: 'primary wide', onclick: exportData }, 'ファイルに書き出す'),
      field('ファイルから読み込む（同じ品目は新しいほうを残します）', file)),
    h('form', {
      className: 'card',
      onsubmit: (e) => {
        e.preventDefault();
        saveKeys({ applicationId: appId.value.trim(), accessKey: accessKey.value.trim() });
        toast('保存しました');
      },
    },
    h('h2', {}, '楽天市場検索'),
    h('p', {}, '楽天ウェブサービスで取得した値を入力します。この端末にだけ保存し、書き出しファイルには含めません。'),
    field('アプリID（applicationId）', appId),
    field('アクセスキー（accessKey）', accessKey),
    h('button', { type: 'submit', className: 'primary wide' }, '保存'),
    h('a', { href: 'https://webservice.rakuten.co.jp/', target: '_blank', rel: 'noopener' }, 'Supported by Rakuten Developers')),
  ];
}

const routes = {
  '': () => listView(),
  item: (id) => detailView(id),
  new: (code) => formView(null, /^\d+$/.test(code) ? code : ''),
  edit: (id) => formView(id),
  settings: () => settingsView(),
};

let renderCount = 0;
async function render() {
  const current = ++renderCount;
  const [, page = '', arg = ''] = location.hash.split('/');
  try {
    const nodes = await (routes[page] ?? routes[''])(arg);
    if (current === renderCount) view.replaceChildren(...nodes.filter(Boolean));
  } catch (e) {
    console.error(e);
    toast(`エラーが発生しました: ${e.message}`);
  }
}

window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
render();

navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js');
