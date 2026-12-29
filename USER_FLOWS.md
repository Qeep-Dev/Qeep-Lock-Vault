# USER_FLOWS — QEEP

QEEP user flows, using the UI of the approved prototype (`qeep-v2x1.html`) as the baseline. Every flow has an ID `UF-xx`; cross-flow states have an ID `XS-xx`. Requirements and acceptance criteria are in PRD.md; decisions are in CLAUDE.md.

UI copy in this document is quoted verbatim. Proposed new copy is marked **(new)** and needs Product Owner approval before P3 (FE/BE integration and testnet, CLAUDE.md section 6).

---

## 1. Prototype baseline

The prototype is a single file containing the landing page and the demo vault. All data is fictional, with no wallet and no network. One client state (`state`, `ui`) drives the hero card, the Drip panel, the walkthrough status, and the app. Drip time is accelerated: 1 hour = 15 seconds, 24 hours = 30 seconds, 3 days = 45 seconds, 7 days = 60 seconds; the 8-hour Timekeeper extension = 10 seconds; the 7-day maximum delay = 60 seconds.

Initial demo vault ("Preloaded demo vault"): balances 2.40 ETH, 1,200.00 EXM, 8.00 ACME; default Drip 24 hours; 1 Timekeeper; a cancel-only address set; 2 keys used; one old request W-01 with the status Cancelled.

## 2. Route map

### 2.1 Production routes (proposed, DR-11)

| Route | Content | Index | Phase |
| --- | --- | --- | --- |
| `/` | Landing page (all prototype sections) | index | P1 |
| `/how-it-works` | How it works page (DR-25) | index | P1 skeleton, P3 final |
| `/demo/overview` | Demo vault: Overview | noindex | P1 |
| `/demo/deposit` | Demo vault: Deposit | noindex | P1 |
| `/demo/withdrawals` | Demo vault: Withdrawals | noindex | P1 |
| `/demo/security` | Demo vault: Security | noindex | P1 |
| `/demo/setup` | Demo vault: Create demo vault | noindex | P1 |
| `/demo` | Redirects to `/demo/overview` | noindex | P1 |
| `/app` | Launch App entry. P1: accurate integration status, disabled live options, obvious path to `/demo/overview`. P3: connect, choose/create/restore a vault | noindex | P1 entry, P3 live |
| `/app/states` | Gallery of live UI states (wrong network, stale data, offline, RPC error, pending confirmation, Q-Key locked/missing, role actions, backup and restore forms), every state labelled as a mock | noindex; not built for Mainnet | P1 |
| any unknown address | QEEP 404 page with links to the app and the website (`src/app/not-found.tsx`), status 404 | noindex | P3 |
| `/offline` | Offline fallback page served by the service worker | noindex | P1 |
| `/app/setup` | Real vault setup | noindex | P3 |
| `/app/restore` | Restore from a Q-Key backup | noindex | P3 |
| `/app/v/[chainId]/[vault]/overview` | Live vault Overview | noindex | P3 |
| `/app/v/[chainId]/[vault]/deposit` | Deposit | noindex | P3 |
| `/app/v/[chainId]/[vault]/withdrawals` | Withdrawals | noindex | P3 |
| `/app/v/[chainId]/[vault]/withdrawals/[requestId]` | Request detail, the notification deep link target | noindex | P3 |
| `/app/v/[chainId]/[vault]/security` | Security | noindex | P3 |
| `/api/v1/*` | Read API | — | P2 (fixtures), P3 (live chain) |

### 2.2 Mapping from the prototype

| Prototype | Production |
| --- | --- |
| `#top`, `#drip`, `#roles`, `#why`, `#for`, `#security`, `#flow`, `#tech`, `#honest`, `#roadmap`, `#faq`, `#outro` | Same anchors on `/` |
| `#home` | `/` |
| `#app/overview` … `#app/setup` | `/demo/overview` … `/demo/setup` |
| "Launch App" (`#app/overview`) | `/app` in Testnet/Mainnet; `/demo/overview` in Demo (DR-11) |

Old hash links (`/#app/<view>`) are redirected on the client to `/demo/<view>` so that shared prototype links keep working.

## 3. Landing page

