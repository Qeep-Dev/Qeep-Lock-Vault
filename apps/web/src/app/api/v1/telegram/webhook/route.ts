// POST /api/v1/telegram/webhook — Telegram Bot API updates; completes notification opt-ins (DR-44).
import { route } from '@/server/route';
import { handleTelegramWebhook, readTelegramEnv } from '@/server/telegram';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route((req, params, deps) => handleTelegramWebhook(req, params, { ...deps, telegram: readTelegramEnv() }), null);
