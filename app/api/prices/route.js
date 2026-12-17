import { hasKey, realData, gradeRank } from '../../../lib/garak';
import { sampleData } from '../../../lib/sample';
import { normalizeRange, prevYearMonthRange } from '../../../lib/range';
import { normalizeMarket, marketName } from '../../../lib/markets';

export const dynamic = 'force-dynamic';
export const maxDuration = 300; // 3년치 첫 조회는 몇 분 걸릴 수 있습니다

// 선택한 시장·품목·기간의 자료를 날짜·규격·등급별로 모두 돌려줍니다.
// 규격·등급 선택은 화면에서 하므로, 조건을 바꿔도 다시 불러오지 않습니다.
export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const item = (searchParams.get('item') || '').trim();
  if (!item) return Response.json({ error: '품목을 선택해 주세요.' }, { status: 400 });

  const { start, end, days } = normalizeRange(searchParams.get('start'), searchParams.get('end'));
  const market = normalizeMarket(searchParams.get('market'));

  try {
    const data = hasKey()
      ? await realData(market, item, start, end)
      : sampleData(market, item, start, end);

    // 전년 동월 평균용: 조회 기간이 걸친 달들의 1년 전 자료 (주 1회 표본)
    const prev = prevYearMonthRange(start, end);
    const prevData = hasKey()
      ? await realData(market, item, prev.start, prev.end, true).catch(() => ({ rows: [] }))
      : sampleData(market, item, prev.start, prev.end, true);

    // 규격: 거래량 많은 순 (첫 번째가 대표 규격)
    const unitQty = new Map();
    for (const r of data.rows) unitQty.set(r.unit, (unitQty.get(r.unit) || 0) + Math.max(r.qty, 0));
    const units = [...unitQty.entries()].sort((a, b) => b[1] - a[1]).map(([u]) => u);
    // 등급: 특 → 상 → 중 → 보통 → 하 순서
    const grades = [...new Set(data.rows.map((r) => r.grade))].sort((a, b) => gradeRank(a) - gradeRank(b));
    // 표에서 쓰기 좋게 최신 날짜 → 규격 → 등급 순으로 정렬
    const unitRank = new Map(units.map((u, i) => [u, i]));
    data.rows.sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        unitRank.get(a.unit) - unitRank.get(b.unit) ||
        gradeRank(a.grade) - gradeRank(b.grade)
    );

    return Response.json({
      mode: hasKey() ? 'live' : 'sample',
      market, marketName: marketName(market),
      start, end, days,
      ...data, units, grades,
      prevStart: prev.start, prevEnd: prev.end, prevRows: prevData.rows,
    });
  } catch (e) {
    return Response.json({ error: String(e.message || e) }, { status: 502 });
  }
}