### UF-01 — Landing to the withdrawal demo
- **Actor:** visitor.
- **Prerequisite:** none.
- **UI:** "Opening the vault" loader (about 5 seconds max, 9-second failsafe). Hero: H1 "Qeep it. Even from quantum.", a "Withdrawal pending" card with a "Preview" tag and a "Simulate withdrawal" button. The CTA "Try the withdrawal demo" creates an example 0.50 ETH request, then glides to `#drip`: dial, countdown, "Cancel withdrawal". After the Drip: "Ready to execute" and "Execute withdrawal". The island nav shows a pulsing Drip chip while a request is active.
- **Chain state:** none; always simulated, including in the Testnet and Mainnet environments.
- **Failure:** demo balance below 0.50 ETH: "The demo vault has less than 0.50 ETH available." with "Simulate a deposit" and "Reset demo". WebGL or Three.js fails: the SVG mascot stays visible and the demo keeps working.
- **Reload:** P1 keeps demo state in memory only (same as the prototype); a reload returns to the initial demo vault. Persisting to `sessionStorage` is recorded as an improvement, not a requirement.

### UF-02 — Landing to the demo vault
- **Actor:** visitor.
- **UI:** "Open the demo vault", "Explore demo vault", "Create a demo vault from scratch", and the footer "Demo vault" links open `/demo/*`. Splash "Opening demo vault". Sidebar (desktop) or tab bar (≤860 px). "Simulation" label on simulated actions.
- **Chain state:** none.
- **Reload:** same as UF-01.

### UF-03 — Launch App
- **Actor:** prospective owner, Timekeeper, cancel-only holder, or anyone.
- **Prerequisite:** Testnet or Mainnet environment.
- **UI (new):** while live integration is pending (P1), `/app` says "Live vault access isn’t available yet. Try the QEEP demo." with a "Try the demo" action and labels unavailable options "Coming to testnet." (DR-54). Once live, an `/app` page with three options: "Create a vault" (`/app/setup`), "Open a vault on this device" (a list of vaults whose Q-Key is stored locally), "Restore from Q-Key backup" (`/app/restore`). An "Open by address" field for Timekeepers, cancel-only holders, or executors without a Q-Key. A wallet connection is only needed to send transactions.
- **Chain state:** reads `VaultCreated` through the API for known vaults; reads the vault directly from the chain when opened by address.
- **Failure:** XS-01, XS-07.
- **Reload:** the local vault list is read from IndexedDB; displaying addresses does not require unlocking.

## 4. App structure (baseline and additions)

| View | Prototype content | Minimal additions for testnet |
| --- | --- | --- |
| Overview | Header "Overview"; navy summary (status "Locked. Nothing is waiting to leave.", Q-Key keys left + meter, Default Drip, Timekeepers, Backup address, "Request withdrawal", "Deposit"); "Withdrawals waiting"; "Assets"; "Recent activity" | Network and wallet chip in `vaultchip`/`apptop`; sync banner (XS-03); low-key warning at ≤ 64; activity from the indexer with explorer links |
| Deposit | Vault address + "Copy address"; "Simulate deposit" form; "Vault balances" | The simulation form only in Demo. Live: address QR code, network note "Send only on Robinhood Chain" **(new)**, beta cap warning on Mainnet, balances from the chain |
| Withdrawals | "Open requests" with roles per request; "History"; "New withdrawal" form (Asset, Destination, Amount + Max, Delay) → "Review and authorize" | Role-based actions (AC-30); transaction status; per-request deep link; free-form destination with checksum validation |
| Security | "Vault configuration" (Q-Key, Default Drip, Backup address, Cancel-only address, Maximum delay); "Timekeepers"; "Pending changes"; "Emergency Spill" | Cancel pending change button; replace cancel-only (DR-22); asset registry (DR-14); "Q-Key backup" (re-download); notifications |
| Setup | 5 steps: Q-Key, Default Drip, Addresses, Timekeepers, Review | New step "Back up your Q-Key" after Q-Key; confirmation; deployment transaction |

## 5. Critical flows

Each flow names the actor, prerequisites, expected UI, chain state, failure handling, and what a reload or app reopen should display.

