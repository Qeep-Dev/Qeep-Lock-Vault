// GET /api/v1/vaults/:chainId/:address/activity?cursor&limit
import { handleActivity } from '@/server/handlers';
import { route } from '@/server/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route(handleActivity);
