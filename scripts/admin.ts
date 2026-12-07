// Devnet operator script for Wick Shield.
//   npx tsx admin.ts <command> [args]
// Commands: mint | init | fund | create <bpsOffset> <minutes> [above] | seed <market> <usdc>
//           buy <market> <usdc> | touch <market> | refund <market> | resolve <market> | claim <market>
//           status | price
import fs from "fs";
import path from "path";
import {
  Connection, Keypair, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction, TransactionInstruction,
} from "@solana/web3.js";
import {
  createMint, getOrCreateAssociatedTokenAccount, mintTo, getAssociatedTokenAddressSync,
  createAssociatedTokenAccountIdempotentInstruction, getAccount,
} from "@solana/spl-token";
import * as ws from "./ws";

const RPC = process.env.RPC_URL ?? "https://api.devnet.solana.com";
const conn = new Connection(RPC, "confirmed");
const root = path.resolve(__dirname, "..");
const load = (f: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path.join(root, f), "utf8"))));
const admin = load("keys/deployer.json");
const statePath = path.join(root, "keys/state.json");
const state: Record<string, any> = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, "utf8")) : {};
const save = () => fs.writeFileSync(statePath, JSON.stringify(state, null, 2));
const mintPk = () => new PublicKey(process.env.MINT ?? state.mint);
const log = (...a: any[]) => console.log(...a);
const link = (sig: string) => `https://solscan.io/tx/${sig}?cluster=devnet`;

async function send(ixs: TransactionInstruction[], signers: Keypair[] = [admin], label = "tx") {
  const { ComputeBudgetProgram } = await import("@solana/web3.js");
  const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 1_000_000 }), ...ixs);
  const sig = await sendAndConfirmTransaction(conn, tx, signers, { commitment: "confirmed" });
  log(`${label}: ${link(sig)}`);
  state.receipts = [...(state.receipts ?? []), { label, sig, at: new Date().toISOString() }];
  save();
  return sig;
}

