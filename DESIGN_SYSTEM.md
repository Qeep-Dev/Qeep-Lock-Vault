# DESIGN_SYSTEM — QEEP

The design system extracted from the approved prototype `qeep-v2x1.html`. Values here are the prototype's actual values; the P1 implementation must reproduce them. Visual changes need Product Owner approval and are recorded in CLAUDE.md.

---

## 1. Brand principles

- Tone: friendly, calm, confident. Short copy, active sentences, no hype.
- Visuals: a simple padlock that forms the letter Q, navy and amber on ivory.
- **Prohibited:** Robinhood's signature green, Robinhood or Starknet logos or visual styles, any implied affiliation. Robinhood Chain is only mentioned as the fact "Built on Robinhood Chain".
- Claims follow PRD.md AC-43.

## 2. Tokens

### 2.1 Color (`:root`)

| Token | Value | Usage |
| --- | --- | --- |
| `--ivory` | `#F7F4ED` | Page background, text on navy |
| `--ivory-2` | `#F0EBDF` | App background (sidebar, splash), walkthrough, activity icons |
| `--paper` | `#FFFDF8` | Cards, dialogs, pills |
| `--navy` | `#101D32` | Primary text, dark section backgrounds, navy buttons |
| `--navy-2` | `#17273F` | Pipeline nodes in `#tech` |
| `--navy-3` | `#2C3F60` | Lines and tracks on navy |
| `--ink-2` | `#44506A` | Secondary text |
| `--ink-3` | `#5F6880` | Tertiary text, labels |
| `--line` | `#E3DDCE` | Dividers |
| `--line-2` | `#CFC7B4` | Input and choice borders, strong dividers |
| `--amber` | `#F4B544` | Primary accent, CTAs, Drip progress |
| `--amber-d` | `#E7A22B` | Amber hover, clock icon |
| `--amber-soft` | `#FBEBC8` | Pending tag, banner, ok note |
| `--red` | `#B4372B` | Danger, Spill, errors |
| `--red-d` | `#98291F` | Danger hover |
| `--red-soft` | `#F8E5E0` | Warning note |
| `--on-navy` | `#F7F4ED` | Primary text on navy |
| `--on-navy-2` | `#BCC5D6` | Secondary text on navy |
| `--on-navy-3` | `#93A0B6` | Tertiary text on navy |
| `--focus` | `var(--navy)`; `var(--amber)` inside `.on-navy` | Focus outline |

Other literal colors in use: navy hover `#1E3152`, Pending border `#E9CD8C`, input background `#fff`, CSS hero card `#FBF8F1`, mascot colors (section 9).

### 2.2 Typography

| Token | Stack | Usage |
| --- | --- | --- |
| `--display` | "Bricolage Grotesque" (variable 200–800), "Avenir Next", "Segoe UI", system-ui | Headlines, large numbers, card titles |
| `--sans` | "DM Sans" (variable 100–1000), system-ui, -apple-system, "Segoe UI", Roboto | Body text, UI |
| `--mono` | ui-monospace, "SF Mono", Menlo, Consolas | Addresses, hashes |

Body: `400 1rem/1.55 var(--sans)`. `.num` uses tabular numerals. Fonts are self-hosted (DR-03) with `font-display: swap`.

Main scale (all `clamp`, negative letter-spacing for display):

| Element | Value |
| --- | --- |
| Hero `h1` | `800 clamp(3.35rem, 7.3vw, 6.7rem)/.9`, `-.042em` |
| Outro "Qeep it." | `800 clamp(4.2rem, 20vw, 18.5rem)/.82`, `-.055em` |
| Statement `.say` | `700 clamp(2rem, 4.7vw, 4.3rem)/1.04` |
| Section `h2` | `700 clamp(2.1rem, 3.7vw, 3.3rem)/1` (navy: `clamp(2.2rem, 4vw, 3.6rem)/.98`) |
| `#drip` `h2` | `700 clamp(2.4rem, 4.5vw, 4.1rem)/.96` |
| App view `h1` | `700 clamp(1.9rem, 3vw, 2.4rem)/1.05` |
| Panel countdown | `700 clamp(2.7rem, 5vw, 4.2rem)/.95`, amber |
| Request countdown | `700 clamp(2.2rem, 4vw, 2.9rem)/1` |
| Card title | `700 1.125rem/1.25 var(--display)` |
| Small label | `.8125rem`–`.875rem`, `--ink-3` |

