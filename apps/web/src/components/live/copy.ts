/*
 * Copy for the live app entry and the live UI states (USER_FLOWS.md sections 3 and 6).
 *
 * APPROVED: Product Owner decision for Phase 1 (DR-54). It does not close the Legal review (DR-47).
 * REVIEW: written for Phase 1 and still waiting for Product Owner review (listed in the handoff).
 */
export const APPROVED = {
  entryStatus: 'Live vault access isn’t available yet. Try the QEEP demo.',
  tryDemo: 'Try the demo',
  comingToTestnet: 'Coming to testnet.',
  wrongNetwork: (networkName: string) => `Switch to ${networkName} to continue.`,
  syncing: (blockNumber: string) => `Syncing. Showing vault data as of block ${blockNumber}.`,
  oneDevice: 'Use your Q-Key on one device at a time.',
} as const;

export const REVIEW = {
  entryTitle: 'QEEP app',
  entryLede: 'Create a vault, open one on this device, or restore a Q-Key from its backup.',
  entryDetail: 'This page has no wallet connection, no chain activity, and no Q-Key yet. Nothing here can sign or move funds.',
  offline: 'Offline. Nothing on this page can reach the network, and every action stays disabled.',
  createTitle: 'Create a vault',
  createBody: 'Generate a Q-Key on this device, back it up, and deploy a vault.',
  openLocalTitle: 'Open a vault on this device',
  openLocalBody: 'Vaults whose Q-Key is stored on this device appear here.',
  noLocalVaults: 'No vaults on this device.',
  restoreTitle: 'Restore from Q-Key backup',
  restoreBody: 'Use your encrypted Q-Key backup file and its passphrase.',
  openByAddressTitle: 'Open by address',
  openByAddressBody: 'For Timekeepers, cancel-only holders, and anyone executing a ready request. No Q-Key needed.',
  openByAddressHelp: 'The format is checked here. Reading the vault from the chain comes with testnet integration.',
  openByAddressValid: 'The address format is valid.',
  addressError: 'Enter a vault address: 0x followed by 40 hex characters.',
  statesBanner: 'Every state on this page is simulated with example data. There is no wallet connection, no chain activity, no signing, and no Q-Key storage or recovery in this build.',
  statesLink: 'Engineering preview: live UI states, simulated with example data',
  simulated: 'Simulated',
} as const;
