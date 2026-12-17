// 점검용: API가 실제로 어떤 항목 이름을 돌려주는지 처음 3줄만 보여줍니다.
// 주소창에 http://localhost:3000/api/raw?market=110001&date=2026-11-19 처럼 입력해서 확인하세요.
// 인증키는 응답에 포함되지 않습니다.
import { hasKey, fetchRawSample, kstYmd } from '../../../lib/garak';
import { normalizeMarket } from '../../../lib/markets';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  if (!hasKey()) {
    return Response.json({ message: '.env.local 에 DATA_GO_KR_KEY 가 없어 샘플 모드입니다.' });
  }
  const { searchParams } = new URL(request.url);
  const market = normalizeMarket(searchParams.get('market'));
  const date = searchParams.get('date') || kstYmd(new Date(Date.now() - 86400000));
  try {
    return Response.json({ market, date, ...(await fetchRawSample(market, date)) });
  } catch (e) {
    return Response.json({ market, date, error: String(e.message || e) }, { status: 502 });
  }
}
