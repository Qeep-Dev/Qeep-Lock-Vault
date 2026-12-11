// GET /api/v1/vaults/:chainId/:address/requests/:id — indexed detail; the UI confirms on-chain.
import { handleRequest } from '@/server/handlers';
import { route } from '@/server/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route(handleRequest);
