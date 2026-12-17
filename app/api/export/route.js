// 즐겨찾기 엑셀 만들기: 엑셀 폴더에 저장하고, 같은 파일을 내려받기로도 보냅니다.
import { buildFavoritesWorkbook, saveWorkbook, saveShareData, EXPORT_NAME } from '../../../lib/exportFavorites.js';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET() {
  try {
    const { buffer, info, share } = await buildFavoritesWorkbook();
    let saved = null;
    try {
      saved = await saveWorkbook(buffer);
    } catch {}
    try {
      await saveShareData(share);
    } catch {}
    return new Response(buffer, {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="favorites.xlsx"; filename*=UTF-8''${encodeURIComponent(EXPORT_NAME)}`,
        'X-Export-Info': encodeURIComponent(JSON.stringify({ ...info, savedTo: saved?.file ?? null })),
      },
    });
  } catch (e) {
    return Response.json({ error: String(e.message || e) }, { status: 400 });
  }
}
