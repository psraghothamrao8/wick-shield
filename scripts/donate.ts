// Over-collateralise a pm-AMM market vault by a small amount (absorbs rounding in the solvency guard).
import fs from "fs"; import path from "path";
import { Connection, Keypair, PublicKey, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import * as ws from "./ws";
const conn = new Connection("https://api.devnet.solana.com", "confirmed");
const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path.join(__dirname, "../keys/deployer.json"), "utf8"))));
const mint = new PublicKey(JSON.parse(fs.readFileSync(path.join(__dirname, "../keys/state.json"), "utf8")).mint);
(async () => {
  const m = new PublicKey(process.argv[2]); const amt = BigInt(Math.round(Number(process.argv[3] ?? 1) * 1e6));
  const sig = await sendAndConfirmTransaction(conn, new Transaction().add(
    createTransferInstruction(getAssociatedTokenAddressSync(mint, admin.publicKey), ws.pm.vault(m), admin.publicKey, amt)), [admin]);
  console.log("donate:", sig);
})();