### 2.3 Shape, shadow, layout, motion

| Category | Value |
| --- | --- |
| Radius | buttons 12px (`--lg` 14, `--sm` 10); input/choice 12; cards 18; `.vsum`/dialog/frame 22; island 30; tags 7; pills/chips 20 |
| Shadow | island `0 16px 36px -18px rgba(8,14,26,.6)`; dialog `0 40px 80px -30px rgba(8,14,26,.6)`; walkthrough frame `0 40px 80px -48px rgba(74,52,14,.5)`; toast `0 22px 44px -20px rgba(8,14,26,.65)`; hero card stacked 1–7px + `18px 30px 44px -20px rgba(74,52,14,.5)` |
| Container | `.wrap` max 1320px, padding `clamp(20px, 3.4vw, 44px)`; app view max 1020px |
| Section padding | `clamp(72px, 10vw, 132px)` vertical |
| Touch targets | at least 44px (`.btn--sm`, nav links, chips); default button 48px; `--lg` 56px |
| Easing | `--ease: cubic-bezier(.2,.7,.2,1)` |
| Durations | hover 160ms; reveal 800ms (+80ms per item); view-in 320ms; toast 400ms in, shown 5.2 seconds (8 seconds with reduced motion), errors stay until dismissed; ticker 250ms |
| Z-index | boot 200/210; toasts 55; app splash 60; island 30; tab bar 30; apptop 20; fx layer 5 |

## 3. Components

| Component | Class | Variants and states |
| --- | --- | --- |
| Button | `.btn` | `--amber` (primary action), `--navy`, `--line`, `--quiet` (underlined text), `--danger`; sizes `--sm`, `--lg`, `--block`; `[disabled]` opacity .42; `.is-busy` with `.spin` and a verb |
| Status tag | `.tag` | `--pending` "Pending", `--extended` "Extended", `--ready` "Ready to execute"/"Ready", `--cancelled` "Cancelled", `--executed` "Executed", `--preview` "Preview"/"Example"/"Not requested" |
| Simulation label | `.sim` | The text "Simulation" next to simulated action titles |
| Card | `.card`, `.card__title`, `.card__sub` | 22px padding |
| Request | `.req`, `.req--live` | Top (ID, amount, destination, tag), middle (`.ring` + countdown, actions), facts, permission text or role list |
| Role list | `.roles > .role` | Icon, role name, description, one button; the button is disabled when the role does not apply |
| Countdown ring | `.ring` | `--line` track, amber arc; `--done` navy arc + check mark |
| Vault summary | `.vsum` | Navy panel: status, actions, mascot art in an amber circle, 4 facts + key meter |
| Asset | `.asset` | Marks: ETH navy, ERC-20 ivory + navy border, Stock amber |
| Activity | `.act` | Type icon, text, relative time |
| Live event icon | `.tone--wait`, `.tone--ok`, `.tone--bad` | Activity, bell, and toast. Yellow `--amber`: requested, extended, queued. Green `#67C08B`: received, executed, applied. Red `#EE8375`: cancelled or failed. Navy icon on all three; the title always states the status too. Withdrawal badges in the live app follow the same colors in soft tints; "Ready to execute" stays navy |
| Live dropdown | `.sel` (`components/live/Select.tsx`) | Replaces the browser's own list in the live app. Token logo and balance where useful, amber highlight, check on the current value; opens upward when there is no room. Arrow keys, Home, End, typing, Enter, Tab, Escape |
| Form | `.field`, `.field__label`, `.field__help`, `.field__error[role=alert]`, `.input`, `.input--addr`, `.input-wrap` (symbol suffix), `.input-row` | `aria-invalid` turns the border red |
| Choice | `.choices` (`--2`, `--3`), `.choice` | `.is-on` navy border; `.is-off` disabled; native radio inside |
| Amount chips | `.chips > .chip` | — |
| Key-value | `.kv` | Security configuration |
| Dialog summary | `dl.summary` | Zebra rows, 128px labels |
| Dialog | `dialog.dlg`, `--danger` | Head + Simulation label, lede, summary, `.dlg__key`, `.dlg__foot` (primary button on the right); result: `.dlg__done` amber check mark |
| Toast | `.toast`, `--err` | Icon, title, text, link action, 44px close, timer bar; max 3 |
| Banner | `.banner` | Amber soft, one sentence + "Dismiss" |
| Note | `.note`, `--ok`, `--warn` | Navy/amber/red left border |
| Empty state | `.empty` | Dashed border, title, text, one button |
| Setup stepper | `.steps` | `is-done` (navy check), `is-now` (amber number) |
| Generation progress | `.gen` | Three rows checked in sequence |
| Pending change | `.pend` | Text + countdown "until it applies" |
| Spill | `.spill` | Red border, red title with a warning icon |
| Vault address | `.vaddr` | Navy border, mono, `user-select: all` |
| Nav badge | `.nbadge` | Count of open withdrawals / pending changes |
| Vault chip | `.vaultchip` | Amber dot when a withdrawal is open |
| Island nav | `.island` | Ivory/navy theme following the section below it; live Drip chip; reading progress bar |
| Hero card | `.wcard` | `data-slab="3d"` or `"css"`; 4 states: preview, pending, ready, closed |
| Dial | `.dial` | `data-state` idle/pending/ready/cancelled/executed |
| Roles matrix | `table.matrix` | Action columns; at ≤860px it becomes a per-role list |
| Walkthrough | `.walk`, `.wstep`, `.wframe` | Tablist; example screens are `inert` |
| Icons | `.ic` + sprite `#i-*` | 20px, stroke 1.75: arrow-right, arrow-left, clock, check, x, key, vault, in, out, shield, copy, plus, alert, stop, people, reset, new |

