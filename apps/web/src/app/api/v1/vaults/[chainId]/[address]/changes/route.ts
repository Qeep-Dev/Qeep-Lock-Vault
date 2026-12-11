// GET /api/v1/vaults/:chainId/:address/changes — pending and past configuration changes.
import { handleChanges } from '@/server/handlers';
import { route } from '@/server/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route(handleChanges);
