// Permissionless keeper: watches Pyth's on-chain SOL/USD and latches any open cover whose strike was touched.
// Then, after expiry, resolves markets. Anyone can run this; it holds no special authority.
import fs from "fs"; import path from "path";
import { ComputeBudgetProgram, Connection, Keypair, PublicKey, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import * as ws from "./ws";
const conn = new Connection(process.env.RPC_URL ?? "https://api.devnet.solana.com", "confirmed");
const me = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path.join(__dirname, "../keys/deployer.json"), "utf8"))));
const mint = new PublicKey(JSON.parse(fs.readFileSync(path.join(__dirname, "../keys/state.json"), "utf8")).mint);
const once = process.argv.includes("--until-touch");
const only = process.argv.slice(2).find((a) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a));
const send = (ix: any) => sendAndConfirmTransaction(conn, new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }), ix), [me]);
(async () => {
  for (;;) {
    try {
      const acc = await conn.getAccountInfo(ws.SOL_USD_PRICE);
      const p = ws.decodePyth(acc!.data as Buffer);
      const now = Math.floor(Date.now() / 1000);
      const ps = (await ws.fetchPolicies(conn)).filter((x) => !x.resolved && (!only || x.market.toBase58() === only));
      for (const x of ps) {
        const hit = x.below ? p.raw <= x.strike : p.raw >= x.strike;
        const okConf = p.conf / p.price <= 0.005;
        if (!x.touched && hit && okConf && p.publishTime >= x.startTs && p.publishTime <= x.endTs) {
          const sig = await send(ws.ixRecordTouch(me.publicKey, x.market));
          console.log(new Date().toISOString(), "TOUCH", x.market.toBase58(), "price", p.price, "strike", Number(x.strike) / 1e8, sig);
          if (once) return;
        } else if (now >= x.endTs + 60 && p.publishTime >= x.endTs) {
          const sig = await send(ws.ixResolve(me.publicKey, mint, x.market));
          console.log(new Date().toISOString(), "RESOLVE", x.market.toBase58(), x.touched ? "YES" : "NO", sig);
        }
      }
      process.stdout.write(`\r${new Date().toISOString().slice(11, 19)} SOL ${p.price.toFixed(4)} open ${ps.length}   `);
    } catch (e: any) { console.log("\nkeeper:", String(e?.message ?? e).slice(0, 140)); }
    await new Promise((r) => setTimeout(r, 2000));
  }
})();
