import { MARKETS, DEFAULT_MARKET } from '../../../lib/markets';

export async function GET() {
  return Response.json({ markets: MARKETS, default: DEFAULT_MARKET });
}