## 4. Role and status feedback

- Every action on a request names who is allowed: "You, with your Q-Key", "Cancel-only address", "Timekeeper", "Anyone". Buttons that do not apply stay visible but disabled, with an explanation in the role text.
- Status is always shown as a tag with text, never by color alone.
- Action results: a busy button (spinner + verb), then a toast. Failures: a persistent `--err` toast with `role="alert"`, plus an inline field error.
- Q-Key actions always show "One-time key N of 1,024." before signing.
- Dangerous actions (Spill) use red, initial focus on "Keep assets in vault", and a backdrop click does not close the dialog while signing.

## 5. Breakpoints and mobile behavior

| Width | Change |
| --- | --- |
| ≤1279px | Hero card 248px |
| ≤1100px | Single-column hero; mascot and card above the headline |
| ≤940px | Single-column `#drip`; the walkthrough becomes a horizontally scrolling chip row with the preview below, no sticky; safeguards lose the sticky stage and show inline figures; audience, pipeline, roadmap, footer go to two columns or one; `.cols` single column (form first when there are no requests) |
| ≤860px | Landing nav hidden (island: logo + CTA); the matrix becomes a list; app: the sidebar is replaced by a sticky 58px `apptop` + a bottom 4-tab tab bar with safe-area; toasts above the content (`top: 66px`); `democtl` appears below the view |
| ≤720px | Island 56px; full-width hero CTA; smaller hero card; facts in 2 columns; Drip readout reordered; dialog padding 20px, full-width buttons; `kv`, `summary`, `role` in one column; small `.vsum` art in the corner |
| ≤420px | `choices--2` single column |

The viewport uses `viewport-fit=cover` and `env(safe-area-inset-bottom)`. Screen height uses `--vh` from JavaScript and `100dvh` in the app.

## 6. Motion