### UF-04 — First setup
- **Actor:** owner.
- **Prerequisite:** Testnet/Mainnet; wallet connected to the correct chain to pay deployment gas; on the Mainnet beta, the address passes the beta gate.
- **Beta gate:** before a Q-Key is created, the app reads the gate from the factory. A closed gate shows that vault creation is not open to this wallet yet, and no Q-Key is made.
- **UI:** stepper `Q-Key → Back up (new) → Default Drip → Addresses → Timekeepers → Review`. The review shows the ETH limit of the new vault when one applies.
  1. "Create your Q-Key": a button generates the seed on the device; progress "Deriving 1,024 one-time keys", "Building the Merkle tree", "Root ready" (runs in a Web Worker).
  2. **(new)** "Back up your Q-Key": the app shows a generated passphrase (seven numbered words separated by spaces, Copy, Generate another; DR-18) and asks the user to tick "I saved this passphrase in a safe place", or the user chooses "Use my own passphrase instead"; then download the Q-Key backup file and confirm by selecting the file and re-entering the passphrase. Required text: without the Q-Key and its backup, funds cannot be moved (DR-66).
  3. "Choose a default Drip": 4 presets.
  4. "Set your addresses": Backup address (required, "Emergency Spill sends everything here, and nowhere else."), Cancel-only address (optional, must differ from the Backup address).
  5. "Add Timekeepers (optional)": max 3.
  6. "Review and create": summary, then the `createVault` transaction.
- **Chain state:** `VaultCreated` binds the vault address to the root.
- **Failure:** a wallet rejection returns to Review without losing input; wrong network (XS-01); a reverted deployment shows the reason; tab closed before confirmation: the Q-Key stays stored locally with the status "Not deployed" **(new)** and setup can be resumed.
- **Reload/reopen:** after the transaction is submitted, the app shows a pending status until `VaultCreated` is visible, then opens the new vault's Overview. The Q-Key is stored encrypted; actions require unlocking.

### UF-05 — Reopening an existing vault on the same device
- **Actor:** owner.
- **Prerequisite:** the Q-Key is stored in this device's IndexedDB.
- **UI:** `/app` shows the local vault list; choosing a vault opens Overview in read mode. Q-Key actions show a passphrase unlock panel **(new)**.
- **Chain state:** balances, requests, pending changes, and the leaf bitmap are read from the chain and the API.
- **Failure:** wrong passphrase (generic message, no client-side attempt limit but with progressive delays); corrupted local data: point the user to restore.
- **Reload:** the unlock session ends when the tab closes or after 15 minutes idle (DR-18).

### UF-06 — Restoring the Q-Key from a backup (new device)
- **Actor:** owner.
- **Prerequisite:** the Q-Key backup file and the passphrase.
- **UI:** `/app/restore`: choose the file, enter the passphrase, and the app derives the root and looks up vaults with that root on the chain (`VaultCreated` and root changes). Each match is listed with its address, creator, creation date, and Backup address; the user confirms with "This is my vault", and only the confirmed vault is stored (DR-75). Warning (DR-54): "Use your Q-Key on one device at a time." (DR-17).
- **Chain state:** the leaf bitmap and nonce are synced from the chain; the next leaf is selected per DR-06.
- **Failure:** wrong passphrase; corrupted file or unknown version; a backup made for another network, which is refused before the passphrase is used (DR-74); the root matches no vault ("No vault uses this Q-Key on this network." **(new)**).
- **Reload:** the restored Q-Key is stored encrypted as in UF-05.

### UF-07 — Deposit
- **Actor:** anyone.
- **UI:** Deposit shows the vault address, "Copy address" (text selection fallback: "Address selected"), and a QR code **(new)**. Demo keeps "Simulate deposit" with amount chips.
- **Chain state:** an ordinary transfer; ETH emits `EthReceived`; ERC-20 is visible from `Transfer` logs to the vault.
- **Failure:** the wrong network in the sender's wallet is outside the app's control; the UI states the network clearly. Mainnet beta: Deposit shows the ETH limit and how much still fits, and refuses more; ETH above the limit sent directly reverts. ERC-20 tokens have no limit; the app advises small amounts (AC-40).
- **Reload:** balances from the chain; activity from the indexer (may lag, XS-03).

