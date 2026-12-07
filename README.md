# Wick Shield

**Keep the perp. Insure the wick.**

You opened a leveraged SOL trade and you were right: the price went up. But for four seconds along the way, it dipped to your liquidation price and bounced straight back. Your trade was closed, and your margin was gone.

That dip is called a wick. **Wick Shield is insurance for it.** Pay about a dollar for a week of cover, and if SOL touches your liquidation price, even for a second, you get your margin back right away, even if the price rebounds seconds later. You don't move your trade or your funds to use it.

**Try it in 30 seconds, no wallet needed:** [the live app on Solana devnet](https://psraghothamrao8.github.io/wick-shield/). One click sets up a test wallet with test USDC.

- [Watch the 97-second video](https://psraghothamrao8.github.io/wick-shield/video/)
- [Flip through the slides](https://psraghothamrao8.github.io/wick-shield/deck/) (or the [PDF](deck/wick-shield-deck.pdf))
- The program on devnet: [`FCrFPcFxRKqMrryVQwu8xyqTsXq5mzis9xEtPEcBhkz2`](https://explorer.solana.com/address/FCrFPcFxRKqMrryVQwu8xyqTsXq5mzis9xEtPEcBhkz2?cluster=devnet)

**Why you can trust the payout.** The price comes from Pyth, the price feed most of Solana already uses. Anyone can report a hit, and our program checks it against Pyth before accepting it. Our program, not a person, owns every market, so nobody decides who gets paid. Not even us. And you don't wait for the week to end: the moment a hit is recorded, the vault buys your cover at 99¢ on the dollar. (The app buys a bit over $20 of cover, so 99¢ on the dollar still returns your full $20. That's why the demo paid back $20.32.)

**Proof it works.** The demo in the video is one unedited devnet session: [cover bought](https://explorer.solana.com/tx/cHUHA4uBRzg2e7WTpRVEi7AUnrK2F4SGB7sHH7ZmyN7wfuEB9NY3dGSNvGvBPyLR8MdPTKSrQtH1YQtdGGZNWoW?cluster=devnet), [price hit recorded](https://explorer.solana.com/tx/4skTNrvXbmDj34tsrat2y1YaAmA6iBijXFArE8Tj7yTFkFveNJvaMzFVVaFkrxTyaZJh8NHrvrMknKpW1XSwzsCL?cluster=devnet), [$20.32 paid back](https://explorer.solana.com/tx/2k8smPLwBWApJQLvFWpqEBobeAqE4TN3svBGxc7xGTYZs7ZhB6r2w49gbkx5PhjwPEWFnwPCrjVskvRhhTXuYNff?cluster=devnet). Every other transaction is in the [receipts table](#devnet-receipts).

Built during the Solana Perps and Prediction Markets hackathon, December 2026.

---

## Why not just use a stop-loss?

The usual answer to wicks is a stop-loss. But a stop just above your liquidation price doesn't save you; it just picks the price you lose at. On a 5x SOL long with $20 of margin, a stop at $51.55 still locks in about $16.70 of loss.

Wick Shield takes a different route. You keep your perp where it is and insure one level: your liquidation price. At fair value, a week of cover on that position is about a dollar (70% vol, from the stress test below). On devnet, the weekly cover at a $50.38 strike quoted between $0.23 and $0.76 for $20 of refund while we tested, because the pool sits at pm-AMM's 1% price floor and adds its 2% fee. The quote moves with spot and with how far the strike is.

Why not just use less leverage? That ties up more money for the whole trade, and it only moves the line; it doesn't pay you when the line is hit. Cover costs about a dollar and only matters on the bad day, which suits traders running high leverage into CPI or FOMC weeks.

## How it works under the hood

Each cover is a one-touch market on [PREDICT's pm-AMM](https://predict-pm-amm.dev): YES pays 1 USDC if SOL touches the strike before expiry.

1. **Our program owns the market.** The Wick Shield program creates every cover market through a CPI into pm-AMM, with a program address (PDA) as the market authority. That matters because pm-AMM resolution is manual: whoever created the market resolves it. Here nobody can do it by hand, us included.
2. **Anyone can latch a touch.** `record_touch` is permissionless. It reads Pyth's on-chain SOL/USD `PriceUpdateV2` account and latches YES only if the update is fully verified, published inside the cover window, has a confidence interval within 0.5% of price, and is at or through the strike. The web app calls it for you when it sees the cross; so can any keeper.
3. **You're paid before expiry.** pm-AMM only lets a market resolve after `end_ts`, so a latched cover would normally wait. Instead, `instant_refund` lets you sell latched YES to the protocol vault at 99¢ right away. The vault redeems it 1:1 at expiry.
4. **Settlement is mechanical.** After expiry `resolve` sets YES if a touch was latched. Otherwise it needs a Pyth update published *after* expiry before it can set NO, so nobody can front-run the last second.

Cover is priced with the reflection-principle barrier formula, `P(touch) = 2·Φ(ln(K/S) / (σ√τ))`, and seeded into pm-AMM at that price.

## Why PREDICT's pm-AMM

Each cover is a yes/no market on PREDICT's pm-AMM: "Will SOL touch $51 before Friday?"

- **A few standard levels each week** (for example 5%, 10% and 15% below the price), each its own yes/no market. An order book would sit empty. An AMM always has a price, from a single seed.
- **pm-AMM is built for markets that end on a date.** A regular constant-product pool gets drained near the deadline, when yes/no shares snap to $0 or $1. pm-AMM scales its liquidity down as the deadline nears (`L = L₀·√(T−t)`), so that wipeout becomes a small, predictable cost.
- **The market creator earns half the trading fee,** and our program is the creator of every cover. That's the start of a business model.

## Devnet receipts

Every step below is a real devnet transaction.

| Step | Transaction |
|---|---|
| Config initialised for the test-USDC mint | [`562j…nJef`](https://explorer.solana.com/tx/562jBQvKpTmm7hDxM8qrmcdgJA2cj13u6fV1XcgvuHd5CSBGncRN3tgEvxn6TkALFVYf1UxvWtvnfMVXaH1znJef?cluster=devnet) |
| The program creates a cover market by CPI into pm-AMM, with its own PDA as market authority (market [`Ep5u…ymCr`](https://explorer.solana.com/address/Ep5unqz4P1A3TM5ZebLHyNtqeWELppSVmd57KGG5ymCr?cluster=devnet)) | [`5cZU…1o1R`](https://explorer.solana.com/tx/5cZUkxo32TNb2xjyJfWhc4ZjF5GxoGGW4Q1W7y8B9YJ3wjNwP11L8qWiC2sDfxjAwPzkS4rXnRwesxxEH4Wz1o1R?cluster=devnet) |
| Test-USDC mint authority handed to the program's faucet PDA, so anyone can mint test funds from the app | [`2Ctv…xHv2`](https://explorer.solana.com/tx/2CtvzUpcycdTDEynw3iBoWBEVHEHDfSEpZgnPoeEyiRrUb466P5xu4NGBKqcZGTMCrSvEAuZNStgiU5onk3kxHv2?cluster=devnet) |
| In the app: a week of cover at a $50.38 strike, $20 back for $0.49 | [`cHUH…NWoW`](https://explorer.solana.com/tx/cHUHA4uBRzg2e7WTpRVEi7AUnrK2F4SGB7sHH7ZmyN7wfuEB9NY3dGSNvGvBPyLR8MdPTKSrQtH1YQtdGGZNWoW?cluster=devnet) |
| In the app: a demo cover with its strike a hair under spot, so the touch happens on camera (it costs nearly what it pays, as it should) | [`5mYh…efg6`](https://explorer.solana.com/tx/5mYhNMNEmBjDjTW7YA3BEZpcgRSLrrDnAr3aj1Kyjj49BWFPggCgFLRDWtHcoWbKawqRL6mdHqVLWiQEnDe8efg6?cluster=devnet) |
| The app sees SOL cross the strike on Pyth and calls `record_touch`; the touch is latched on-chain | [`4skT…zsCL`](https://explorer.solana.com/tx/4skTNrvXbmDj34tsrat2y1YaAmA6iBijXFArE8Tj7yTFkFveNJvaMzFVVaFkrxTyaZJh8NHrvrMknKpW1XSwzsCL?cluster=devnet) |
| `instant_refund`: latched YES sold to the vault at 99¢, $20.32 back in the wallet (the app buys a little over $20 of YES, so the 99¢ buyout still covers the whole margin) | [`2k8s…YNff`](https://explorer.solana.com/tx/2k8smPLwBWApJQLvFWpqEBobeAqE4TN3svBGxc7xGTYZs7ZhB6r2w49gbkx5PhjwPEWFnwPCrjVskvRhhTXuYNff?cluster=devnet) |

## The numbers, and where they come from

`analysis/verify_finalists.py` re-implements the pm-AMM curve from the Paradigm paper (invariant residual 3e-14) with PREDICT's fee rules, and checks the economics against live SOL.

- A binary that settles on the weekly close would miss about 45% of liquidations, because about 45% of touches end the week back above the level (P(touch) 4.7% vs P(close below) 2.6% for a −17.5% strike over a week at 70% vol). That's why cover pays on the touch.
- Insuring $20 of 5x margin for a week costs about $0.98 at 70% vol. A liquidation-free leverage ladder built from the same markets costs $4.59.
- pm-AMM LPs keep roughly half their seed in expectation (0.49× over 300 simulated paths), which matches PREDICT's own docs. So the NO side is seeded by the protocol vault, not pitched as free yield. Fair value is the floor: a mainnet price would add an underwriting spread on top to cover that decay and pay for the vault.

## Things I'd flag before you trust it

- **Devnet only.** Test USDC (a devnet mint, because PREDICT's mUSDC faucet hit its daily cap during the build), a throwaway wallet in the browser, no real money anywhere. The hosted app pays a new wallet's first fees from a public devnet gas key; if that runs dry, it sends you to faucet.solana.com.
- **Markets are created by an admin key today.** Resolution is permissionless; creation isn't yet.
- **A wick has to be seen.** `record_touch` reads Pyth's latest on-chain update. If a wick happens between two updates, or nobody calls `record_touch` while the price is through the strike, the touch is missed. The app cranks for covers you hold, and `scripts/keeper.ts` cranks for everyone; on mainnet the keeper should also accept a signed historical Pyth update.
- **Basis risk.** A perp venue liquidates on its own mark price. Cover latches on Pyth. Set the strike a little above your liquidation price.
- **No perp-venue integration yet.** You type in your position; the app doesn't read it from Phoenix (or anywhere) today.
- **No void path.** pm-AMM binary markets can't be cancelled. If Pyth stopped updating, the market would resolve from the first valid post-expiry print.
- **A pm-AMM rounding edge.** On custom-seed markets (anything but 50%), the first buy can fail pm-AMM's solvency guard by a unit of rounding, because the seed deposit leaves the vault exactly equal to its obligation. Adding a little over-collateral to the market vault fixes it; our admin script does that. I'll send this to the PREDICT team.
- **The pool lags the latch.** pm-AMM prices YES by trading, so right after a touch the pool still quotes YES cheaply until someone trades it up. Anyone can buy that YES and redeem it. The vault doesn't lose on this (it buys at 99¢ and redeems at $1), but the pool's LPs do, and today that LP is the protocol. On mainnet, `record_touch` should trade the pool to par in the same transaction.
- **Not audited.**

## Repo map

| Path | What's in it |
|---|---|
| `programs/wick_shield/src/lib.rs` | The Anchor program: CPIs into pm-AMM, Pyth parsing, touch latch, refund, resolve |
| `app/` | The web app (Vite + React). Live Pyth chart, position maths, exact pm-AMM quotes, auto-latch, refund |
| `scripts/` | Devnet operator tooling: create and seed covers, keeper, inspection |
| `video/` | The launch video, built in Remotion, voiced with Gemini TTS |
| `analysis/` | The Python stress test behind every number above |
| `deck/` | The slides (HTML, plus a PDF export) |
| `recorder/` | Playwright scripts that drove the app for the video's live take, plus a fresh-wallet smoke test |

## Run it yourself

```bash
# program (SBPF v3, which devnet requires now)
docker run --rm -v "$PWD:/work" -w /work/programs/wick_shield solanafoundation/anchor:v1.0.2 \
  cargo build-sbf --arch v3 --tools-version v1.58 --sbf-out-dir /work/target/deploy

# app
cd app && npm install && npm run dev
# optional: VITE_GAS_KEY=<a devnet-only key, base58> in app/.env.production.local pays a new wallet's first fees

# operator scripts (devnet)
cd scripts && npm install
npx tsx admin.ts status          # SOL/USD from Pyth + every open cover
npx tsx keeper.ts                # latch touches and resolve expired covers
```

Deploying needs Agave CLI 4.x; the 3.1 CLI in the Anchor image can't parse SBPF v3 headers.

## Built with

PREDICT pm-AMM (market engine), Pyth (on-chain SOL/USD), Anchor 1.0, Solana devnet.

MIT licensed.