| Effect | Behavior | With reduced motion / Pause motion |
| --- | --- | --- |
| Landing loader | An amber dial fills with real progress (fonts, Three.js, first render), at least 1.3 seconds, at most 5.2 seconds, 9-second CSS failsafe; the navy curtain lifts; the mascot jumps into the hero | 250ms fade |
| Hero entrance | H1 lines rise in sequence (110ms), `.rise` elements | Shown immediately |
| Portal | Sticky hero; the vault chapter opens through the hole of the Q (`clip-path: circle`) while scrolling | Hero and `#drip` follow each other without pinning |
| Island | Theme follows the section; steps aside during the portal; the Drip chip pulses | Pulse stops |
| Reveal | `[data-rv]` rises 24px when entering the viewport | Shown immediately |
| `.say` statement | Words light up with scroll from opacity .5 (DR-53; the prototype used .16) to 1; `mark` gets an amber underline | All words lit |
| Safeguards | The step nearest the middle of the screen drives the stage | All steps fully shown |
| Walkthrough | Desktop: scrolling selects the step; screens fade over 170ms | Instant switch |
| Amber band | Moves with scroll direction, max 24px per frame | Static, wrapped |
| Pipeline | Dashed line flows | Static |
| Rosette | 160-second rotation | Static |
| App | View-in 320ms; splash 760ms; toasts | Splash 240ms, no toast timer bar |

The footer button "Pause motion" / "Resume motion" sets `body[data-motion="paused"]` and is announced through the `#live` region. Every looping animation must respect it.

## 7. Keyboard and focus

- Skip link "Skip to content" to `#main` (landing) or `#appMain` (app).
- `:focus-visible` outline 2.5px, offset 3px; amber on navy.
- Walkthrough: `role="tablist"`, roving tabindex, left/right/up/down arrows, Home, End.
- Dialogs: `showModal()`, initial focus on the safe button (`autofocus`), Tab wraps inside the dialog, Escape and backdrop clicks close it except while signing, focus returns to the trigger (`_returnId`) or the view title.
- Re-renders preserve focus and caret by id (`keepFocus`); if the element is gone, focus moves to `[data-primary]` in the same region.
- Changing views moves focus to `h1#viewTitle`; toast links focus their target (`data-focus`).
- Elements hidden behind the sticky hero must not receive focus: focus inside `#drip` jumps the scroll position.
- Countdowns use `role="timer"` with `aria-live="off"`; important changes are announced through `#live` (`role="status"`).

## 8. Fallback rendering

| Condition | Behavior |
| --- | --- |
| No JavaScript | All landing text is readable; reveals do not hide content (the `.js` class only exists when JS runs); the hero card and Drip panel are empty. P1 must render the initial card and panel state on the server (AC-34). |
| No WebGL2 / Three.js failure / offline | `data-three="unsupported|failed|offline|lost"`; the SVG mascot stays visible in the hero, the dial (`.dial__fb`), and the outro (`.outro__fb`); the hero card uses the CSS slab; the portal uses a clip circle from the SVG hole |
| WebGL context lost | Rendering stops, the SVG fallback returns |
| Fonts not yet loaded | System font fallback, `swap` |
| Clipboard denied | The address text is selected, toast "Address selected" |

## 9. Mascot

- **Anatomy:** a navy ring-shaped padlock (the letter Q) with an oval shackle, an amber tail at the lower right (the tail of the Q), and two ivory eyes with navy pupils. SVG symbol `#qlock` (viewBox `-125 -178 250 300`).
- **Colors:** body `#15243B` (gradient `#24375A` → `#0E1A2D`), tail `#F4B544` (gradient `#FACB6C` → `#EEA833`, side `#D2901F`), eyes `#FBF6EA`, pupils `#101D32`. Warm contact shadows `#5A4218`/`#4A3410`.
- **Wordmark:** a 32×38 padlock-Q glyph with an amber tail + "QEEP" in Bricolage 800.
- **Moods** (`data-mood`): `idle` (follows the pointer, saccades), `watching` (looks at the countdown), `ready` (looks at the execute button), `cancelled` (smiles, nods, check badge for ~2.8 seconds), `executed` (looks toward the exit for ~1.5 seconds).
- **3D placement:** hero (with the slab card), the `#drip` dial, the safeguards stage, the outro (replacing the Q in "Qeep it."), and the loader. One canvas moves between anchors.
- **Rules:** the mascot is decorative (`aria-hidden`) except the hero SVG, which has a descriptive `aria-label`. In the app it appears as static art in `.vsum`, in the splash, and in the loading state (`Loader.tsx`: the mascot in a Drip ring, moved only as a whole; Product Owner request, December 22, 2026). It is not animated under reduced motion. Its shape, colors, and proportions are never altered.

