// GET /api/v1/vaults?chainId&root — vaults with a Q-Key root (UF-06 restore).
import { handleVaultsByRoot } from '@/server/handlers';
import { route } from '@/server/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route(handleVaultsByRoot);
