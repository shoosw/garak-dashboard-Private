// 소매가 자료 요약 (실제·샘플 공통, 파일 읽기 없음)
import { planDates } from './range';

const GRADE_ORDER = ['상품', '중품', '하품', '등급없음'];
export const retailGradeRank = (g) => {
  const i = GRADE_ORDER.indexOf(g);
  return i === -1 ? GRADE_ORDER.length : i;
};

// 전국 평균 계산에서 빼는 요약 줄 ('전국 평균' 같은 이름의 지역)
export const isSummaryRegion = (sgg) => /평균|전국/.test(sgg || '');

// 긴 기간은 주 1회(자료가 있는 첫날)만 남깁니다.
export function thinRowsPure(rows, start, end, weekly = false) {
  const plan = planDates(start, end, weekly);
  const inRange = rows.filter((r) => r.date >= start && r.date <= end);
  if (plan.mode === 'daily') return { sampling: 'daily', rows: inRange };
  const dates = new Set(inRange.map((r) => r.date));
  const keep = new Set();
  for (const cands of plan.groups) {
    const d = cands.find((c) => dates.has(c));
    if (d) keep.add(d);
  }
  return { sampling: 'weekly', rows: inRange.filter((r) => keep.has(r.date)) };
}

// 선택 목록: 품종, 단위(많은 순), 등급, 지역
export function retailOptions(rows) {
  const count = (key) => {
    const m = new Map();
    for (const r of rows) m.set(r[key], (m.get(r[key]) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  };
  return {
    kinds: count('kind'),
    units: count('unit'),
    grades: [...new Set(rows.map((r) => r.grade))].sort((a, b) => retailGradeRank(a) - retailGradeRank(b)),
    regions: [...new Set(rows.filter((r) => !isSummaryRegion(r.sgg)).map((r) => r.sgg))].sort((a, b) => {
      const sa = /서울/.test(a) ? 0 : 1;
      const sb = /서울/.test(b) ? 0 : 1;
      return sa - sb || a.localeCompare(b, 'ko');
    }),
  };
}

// 1년 전 자료를 '월 · 품종 · 단위 · 등급'별 서울/전국 평균으로 미리 묶어 보냅니다 (보내는 양을 줄이려고).
// 키의 '*'는 '전체'를 뜻합니다. 단위 '*'는 kg 환산가에만 의미가 있습니다.
export function prevMonthlySummary(rows) {
  const acc = new Map();
  const add = (key, r) => {
    const a = acc.get(key) || { sP: 0, nP: 0, sK: 0, nK: 0, sPc: 0, nPc: 0, sKc: 0, nKc: 0 };
    if (r.price) { a.nP += r.price; a.nPc += 1; if (r.seoul) { a.sP += r.price; a.sPc += 1; } }
    if (r.kgPrice) { a.nK += r.kgPrice; a.nKc += 1; if (r.seoul) { a.sK += r.kgPrice; a.sKc += 1; } }
    acc.set(key, a);
  };
  for (const r of rows) {
    if (isSummaryRegion(r.sgg)) continue;
    const ym = r.date.slice(0, 7);
    for (const k of [r.kind, '*']) for (const u of [r.unit, '*']) for (const g of [r.grade, '*']) add(`${ym}|${k}|${u}|${g}`, r);
  }
  const avg = (s, c) => (c ? Math.round(s / c) : null);
  const out = {};
  for (const [key, a] of acc) {
    out[key] = {
      seoul: avg(a.sP, a.sPc), nation: avg(a.nP, a.nPc),
      seoulKg: avg(a.sK, a.sKc), nationKg: avg(a.nK, a.nKc),
    };
  }
  return out;
}
