// 경매가 즐겨찾기 품목을 엑셀 파일로 만듭니다 (대시보드 '엑셀 받기' 버튼과 매일 자동 갱신이 함께 씀).
//  - 즐겨찾기 목록: data/favorites.json (대시보드에서 즐겨찾기를 바꾸면 자동 저장)
//  - 엑셀 파일: 엑셀/즐겨찾기_경락가.xlsx (한 파일에 처음 저장한 날부터 매일 기록이 쌓임)

import { promises as fs } from 'fs';
import path from 'path';
import { hasKey, realData, gradeRank, fetchDay, fmtUnit, cachedDays } from './garak.js';
import { sampleData } from './sample.js';
import { kstYmd, prevYearMonthRange, planDates, pool } from './range.js';
import { marketName, DEFAULT_MARKET } from './markets.js';
import { buildXlsx, colName } from './xlsx.js';

// FAVORITES_FILE: GitHub 자동 실행처럼 다른 위치의 즐겨찾기 파일을 쓸 때 (PC에서는 비워 둠)
const DATA_FILE = process.env.FAVORITES_FILE || path.join(process.cwd(), 'data', 'favorites.json');
export const EXPORT_DIR = process.env.EXPORT_DIR || path.join(process.cwd(), '엑셀');
export const EXPORT_NAME = '즐겨찾기_경락가.xlsx';

const minusDays = (ymd, n) =>
  new Date(new Date(`${ymd}T00:00:00Z`).getTime() - n * 86400000).toISOString().slice(0, 10);

// ── 즐겨찾기 목록 읽기·쓰기 ──
export async function readFavorites() {
  try {
    const v = JSON.parse(await fs.readFile(DATA_FILE, 'utf8'));
    return { market: v.market || DEFAULT_MARKET, items: Array.isArray(v.items) ? v.items : [], since: v.since || null };
  } catch {
    return { market: DEFAULT_MARKET, items: [], since: null };
  }
}

export async function writeFavorites({ market, items }) {
  const cur = await readFavorites();
  const next = {
    market,
    items,
    // 엑셀 기록 시작일: 처음 저장한 날 기준 30일 전부터 (그 뒤로는 매일 쌓임)
    since: cur.since || minusDays(kstYmd(), 29),
    updatedAt: new Date().toISOString(),
  };
  await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });
  await fs.writeFile(DATA_FILE, JSON.stringify(next, null, 2));
  return next;
}

// ── 계산 ──
// 거래량 가중 평균 (거래량이 0 이하인 정정 기록은 가중치에서 뺌)
function combine(rows) {
  let s = 0;
  let w = 0;
  let plain = 0;
  let qty = 0;
  for (const r of rows) {
    const q = r.qty > 0 ? r.qty : 0;
    s += r.avg * q;
    w += q;
    plain += r.avg;
    qty += r.qty;
  }
  const avg = w ? Math.round(s / w) : rows.length ? Math.round(plain / rows.length) : null;
  return { avg, qty };
}
const pct = (a, b) => (a != null && b ? Math.round(((a - b) / b) * 1000) / 10 : null);

function mainUnitOf(rows) {
  const m = new Map();
  for (const r of rows) m.set(r.unit, (m.get(r.unit) || 0) + Math.max(r.qty, 0));
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

// 대표 규격·전체 등급 기준 날짜별 평균가·최저가·최고가
function dailySeries(rows, unit) {
  const by = new Map();
  for (const r of rows) {
    if (r.unit !== unit) continue;
    if (!by.has(r.date)) by.set(r.date, []);
    by.get(r.date).push(r);
  }
  return [...by.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, rs]) => {
      const mins = rs.map((r) => r.min).filter((v) => v > 0);
      const maxs = rs.map((r) => r.max).filter((v) => v > 0);
      return {
        date,
        ...combine(rs),
        min: mins.length ? Math.min(...mins) : null,
        max: maxs.length ? Math.max(...maxs) : null,
      };
    });
}

