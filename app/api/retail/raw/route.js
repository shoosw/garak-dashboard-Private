// 점검용: 소매가 API 연결 상태를 보여줍니다. 인증키는 응답에 포함되지 않습니다.
//  1) 날짜를 안 주면 어제부터 하루씩 거슬러 올라가며 자료가 있는 날의 처음 3줄을 보여줍니다.
//  2) 열흘 내내 자료가 없으면, 날짜 형식별로 API가 돌려준 원본 응답을 그대로 보여줍니다.
// 예: http://localhost:3000/api/retail/raw   또는  ?date=2026-11-20  (품목까지: &itemCd=111)
import { hasRetailKey, fetchRetailRaw, diagnoseRetail } from '../../../../lib/retail';
import { kstYmd } from '../../../../lib/range';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  if (!hasRetailKey()) {
    return Response.json({ message: '.env.local 에 DATA_GO_KR_KEY 가 없어 샘플 모드입니다.' });
  }
  const { searchParams } = new URL(request.url);
  const itemCd = searchParams.get('itemCd') || '';
  const given = searchParams.get('date');
  const dates = given
    ? [given]
    : Array.from({ length: 10 }, (_, i) => kstYmd(new Date(Date.now() - (i + 1) * 86400000)));
  const tried = [];
  try {
    for (const date of dates) {
      const out = await fetchRetailRaw(date, date, itemCd);
      tried.push(`${date}: ${out.total || out.firstRows.length}건`);
      if (out.firstRows.length) return Response.json({ date, itemCd, tried, ...out });
    }
  } catch (e) {
    tried.push(`오류: ${String(e.message || e)}`);
  }
  // 자료를 못 찾았을 때: 원본 응답 확인
  const end = given || kstYmd(new Date(Date.now() - 86400000));
  const start = given || kstYmd(new Date(Date.now() - 14 * 86400000));
  return Response.json({
    message: '자료를 찾지 못했습니다. 아래 원본 응답을 Claude에게 보여주세요.',
    tried,
    원본응답: await diagnoseRetail(start, end),
  });
}
