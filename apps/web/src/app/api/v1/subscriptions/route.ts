// POST /api/v1/subscriptions — unverified opt-in; returns a one-time Telegram start link.
import { handleCreateSubscription } from '@/server/handlers';
import { route } from '@/server/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route(handleCreateSubscription, 'write');