### UF-08 — Review, sign, and request a withdrawal
- **Actor:** owner with the Q-Key.
- **Prerequisite:** Q-Key unlocked; correct network; at least 1 key left outside the reserve.
- **UI:** "New withdrawal" form → "Review and authorize" → "Authorize this withdrawal" dialog with rows Action, Asset, Amount, Destination, Drip, Vault, Chain, Nonce, plus "One-time key N of 1,024." and the note "After the Drip, anyone can execute this request." Button "Authorize with Q-Key" (Demo: "Authorize with demo Q-Key"). After signing: wallet and transaction status (XS-04), then the toast "Withdrawal requested" with "View request".
- **Chain state:** the preflight reads the nonce, epoch, bitmap, and default Drip from the chain (DR-04). `requestWithdraw` marks the leaf and stores the request with `executeAfter`.
- **Failure:** form validation (prototype messages: "Enter an amount greater than zero, with up to two decimals.", "Only X is available to request.", "Enter a destination address: 0x followed by 40 hex characters.", "The delay cannot be shorter than this vault’s default Drip (…)"); wallet rejection (XS-02); the nonce changes before the transaction lands (stale signature): the UI asks for a new signature with a new leaf, and the old leaf stays reserved; keys exhausted: "No one-time keys are left. Rotate the Q-Key root first."
- **Reload:** the journal shows requests that were signed but not yet confirmed as "Waiting for confirmation" **(new)**, with an option to resend the same payload.

### UF-09 — Drip running and ready
- **Actor:** owner, Timekeeper, anyone.
- **UI:** request card with a ring countdown, a "Pending" / "Extended" / "Ready to execute" tag, the row "Requested … Ready at … Drip … One-time key …", and role text. When the Drip ends: the toast "W-xx is ready to execute".
- **Chain state:** derived status: `pending` while `now < executeAfter`, `ready` when `now ≥ executeAfter` and not closed; no transaction happens when the Drip ends.
- **Reload:** the countdown is recomputed from `executeAfter` and the block time (AC-14).

### UF-10 — Cancel with the Q-Key
- **Actor:** owner.
- **Prerequisite:** request `pending`; Q-Key unlocked.
- **UI:** "Cancel with Q-Key" → authorization dialog → toast "Withdrawal cancelled" with "… stays in the vault. One-time key N used."
- **Chain state:** one leaf used; request `cancelled`.
- **Failure:** the Drip ended before the transaction landed → revert; UI: "This request can no longer be cancelled." and show Spill as the emergency path.
- **Reload:** the request appears in "History" with "Cancelled with Q-Key. Nothing left the vault."

### UF-11 — Cancel by the cancel-only address
- **Actor:** holder of the cancel-only address, using their own wallet (CF-09).
- **Prerequisite:** the vault is opened by address or deep link; the connected wallet is the cancel-only address.
- **UI:** the "Cancel-only address" role row with "Cancel from this address" enabled only for that wallet. No Q-Key needed.
- **Chain state:** `cancelByAddress`; no leaf used.
- **Failure:** the wallet is not the cancel-only address: the button is disabled with an explanation; the Drip has ended: revert as in UF-10.
- **Reload:** "Cancelled by the cancel-only address. Nothing left the vault."

### UF-12 — Timekeeper extends the Drip
- **Actor:** Timekeeper with their own wallet.
- **Prerequisite:** request `pending` and never extended; the connected wallet is an active Timekeeper.
- **UI:** "Extend by" 1, 2, 4, or 8 hours **(new)**, default 8 hours, then "Extend delay by 8 hours" (the button names the chosen duration). After success: the "Extended" tag and the text "Your Timekeeper pushed the ready time later."
- **Chain state:** `flag` increases `executeAfter`.
- **Failure:** already extended: "This request has already been extended once."; not a Timekeeper; the Drip has already ended.
- **Reload:** the new `executeAfter` comes from the chain.

