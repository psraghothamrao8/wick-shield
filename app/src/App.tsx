import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ComputeBudgetProgram, PublicKey } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PmAmmClient, PROTOCOL_DAO, type MarketAccount } from "@pm-amm/sdk";
import {
  MINT, PM_AMM_ID, WICK_ID, accountLink, authorityPda, burner, conn, explorer, fetchPolicies, fetchPrice,
  faucetWithGas, hasGas, ixRecordTouch, ixsFaucet, ixsInstantRefund, liquidationPrice, sendWithBurner, tokenBalance, touchProbability, yesMint,
  type Policy,
} from "./lib/chain";
import { marketState, minOutput, quoteSwap } from "./lib/pm-amm-helpers";
import { PriceChart, type Point } from "./PriceChart";

const SIGMA = 0.6;
const usd = (n: number, d = 2) => `$${n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const pm = PmAmmClient.readOnly(conn, PM_AMM_ID, MINT);

interface Receipt { label: string; sig: string }

function useCountdown(endTs?: number) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => { const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000); return () => clearInterval(t); }, []);
  if (!endTs) return "";
  const s = Math.max(0, endTs - now);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m ${String(sec).padStart(2, "0")}s`;
}

export default function App() {
  const wallet = useMemo(() => burner(), []);
  const [points, setPoints] = useState<Point[]>([]);
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [markets, setMarkets] = useState<Record<string, MarketAccount | null>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [long, setLong] = useState(true);
  const [entry, setEntry] = useState<string>("");
  const [leverage, setLeverage] = useState(5);
  const [margin, setMargin] = useState("20");
  const [balances, setBalances] = useState({ sol: 0, usdc: 0n, yes: 0n });
  const [receipts, setReceipts] = useState<Receipt[]>(() => JSON.parse(localStorage.getItem("wickshield.receipts") ?? "[]"));
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; err?: boolean } | null>(null);
  const cranking = useRef(false);

  const spot = points.at(-1)?.price ?? 0;
  const policy = policies.find((p) => p.market === selected) ?? null;
  const market = policy ? markets[policy.market] ?? null : null;
  const countdown = useCountdown(policy?.endTs);

  const addReceipt = (label: string, sig: string) => setReceipts((r) => {
    const next = [{ label, sig }, ...r].slice(0, 12);
    localStorage.setItem("wickshield.receipts", JSON.stringify(next));
    return next;
  });
  const say = (text: string, err = false) => { setToast({ text, err }); setTimeout(() => setToast(null), 6000); };

  // Live Pyth SOL/USD from the on-chain push feed.
  useEffect(() => {
    let live = true;
    const tick = async () => {
      try {
        const p = await fetchPrice();
        if (!live) return;
        // One point per poll: the price as the chain knows it right now (the push feed publishes every ~20-40 s).
        setPoints((prev) => [...prev, { t: Math.floor(Date.now() / 1000), price: p.price, conf: p.conf, pub: p.publishTime }].slice(-240));
      } catch { /* keep the last good print */ }
    };
    tick();
    const id = setInterval(tick, 2500);
    return () => { live = false; clearInterval(id); };
  }, []);

  useEffect(() => { if (!entry && spot) setEntry(spot.toFixed(2)); }, [spot, entry]);

  const refreshChain = useCallback(async () => {
    const ps = await fetchPolicies().catch(() => [] as Policy[]);
    setPolicies(ps);
    const open = ps.filter((p) => !p.resolved).slice(0, 12);
    if (open.length) {
      const accs = await (pm.program.account as any).market.fetchMultiple(open.map((p) => new PublicKey(p.market))).catch(() => []);
      setMarkets(Object.fromEntries(open.map((p, i) => [p.market, accs?.[i] ?? null])));
    }
    const sol = (await conn.getBalance(wallet.publicKey).catch(() => 0)) / 1e9;
    const usdc = await tokenBalance(wallet.publicKey, MINT);
    const yes = selected ? await tokenBalance(wallet.publicKey, yesMint(new PublicKey(selected))) : 0n;
    setBalances({ sol, usdc, yes });
  }, [wallet, selected]);

  useEffect(() => { refreshChain(); const id = setInterval(refreshChain, 5000); return () => clearInterval(id); }, [refreshChain]);

  // Position maths, from the trader's own inputs.
  const entryN = Number(entry) || spot;
  const marginN = Number(margin) || 0;
  const liq = entryN ? liquidationPrice(entryN, leverage, long) : 0;
  const notional = marginN * leverage;

  // Open covers on the trader's side, nearest strike to their liquidation price first.
  const now = Math.floor(Date.now() / 1000);
  const open = policies
    .filter((p) => !p.resolved && p.endTs > now && p.below === long)
    .sort((a, b) => Math.abs(a.strike - liq) - Math.abs(b.strike - liq));
  useEffect(() => { if (!selected && open[0]) setSelected(open[0].market); }, [open, selected]);

  // Cost to cover the full margin on the selected market (exact pm-AMM quote, fee included).
  const quote = useMemo(() => {
    if (!market || !policy || marginN <= 0) return null;
    try {
      const st = marketState(market);
      const p = st.price;
      // Size the cover so the 99c instant refund returns the whole margin.
      const target = Math.ceil((marginN * 1e6) / 0.99);
      let lo = 0, hi = target;
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        const q = quoteSwap(market, "usdcToYes", Math.floor(mid));
        if (q.out < target) lo = mid; else hi = mid;
      }
      // +1.5% so accrual between quote and swap can't leave the refund short of the margin.
      const cost = Math.ceil(hi * 1.015);
      const fair = touchProbability(spot, policy.strike, SIGMA, policy.endTs - now, policy.below);
      return { cost, price: p, fair, q: quoteSwap(market, "usdcToYes", cost) };
    } catch { return null; }
  }, [market, policy, marginN, spot, now]);

  // Anyone can latch: when the live print crosses the strike, this page sends record_touch itself.
  useEffect(() => {
    // Only crank covers this wallet holds; anyone else's keeper can crank the rest.
    if (!policy || policy.touched || policy.resolved || cranking.current || !spot || balances.sol < 0.001 || balances.yes <= 0n) return;
    const hit = policy.below ? spot <= policy.strike : spot >= policy.strike;
    if (!hit) return;
    cranking.current = true;
    sendWithBurner([ixRecordTouch(wallet.publicKey, new PublicKey(policy.market))], wallet)
      .then((sig) => { addReceipt("Price hit, recorded", sig); say("SOL touched your price. The hit is recorded on-chain, and your refund is ready."); refreshChain(); })
      .catch((e) => { console.warn("record_touch not accepted (someone else latched, or the print moved back):", e?.message ?? e); })
      .finally(() => { cranking.current = false; });
  }, [spot, policy, wallet, balances.sol, refreshChain]);

  async function insure() {
    if (!policy || !quote) return;
    setBusy("insure");
    try {
      const m = new PublicKey(policy.market);
      const auth = authorityPda();
      const user = wallet.publicKey;
      const pre = [
        ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
        ...[yesMint(m), PublicKey.findProgramAddressSync([Buffer.from("no_mint"), m.toBuffer()], PM_AMM_ID)[0], MINT]
          .map((mint) => createAssociatedTokenAccountIdempotentInstruction(user, getAssociatedTokenAddressSync(mint, user), user, mint)),
        createAssociatedTokenAccountIdempotentInstruction(user, getAssociatedTokenAddressSync(MINT, PROTOCOL_DAO, true), PROTOCOL_DAO, MINT),
        createAssociatedTokenAccountIdempotentInstruction(user, getAssociatedTokenAddressSync(MINT, auth, true), auth, MINT),
      ];
      const swap = await pm.ix.swap({
        signer: user, market: m, direction: "usdcToYes", amountIn: quote.cost, minOutput: minOutput(quote.q, 300),
        creatorAuthority: auth, collateralMint: MINT,
      });
      const sig = await sendWithBurner([...pre, swap], wallet);
      addReceipt("Cover bought", sig);
      say(`Covered. ${usd(marginN)} pays out if SOL touches ${usd(policy.strike)}.`);
      refreshChain();
    } catch (e: any) {
      say(e?.message?.slice(0, 160) ?? "Transaction failed", true);
    } finally { setBusy(null); }
  }

  async function faucet() {
    setBusy("faucet");
    try {
      const needsGas = balances.sol < 0.002;
      const sig = needsGas ? await faucetWithGas(wallet) : await sendWithBurner(ixsFaucet(wallet.publicKey), wallet);
      addReceipt(needsGas ? "Wallet set up" : "100 test USDC", sig);
      say(needsGas ? "Wallet ready: 100 test USDC, plus a little devnet SOL for fees." : "100 test USDC added to your devnet wallet.");
      refreshChain();
    } catch (e: any) {
      const dry = balances.sol < 0.002 && hasGas;
      say(dry ? `The shared gas key looks empty. Get devnet SOL for ${short(wallet.publicKey.toBase58())} at faucet.solana.com.` : e?.message?.slice(0, 160) ?? "Faucet failed", true);
    } finally { setBusy(null); }
  }

  async function refund() {
    if (!policy || balances.yes <= 0n) return;
    setBusy("refund");
    try {
      const sig = await sendWithBurner(ixsInstantRefund(wallet.publicKey, new PublicKey(policy.market), balances.yes), wallet);
      addReceipt("Refund paid", sig);
      say(`Refund paid: ${usd((Number(balances.yes) / 1e6) * 0.99)} back in your wallet.`);
      refreshChain();
    } catch (e: any) {
      say(e?.message?.slice(0, 160) ?? "Refund failed", true);
    } finally { setBusy(null); }
  }

  const covered = balances.yes > 0n;
  const touched = policy?.touched ?? false;

  return (
    <>
      <header className="wrap bar">
        <a className="mark" href="#top" aria-label="Wick Shield home">
          <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 4 L27 8.5 V16 C27 22.5 22 26.6 16 28.5 C10 26.6 5 22.5 5 16 V8.5 Z" fill="none" stroke="var(--shield)" strokeWidth="2.2" /><path d="M16 8.5 V23.5" stroke="var(--wick)" strokeWidth="2.4" strokeLinecap="round" /></svg>
          Wick Shield
        </a>
        <div className="bar-right">
          <span className="tag">Solana devnet</span>
          <span className="tag" title="Transactions are signed by an in-browser devnet key. Solflare works the same way on mainnet.">Devnet auto-signer</span>
          <a className="tag num" href={accountLink(wallet.publicKey.toBase58())} target="_blank" rel="noreferrer" title="Your devnet burner wallet">
            {short(wallet.publicKey.toBase58())}, {(Number(balances.usdc) / 1e6).toFixed(2)} USDC
          </a>
        </div>
      </header>

      <main id="top" className="wrap">
        <section className="hero">
          <div>
            <h1>Keep the perp. <span className="s">Insure</span> the <span className="w">wick</span>.</h1>
            <p>Pay about a dollar to cover your liquidation price for a week. If SOL touches it, even for a second, you get your margin back on the spot.</p>
            <div className="actions">
              <a className="btn" href="#position">Cover my position</a>
              <a className="btn ghost" href="#how">How it pays out</a>
            </div>
          </div>
          <div className="chart">
            <div className="chart-head">
              <div>
                <div className="faint">SOL / USD, Pyth on-chain</div>
                <div className="chart-price">{spot ? usd(spot, 3) : "…"}</div>
              </div>
              <div className="chart-meta num">
                {points.at(-1) ? `±${points.at(-1)!.conf.toFixed(3)}, published ${Math.max(0, now - (points.at(-1)!.pub ?? now))}s ago` : "reading the feed"}
              </div>
            </div>
            <PriceChart points={points} strike={policy?.strike} liq={liq} touched={touched} below={policy?.below ?? long} />
            <div className="legend">
              <span><i style={{ background: "var(--ink-2)" }} />Pyth price</span>
              {policy && <span><i style={{ background: "var(--wick)" }} />Cover price {usd(policy.strike, 3)}</span>}
              {touched && <span className="ok"><i style={{ background: "var(--shield)" }} />Price hit, recorded</span>}
            </div>
          </div>
        </section>

        <section id="position" className="section">
          <h2>Your position</h2>
          <p className="lead">Enter the perp you already hold on Phoenix. Wick Shield never touches it; it insures the price that would close it.</p>
          <div className="grid-2">
            <div className="panel">
              <div className="field">
                <label id="side-l">Side</label>
                <div className="seg" role="group" aria-labelledby="side-l">
                  <button aria-pressed={long} onClick={() => { setLong(true); setSelected(null); }}>Long</button>
                  <button aria-pressed={!long} onClick={() => { setLong(false); setSelected(null); }}>Short</button>
                </div>
              </div>
              <div className="field">
                <label htmlFor="entry">Entry price (USD)</label>
                <input id="entry" className="input" inputMode="decimal" value={entry} onChange={(e) => setEntry(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="lev">Leverage: <span className="num">{leverage}x</span></label>
                <input id="lev" type="range" min={2} max={20} value={leverage} onChange={(e) => setLeverage(Number(e.target.value))} />
              </div>
              <div className="field">
                <label htmlFor="margin">Margin (USDC)</label>
                <input id="margin" className="input" inputMode="decimal" value={margin} onChange={(e) => setMargin(e.target.value)} />
              </div>
            </div>
            <div className="panel">
              <dl className="kv">
                <dt>Notional</dt><dd>{usd(notional)}</dd>
                <dt>Liquidation price</dt><dd className="liq">{liq ? usd(liq, 3) : "…"}</dd>
                <dt>Distance from today's price</dt><dd>{liq && spot ? `${(((liq - spot) / spot) * 100).toFixed(2)}%` : "…"}</dd>
                <dt>Margin at risk</dt><dd>{usd(marginN)}</dd>
              </dl>
              <p className="note" style={{ marginTop: 18 }}>
                A stop just above liquidation still locks in most of your margin as a loss. Cover pays the margin back instead.
              </p>
            </div>
          </div>
        </section>

        <section className="section">
          <h2>Cover</h2>
          <p className="lead">Each cover is a yes/no market on PREDICT's pm-AMM: will SOL touch this price before the cover ends? Every YES share pays $1 if it does.</p>
          <div className="grid-2">
            <div className="panel">
              {open.length === 0 && <p className="muted">No open covers on this side right now. New strikes are listed every week.</p>}
              <ul className="covers">
                {open.slice(0, 5).map((p) => (
                  <li key={p.market}>
                    <button className="cover" aria-pressed={p.market === selected} onClick={() => setSelected(p.market)}>
                      <span className="strike">{p.below ? "≤" : "≥"} {usd(p.strike, 3)}</span>
                      <span className="num muted">{(touchProbability(spot, p.strike, SIGMA, p.endTs - now, p.below) * 100).toFixed(2)}% odds</span>
                      <span className="when">expires {new Date(p.endTs * 1000).toUTCString().slice(0, 3)} {new Date(p.endTs * 1000).toUTCString().slice(17, 22)} UTC</span>
                      <span className="when num">{short(p.market)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div className="panel">
              {policy && quote ? (
                <>
                  <dl className="kv">
                    <dt>Pays out if SOL touches</dt><dd className="liq">{usd(policy.strike, 3)}</dd>
                    <dt>Instant refund if hit</dt><dd className="ok">{usd(marginN)}</dd>
                    <dt>Cover ends in</dt><dd>{countdown}</dd>
                    <dt>Price per $1 of cover</dt><dd>{(quote.price * 100).toFixed(2)}¢{quote.price <= 0.0101 ? " (the market minimum)" : ""}</dd>
                    <dt>Chance SOL touches it</dt><dd>{(quote.fair * 100).toFixed(2)}%</dd>
                  </dl>
                  <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", margin: "22px 0 16px" }}>
                    <span className="muted">You pay</span>
                    <span className="big">{usd(quote.cost / 1e6)}</span>
                  </div>
                  <button className="btn" style={{ width: "100%" }} disabled={!!busy || balances.usdc < BigInt(quote.cost) || touched} onClick={insure}>
                    {busy === "insure" ? "Signing…" : covered ? "Add more cover" : `Insure for ${usd(quote.cost / 1e6)}`}
                  </button>
                  {balances.usdc < BigInt(quote.cost) && (
                    <div style={{ marginTop: 14 }}>
                      {balances.sol < 0.002 && !hasGas ? (
                        <p className="note">
                          This browser wallet needs a little devnet SOL for fees first. Paste <span className="num">{wallet.publicKey.toBase58()}</span> into{" "}
                          <a href="https://faucet.solana.com" target="_blank" rel="noreferrer">faucet.solana.com</a>, then come back.
                        </p>
                      ) : (
                        <button className="btn ghost" style={{ width: "100%" }} disabled={!!busy} onClick={faucet}>
                          {busy === "faucet" ? "Minting…" : "Get 100 test USDC"}
                        </button>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <p className="muted">Pick a cover to see the price.</p>
              )}
            </div>
          </div>
        </section>

        <section className="section">
          <h2>Live status</h2>
          <p className="lead">Pyth's on-chain SOL/USD print is checked every few seconds. Anyone can latch a touch; this page does it for you.</p>
          <div className="grid-2">
            <div className="panel status">
              <div className={`state ${touched ? "latched" : "armed"}`}>
                <svg viewBox="0 0 40 40" aria-hidden="true">
                  <path d="M20 4 L34 9.5 V19 C34 27 28 32.5 20 35.5 C12 32.5 6 27 6 19 V9.5 Z" fill={touched ? "var(--shield-soft)" : "none"} stroke={touched ? "var(--shield)" : "var(--ink-3)"} strokeWidth="2" />
                  {touched ? <path d="M13 20 L18 25 L27 15" fill="none" stroke="var(--shield)" strokeWidth="2.6" strokeLinecap="round" /> : <path d="M20 11 V28" stroke="var(--wick)" strokeWidth="2.4" strokeLinecap="round" />}
                </svg>
                {!policy ? "No cover selected" : touched ? "Price hit. Your refund is ready." : covered ? `Armed. Watching ${usd(policy.strike, 3)}.` : "Not covered yet"}
              </div>
              {policy && touched && (
                <dl className="kv">
                  <dt>Price at the hit</dt><dd>{usd(policy.touchPrice, 4)}</dd>
                  <dt>Pyth price time</dt><dd>{new Date(policy.touchPublishTime * 1000).toISOString().slice(11, 19)} UTC</dd>
                  <dt>Slot</dt><dd>{policy.touchSlot.toLocaleString("en-US")}</dd>
                </dl>
              )}
              <button className="btn" disabled={!touched || !covered || !!busy} onClick={refund}>
                {busy === "refund" ? "Paying…" : covered ? `Take refund: ${usd((Number(balances.yes) / 1e6) * 0.99)}` : "Take refund"}
              </button>
            </div>
            <div className="panel">
              <h3 style={{ margin: "0 0 12px", fontSize: "var(--step-1)", fontWeight: 600 }}>On-chain receipts</h3>
              {receipts.length === 0 && <p className="muted">Your transactions show up here with explorer links.</p>}
              <ul className="receipts">
                {receipts.map((r) => (
                  <li key={r.sig}><span>{r.label}</span><a className="num" href={explorer(r.sig)} target="_blank" rel="noreferrer">{short(r.sig)}</a></li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section id="how" className="section">
          <h2>How it pays out</h2>
          <div className="grid-2">
            <ol className="muted" style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 10 }}>
              <li>Our program owns every cover market, so no person decides who gets paid. Not even us.</li>
              <li>A hit only counts if Pyth's price is verified, falls inside your cover window, and is precise to within 0.5%. Anyone can report it.</li>
              <li>Once the hit is recorded, the vault buys your cover at 99¢ per $1, so you're paid right away instead of when the week ends.</li>
              <li>When the cover ends, the market pays YES if the price was hit, and NO if it wasn't.</li>
            </ol>
            <dl className="kv">
              <dt>Program</dt><dd><a href={accountLink(WICK_ID.toBase58())} target="_blank" rel="noreferrer">{short(WICK_ID.toBase58())}</a></dd>
              <dt>Market engine</dt><dd><a href={accountLink(PM_AMM_ID.toBase58())} target="_blank" rel="noreferrer">PREDICT pm-AMM</a></dd>
              <dt>Price source</dt><dd>Pyth SOL/USD push feed</dd>
              {policy && <><dt>This cover</dt><dd><a href={accountLink(policy.market)} target="_blank" rel="noreferrer">{short(policy.market)}</a></dd></>}
            </dl>
          </div>
        </section>
      </main>

      <footer className="wrap foot">
        <span>
          Wick Shield is a devnet prototype built for the Solana Perps and Prediction Markets hackathon. Test tokens only.{" "}
          <a href="https://github.com/psraghothamrao8/wick-shield" target="_blank" rel="noreferrer">Source on GitHub</a>,{" "}
          <a href="./video/" target="_blank" rel="noreferrer">the launch video</a>.
        </span>
        <span>This test wallet lives only in this browser. Don't send it real money.</span>
      </footer>

      {toast && <div className={`toast ${toast.err ? "err" : ""}`} role="status">{toast.text}</div>}
    </>
  );
}
