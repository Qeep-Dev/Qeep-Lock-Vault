'use client';

import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { WagmiProvider } from 'wagmi';
import { LIVE_NETWORK } from '@/vault/chain';
import { makeWagmiConfig } from '@/vault/wagmi';
import { AlertsProvider } from './Alerts';

/** Wallet and query providers for the live app. Rendered only when this build has a live network. */
export function LiveProviders({ children }: { children: React.ReactNode }) {
  const [config] = useState(() => (LIVE_NETWORK ? makeWagmiConfig(LIVE_NETWORK) : null));
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }));
  if (!config) return <>{children}</>;
  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        <AlertsProvider>{children}</AlertsProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
