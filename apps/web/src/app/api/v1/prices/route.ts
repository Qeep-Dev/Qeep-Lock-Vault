// GET /api/v1/prices — ETH/USD for display-only totals (DR-69).
import { handlePrices } from '@/server/prices';
import { route } from '@/server/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route(() => handlePrices(), null);
