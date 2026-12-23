/*
 * Copy that differs per environment (DESIGN_SYSTEM.md section 11). Demo keeps the approved prototype copy.
 * Testnet copy is new; the Mainnet beta column is deferred with step 3.6 (DR-67) and is not built.
 */
import { QEEP_ENV } from './env';

export const IS_TESTNET = QEEP_ENV === 'testnet';

export const ENV_COPY = IS_TESTNET
  ? {
      appBanner: 'Testnet. Test assets only, no real value.',
      notReleased: { b: 'Audited.', text: 'The testnet contracts have not had an external review.' },
      roadmapLede: 'QEEP runs on Robinhood Chain testnet with test assets. Mainnet comes only after a security review.',
      roadmapReview: 'Security review and fixes first. Then a beta with a cap on value per vault, and a bug bounty.',
      footer: 'QEEP on Robinhood Chain testnet, 2026. Test assets only, no real value. Built on Robinhood Chain. QEEP is not affiliated with Robinhood.',
    }
  : null;