async function price() {
  const acc = await conn.getAccountInfo(ws.SOL_USD_PRICE);
  if (!acc) throw new Error("Pyth account missing");
  return ws.decodePyth(acc.data as Buffer);
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  switch (cmd) {
    case "mint": {
      // A devnet stand-in for USDC, used only when PREDICT's mUSDC faucet is capped.
      const mint = await createMint(conn, admin, admin.publicKey, null, 6);
      const ata = await getOrCreateAssociatedTokenAccount(conn, admin, mint, admin.publicKey);
      await mintTo(conn, admin, mint, ata.address, admin, 1_000_000n * 1_000_000n);
      state.mint = mint.toBase58(); save();
      log("test USDC mint", mint.toBase58());
      break;
    }
    case "init": {
      await send([ws.ixInitialize(admin.publicKey, mintPk())], [admin], "initialize");
      break;
    }
    case "fund": {
      const auth = ws.authorityPda();
      const mint = mintPk();
      const authUsdc = getAssociatedTokenAddressSync(mint, auth, true);
      const adminUsdc = getAssociatedTokenAddressSync(mint, admin.publicKey);
      const { createTransferInstruction } = await import("@solana/spl-token");
      await send([
        SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: auth, lamports: Number(args[0] ?? 0.5) * 1e9 }),
        createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, authUsdc, auth, mint),
        createTransferInstruction(adminUsdc, authUsdc, admin.publicKey, BigInt(Number(args[1] ?? 5000) * 1e6)),
      ], [admin], "fund authority");
      break;
    }
    case "create": {
      // strike = spot ∓ offset (bps); window in minutes; default is a down-touch (long cover)
      const offBps = Number(args[0] ?? 4);
      const minutes = Number(args[1] ?? 10);
      const below = args[2] !== "above";
      const p = await price();
      const f = BigInt(Math.round((below ? 1 - offBps / 10_000 : 1 + offBps / 10_000) * 1e9));
      const strikeRaw = (p.raw * f) / 1_000_000_000n;
      const strike = Number(strikeRaw) * Math.pow(10, p.expo);
      const now = Math.floor(Date.now() / 1000);
      const endTs = now + minutes * 60;
      const prob = ws.touchProbability(p.price, strike, Number(process.env.SIGMA ?? 0.6), endTs - now, below);
      const bps = process.env.BPS ? Number(process.env.BPS) : Math.max(100, Math.min(9900, Math.round(prob * 10_000)));
      const marketId = BigInt(Math.floor(Math.random() * 2 ** 40));
      const name = `SOL ${below ? "<=" : ">="} ${strike.toFixed(2)} touch`;
      const { market, ix } = ws.ixCreateTouchMarket({
        admin: admin.publicKey, mint: mintPk(), marketId, endTs, name, initialPriceBps: bps, strike: strikeRaw, below,
      });
      await send([ix], [admin], "create touch market");
      state.markets = [...(state.markets ?? []), { market: market.toBase58(), marketId: marketId.toString(), strike, below, endTs, bps }];
      save();
      log({ market: market.toBase58(), spot: p.price, strike, below, endTs, seedBps: bps });
      break;
    }
    case "seed": {
      const market = new PublicKey(args[0]);
      await send([ws.ixSeedLiquidity(admin.publicKey, mintPk(), market, BigInt(Number(args[1] ?? 200) * 1e6))], [admin], "seed liquidity");
      break;
    }
    case "buy": {
      // Buys YES (the cover) as the demo trader using the pm-AMM SDK.
      const market = new PublicKey(args[0]);
      const trader = fs.existsSync(path.join(root, "keys/trader.json")) ? load("keys/trader.json") : admin;
      const { AnchorProvider, Wallet } = await import("@anchor-lang/core");
      const { PmAmmClient } = await import("@pm-amm/sdk");
      const provider = new AnchorProvider(conn, new Wallet(trader), { commitment: "confirmed" });
      const client = PmAmmClient.fromProvider(provider, ws.PM_AMM_ID, mintPk());
      const sig = await client.send.swap(market, "usdcToYes" as any, Number(args[1] ?? 1) * 1e6, 0);
      log(`buy cover: ${link(sig)}`);
      state.receipts = [...(state.receipts ?? []), { label: "buy cover", sig, at: new Date().toISOString() }]; save();
      break;
    }
    case "touch": {
      const market = new PublicKey(args[0]);
      await send([ws.ixRecordTouch(admin.publicKey, market)], [admin], "record touch");
      break;
    }
    case "refund": {
      const market = new PublicKey(args[0]);
      const trader = fs.existsSync(path.join(root, "keys/trader.json")) ? load("keys/trader.json") : admin;
      const yes = ws.pm.yesMint(market);
      const traderYes = getAssociatedTokenAddressSync(yes, trader.publicKey);
      const bal = (await getAccount(conn, traderYes)).amount;
      const auth = ws.authorityPda();
      await send([
        createAssociatedTokenAccountIdempotentInstruction(trader.publicKey, getAssociatedTokenAddressSync(yes, auth, true), auth, yes),
        ws.ixInstantRefund(trader.publicKey, mintPk(), market, bal),
      ], [trader], "instant refund");
      break;
    }
    case "resolve": {
      await send([ws.ixResolve(admin.publicKey, mintPk(), new PublicKey(args[0]))], [admin], "resolve");
      break;
    }
    case "claim": {
      const market = new PublicKey(args[0]);
      const auth = ws.authorityPda();
      const yes = ws.pm.yesMint(market), no = ws.pm.noMint(market);
      await send([
        createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, getAssociatedTokenAddressSync(yes, auth, true), auth, yes),
        createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, getAssociatedTokenAddressSync(no, auth, true), auth, no),
        ws.ixVaultClaim(admin.publicKey, mintPk(), market),
      ], [admin], "vault claim");
      break;
    }
    case "faucet-authority": {
      // Hands the devnet test mint's authority to the program's ["faucet"] PDA.
      const { createSetAuthorityInstruction, AuthorityType } = await import("@solana/spl-token");
      const faucetPda = ws.pda([Buffer.from("faucet")]);
      await send([createSetAuthorityInstruction(mintPk(), admin.publicKey, AuthorityType.MintTokens, faucetPda)], [admin], "mint authority -> faucet PDA");
      log("faucet PDA", faucetPda.toBase58());
      break;
    }
    case "status": {
      const ps = await ws.fetchPolicies(conn);
      const p = await price();
      log(`SOL/USD ${p.price.toFixed(4)} ±${p.conf.toFixed(4)} (${Math.floor(Date.now() / 1000) - p.publishTime}s old)`);
      for (const x of ps) log(x.market.toBase58(), { strike: Number(x.strike) / 1e8, below: x.below, endTs: x.endTs, touched: x.touched, resolved: x.resolved });
      break;
    }
    case "price": {
      log(await price());
      break;
    }
    default:
      log("usage: admin.ts mint|init|fund|create|seed|buy|touch|refund|resolve|claim|status|price");
  }
}

main().catch((e) => { console.error(e?.logs ?? e); process.exit(1); });
