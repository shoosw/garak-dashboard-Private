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

const { buildFavoritesWorkbook, saveWorkbook, saveShareData, EXPORT_DIR } = await import('../lib/exportFavorites.js');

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
  const { buffer, info, share } = await buildFavoritesWorkbook();
  const saved = await saveWorkbook(buffer);
  try {
    await saveShareData(share);
  } catch (e) {
    log(`공유용 자료 저장 실패: ${e.message || e}`);
  }
  log(
    `완료: ${info.market} ${info.items}개 품목, ${info.since}~${info.until}, ${info.rows}줄${info.live ? '' : ' (샘플 데이터)'} → ${saved.file}` +
      (saved.fallback ? '  ※ 기존 파일이 엑셀에서 열려 있어서 새 이름으로 저장했습니다.' : '')
  );
} catch (e) {
  log(`실패: ${e.message || e}`);
  process.exitCode = 1;
}
