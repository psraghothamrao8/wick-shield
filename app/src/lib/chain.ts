import {
  Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction,
} from "@solana/spl-token";
import bs58 from "bs58";

export const RPC = import.meta.env.VITE_RPC_URL ?? "https://api.devnet.solana.com";
export const conn = new Connection(RPC, "confirmed");

export const WICK_ID = new PublicKey("FCrFPcFxRKqMrryVQwu8xyqTsXq5mzis9xEtPEcBhkz2");
export const PM_AMM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
export const SOL_USD_PRICE = new PublicKey("7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE");
export const MINT = new PublicKey(import.meta.env.VITE_MINT ?? "5yPtmtj1qxsCVzus51LADoNWdqhfV2QokRBcx3yBftr3");

const D = {
  record_touch: [121, 36, 62, 127, 192, 70, 235, 51],
  instant_refund: [211, 202, 103, 41, 183, 147, 59, 251],
  policy: [222, 135, 7, 163, 235, 177, 33, 68],
  faucet: [0, 98, 59, 30, 144, 142, 113, 12],
};

const u64 = (v: bigint) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(v); return b; };
const pda = (seeds: Buffer[], program = WICK_ID) => PublicKey.findProgramAddressSync(seeds, program)[0];
export const configPda = () => pda([Buffer.from("config"), MINT.toBuffer()]);
export const authorityPda = () => pda([Buffer.from("authority")]);
export const policyPda = (market: PublicKey) => pda([Buffer.from("policy"), market.toBuffer()]);
export const yesMint = (m: PublicKey) => pda([Buffer.from("yes_mint"), m.toBuffer()], PM_AMM_ID);

export interface Policy {
  address: string; market: string; yesMint: string; strike: number; below: boolean;
  startTs: number; endTs: number; touched: boolean; touchPrice: number; touchPublishTime: number;
  touchSlot: number; resolved: boolean;
}

export function decodePolicy(address: PublicKey, d: Buffer): Policy {
  let o = 8;
  const pk = () => { const v = new PublicKey(d.subarray(o, o + 32)).toBase58(); o += 32; return v; };
  const r64 = () => { const v = d.readBigInt64LE(o); o += 8; return v; };
  const rb = () => d[o++] === 1;
  const market = pk(), ym = pk(), strike = Number(r64()) / 1e8, below = rb();
  const startTs = Number(r64()), endTs = Number(r64()), touched = rb();
  const touchPrice = Number(r64()) / 1e8, touchPublishTime = Number(r64());
  const touchSlot = Number(d.readBigUInt64LE(o)); o += 8;
  const resolved = rb();
  return { address: address.toBase58(), market, yesMint: ym, strike, below, startTs, endTs, touched, touchPrice, touchPublishTime, touchSlot, resolved };
}

export async function fetchPolicies(): Promise<Policy[]> {
  const accs = await conn.getProgramAccounts(WICK_ID, {
    filters: [{ memcmp: { offset: 0, bytes: bs58.encode(Buffer.from(D.policy)) } }],
  });
  return accs.map((a) => decodePolicy(a.pubkey, a.account.data as Buffer)).sort((a, b) => b.startTs - a.startTs);
}

export interface PythPrice { price: number; conf: number; publishTime: number }
export function decodePyth(d: Buffer): PythPrice {
  const o = 41;
  const expo = d.readInt32LE(o + 48);
  const s = Math.pow(10, expo);
  return {
    price: Number(d.readBigInt64LE(o + 32)) * s,
    conf: Number(d.readBigUInt64LE(o + 40)) * s,
    publishTime: Number(d.readBigInt64LE(o + 52)),
  };
}
export async function fetchPrice(): Promise<PythPrice> {
  const acc = await conn.getAccountInfo(SOL_USD_PRICE);
  if (!acc) throw new Error("Pyth price account not found");
  return decodePyth(acc.data as Buffer);
}

const m = (pubkey: PublicKey, isWritable = false, isSigner = false) => ({ pubkey, isWritable, isSigner });

export function ixRecordTouch(cranker: PublicKey, market: PublicKey) {
  return new TransactionInstruction({
    programId: WICK_ID,
    keys: [m(cranker, false, true), m(policyPda(market), true), m(SOL_USD_PRICE)],
    data: Buffer.from(D.record_touch),
  });
}

export function ixsInstantRefund(user: PublicKey, market: PublicKey, amount: bigint) {
  const auth = authorityPda();
  const yes = yesMint(market);
  return [
    createAssociatedTokenAccountIdempotentInstruction(user, getAssociatedTokenAddressSync(yes, auth, true), auth, yes),
    createAssociatedTokenAccountIdempotentInstruction(user, getAssociatedTokenAddressSync(MINT, user), user, MINT),
    new TransactionInstruction({
      programId: WICK_ID,
      keys: [
        m(user, false, true), m(configPda()), m(policyPda(market)), m(auth),
        m(getAssociatedTokenAddressSync(yes, user), true), m(getAssociatedTokenAddressSync(yes, auth, true), true),
        m(getAssociatedTokenAddressSync(MINT, user), true), m(getAssociatedTokenAddressSync(MINT, auth, true), true),
        m(TOKEN_PROGRAM_ID),
      ],
      data: Buffer.concat([Buffer.from(D.instant_refund), u64(amount)]),
    }),
  ];
}

