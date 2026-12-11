// GET /api/v1/status?chainId — indexer freshness (AC-31).
import { handleStatus } from '@/server/handlers';
import { route } from '@/server/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route(handleStatus);
