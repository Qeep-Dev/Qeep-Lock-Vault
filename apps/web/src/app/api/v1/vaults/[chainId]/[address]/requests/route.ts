// GET /api/v1/vaults/:chainId/:address/requests?status&cursor&limit
import { handleRequests } from '@/server/handlers';
import { route } from '@/server/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route(handleRequests);
