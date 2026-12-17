// 조회 기간을 다루는 공통 코드 (샘플 모드와 실제 모드가 함께 씁니다)

export const MAX_DAYS = 3 * 366; // 최대 약 3년
export const DAILY_LIMIT = 92; // 92일(약 3개월)까지는 매일, 그보다 길면 주 1회 표본

// 한국 시간 기준 YYYY-MM-DD
export const kstYmd = (d = new Date()) =>
  new Date(d.getTime() + 9 * 3600000).toISOString().slice(0, 10);

const toDate = (ymd) => new Date(`${ymd}T00:00:00Z`);
const fmt = (d) => d.toISOString().slice(0, 10);
const addDays = (ymd, n) => fmt(new Date(toDate(ymd).getTime() + n * 86400000));
export const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000) + 1;

// 요청받은 기간을 검사하고 정리합니다.
export function normalizeRange(startIn, endIn) {
  const today = kstYmd();
  const valid = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
  let end = valid(endIn) ? endIn : today;
  if (end > today) end = today;
  let start = valid(startIn) ? startIn : addDays(end, -13);
  if (start > end) [start, end] = [end, start];
  if (daysBetween(start, end) > MAX_DAYS) start = addDays(end, -(MAX_DAYS - 1));
  return { start, end, days: daysBetween(start, end) };
}

// 어떤 날짜들의 데이터를 가져올지 정합니다.
// 짧은 기간: 매일. 긴 기간: 한 주에 하루(화→수→목→월→금 순서로, 거래가 있는 첫날).
// weekly=true 이면 기간이 짧아도 주 1회 표본으로 가져옵니다 (전년 동월 평균 계산용).
// forceDaily=true 이면 기간이 길어도 매일 가져옵니다 (엑셀 일별 기록용).
export function planDates(start, end, weekly = false, forceDaily = false) {
  const days = daysBetween(start, end);
  if (forceDaily || (!weekly && days <= DAILY_LIMIT)) {
    const dates = [];
    for (let i = 0; i < days; i++) dates.push(addDays(start, i));
    return { mode: 'daily', groups: dates.map((d) => [d]) };
  }
  const groups = [];
  // 시작일이 속한 주의 월요일부터 한 주씩
  const dow = (toDate(start).getUTCDay() + 6) % 7; // 월=0
  let monday = addDays(start, -dow);
  while (monday <= end) {
    const order = [1, 2, 3, 0, 4]; // 화, 수, 목, 월, 금
    const cands = order.map((o) => addDays(monday, o)).filter((d) => d >= start && d <= end);
    if (cands.length) groups.push(cands);
    monday = addDays(monday, 7);
  }
  return { mode: 'weekly', groups };
}

// 일별(또는 주별) 점들을 연도별 월평균으로 묶습니다.
export function yearlyByMonth(points) {
  const acc = new Map(); // "2025-03" -> {sum, w}
  const years = new Set();
  for (const p of points) {
    if (!p.avg) continue;
    const y = p.date.slice(0, 4);
    const key = p.date.slice(0, 7);
    years.add(y);
    const w = p.qty || 1;
    const cur = acc.get(key) || { sum: 0, w: 0 };
    cur.sum += p.avg * w;
    cur.w += w;
    acc.set(key, cur);
  }
  const ys = [...years].sort();
  const rows = [];
  for (let m = 1; m <= 12; m++) {
    const row = { month: `${m}월` };
    for (const y of ys) {
      const v = acc.get(`${y}-${String(m).padStart(2, '0')}`);
      row[`y${y}`] = v ? Math.round(v.sum / v.w) : null;
    }
    rows.push(row);
  }
  return { years: ys, rows };
}

// 동시에 너무 많이 호출하지 않도록 n개씩만 실행합니다.
export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

// 조회 기간이 걸친 달들의 '1년 전' 같은 달 범위 (예: 2026-10-25~2026-11-23 → 2025-10-01~2025-11-30)
export function prevYearMonthRange(start, end) {
  const [sy, sm] = start.split('-').map(Number);
  const [ey, em] = end.split('-').map(Number);
  const pStart = `${sy - 1}-${String(sm).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(ey - 1, em, 0)).getUTCDate(); // 1년 전 그 달의 마지막 날
  const pEnd = `${ey - 1}-${String(em).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { start: pStart, end: pEnd };
}
