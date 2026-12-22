// DELETE /api/v1/subscriptions/:id — unsubscribe with the management token.
import { handleDeleteSubscription } from '@/server/handlers';
import { route } from '@/server/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const DELETE = route(handleDeleteSubscription, 'write');
