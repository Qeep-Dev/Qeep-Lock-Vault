/*
 * What people read when something fails. Raw library text (URLs, request bodies, versions) never reaches the screen:
 * known causes get their own sentence, and everything else gets a plain one.
 */
import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError } from 'viem';

/** An error whose message is written for the user and may be shown as it is. */
export class UserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserError';
  }
}

/** Contract errors by name. */
const ERROR_COPY: Record<string, string> = {
  Expired: 'The Q-Key signature expired before it landed. Authorize again; a new one-time key will be used.',
  InvalidLeaf: 'The one-time key is not valid for this vault.',
  ReservedLeaf: 'Only Spill, cancel, and root rotation may use the last 8 keys. Rotate the Q-Key root first.',
  LeafAlreadyUsed: 'This one-time key was already used. Authorize again with a new key.',
  InvalidSignature: 'The Q-Key signature does not match this vault. The vault may use a different Q-Key.',
  NotPending: 'This request is no longer open.',
  StaleEpoch: 'This request was closed by an Emergency Spill.',
  DripEnded: 'This request can no longer be cancelled. The Drip has ended. Emergency Spill is still available.',
  DripNotEnded: 'This request is not ready to execute yet.',
  NotTimekeeper: 'The connected wallet is not a Timekeeper of this vault.',
  AlreadyFlagged: 'This request has already been extended once.',
  NotCancelAddress: 'The connected wallet is not the cancel-only address of this vault.',
  ChangeAlreadyPending: 'A change of this kind is already pending.',
  NoPendingChange: 'There is no pending change of this kind. It may have applied already.',
  InsufficientBalance: 'The vault no longer holds enough of this asset.',
  TransferFailed: 'The token refused the transfer. The request stays ready.',
  InsufficientGas: 'Not enough gas was sent for Emergency Spill. Try again.',
  EthCapExceeded: 'This deposit would take the vault above its ETH limit for the beta.',
  NotAllowed: 'This wallet is not on the beta list, so it cannot create a vault yet.',
  RootAlreadyUsed: 'This Q-Key already created a vault. Create a new Q-Key for another vault.',
  InvalidParams: 'The vault rejected these values.',
};

/** Messages of the SDK, by error name or text. */
const SDK_COPY: Record<string, string> = {
  NoLeafAvailableError: 'No one-time keys are left for this action. Rotate the Q-Key root first.',
  StaleKeyError: 'This Q-Key is no longer the active key of this vault. Restore the current Q-Key from its backup.',
  WrongPassphraseError: 'The passphrase is wrong or the file is damaged.',
  'Unsupported Q-Key backup format': 'This file is not a supported Q-Key backup.',
};

const NETWORK = ['HttpRequestError', 'TimeoutError', 'WebSocketRequestError', 'SocketClosedError', 'WaitForTransactionReceiptTimeoutError'];

const find = (e: unknown, test: (x: Error & { status?: number; code?: number }) => boolean): boolean => e instanceof BaseError && !!e.walk((x) => x instanceof Error && test(x));
const named = (e: unknown, ...names: string[]) => find(e, (x) => names.includes(x.name));

export const isRejection = (e: unknown): boolean => find(e, (x) => x instanceof UserRejectedRequestError);
export const isBusy = (e: unknown): boolean => find(e, (x) => x.status === 429 || x.name === 'LimitExceededRpcError');
export const isNetworkError = (e: unknown): boolean => isBusy(e) || named(e, ...NETWORK);

/** Why an action did not go through. */
export function explainError(e: unknown): string {
  if (isRejection(e)) return 'You rejected the request in your wallet. Nothing was sent.';
  if (e instanceof BaseError) {
    const rev = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (rev instanceof ContractFunctionRevertedError) {
      const name = rev.data?.errorName;
      if (name && ERROR_COPY[name]) return ERROR_COPY[name];
      return name && name !== 'Error' && name !== 'Panic' ? `The contract rejected the transaction (${name}).` : 'The contract rejected the transaction.';
    }
    if (named(e, 'InsufficientFundsError')) return 'This wallet does not have enough ETH for the amount and the gas fee.';
    if (isBusy(e)) return 'The network is busy. Wait a few seconds, then try again.';
    if (isNetworkError(e)) return 'The network is not responding. Check your internet connection, then try again.';
    if (find(e, (x) => x.code === -32002)) return 'Your wallet already has a request open. Open the wallet to finish it, then try again.';
    // The short text only: the full message can hold signed call data.
    console.warn('[qeep]', e.name, e.shortMessage);
    return 'The wallet or the network could not process this. Try again.';
  }
  if (e instanceof Error) {
    // These carry copy written for the user.
    if (['UserError', 'TxFailedError', 'UnlockError', 'NotQeepVaultError'].includes(e.name)) return e.message;
    const known = SDK_COPY[e.name] ?? SDK_COPY[e.message];
    if (known) return known;
  }
  console.error('[qeep]', e);
  return 'Something went wrong in the app. Reload the page, then try again.';
}

export interface ReadProblem {
  title: string;
  message: string;
  /** False when another try cannot help. */
  retry: boolean;
}

/** Why a vault could not be shown (XS-07). Reading never changes the vault, and the text says so. */
export function explainRead(e: unknown): ReadProblem {
  const safe = 'The assets in your vault are not affected.';
  if (isBusy(e)) return { title: 'The network is busy', message: `Too many requests are waiting. ${safe} The app keeps trying, or you can try again in a few seconds.`, retry: true };
  if (isNetworkError(e)) return { title: 'We can’t reach the network right now', message: `${safe} Check your internet connection. The app keeps trying, or you can try again now.`, retry: true };
  if (named(e, 'ContractFunctionZeroDataError') || (e instanceof Error && e.name === 'NotQeepVaultError'))
    return { title: 'No vault at this address', message: 'This address is not a QEEP vault on this network. Check the address and open the vault again.', retry: false };
  console.warn('[qeep]', e instanceof BaseError ? e.shortMessage : e);
  return { title: 'We couldn’t load this vault', message: `Something went wrong while reading it from the network. ${safe} Try again in a moment.`, retry: true };
}