### UF-13 — Execute by anyone
- **Actor:** anyone, including the owner, a relayer, or a bot.
- **Prerequisite:** request `ready`; wallet connected for gas.
- **UI:** "Execute withdrawal" → transaction status → toast "Withdrawal executed" with the new balance.
- **Chain state:** funds leave to the signed `to`.
- **Failure:** insufficient balance: "The vault no longer holds enough …"; request closed by Spill: "This request is not ready to execute."; the token refuses the transfer (Stock Token): show the revert reason and that the request stays `ready`.
- **Reload:** "Executed after the Drip. X left the vault."

### UF-14 — Pending security changes
- **Actor:** owner with the Q-Key.
- **Kinds:** add Timekeeper, remove Timekeeper, change Backup address, change root, replace cancel-only address **(new)**, remove asset **(new)**.
- **UI:** form in Security → "Review change" → authorization dialog with "Applies after 7 days" and a note such as "Until it applies, Emergency Spill still sends to the current backup address." → toast "Change queued" with "See pending changes". The "Pending changes" card shows a countdown "until it applies".
- **Chain state:** `ChangeQueued` with `effectiveAt`; applied lazily (DR-21).
- **Failure:** a change of the same kind is already pending ("A backup address change is already pending."); invalid address; Timekeepers full ("A vault can have up to 3 Timekeepers.").
- **Reload:** pending changes and countdowns from the chain; after `effectiveAt`, the configuration shows the new value and the activity "Change applied".

### UF-15 — Cancelling a pending change
- **Actor:** owner (Q-Key) or the cancel-only address (DR-22).
- **UI (new):** a "Cancel change" button on each "Pending changes" row, with a dialog explaining which value stays in force.
- **Chain state:** `ChangeCancelled`.
- **Failure:** already applied: "This change has already applied."
- **Reload:** the row disappears from pending; the activity records the cancellation.

### UF-16 — Root rotation and running low on keys
- **Actor:** owner.
- **UI:** a warning in Overview and Security when ≤ 64 keys remain **(new)**: "N one-time keys left. Rotate your Q-Key root." The "Rotate Q-Key root" button generates a new seed and tree on the device, asks for a new Q-Key backup, then queues the root change. Note: "Until it applies, the current Q-Key keeps authorizing vault actions."
- **Chain state:** after `effectiveAt`, the new root is active, the leaf bitmap is fresh, and the key epoch increments.
- **Failure:** only reserved leaves remain: only Spill, cancel, and rotation can be used (DR-16).
- **Reload:** the device keeps two Q-Keys (old and new) until the rotation applies; afterwards the old Q-Key is archived. A new Q-Key that is backed up but not queued stays available as "Queue the rotation". Restoring the new backup on another device before the change applies shows the date from which it works.

### UF-17 — Emergency Spill
- **Actor:** owner with the Q-Key.
- **Prerequisite:** the vault has a balance; the Q-Key is unlocked.
- **UI:** the "Emergency Spill" card → "Emergency Spill…" → the dialog "Spill everything to backup?" listing per-asset balances, Destination (Backup address), "Open withdrawals … will be closed", the buttons "Keep assets in vault" (initial focus) and "Authorize and spill". Result: "Spill complete" with the assets sent, withdrawals closed, and "Authorized with One-time key N".
- **Chain state:** registry asset balances move to the Backup address; the epoch increments; active requests close; per-asset events.
- **Failure:** some assets fail (Stock Token restrictions): the result shows which assets stayed in the vault and why **(new)**; empty vault: the button is disabled with "The vault is empty, so there is nothing to spill."
- **Reload:** zero balances (or the remaining failed assets); history shows "Closed by Emergency Spill."

### UF-18 — Opening a Timekeeper notification
- **Actor:** a subscribed Timekeeper or owner.
- **Prerequisite:** an active subscription (UF-19).
- **UI:** a Telegram message with the vault (shortened), amount, asset, destination (shortened), ready time, and the link `/app/v/[chainId]/[vault]/withdrawals/[requestId]`. The page opens the request detail without a wallet; actions appear by role once a wallet is connected.
- **Chain state:** read directly from the chain for that request, not only from the API.
- **Failure:** the request is already closed: show the final status; the request is not indexed yet: read the chain directly and show "Syncing" when needed.
- **Reload:** same.

