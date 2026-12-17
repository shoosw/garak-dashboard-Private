import { hasRetailKey, realRetailData } from '../../../../lib/retail';
import { sampleRetailData } from '../../../../lib/retailSample';
import { retailOptions, prevMonthlySummary, retailGradeRank } from '../../../../lib/retailAgg';
import { normalizeRange, prevYearMonthRange } from '../../../../lib/range';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

// 한 품목의 기간 내 소매가 (모든 지역·시장·품종·등급·단위). 조건 선택은 화면에서 합니다.
export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const itemCd = (searchParams.get('itemCd') || '').trim();
  if (!/^[0-9A-Za-z]{1,10}$/.test(itemCd)) return Response.json({ error: '품목을 선택해 주세요.' }, { status: 400 });
  const { start, end, days } = normalizeRange(searchParams.get('start'), searchParams.get('end'));
  const prev = prevYearMonthRange(start, end);

  try {
    const live = hasRetailKey();
    const data = live ? await realRetailData(itemCd, start, end) : sampleRetailData(itemCd, start, end);
    // 1년 전 같은 달: 한 달 전체 자료로 월평균을 내서 요약만 보냅니다.
    const prevData = live
      ? await realRetailData(itemCd, prev.start, prev.end).catch(() => ({ rows: [] }))
      : sampleRetailData(itemCd, prev.start, prev.end);
    // 3개월 넘는 1년 전 범위는 주 1회 표본이 되지만, 월평균에는 충분합니다.

    data.rows.sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        Number(b.seoul) - Number(a.seoul) ||
        a.sgg.localeCompare(b.sgg, 'ko') ||
        a.market.localeCompare(b.market, 'ko') ||
        a.kind.localeCompare(b.kind, 'ko') ||
        retailGradeRank(a.grade) - retailGradeRank(b.grade)
    );
    return Response.json({
      mode: live ? 'live' : 'sample',
      itemCd, item: data.rows[0]?.item ?? '',
      start, end, days, sampling: data.sampling,
      rows: data.rows,
      ...retailOptions(data.rows),
      prevStart: prev.start, prevEnd: prev.end,
      prevMonthly: prevMonthlySummary(prevData.rows),
    });
  } catch (e) {
    return Response.json({ error: String(e.message || e) }, { status: 502 });
  }
}