## 10. Landing and Launch App parity

| Element | Landing | App |
| --- | --- | --- |
| Primary CTAs | "Launch App" (island, outro), "Try the withdrawal demo", "Open the demo vault", "Explore demo vault" | "Request withdrawal", "Deposit" in the summary |
| Drip demo | Hero card + dial + readout + island chip, one shared state | Request card with the same ring and countdown |
| Roles | "Who can do what." table | Per-request role list with the same copy |
| Walkthrough | Example screens built from app components (`steps`, `choice`, `summary`, `dlg__key`, `req`, `wspill`) | The real components |
| Forms | — | `choice`, `input`, chips, Max, example fill |
| Dialogs | Static images in the walkthrough | Real dialogs with the same rows |
| Status | Tags and messages in the panel | Tags, toasts, activity |
| Scroll | Choreography (portal, words, guard, walkthrough, band) | No scroll effects; a light app without WebGL |

App components are shared with the landing walkthrough; component changes must be checked in both.

## 11. Environment differences

The Mainnet beta (Pre-Token) column is **deferred** (Phase 3 step 3.6, CLAUDE.md DR-67): its banner, copy, and components are not built in Phase 3. Phase 3 builds the Demo and Testnet columns only. The column stays as the reference for when the user reopens step 3.6.

| Element | Demo | Testnet | Mainnet beta (Pre-Token, deferred) |
| --- | --- | --- | --- |
| Action label | `.sim` "Simulation" on every simulated action | None | None |
| App banner | "Demo vault" in the chip; fictional address note | **(new)** "Testnet. Test assets only, no real value." | **(new)** "Beta. Value per vault is capped." + link to the audit report |
| Network chip | — | "Robinhood Chain testnet" | "Robinhood Chain" |
| Authorization button | "Authorize with demo Q-Key" | "Authorize with Q-Key" | "Authorize with Q-Key" |
| Durations | Demo seconds with the text "simulated in N seconds" | Real durations | Real durations |
| Landing roadmap | "Now: Design prototype" | "Now" on M2 | "Now" on M3 |
| "QEEP is not" | "Released. This is a design prototype…" | Replaced: "Audited. The testnet contracts have not had an external review yet." **(new)** | Replaced: "Unlimited. Beta vaults have a value cap…" **(new)** |
| Footer base | "QEEP design prototype, 2026. Fictional data, no wallet connection, no real transactions." | Testnet copy **(new)** | Beta copy **(new)** |
| Launch App | `/demo/overview` | `/app` | `/app` |
| Indexing | Global `noindex` when hosted separately | Global `noindex` | Landing indexed |

All **(new)** copy needs Product Owner approval and Legal review (DR-47).

## 12. Semantic structure, content without 3D, and share image

### 12.1 Landing headings (must be preserved)

```
h1  Qeep it. Even from quantum.
  h2  Time to change your mind.            (#drip)
  h2  Who can do what.                      (#roles, table with caption)
  h2  Today, one leaked key can empty …     (#why)
    h3  A regular wallet / A QEEP vault
  h2  Made for people who hold.             (#for)
    h3  Long-term holders / Small treasuries / Anyone who has met a drainer
  h2  Three safeguards for three moments.   (#security)
    h3  Q-Key / Timekeeper / Spill
  h2  From setup to Spill.                  (#flow)
  h2  How the MVP is built.                 (#tech)
    h3  What one signature covers
  h2  QEEP is / QEEP is not                 (#honest)
  h2  Where this is going.                  (#roadmap)
    h3  Design prototype / Core contracts / Tools and app / Review, then mainnet beta
  h2  Before you ask                        (#faq, details/summary)
  h2  Qeep it.                              (#outro, the Q as sr-only text)
footer: h3 Website / Demo vault / Follow
```

