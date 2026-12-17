// 경매가 즐겨찾기 목록을 data/favorites.json 에 저장합니다 (엑셀 자동 갱신이 이 파일을 읽음).
import { readFavorites, writeFavorites } from '../../../lib/exportFavorites.js';
import { normalizeMarket } from '../../../lib/markets.js';

export const dynamic = 'force-dynamic';

export async function GET() {
  return Response.json(await readFavorites());
}

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: '잘못된 요청입니다.' }, { status: 400 });
  }
  const items = Array.isArray(body?.items)
    ? [...new Set(body.items.filter((s) => typeof s === 'string' && s.trim() && s.length <= 60).map((s) => s.trim()))].slice(0, 100)
    : [];
  const market = normalizeMarket(String(body?.market || ''));
  return Response.json(await writeFavorites({ market, items }));
}
