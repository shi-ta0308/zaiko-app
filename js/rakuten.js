import { parseRakutenItems } from './logic.js';

// バージョン日付は楽天側で更新・廃止されるので、ここを差し替える
const ENDPOINT = 'https://openapi.rakuten.co.jp/ichibams/api/IchibaItem/Search/20260701';
const KEY = 'zaiko.rakuten';

export function loadKeys() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) ?? {};
  } catch {
    return {};
  }
}

export const saveKeys = (keys) => localStorage.setItem(KEY, JSON.stringify(keys));

export async function searchRakuten(keyword) {
  const { applicationId, accessKey } = loadKeys();
  if (!applicationId || !accessKey) throw new Error('「設定」で楽天のアプリIDとアクセスキーを登録してください');
  const params = new URLSearchParams({ applicationId, accessKey, keyword, hits: '10', formatVersion: '2' });
  let res;
  try {
    res = await fetch(`${ENDPOINT}?${params}`);
  } catch {
    throw new Error('楽天に接続できません。通信状態を確認してください');
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const detail = body?.error_description ?? body?.errors?.errorMessage ?? body?.error ?? '';
    throw new Error(`楽天の検索に失敗しました（${res.status}）${detail}`);
  }
  return parseRakutenItems(body);
}
