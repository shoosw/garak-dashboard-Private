import { hasRetailKey, realRetailItems } from '../../../../lib/retail';
import { sampleRetailItems } from '../../../../lib/retailSample';

export const dynamic = 'force-dynamic';

// 소매가 품목 목록 [{ cd, name, ctgry, kinds }]
export async function GET() {
  if (!hasRetailKey()) return Response.json({ mode: 'sample', items: sampleRetailItems() });
  try {
    return Response.json({ mode: 'live', items: await realRetailItems() });
  } catch (e) {
    return Response.json({ mode: 'live', items: [], error: String(e.message || e) }, { status: 502 });
  }
}