P1 fix note: the amber band uses `aria-label` on a `div` without a role; replace it with `sr-only` text so it is read out. The hero card title is a `p` and stays a `p`.

### 12.2 Primary content without the 3D scene

The headline, lede, CTAs, hero facts, all section text, the roles table, the FAQ, and the footer must be in the server HTML. The canvas, dial, 3D hero card, and safeguards stage are enhancements. The hero card and Drip panel are server-rendered in their initial state ("Withdrawal pending" + "Preview"; "Not requested").

### 12.3 Open Graph / X image

- 1200×630 PNG, < 300 KB; centered 1200×600 safe area for the X `summary_large_image` crop.
- Navy background `#101D32`. Left: ivory QEEP wordmark, the headline "Qeep it. Even from quantum." in Bricolage 800 ivory with "quantum." underlined in amber. Below: "Hash-based authorization. A withdrawal delay you control." in DM Sans `--on-navy-2`.
- Right: the `#qlock` mascot on an amber circle (as in the outro), with no text over it.
- No Robinhood logo or colors; no prohibited claims.
- Alt text: "QEEP: Qeep it. Even from quantum. A navy padlock shaped like the letter Q."
- Generated with `next/og` using the self-hosted fonts, or a static file from design if one exists.

## 13. P1 parity checklist

Status at the Phase 1 handoff (December 10, 2026): automated parity (`apps/web/e2e/parity.spec.ts`, reduced motion, SVG mascot, fixed clock) measured 0.00% pixel difference for the landing and the five demo views at all four widths; 3D and full-motion spot checks (portal, Drip dial, safeguards at 1440 px) measured at most 0.05%. Threshold: DR-52 (at most 1% per page and viewport, never averaged, plus critical UI checks); after the DR-53 change all 28 snapshots pass (landing 0.0004% to 0.0012%, demo views 0%). Intentional differences: the amber band text is now `sr-only` text (section 12.1 fix note), and unlit statement words use opacity .5 instead of .16 (DR-53, 3.24:1).

- [ ] Color, font, radius, and shadow tokens match section 2.
- [ ] Every landing section and anchor exists with identical copy.
- [ ] Loader, portal, island, words, safeguards, walkthrough, band, outro behave the same on desktop.
- [ ] Mobile ≤940/≤860/≤720 matches section 5.
- [ ] Demo vault: 5 views, validation, dialogs, toasts, busy states, badges, reset, 5-step setup, and demo timing behave the same.
- [ ] Fallbacks without WebGL and without JS match section 8.
- [ ] Reduced motion and Pause motion match section 6.
- [ ] Keyboard and focus match section 7.
- [ ] Visual snapshots vs the prototype at 390/768/1280/1440 (AC-27).

## 14. PWA and offline

- **Manifest:** `name` "QEEP", `short_name` "QEEP", `start_url` `/app` (Testnet/Mainnet) or `/demo/overview` (Demo), `display: standalone`, `background_color` `#101D32` (`#F0EBDF` in Demo), `theme_color` `#F0EBDF`, padlock-Q icons at 192/512 plus maskable.
- **theme-color:** `#F7F4ED` on the landing page, `#F0EBDF` in the app (the prototype already switches it when changing mode).
- **Meta already in the prototype:** `mobile-web-app-capable`, `apple-mobile-web-app-capable`, `apple-mobile-web-app-title` "QEEP".
- **Layout:** tab bar with safe-area, `overscroll-behavior-y: none` in the app, transparent tap highlight, app splash in place of a PWA launch screen. The installed live app opens with `Splash.tsx` (Product Owner request, December 22, 2026): navy, the mascot on its ivory disc, an amber ring that fills, then two halves that open like a vault door. Once per launch, standalone mode only, about 1.4 seconds from page start; a plain fade with reduced motion. iOS shows its own blank screen until the first paint, because no per-device `apple-touch-startup-image` files exist.
- **Safe offline behavior:** the service worker only caches the static shell (HTML shell, CSS, JS, fonts, icons). It never caches `/api/*`, RPC responses, or anything containing signing data. Offline: an "Offline" banner, the last data labelled with its time, all write and signing actions disabled, the Q-Key stays locked in IndexedDB.
