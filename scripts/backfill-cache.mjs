// 월별 시트의 최고가·최저가를 매일 자료로 채우려고, 지난 날짜 자료를 조금씩 미리 받아 둡니다 (.cache/garak).
// 한 번에 너무 많이 부르지 않도록 실행마다 최대 BACKFILL_MAX_DAYS일만 받고, 다음 실행에서 이어서 받습니다.
// 이미 저장된 날짜는 다시 부르지 않습니다. GitHub 자동 실행이 씁니다.
//  BACKFILL_FROM: 이 날짜부터 채움 (기본: config/favorites.json 의 dailyFrom, 없으면 건너뜀)
//  BACKFILL_MAX_DAYS: 한 번에 받을 최대 날수 (기본 40)
// 엑셀을 만든 뒤에 돌므로, 여기서 오류가 나도 그날 엑셀에는 영향이 없습니다.

import { readFileSync, appendFileSync, mkdirSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);

const { hasKey, fetchDay, cachedDays, apiStats } = await import('../lib/garak.js');
const { kstYmd } = await import('../lib/range.js');
const { DEFAULT_MARKET } = await import('../lib/markets.js');

let fav = {};
try {
  fav = JSON.parse(readFileSync(process.env.FAVORITES_FILE || 'config/favorites.json', 'utf8'));
} catch {}
const from = process.env.BACKFILL_FROM || fav.dailyFrom;
const max = Number(process.env.BACKFILL_MAX_DAYS || 40);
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

const stamp = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
function log(msg) {
  const line = `[${stamp()}] ${msg}`;
  console.log(line);
  const dir = process.env.EXPORT_DIR;
  if (!dir) return;
  try {
    mkdirSync(dir, { recursive: true });
    appendFileSync(path.join(dir, '자동갱신_기록.txt'), line + '\r\n', 'utf8');
  } catch {}
}

let done = 0;
let stop = '';
let emptyRun = 0;
for (const d of todo.slice(0, max)) {
  try {
    const rows = await fetchDay(market, d);
    done += 1;
    // 평일이 3일 연속 비어 있으면 API가 빈 결과를 주는 중일 수 있어 멈춥니다 (빈 평일은 저장하지 않음)
    emptyRun = rows.length ? 0 : emptyRun + 1;
    if (emptyRun >= 3) {
      stop = ` · ${d}까지 3일 연속 빈 결과라 멈춤`;
      break;
    }
  } catch (e) {
    stop = ` · ${d}에서 멈춤: ${String(e.message || e).slice(0, 200)}`;
    break;
  }
}
const left = todo.length - done;
const withData = (await cachedDays(market)).filter((d) => d >= from).length;
log(`지난 자료 채우기: ${from}부터, 이번에 ${done}일 받음 (API 호출 ${apiStats.calls}번), 남은 ${left}일, 저장된 거래일 ${withData}일${stop}`);
