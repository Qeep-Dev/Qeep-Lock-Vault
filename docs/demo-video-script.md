# Demo video script (testnet, about 75 seconds)

**Deferred (Product Owner, December 23, 2026):** the video is recorded after the mainnet launch. This script describes the testnet; revise the network, the amounts, and the last caption before recording.

Record the live app on Robinhood Chain Testnet at 1280×900 with a fresh vault, dust amounts, and test wallets. Never show a passphrase, a Q-Key backup file, or a personal wallet. Use a vault with a 1-hour default Drip and cut the wait.

| Time | On screen | Caption or voice-over |
| --- | --- | --- |
| 0:00–0:08 | Landing page, then "Launch App" | "If someone steals your wallet key, they can usually empty it in one transaction. QEEP adds a second key and a delay." |
| 0:08–0:18 | `/app/setup`: "Create Q-Key", root ready (cut before the passphrase) | "You create a Q-Key on your own device: 1,024 one-time, hash-based keys." |
| 0:18–0:25 | Deposit testnet ETH, then the deposit toast | "Deposit like any other transfer." |
| 0:25–0:38 | New withdrawal, the authorize dialog, then the countdown | "Every withdrawal is signed with the Q-Key and then waits. This wait is the Drip." |
| 0:38–0:46 | Telegram message with its deep link | "You or a Timekeeper you choose gets a message, so there is time to react." |
| 0:46–0:54 | "Cancel with Q-Key", status Cancelled | "Not you? Cancel it. The funds never leave the vault." |
| 0:54–1:02 | A second request after its Drip, "Execute withdrawal" | "If it is you, anyone can execute it after the Drip. The amount and destination cannot change." |
| 1:02–1:10 | Security, "Emergency Spill…", confirm, assets at the backup address | "In an emergency, Spill sends every listed asset to the backup address you set in advance." |
| 1:10–1:15 | Landing page with the testnet label | "QEEP. Testnet only. Not audited yet." |

## Recording order

One new vault covers every shot with a single one-hour wait. The table above is the order in the finished video.

1. Create the vault with a 1-hour default Drip, a name such as "Demo vault", and a second test address as the backup address.
2. Deposit 0.002 ETH from the test wallet.
3. In Security, connect Telegram.
4. Request 0.0005 ETH (withdrawal #1). Record the authorize dialog, the countdown, and the Telegram message. Do not cancel it.
5. Request 0.0003 ETH (withdrawal #2), then cancel it with the Q-Key.
6. After one hour, execute withdrawal #1.
7. Run Emergency Spill last, because it empties the vault and closes open requests. Then show the backup address in the explorer.

## Before recording

- The indexer is fresh (no sync banner) and Telegram is connected for the vault.
- The computer's time zone is UTC and its language is English, so the times in the app match the Telegram messages.
- The browser has no bookmarks bar, other tabs, or notifications on screen, and the clock is out of frame.

## Before publishing

- Check every caption against the permitted and prohibited claims in the brief.
- Remove metadata from the exported file: `ffmpeg -i input.mov -map_metadata -1 -c copy output.mov`.