### UF-19 — Subscribing to notifications
- **Actor:** owner or Timekeeper.
- **UI (new):** in Security, a "Notifications" section: "Connect Telegram" opens the bot with a one-time start token; after verification, choose rules (all requests, new destination, amount above a threshold). "Stop notifications" deletes the target.
- **Chain state:** none; data lives in PostgreSQL (encrypted).
- **Failure:** expired token; bot not configured (DR-44).

### UF-20 — Adding an asset to the Spill registry
- **Actor:** owner.
- **UI (new):** in Security, "Assets covered by Spill" shows the registry; "Add asset" accepts a token address, shows the symbol and decimals read from the chain, then requires Q-Key authorization (effective immediately). A deposit of a token outside the registry shows an "Add to Spill" suggestion in Overview with the token address, "Ignore", and a warning that anyone can send a token with any name.
- **Chain state:** the registry grows; max 16.
- **Failure:** the address is not a token contract; the registry is full.

### UF-21 — Naming a vault
- **Actor:** anyone viewing a vault (Product Owner request, December 22, 2026; the brief is silent on names).
- **UI:** "Vault name (optional)" in the setup review step; the pencil beside the vault title renames it in place (Enter saves, Escape cancels, empty removes the name). The name appears in the title, sidebar, vault list, wallet menu, and alerts. Signing dialogs keep showing the address.
- **Chain state:** none. The name stays in this browser: not on the chain, not on the server, not in the Q-Key backup. A restored vault starts without a name.
- **Rule:** a name can be used by one vault per device and network; letter case and extra spaces do not make it different. Setup checks this before the wallet opens.
- **Failure:** name taken: an inline message names the vault that uses it. Site storage blocked: an inline message, and the address stays as the title.

## 6. Cross-flow states

| ID | State | Expected UI | Rule |
| --- | --- | --- | --- |
| XS-01 | Wrong network | Red network chip in `apptop`/`vaultchip`, banner "Switch to {networkName} to continue." (DR-54), all write buttons disabled | Reads keep working through the app's RPC, not the wallet |
| XS-02 | Signing or wallet rejected | The dialog returns to review, error toast "That did not go through" with the reason; a "Send again" button reuses the same payload | The leaf is never used for another message (DR-05) |
| XS-03 | Stale data / lagging indexer | Banner "Syncing. Showing vault data as of block {blockNumber}." (DR-54); activity labelled accordingly | Signing and request status are read from the chain |
| XS-04 | Pending confirmation | Busy button with a verb ("Signing with Q-Key…", "Executing…"), then a "Submitted" toast with hash and explorer link, then a success toast | Status is stored in the journal for reloads |
| XS-05 | Q-Key locked or missing on the device | Q-Key actions show "Unlock Q-Key" or "This device has no Q-Key for this vault. Restore from backup." **(new)** | Non-Q-Key actions (execute, cancel-only, flag) stay available |
| XS-06 | Offline | Banner "Offline" **(new)**, last data marked stale, all write actions disabled | The service worker only serves the shell |
| XS-07 | RPC failure | Per-card error state in plain words with "Try again" **(new)**: "We can’t reach the network right now", "The network is busy", or "No vault at this address". Library text (URLs, request bodies, versions) is never shown (`apps/web/src/vault/errors.ts`) | No signing with stale data. A transaction that was sent but whose result is unknown shows "Sent, not confirmed yet", never "failed"; "Check again" looks for the receipt and sends nothing |

## 7. Request state machine

```
            requestWithdraw (Q-Key)
                    │
                    ▼
   ┌──────────── pending ────────────┐
   │   flag (Timekeeper, once)        │
   │   → pending + extended           │
   │                                  │
   │ cancel (Q-Key / cancel-only)     │ now ≥ executeAfter
   ▼                                  ▼
cancelled                           ready ──execute (anyone)──► executed
   ▲                                  │
   └──────── spill (epoch bump) ◄─────┘  (pending or ready → cancelled, closedBy = spill)
```

`ready` is derived from time, not a transaction. UI labels: "Pending", "Extended", "Ready to execute", "Cancelled", "Executed".

## 8. Prototype vs testnet needs

