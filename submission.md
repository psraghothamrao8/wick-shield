You opened a 5x long on SOL and you were right: the price went up. But for four seconds along the way, it dipped to your liquidation price and bounced straight back. Your trade was closed, and your $20 was gone.

That dip is called a wick. **Wick Shield is insurance for it.**

1. **Enter the trade you already have.** We work out your liquidation price.
2. **Pay about $1 for a week of cover** on $20 of margin. One signature.
3. **If SOL touches that price, even for a second, you're paid back right away**, even if the price rebounds seconds later.

You don't move your trade or your funds to use it.

**Try it in 30 seconds, no wallet needed**
- Live app on Solana devnet: https://psraghothamrao8.github.io/wick-shield/ (one click sets up a test wallet with test USDC)
- 97-second video: https://psraghothamrao8.github.io/wick-shield/video/
- Code: https://github.com/psraghothamrao8/wick-shield
- Slides: https://psraghothamrao8.github.io/wick-shield/deck/

## Why a stop-loss isn't enough

A stop just above your liquidation price only picks where you lose: on that $20 position it still locks in a $16.70 loss. Less leverage ties up more money for the whole trade. Cover costs about a dollar and only matters on the bad day, which suits traders running high leverage into CPI or FOMC weeks.

And it has to pay on the touch, not the close. In a volatile week, SOL touches a level 17.5% down about 4.7% of the time but ends the week below it only 2.6% of the time. Almost half the hits bounce back, so cover that checks the closing price would miss them.

## Why you can trust the payout

- **The price comes from Pyth**, the price feed most of Solana already uses.
- **Anyone can report a hit**, and our program verifies it: Pyth's price must be verified, fresh (inside your cover window) and precise to within 0.5%, so a stale or bad price can't trigger a payout.
- **Our program owns every market**, so no person decides who gets paid. Not even us.
- **You don't wait for the week to end.** The moment a hit is recorded, the vault pays you 99¢ for each $1 of cover, then collects $1 when the market ends. The app buys a bit over $20 of cover, so you still get your full $20 back.

## Why PREDICT's pm-AMM

- **A few standard levels each week** (for example 5%, 10% and 15% below the price), each its own yes/no market: "Will SOL touch $51 before Friday?" An order book would sit empty. An AMM always has a price.
- **Built for markets that end on a date.** A regular AMM gets drained near the deadline, when yes/no shares snap to $0 or $1. pm-AMM scales its liquidity down as the deadline nears, so that wipeout becomes a small, predictable cost.
- **Creator fees.** The market creator earns half of the 2% trading fee, and our program creates every cover.

## Proof it works

One unedited devnet session, all on-chain: [cover bought](https://explorer.solana.com/tx/cHUHA4uBRzg2e7WTpRVEi7AUnrK2F4SGB7sHH7ZmyN7wfuEB9NY3dGSNvGvBPyLR8MdPTKSrQtH1YQtdGGZNWoW?cluster=devnet), [price hit recorded](https://explorer.solana.com/tx/4skTNrvXbmDj34tsrat2y1YaAmA6iBijXFArE8Tj7yTFkFveNJvaMzFVVaFkrxTyaZJh8NHrvrMknKpW1XSwzsCL?cluster=devnet), [$20.32 paid back](https://explorer.solana.com/tx/2k8smPLwBWApJQLvFWpqEBobeAqE4TN3svBGxc7xGTYZs7ZhB6r2w49gbkx5PhjwPEWFnwPCrjVskvRhhTXuYNff?cluster=devnet). The README lists every transaction.

## How it makes money

A share of the trading fee on every cover, the 1¢ gap on instant payouts, and the cover price itself when no wick hits. Keeping a market liquid has a cost (in our simulation a pool keeps about half its starting funds over a week, which matches PREDICT's docs), so like any insurer, prices sit a little above fair value.

## What's next

- **One click from your position:** read your trade straight from your exchange, starting with Phoenix. Today you type it in.
- **Open to all:** anyone can list cover at the standard levels. Today we open the markets.
- **Catch every wick:** a very short spike between two Pyth updates can be missed today. Next, check past Pyth prices too.
- BTC and ETH, a security audit, then a small real-money launch.

## Under the hood

New project, built during the hackathon. The Anchor program (`FCrFPcFxRKqMrryVQwu8xyqTsXq5mzis9xEtPEcBhkz2`, devnet) creates each cover market by CPI into pm-AMM, with a PDA as market authority. `record_touch` is permissionless and accepts a Pyth `PriceUpdateV2` only if it's fully verified, published inside the window, with confidence within 0.5% and price at or through the strike. `instant_refund` buys latched YES at 99¢; the vault redeems 1:1 after expiry, and "no hit" needs a Pyth print published after expiry. Cover is priced with P(touch) = 2·Φ(ln(K/S) / σ√τ). Open-source pieces: PREDICT's pm-AMM program and SDK, Pyth, Anchor.
