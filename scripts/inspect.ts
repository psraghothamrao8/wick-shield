import { Connection, PublicKey } from "@solana/web3.js";
import { PmAmmClient } from "@pm-amm/sdk";
import * as ws from "./ws";
const conn = new Connection("https://api.devnet.solana.com", "confirmed");
(async () => {
  const m = new PublicKey(process.argv[2]);
  const mint = new PublicKey(require("../keys/state.json").mint);
  const c = PmAmmClient.readOnly(conn, ws.PM_AMM_ID, mint);
  const a: any = await c.fetchMarket(m);
  const vault = await conn.getTokenAccountBalance(ws.pm.vault(m));
  const ys = await conn.getTokenSupply(ws.pm.yesMint(m)); const ns = await conn.getTokenSupply(ws.pm.noMint(m));
  const fx = (v: any) => (typeof v === "object" && v?.toString ? v.toString() : v);
  console.log({ vault: vault.value.amount, yesSupply: ys.value.amount, noSupply: ns.value.amount,
    keys: Object.keys(a), lZero: fx(a.lZero), reserveYes: fx(a.reserveYes), reserveNo: fx(a.reserveNo),
    excessYes: fx(a.unclaimedExcessYes), excessNo: fx(a.unclaimedExcessNo), lastAccrual: fx(a.lastAccrualTs), start: fx(a.startTs), end: fx(a.endTs), price: a.initialPriceBps });
})();