| Capability | Prototype | Testnet |
| --- | --- | --- |
| Landing page, Drip demo, walkthrough, roles matrix | Present | Kept as is |
| Demo vault with 5 views | Present (hash routes) | Moved to `/demo/*` |
| Form validation, authorization dialog, toasts, busy state, focus management | Present | Reused in the live app |
| Wallet connection, network chip | Missing | Required |
| Real Q-Key, unlock, backup, restore | Missing (simulated) | Required |
| Transaction status and hash | Missing | Required |
| Role-based actions from the actor's own wallet | Simulated in the owner UI | Required |
| Cancel pending change, replace cancel-only, asset registry | Missing | Required (DR-14, DR-22) |
| Low-key warning | Missing | Required |
| Request deep links, notifications | Missing | Required |
| Sync, offline, RPC error states | Missing | Required |
| Partial Spill result | Missing | Required |

Mainnet scope: flows in the Mainnet environment (beta gate at setup in UF-04, cap refusals in UF-07, beta banner) are built in step 3.6.3 (CLAUDE.md DR-67, DR-73).

Protocol behavior decided on December 11, 2026 (CLAUDE.md section 10) that affects these flows: partial Spill results are reported per asset (DR-14); due changes take effect at `effectiveAt` without a transaction (DR-21 hybrid), so UF-14 should show "in effect" from that moment even before `ChangeApplied`; the cancel-only address cannot cancel a pending replacement of itself (DR-22), which UF-15 must reflect.

## 9. Recommended smallest additions

The approved app structure (sidebar, 4-tab tab bar, 5 views, 3 dialogs, toasts) stays. Additions go into existing places:

1. **`vaultchip` and `apptop__ctx`**: add network status and the connected wallet address.
2. **Banner** (the existing `.banner` component): sync, offline, wrong network, environment.
3. **`dlg__key` in the authorization dialog**: becomes the Q-Key unlock panel when locked.
4. **Setup**: one new "Back up" step in the same stepper.
5. **Security**: three new cards using the same `.card` pattern: "Assets covered by Spill", "Notifications", "Q-Key backup".
6. **Overview (as built, December 22, 2026)**: summary with the USD total and "Hide amounts", then Assets, Withdrawals, and Recent activity grouped by day. Alerts name the event and the request number, for example "Withdrawal executed #2".
7. **Toast**: add a "Submitted" stage with an explorer link.
8. **Request detail route**: uses `reqFull` as its own page.
9. **`/app`**: one vault picker page, with no new sidebar view.

No new tab in the tab bar; Setup stays in the sidebar footer and in `democtl`.

**Live app as built (P3 step 3.5, December 22, 2026).** The live views reuse the approved component classes (`.vsum`, `.req`, `.roles`, `.summary`, `dialog.dlg`, `.banner`, `.steps`, `.choice`) inside the prototype's two-mode app shell (`apps/web/src/components/live/LiveShell.tsx`): above 860 px the `.side` sidebar (wordmark, vault chip, Overview, Deposit, Withdrawals, Security, then All vaults, Create a vault, Restore Q-Key); at 860 px and below, which covers phones and the installed PWA, `.apptop` with the wordmark and the wallet button, and the bottom `.tabbar` (Overview, Deposit, Withdrawals, Security, Vaults inside a vault; Vaults, Create, Restore elsewhere). The wallet button sits at the top right: "Connect wallet" opens the wallet picker, and once connected an address chip opens a menu with the network, "Switch to …" on the wrong network, Copy address, and Disconnect. There is no "Back to website" control; the wordmark links to the website. Action confirmations are a dismissible banner at the top of the view. A bell next to the wallet button (`Alerts.tsx`) lists recent deposits, withdrawals, and security changes of the vaults on this device and the open vault, with an unread count kept in this browser; a toast appears together with the new balance when a deposit arrives while the app is open (deposits are read straight from the chain, the rest of the list from the indexer). ETH and tokens in the vault's asset list raise a toast; other tokens are only listed as unlisted, without amount or symbol, because anyone can send a look-alike token. Telegram alerts stay in Security and cover withdrawal requests only (AC-19). The app banner, network chip, and authorization button follow the Testnet column of DESIGN_SYSTEM.md section 11. New live copy (field help, errors, notification and restore text) is waiting for Product Owner review, as listed in the step 3.5 handoff.
