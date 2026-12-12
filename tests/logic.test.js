import test from 'node:test';
import assert from 'node:assert/strict';
import * as l from '../js/logic.js';

const item = {
  id: 'a', name: 'キッチン洗剤', barcode: '4901301000000', tags: ['洗剤'], location: '流し台の下', note: '',
  quantity: 2, isConsumable: true, cycleDays: 30, noticeDays: 7, startedAt: '2026-12-01',
  purchases: [{ id: '2', date: '2026-11-01', price: 250, qty: 1, shop: '' }, { id: '1', date: '2026-08-01', price: 200, qty: 1, shop: '' }],
  updatedAt: 100,
};

test('検索はかな・全角半角の違いを無視し、タグで絞れる', () => {
  assert.equal(l.filterItems([item], 'きっちん').length, 1);
  assert.equal(l.filterItems([item], 'ｷｯﾁﾝ 流し').length, 1);
  assert.equal(l.filterItems([item], '風呂').length, 0);
  assert.equal(l.filterItems([item], '', '食品').length, 0);
  assert.deepEqual(l.parseTags('#洗剤、キッチン  洗剤'), ['洗剤', 'キッチン']);
});

test('価格の要約は購入日順で前回との差を出す', () => {
  assert.deepEqual(l.priceSummary(item), { latest: 250, min: 200, max: 250, diff: 50 });
  assert.equal(l.priceSummary({ purchases: [] }), null);
});

test('なくなる目安日と状態', () => {
  assert.deepEqual(l.forecast(item, '2026-12-12'), { status: 'ok', runOutDate: '2027-01-30', daysLeft: 49 });
  assert.equal(l.forecast(item, '2027-01-25').status, 'soon');
  assert.equal(l.forecast({ ...item, quantity: 0 }).status, 'out');
  assert.equal(l.forecast({ ...item, isConsumable: false }), null);
});

test('購入の記録と使い切り', () => {
  const p = { id: '3', date: '2026-12-12', price: 260, qty: 2, shop: '' };
  assert.equal(l.addPurchase(item, p, true).quantity, 4);
  assert.equal(l.addPurchase(item, p, true).startedAt, '2026-12-01');
  assert.equal(l.addPurchase({ ...item, quantity: 0 }, p, true).startedAt, '2026-12-12');
  assert.equal(l.addPurchase(item, p, false).quantity, 2);
  assert.deepEqual([l.useOne(item, '2026-12-12').quantity, l.useOne(item, '2026-12-12').startedAt], [1, '2026-12-12']);
  assert.equal(l.useOne({ ...item, quantity: 0 }).quantity, 0);
});

test('JANコードのチェックディジット', () => {
  assert.ok(l.isValidJan('4901234567894'));
  assert.ok(l.isValidJan('49968712'));
  assert.ok(!l.isValidJan('4901234567890'));
  assert.ok(!l.isValidJan('abc'));
});

test('楽天の応答は2つの形式を読み、危険なURLは捨てる', () => {
  const v2 = { Items: [{ itemName: 'A', itemPrice: 100, itemUrl: 'https://x.example', mediumImageUrls: ['https://i.example/a.jpg'], shopName: 'S' }] };
  const v1 = { Items: [{ Item: { itemName: 'A', itemPrice: 100, itemUrl: 'javascript:alert(1)', mediumImageUrls: [{ imageUrl: 'https://i.example/a.jpg' }], shopName: 'S' } }] };
  assert.equal(l.parseRakutenItems(v2)[0].imageUrl, 'https://i.example/a.jpg');
  assert.equal(l.parseRakutenItems(v1)[0].imageUrl, 'https://i.example/a.jpg');
  assert.equal(l.parseRakutenItems(v1)[0].url, '');
});

test('読み込みは新しいほうを残し、壊れた項目は捨てる', () => {
  const incoming = [{ ...item, updatedAt: 50 }, { ...item, id: 'b', url: 'javascript:1', quantity: -3 }, { id: 'c' }, null];
  const changes = l.mergeItems([item], incoming);
  assert.deepEqual(changes.map((i) => i.id), ['b']);
  assert.equal(changes[0].url, '');
  assert.equal(changes[0].quantity, 0);
  assert.equal(l.mergeItems([item], [{ ...item, updatedAt: 200 }]).length, 1);
});
