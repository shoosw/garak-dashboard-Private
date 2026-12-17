import { hasKey, realItems } from '../../../lib/garak';
import { sampleItems } from '../../../lib/sample';
import { normalizeMarket } from '../../../lib/markets';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const market = normalizeMarket(new URL(request.url).searchParams.get('market'));
  if (!hasKey()) {
    return Response.json({ mode: 'sample', market, items: sampleItems(market) });
  }
  try {
    return Response.json({ mode: 'live', market, items: await realItems(market) });
  } catch (e) {
    return Response.json({ mode: 'live', market, items: [], error: String(e.message || e) }, { status: 502 });
  }
}
