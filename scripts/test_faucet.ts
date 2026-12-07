import fs from "fs"; import path from "path";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import * as ws from "./ws";
const conn = new Connection("https://api.devnet.solana.com", "confirmed");
const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path.join(__dirname, "../keys/deployer.json"), "utf8"))));
const mint = new PublicKey(JSON.parse(fs.readFileSync(path.join(__dirname, "../keys/state.json"), "utf8")).mint);
(async () => {
  const u = Keypair.generate();
  await sendAndConfirmTransaction(conn, new Transaction().add(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: u.publicKey, lamports: 0.01e9 })), [admin]);
  const ata = getAssociatedTokenAddressSync(mint, u.publicKey);
  const ix = new TransactionInstruction({ programId: ws.WICK_ID, data: Buffer.from([0, 98, 59, 30, 144, 142, 113, 12]),
    keys: [{ pubkey: u.publicKey, isSigner: true, isWritable: false }, { pubkey: ws.configPda(mint), isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: true }, { pubkey: ws.pda([Buffer.from("faucet")]), isSigner: false, isWritable: false },
      { pubkey: ata, isSigner: false, isWritable: true }, { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false }] });
  const sig = await sendAndConfirmTransaction(conn, new Transaction().add(createAssociatedTokenAccountIdempotentInstruction(u.publicKey, ata, u.publicKey, mint), ix), [u]);
  console.log("faucet ok", sig, (await conn.getTokenAccountBalance(ata)).value.uiAmountString, "test USDC");
})().catch((e) => { console.error(e?.logs ?? e); process.exit(1); });
