import type { Metadata, Viewport } from 'next';
import { notFound, redirect } from 'next/navigation';
import { PageFrame } from '@/components/site/PageFrame';
import { getAddress, type Address } from 'viem';
import { VaultApp, type VaultView } from '@/components/live/VaultApp';
import { LIVE_ENABLED, LIVE_NETWORK } from '@/vault/chain';

export const metadata: Metadata = { title: 'Vault · QEEP', robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: '#F0EBDF' };

const parseVaultAddress = (s: string): Address | null => (/^0x[0-9a-fA-F]{40}$/.test(s) ? getAddress(s) : null);
const VIEWS = new Set<VaultView>(['overview', 'deposit', 'withdrawals', 'security']);

/* /app/v/[chainId]/[vault]/{overview|deposit|withdrawals|withdrawals/[requestId]|security} (USER_FLOWS.md section 2.1). */
export default async function VaultPage({ params }: { params: Promise<{ chainId: string; vault: string; view?: string[] }> }) {
  if (!LIVE_ENABLED || !LIVE_NETWORK) notFound();
  const p = await params;
  const address = parseVaultAddress(p.vault);
  if (!address || Number(p.chainId) !== LIVE_NETWORK.chain.id) notFound();
  const [view, id, ...rest] = p.view ?? [];
  if (!view) redirect(`/app/v/${p.chainId}/${p.vault}/overview`);
  if (!VIEWS.has(view as VaultView) || rest.length) notFound();
  if (id !== undefined && (view !== 'withdrawals' || !/^[1-9]\d{0,18}$/.test(id))) notFound();
  return (
    <PageFrame action={<a className="btn btn--line btn--sm" href="/app">All vaults</a>}>
      <VaultApp address={address} view={view as VaultView} requestId={id ? BigInt(id) : null} />
    </PageFrame>
  );
}