/** Devnet only: 100 test USDC from the program's faucet (the caller pays the fee in devnet SOL). */
export function ixsFaucet(user: PublicKey) {
  const ata = getAssociatedTokenAddressSync(MINT, user);
  return [
    createAssociatedTokenAccountIdempotentInstruction(user, ata, user, MINT),
    new TransactionInstruction({
      programId: WICK_ID,
      keys: [m(user, false, true), m(configPda()), m(MINT, true), m(pda([Buffer.from("faucet")])), m(ata, true), m(TOKEN_PROGRAM_ID)],
      data: Buffer.from(D.faucet),
    }),
  ];
}

export async function tokenBalance(owner: PublicKey, mint: PublicKey): Promise<bigint> {
  const ata = getAssociatedTokenAddressSync(mint, owner, true);
  const r = await conn.getTokenAccountBalance(ata).catch(() => null);
  return r ? BigInt(r.value.amount) : 0n;
}

export const explorer = (sig: string) => `https://solscan.io/tx/${sig}?cluster=devnet`;
export const accountLink = (a: string) => `https://solscan.io/account/${a}?cluster=devnet`;

/** Liquidation price of an isolated perp with a maintenance-margin ratio. */
export function liquidationPrice(entry: number, leverage: number, long: boolean, mmr = 0.025) {
  return long ? entry * (1 - (1 - mmr * leverage) / leverage) : entry * (1 + (1 - mmr * leverage) / leverage);
}

/** Fair one-touch probability (reflection principle) for a driftless log-price. */
export function touchProbability(spot: number, strike: number, sigma: number, seconds: number, below = true) {
  if (seconds <= 0) return below ? (spot <= strike ? 1 : 0) : (spot >= strike ? 1 : 0);
  const s = sigma * Math.sqrt(seconds / (365 * 24 * 3600));
  const x = below ? Math.log(strike / spot) : Math.log(spot / strike);
  return Math.min(1, 2 * normCdf(x / s));
}
export function normCdf(x: number) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return 0.5 * (1 + Math.sign(x) * y);
}

// ---------------------------------------------------------------- devnet burner wallet
// So a judge can try the whole flow in one tap without installing anything. Devnet only.
const BURNER_KEY = "wickshield.burner.v1";
export function burner(): Keypair {
  // Local recording only: a pre-funded devnet key from the git-ignored .env.local.
  const demo = import.meta.env.DEV ? import.meta.env.VITE_DEMO_KEY : undefined;
  if (demo) return Keypair.fromSecretKey(bs58.decode(demo));
  const saved = localStorage.getItem(BURNER_KEY);
  if (saved) return Keypair.fromSecretKey(bs58.decode(saved));
  const k = Keypair.generate();
  localStorage.setItem(BURNER_KEY, bs58.encode(k.secretKey));
  return k;
}

// Devnet only. The hosted build carries a public gas key so a fresh browser wallet can pay its first fees
// without a trip to a faucet. It holds devnet SOL and nothing else; once it runs dry the app points at faucet.solana.com.
const GAS_SECRET = import.meta.env.VITE_GAS_KEY as string | undefined;
const GAS = GAS_SECRET ? Keypair.fromSecretKey(bs58.decode(GAS_SECRET)) : null;
export const hasGas = GAS !== null;

/** First-run setup in one transaction: 0.02 devnet SOL for fees plus 100 test USDC, fee paid by the gas key. */
export async function faucetWithGas(user: Keypair) {
  if (!GAS) throw new Error("No gas key in this build");
  const tx = new Transaction().add(
    SystemProgram.transfer({ fromPubkey: GAS.publicKey, toPubkey: user.publicKey, lamports: 20_000_000 }),
    ...ixsFaucet(user.publicKey),
  );
  tx.feePayer = GAS.publicKey;
  tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
  tx.sign(GAS, user);
  const sig = await conn.sendRawTransaction(tx.serialize());
  await conn.confirmTransaction(sig, "confirmed");
  return sig;
}

export async function sendWithBurner(ixs: TransactionInstruction[], signer: Keypair) {
  const tx = new Transaction().add(...ixs);
  tx.feePayer = signer.publicKey;
  tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
  tx.sign(signer);
  const sig = await conn.sendRawTransaction(tx.serialize());
  await conn.confirmTransaction(sig, "confirmed");
  return sig;
}
