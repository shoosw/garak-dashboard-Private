// 월별 시트의 최고가·최저가를 매일 자료로 채우려고, 지난 날짜 자료를 조금씩 미리 받아 둡니다 (.cache/garak).
// 한 번에 너무 많이 부르지 않도록 실행마다 최대 BACKFILL_MAX_DAYS일만 받고, 다음 실행에서 이어서 받습니다.
// 이미 저장된 날짜는 다시 부르지 않습니다. GitHub 자동 실행이 엑셀 만들기 전에 씁니다.
//  BACKFILL_FROM: 이 날짜부터 채움 (기본: config/favorites.json 의 dailyFrom, 없으면 건너뜀)
//  BACKFILL_MAX_DAYS: 한 번에 받을 최대 날수 (기본 120)

import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);

const { hasKey, fetchDay, cachedDays } = await import('../lib/garak.js');
const { kstYmd } = await import('../lib/range.js');
const { DEFAULT_MARKET } = await import('../lib/markets.js');

let fav = {};
try {
  fav = JSON.parse(readFileSync(process.env.FAVORITES_FILE || 'config/favorites.json', 'utf8'));
} catch {}
const from = process.env.BACKFILL_FROM || fav.dailyFrom;
const max = Number(process.env.BACKFILL_MAX_DAYS || 120);
const market = fav.market || DEFAULT_MARKET;

if (!hasKey() || !/^\d{4}-\d{2}-\d{2}$/.test(from || '')) {
  console.log('채울 기간이나 인증키가 없어 건너뜁니다.');
  process.exit(0);
}

const fs = await import('fs/promises');
const dir = path.join(root, '.cache', 'garak', market);
const have = new Set();
try {
  for (const f of await fs.readdir(dir)) if (/^\d{4}-\d{2}-\d{2}\.json$/.test(f)) have.add(f.slice(0, 10));
} catch {}

// 최근 10일은 아직 확정 전이라 엑셀 만들 때 받으므로 빼고, 최근 날짜부터 거꾸로 채웁니다 (일요일 제외).
const today = kstYmd();
const todo = [];
for (let t = new Date(`${today}T00:00:00Z`).getTime() - 10 * 86400000; ; t -= 86400000) {
  const d = new Date(t).toISOString().slice(0, 10);
  if (d < from) break;
  if (new Date(t).getUTCDay() === 0 || have.has(d)) continue;
  todo.push(d);
}

let done = 0;
for (const d of todo.slice(0, max)) {
  try {
    await fetchDay(market, d);
    done += 1;
  } catch (e) {
    console.log(`멈춤 (${d}): ${e.message || e}`);
    break;
  }
}
const left = todo.length - done;
const withData = (await cachedDays(market)).filter((d) => d >= from).length;
console.log(`지난 자료 채우기: ${from}부터, 이번에 ${done}일 받음, 남은 ${left}일, 저장된 거래일 ${withData}일`);
