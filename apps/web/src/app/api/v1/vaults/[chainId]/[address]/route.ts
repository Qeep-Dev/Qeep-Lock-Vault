// GET /api/v1/vaults/:chainId/:address — indexed configuration and counts.
import { handleVault } from '@/server/handlers';
import { route } from '@/server/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route(handleVault);
