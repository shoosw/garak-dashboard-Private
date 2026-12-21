// 매일 자동 갱신용: 경매가 즐겨찾기 품목을 엑셀 파일로 만듭니다.
// 직접 실행: 프로젝트 폴더에서  npm run export
// 결과: 엑셀/즐겨찾기_경락가.xlsx,  기록: 엑셀/자동갱신_기록.txt
// (대시보드를 켜 두지 않아도 동작합니다)

import { appendFileSync, mkdirSync, readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);

// .env.local 의 인증키 읽기
try {
  if (process.loadEnvFile) process.loadEnvFile('.env.local');
  else throw new Error('old node');
} catch {
  try {
    for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch {}
}

const { buildFavoritesWorkbook, saveWorkbook, saveShareData, readFavorites, EXPORT_DIR } = await import('../lib/exportFavorites.js');
const { apiStats, fetchDay, hasKey } = await import('../lib/garak.js');

// STRICT_FETCH=1 (GitHub 자동 실행): 자료를 받다가 오류가 난 날이 있으면 빈 날로 넘기지 않고 실패로 끝냅니다.
// 그래야 최근 거래일이 빠진 엑셀로 이전 결과를 덮어쓰지 않습니다. (자료가 없다는 응답은 오류로 보지 않음)
const STRICT = process.env.STRICT_FETCH === '1';
const NO_DATA = /API 오류 0?3:|NODATA|NO_DATA/i;

const stamp = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
function log(msg) {
  const line = `[${stamp()}] ${msg}`;
  console.log(line);
  try {
    mkdirSync(EXPORT_DIR, { recursive: true });
    appendFileSync(path.join(EXPORT_DIR, '자동갱신_기록.txt'), line + '\r\n', 'utf8');
  } catch {}
}

try {
  // 최근 4일(오늘 제외, 일요일 제외) 중 거래 자료가 하루도 없으면, API가 빈 결과를 준 것으로 보고 저장하지 않습니다.
  // (설·추석 연휴에는 이 검사로 실패할 수 있는데, 그때는 전날 엑셀이 그대로 남습니다)
  if (STRICT && hasKey()) {
    const ymd = (n) => new Date(Date.now() + 9 * 3600000 - n * 86400000).toISOString().slice(0, 10);
    const recent = [1, 2, 3, 4].map(ymd).filter((d) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 0);
    const counts = [];
    for (const d of recent) counts.push([d, (await fetchDay((await readFavorites()).market, d).catch(() => [])).length]);
    if (!counts.some(([, n]) => n > 0)) {
      throw new Error(
        apiStats.errors.length
          ? `최근 거래일(${recent.slice().reverse().join(', ')}) 자료를 받지 못해 저장하지 않았습니다. API 호출 ${apiStats.calls}번. 오류: ${apiStats.errors[0].message}`
          : `최근 거래일(${recent.slice().reverse().join(', ')}) 자료가 모두 비어 있어 저장하지 않았습니다. API가 빈 결과를 돌려준 것으로 보입니다. API 호출 ${apiStats.calls}번.`
      );
    }
  }
  const { buffer, info, share } = await buildFavoritesWorkbook();
  const errs = apiStats.errors.filter((e) => !NO_DATA.test(e.message));
  if (STRICT && errs.length) {
    const days = [...new Set(errs.map((e) => e.date))].sort();
    throw new Error(
      `자료를 받지 못한 날이 ${days.length}일 있어 저장하지 않았습니다 (${days.slice(-5).join(', ')}). API 호출 ${apiStats.calls}번. 첫 오류: ${errs[0].message}`
    );
  }
  const saved = await saveWorkbook(buffer);
  try {
    await saveShareData(share);
  } catch (e) {
    log(`공유용 자료 저장 실패: ${e.message || e}`);
  }
  // 기록 기간 중 자료가 하나도 없는 평일(일요일 제외, 오늘 제외)을 기록에 남깁니다. 원본에 아직 없는 날일 수 있어 다음 실행에서 다시 받습니다.
  const have = new Set(share.items.flatMap((x) => x.daily.map((d) => d[0])));
  const missing = [];
  for (let t = new Date(`${share.since}T00:00:00Z`).getTime(); ; t += 86400000) {
    const d = new Date(t).toISOString().slice(0, 10);
    if (d >= share.until) break;
    if (new Date(t).getUTCDay() !== 0 && !have.has(d)) missing.push(d);
  }
  log(
    `완료: ${info.market} ${info.items}개 품목, ${info.since}~${info.until}, ${info.rows}줄${info.live ? '' : ' (샘플 데이터)'} → ${saved.file}` +
      ` (API 호출 ${apiStats.calls}번)` +
      (missing.length ? ` · 자료 없는 날: ${missing.slice(-10).join(', ')}` : '') +
      (saved.fallback ? '  ※ 기존 파일이 엑셀에서 열려 있어서 새 이름으로 저장했습니다.' : '')
  );
} catch (e) {
  log(`실패: ${e.message || e}`);
  process.exitCode = 1;
}
