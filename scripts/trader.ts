// Creates (once) and funds the demo trader key used by the recorded walkthrough.
import fs from "fs"; import path from "path";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import bs58 from "bs58";
const conn = new Connection("https://api.devnet.solana.com", "confirmed");
const root = path.join(__dirname, "..");
const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path.join(root, "keys/deployer.json"), "utf8"))));
const mint = new PublicKey(JSON.parse(fs.readFileSync(path.join(root, "keys/state.json"), "utf8")).mint);
const tp = path.join(root, "keys/trader.json");
if (!fs.existsSync(tp)) fs.writeFileSync(tp, JSON.stringify(Array.from(Keypair.generate().secretKey)));
const trader = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(tp, "utf8"))));
fs.writeFileSync(path.join(root, "keys/trader.bs58"), bs58.encode(trader.secretKey));
(async () => {
  const ata = getAssociatedTokenAddressSync(mint, trader.publicKey);
  const sig = await sendAndConfirmTransaction(conn, new Transaction().add(
    SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: trader.publicKey, lamports: 0.3e9 }),
    createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, ata, trader.publicKey, mint),
    createTransferInstruction(getAssociatedTokenAddressSync(mint, admin.publicKey), ata, admin.publicKey, BigInt(Number(process.argv[2] ?? 200) * 1e6)),
  ), [admin]);
  console.log("trader", trader.publicKey.toBase58(), "funded", sig);
})();