// ── 월별 (2023년 1월부터) ──
export const MONTHLY_START = '2023-01-01';

// 품목별·월별 최고가·최저가·평균가. units: 품목 → 기준 규격 (요약 시트와 같은 규격)
// 실제 자료: PC에 저장된 날은 모두 쓰고, 그 밖의 기간은 주 1회 표본을 씁니다 (대부분 이미 저장돼 있음).
async function monthlyStats({ live, market, items, units, today }) {
  const acc = new Map(); // `${item}|${ym}` → { s, w, plain, n, min, max, days:Set }
  const add = (item, r) => {
    const ym = r.date.slice(0, 7);
    const k = `${item}|${ym}`;
    const a = acc.get(k) || { s: 0, w: 0, plain: 0, n: 0, min: null, max: null, days: new Set() };
    const q = r.qty > 0 ? r.qty : 0;
    a.s += r.avg * q;
    a.w += q;
    a.plain += r.avg;
    a.n += 1;
    if (r.min > 0) a.min = a.min == null ? r.min : Math.min(a.min, r.min);
    if (r.max > 0) a.max = a.max == null ? r.max : Math.max(a.max, r.max);
    a.days.add(r.date);
    acc.set(k, a);
  };

  if (!live) {
    for (const item of items) {
      const d = sampleData(market, item, MONTHLY_START, today, true);
      for (const r of d.rows) if (r.unit === units.get(item)) add(item, r);
    }
  } else {
    const want = new Set(items);
    const days = new Set((await cachedDays(market)).filter((d) => d >= MONTHLY_START && d <= today));
    // 최근 며칠은 아직 파일로 저장되지 않으므로 함께 넣습니다 (방금 받아 둔 자료라 API를 다시 부르지 않음)
    for (let i = 0; i < 10; i++) days.add(minusDays(today, i));
    // 저장된 날이 하나도 없는 주는 표본으로 하루 받아 옵니다 (화→수→목→월→금 중 거래가 있는 첫날)
    const missing = planDates(MONTHLY_START, today, true).groups.filter((g) => !g.some((d) => days.has(d)));
    await pool(missing, 4, async (cands) => {
      for (const d of cands) {
        const rows = await fetchDay(market, d).catch(() => null);
        if (rows && rows.length) {
          days.add(d);
          return;
        }
      }
    });
    for (const d of [...days].sort()) {
      const rows = await fetchDay(market, d).catch(() => []);
      for (const r of rows) {
        if (!want.has(r.item)) continue;
        const unit = fmtUnit(r.unit);
        if (unit !== units.get(r.item)) continue;
        add(r.item, { ...r, unit, date: d });
      }
    }
  }

  const months = [];
  for (let [y, m] = MONTHLY_START.split('-').map(Number); `${y}-${String(m).padStart(2, '0')}` <= today.slice(0, 7); ) {
    months.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  const get = (item, ym) => {
    const a = acc.get(`${item}|${ym}`);
    if (!a) return null;
    return { max: a.max, min: a.min, avg: a.w ? Math.round(a.s / a.w) : Math.round(a.plain / a.n), days: a.days.size };
  };
  // 그 달(오늘까지)의 월~토 날수
  const tradingDays = (ym) => {
    const [y, m] = ym.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    let n = 0;
    for (let d = 1; d <= last; d++) {
      const ymd = `${ym}-${String(d).padStart(2, '0')}`;
      if (ymd > today) break;
      if (new Date(`${ymd}T00:00:00Z`).getUTCDay() !== 0) n += 1;
    }
    return n;
  };
  return { months, get, tradingDays };
}

export async function buildFavoritesWorkbook() {
  const fav = await readFavorites();
  if (!fav.items.length) {
    throw new Error('경매가 즐겨찾기 품목이 없습니다. 대시보드 경매가 탭에서 ☆를 눌러 품목을 추가해 주세요.');
  }
  const today = kstYmd();
  const since = fav.since || minusDays(today, 29);
  const live = hasKey();
  const market = fav.market;
  const mName = marketName(market);
  // 실제 자료(비동기)와 샘플 자료(즉시)를 같은 방식으로 다루려고 항상 Promise 로 감쌉니다.
  const get = (item, s, e, weekly, daily) =>
    Promise.resolve().then(() =>
      live ? realData(market, item, s, e, weekly, daily) : sampleData(market, item, s, e, weekly, daily)
    );

  const summary = [];
  const detail = [];
  const seriesByItem = new Map();

  // 품목마다 차례로 (같은 날짜 자료는 한 번 받으면 다음 품목은 저장된 것을 씀)
  for (const item of fav.items) {
    const data = await get(item, since, today, false, true);
    const rows = data.rows || [];
    for (const r of rows) detail.push([r.date, mName, item, r.unit, r.grade, r.avg, r.min, r.max, r.qty]);
    if (!rows.length) {
      summary.push([item, mName, '-', '-', null, '-', null, null, null, null, null, null]);
      continue;
    }
    const unit = mainUnitOf(rows);
    const series = dailySeries(rows, unit);
    seriesByItem.set(item, { unit, series });
    const last = series.at(-1);
    const prev = series.at(-2);
    const ym = last.date.slice(0, 7);
    const monthAvg = combine(rows.filter((r) => r.unit === unit && r.date.startsWith(ym))).avg;
    // 1년 전 같은 달 (주 1회 표본)
    const pr = prevYearMonthRange(`${ym}-01`, last.date);
    const prevData = await get(item, pr.start, pr.end, true, false).catch(() => ({ rows: [] }));
    const prevMonthAvg = combine((prevData.rows || []).filter((r) => r.unit === unit)).avg;
    summary.push([
      item, mName, last.date, unit, last.avg, prev?.date ?? '-', prev?.avg ?? null, pct(last.avg, prev?.avg),
      monthAvg, prevMonthAvg, pct(monthAvg, prevMonthAvg), last.qty,
    ]);
    seriesByItem.get(item).latest = {
      date: last.date, avg: last.avg, prevDate: prev?.date ?? null, prevAvg: prev?.avg ?? null,
      change: pct(last.avg, prev?.avg), monthAvg, prevMonthAvg, yoy: pct(monthAvg, prevMonthAvg), qty: last.qty,
    };
  }

  // 일별 기록: 날짜 → 품목(즐겨찾기 순서) → 규격 → 등급
  const order = new Map(fav.items.map((n, i) => [n, i]));
  detail.sort(
    (a, b) =>
      a[0].localeCompare(b[0]) ||
      order.get(a[2]) - order.get(b[2]) ||
      a[3].localeCompare(b[3], 'ko', { numeric: true }) ||
      gradeRank(a[4]) - gradeRank(b[4])
  );

  // 요약: 날짜는 행, 품목마다 최고가·최저가·평균가 3칸 (대표 규격·전체 등급)
  const dates = [...new Set(detail.map((r) => r[0]))].sort();
  const pivotItems = fav.items.filter((n) => seriesByItem.has(n));
  const byDate = new Map(pivotItems.map((n) => [n, new Map(seriesByItem.get(n).series.map((p) => [p.date, p]))]));
  const pivotRows = dates.map((d) => [
    d,
    ...pivotItems.flatMap((n) => {
      const p = byDate.get(n).get(d);
      return [p?.max ?? null, p?.min ?? null, p?.avg ?? null];
    }),
  ]);
  const pivotColumns = [
    { header: '날짜', width: 12, type: 'center' },
    ...pivotItems.flatMap(() => [
      { width: 10, type: 'intSep', sep: true },
      { width: 10, type: 'int' },
      { width: 10, type: 'intBold' },
    ]),
  ];
  const pivotHeader = [
    ['날짜', ...pivotItems.flatMap((n) => [`${n} (${seriesByItem.get(n).unit})`, '', ''])],
    ['', ...pivotItems.flatMap(() => ['최고가', '최저가', '평균가'])],
  ];
  const pivotMerges = [
    'A1:A2',
    ...pivotItems.map((_, i) => `${colName(1 + i * 3)}1:${colName(3 + i * 3)}1`),
  ];

  // 월별: 요약과 같은 모양 (행은 월)
  const units = new Map(pivotItems.map((n) => [n, seriesByItem.get(n).unit]));
  const monthly = await monthlyStats({ live, market, items: pivotItems, units, today });
  const monthlyRows = monthly.months.map((ym) => [
    ym,
    ...pivotItems.flatMap((n) => {
      const v = monthly.get(n, ym);
      return [v?.max ?? null, v?.min ?? null, v?.avg ?? null];
    }),
  ]);
  // 매일 자료로 계산한 달과 주 1회 표본으로 계산한 달 구분 (안내 시트에 적음)
  // 그 달 거래일(월~토)의 절반 이상 자료가 있으면 '매일 자료'로 봅니다.
  const sampledMonths = monthly.months.filter((ym) => {
    const best = Math.max(0, ...pivotItems.map((n) => monthly.get(n, ym)?.days ?? 0));
    return best > 0 && best < monthly.tradingDays(ym) * 0.5;
  });

  const generatedAt = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
  const sheets = [
    {
      name: '요약',
      columns: pivotColumns,
      headerRows: pivotHeader,
      merges: pivotMerges,
      freeze: { rows: 2, cols: 1 },
      filter: false,
      rows: pivotRows,
    },
    {
      name: '월별',
      columns: pivotColumns.map((c, i) => (i === 0 ? { ...c, header: '월', width: 10 } : c)),
      headerRows: [['월', ...pivotHeader[0].slice(1)], pivotHeader[1]],
      merges: pivotMerges,
      freeze: { rows: 2, cols: 1 },
      filter: false,
      rows: monthlyRows,
    },
    {
      name: '최근 현황',
      columns: [
        { header: '품목', width: 16 }, { header: '시장', width: 10, type: 'center' },
        { header: '기준일', width: 12, type: 'center' }, { header: '대표 규격', width: 14 },
        { header: '평균가(원)', width: 12, type: 'int' }, { header: '직전 거래일', width: 12, type: 'center' },
        { header: '직전 평균가(원)', width: 15, type: 'int' }, { header: '전일 대비', width: 10, type: 'pct' },
        { header: '이번 달 평균(원)', width: 15, type: 'int' }, { header: '전년 동월 평균(원)', width: 17, type: 'int' },
        { header: '전년 동월 대비', width: 13, type: 'pct' }, { header: '거래량', width: 10, type: 'int' },
      ],
      rows: summary,
    },
    {
      name: '일별 기록',
      columns: [
        { header: '날짜', width: 12, type: 'center' }, { header: '시장', width: 10, type: 'center' },
        { header: '품목', width: 16 }, { header: '규격', width: 16 }, { header: '등급', width: 10, type: 'center' },
        { header: '평균가(원)', width: 12, type: 'int' }, { header: '최저가(원)', width: 12, type: 'int' },
        { header: '최고가(원)', width: 12, type: 'int' }, { header: '거래량', width: 10, type: 'int' },
      ],
      rows: detail,
    },
    {
      name: '안내',
      columns: [{ header: '항목', width: 16 }, { header: '내용', width: 90 }],
      rows: [
        ['만든 시각', `${generatedAt} (한국 시간)`],
        ['자료', live ? '실제 자료' : '샘플 데이터 (실제 가격 아님 — .env.local 에 인증키가 없음)'],
        ['시장', `${mName} (${market}) — 대시보드 경매가 탭에서 마지막으로 고른 시장`],
        ['품목', fav.items.join(', ')],
        ['기록 기간', `${since} ~ ${today} (매일 갱신 때마다 새 날짜가 아래에 이어 붙습니다)`],
        ['요약 시트', '날짜별로 품목마다 최고가·최저가·평균가. 품목 이름 옆 괄호가 기준 규격(가장 많이 거래된 규격)이고, 전체 등급 기준. 평균가는 거래량 가중 평균'],
        ['월별 시트', `${MONTHLY_START.slice(0, 7)}부터 이번 달까지 월별 최고가·최저가·평균가. 규격은 요약 시트와 같음`],
        [
          '월별 계산 방식',
          sampledMonths.length
            ? `PC에 저장된 날은 모두 쓰고, 나머지는 한 주에 하루씩 표본으로 계산합니다. 표본 기준인 달 ${sampledMonths.length}개월은 최고가·최저가가 실제보다 덜 벌어질 수 있습니다: ${sampledMonths.join(', ')}`
            : '모든 달을 매일 자료로 계산했습니다.',
        ],
        ['최근 현황 시트', '품목별 가장 최근 거래일 기준 평균가, 전일 대비, 이번 달 평균, 전년 동월 대비'],
        ['전년 동월', '1년 전 같은 달의 평균 (한 주에 하루씩 표본으로 계산)'],
        ['일별 기록 시트', '날짜·품목·규격·등급별 원래 기록. 거래량이 음수인 줄은 원본 자료의 정정 기록'],
        ['자료출처', '한국농수산식품유통공사(aT) 전국 공영도매시장 정산정보 (공공데이터포털)'],
      ],
    },
  ];

  // 공유용 아티팩트에 올릴 자료 (가격만 담고, 인증키 같은 비밀 정보는 넣지 않습니다)
  const share = {
    generatedAt,
    market,
    marketName: mName,
    live,
    since,
    until: today,
    monthlyStart: MONTHLY_START.slice(0, 7),
    sampledMonths,
    source: '한국농수산식품유통공사(aT) 전국 공영도매시장 정산정보 (공공데이터포털)',
    items: pivotItems.map((n) => {
      const { unit, series, latest } = seriesByItem.get(n);
      return {
        name: n,
        unit,
        latest,
        daily: series.map((p) => [p.date, p.max, p.min, p.avg, p.qty]),
        monthly: monthly.months
          .map((ym) => {
            const v = monthly.get(n, ym);
            return v ? [ym, v.max, v.min, v.avg] : null;
          })
          .filter(Boolean),
      };
    }),
  };

  return {
    share,
    buffer: buildXlsx(sheets),
    info: { market: mName, items: fav.items.length, rows: detail.length, since, until: today, live },
  };
}

// 공유용 아티팩트 자료: data/share-data.json (매일 예약 작업이 이 파일로 아티팩트를 새로 고침)
export const SHARE_FILE = process.env.SHARE_FILE || path.join(process.cwd(), 'data', 'share-data.json');
export async function saveShareData(share) {
  await fs.mkdir(path.dirname(SHARE_FILE), { recursive: true });
  await fs.writeFile(SHARE_FILE, JSON.stringify(share));
  return SHARE_FILE;
}

// 엑셀 폴더에 저장. 파일이 엑셀에서 열려 있어 덮어쓸 수 없으면 시각을 붙인 새 이름으로 저장합니다.
export async function saveWorkbook(buffer) {
  await fs.mkdir(EXPORT_DIR, { recursive: true });
  const file = path.join(EXPORT_DIR, EXPORT_NAME);
  try {
    await fs.writeFile(file, buffer);
    return { file, fallback: false };
  } catch (e) {
    if (!['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw e;
    const stamp = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
    const alt = path.join(EXPORT_DIR, `즐겨찾기_경락가_${stamp}.xlsx`);
    await fs.writeFile(alt, buffer);
    return { file: alt, fallback: true };
  }
}
