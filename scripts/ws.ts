// Minimal client for the wick_shield program + the bits of pm-AMM it needs.
// Hand-rolled on purpose: no IDL fetch, no codegen step, easy to read in one go.
import { createHash } from "crypto";
import {
  Connection, PublicKey, SystemProgram, SYSVAR_RENT_PUBKEY, TransactionInstruction,
} from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";

export const WICK_ID = new PublicKey("FCrFPcFxRKqMrryVQwu8xyqTsXq5mzis9xEtPEcBhkz2");
export const PM_AMM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
export const METAPLEX_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
export const PYTH_RECEIVER_ID = new PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
/** Pyth sponsored SOL/USD push feed (same address on devnet and mainnet). */
export const SOL_USD_PRICE = new PublicKey("7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE");
export const PM_AMM_DAO = new PublicKey("4qXyczAr5DuBVaHUwmZT5Xt6hgQ6RwqBYcFGtrv8QEph");

const disc = (ns: string, name: string) => createHash("sha256").update(`${ns}:${name}`).digest().subarray(0, 8);
const ixDisc = (name: string) => disc("global", name);

const u64 = (v: bigint | number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); return b; };
const i64 = (v: bigint | number) => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(v)); return b; };
const u16 = (v: number) => { const b = Buffer.alloc(2); b.writeUInt16LE(v); return b; };
const str = (s: string) => { const d = Buffer.from(s, "utf8"); const l = Buffer.alloc(4); l.writeUInt32LE(d.length); return Buffer.concat([l, d]); };

export const pda = (seeds: (Buffer | Uint8Array)[], program = WICK_ID) => PublicKey.findProgramAddressSync(seeds, program)[0];
export const configPda = (mint: PublicKey) => pda([Buffer.from("config"), mint.toBuffer()]);
export const authorityPda = () => pda([Buffer.from("authority")]);
export const policyPda = (market: PublicKey) => pda([Buffer.from("policy"), market.toBuffer()]);

export const pm = {
  market: (id: bigint | number) => pda([Buffer.from("market"), u64(id)], PM_AMM_ID),
  yesMint: (m: PublicKey) => pda([Buffer.from("yes_mint"), m.toBuffer()], PM_AMM_ID),
  noMint: (m: PublicKey) => pda([Buffer.from("no_mint"), m.toBuffer()], PM_AMM_ID),
  vault: (m: PublicKey) => pda([Buffer.from("vault"), m.toBuffer()], PM_AMM_ID),
  lp: (m: PublicKey, owner: PublicKey) => pda([Buffer.from("lp"), m.toBuffer(), owner.toBuffer()], PM_AMM_ID),
  metadata: (mint: PublicKey) => pda([Buffer.from("metadata"), METAPLEX_ID.toBuffer(), mint.toBuffer()], METAPLEX_ID),
};

const meta = (pubkey: PublicKey, isWritable = false, isSigner = false) => ({ pubkey, isWritable, isSigner });

export function ixInitialize(admin: PublicKey, mint: PublicKey) {
  return new TransactionInstruction({
    programId: WICK_ID,
    keys: [meta(admin, true, true), meta(configPda(mint), true), meta(authorityPda()), meta(mint), meta(SystemProgram.programId)],
    data: ixDisc("initialize"),
  });
}

export function ixCreateTouchMarket(p: {
  admin: PublicKey; mint: PublicKey; marketId: bigint; endTs: number; name: string;
  initialPriceBps: number; strike: bigint; below: boolean;
}) {
  const market = pm.market(p.marketId);
  const yes = pm.yesMint(market), no = pm.noMint(market);
  return {
    market,
    ix: new TransactionInstruction({
      programId: WICK_ID,
      keys: [
        meta(p.admin, true, true), meta(configPda(p.mint), true), meta(authorityPda(), true),
        meta(policyPda(market), true), meta(market, true), meta(p.mint), meta(yes, true), meta(no, true),
        meta(pm.vault(market), true), meta(pm.metadata(yes), true), meta(pm.metadata(no), true),
        meta(METAPLEX_ID), meta(PM_AMM_ID), meta(SystemProgram.programId), meta(TOKEN_PROGRAM_ID), meta(SYSVAR_RENT_PUBKEY),
      ],
      data: Buffer.concat([
        ixDisc("create_touch_market"), u64(p.marketId), i64(p.endTs), str(p.name), u16(p.initialPriceBps),
        i64(p.strike), Buffer.from([p.below ? 1 : 0]),
      ]),
    }),
  };
}

export function ixSeedLiquidity(admin: PublicKey, mint: PublicKey, market: PublicKey, amount: bigint) {
  const auth = authorityPda();
  return new TransactionInstruction({
    programId: WICK_ID,
    keys: [
      meta(admin, false, true), meta(configPda(mint)), meta(auth, true), meta(market, true), meta(mint),
      meta(pm.vault(market), true), meta(getAssociatedTokenAddressSync(mint, auth, true), true),
      meta(pm.lp(market, auth), true), meta(PM_AMM_ID), meta(SystemProgram.programId), meta(TOKEN_PROGRAM_ID),
    ],
    data: Buffer.concat([ixDisc("seed_liquidity"), u64(amount)]),
  });
}

export function ixRecordTouch(cranker: PublicKey, market: PublicKey, priceUpdate = SOL_USD_PRICE) {
  return new TransactionInstruction({
    programId: WICK_ID,
    keys: [meta(cranker, false, true), meta(policyPda(market), true), meta(priceUpdate)],
    data: ixDisc("record_touch"),
  });
}

export function ixInstantRefund(user: PublicKey, mint: PublicKey, market: PublicKey, amount: bigint) {
  const auth = authorityPda();
  const yes = pm.yesMint(market);
  return new TransactionInstruction({
    programId: WICK_ID,
    keys: [
      meta(user, false, true), meta(configPda(mint)), meta(policyPda(market)), meta(auth),
      meta(getAssociatedTokenAddressSync(yes, user), true), meta(getAssociatedTokenAddressSync(yes, auth, true), true),
      meta(getAssociatedTokenAddressSync(mint, user), true), meta(getAssociatedTokenAddressSync(mint, auth, true), true),
      meta(TOKEN_PROGRAM_ID),
    ],
    data: Buffer.concat([ixDisc("instant_refund"), u64(amount)]),
  });
}

export function ixResolve(caller: PublicKey, mint: PublicKey, market: PublicKey, priceUpdate = SOL_USD_PRICE) {
  return new TransactionInstruction({
    programId: WICK_ID,
    keys: [
      meta(caller, false, true), meta(configPda(mint)), meta(policyPda(market), true), meta(authorityPda()),
      meta(market, true), meta(priceUpdate), meta(PM_AMM_ID),
    ],
    data: ixDisc("resolve"),
  });
}

export function ixVaultClaim(caller: PublicKey, mint: PublicKey, market: PublicKey) {
  const auth = authorityPda();
  const yes = pm.yesMint(market), no = pm.noMint(market);
  return new TransactionInstruction({
    programId: WICK_ID,
    keys: [
      meta(caller, false, true), meta(configPda(mint)), meta(auth, true), meta(market), meta(mint),
      meta(yes, true), meta(no, true), meta(pm.vault(market), true),
      meta(getAssociatedTokenAddressSync(yes, auth, true), true), meta(getAssociatedTokenAddressSync(no, auth, true), true),
      meta(getAssociatedTokenAddressSync(mint, auth, true), true), meta(PM_AMM_ID), meta(TOKEN_PROGRAM_ID),
    ],
    data: ixDisc("vault_claim"),
  });
}

// ---------------------------------------------------------------- decoders

export interface Policy {
  address: PublicKey; market: PublicKey; yesMint: PublicKey; strike: bigint; below: boolean;
  startTs: number; endTs: number; touched: boolean; touchPrice: bigint; touchPublishTime: number;
  touchSlot: bigint; resolved: boolean;
}
export const POLICY_DISC = disc("account", "Policy");

export function decodePolicy(address: PublicKey, d: Buffer): Policy {
  let o = 8;
  const pk = () => { const v = new PublicKey(d.subarray(o, o + 32)); o += 32; return v; };
  const r64 = () => { const v = d.readBigInt64LE(o); o += 8; return v; };
  const ru64 = () => { const v = d.readBigUInt64LE(o); o += 8; return v; };
  const rb = () => d[o++] === 1;
  const market = pk(), yesMint = pk(), strike = r64(), below = rb(), startTs = Number(r64()), endTs = Number(r64());
  const touched = rb(), touchPrice = r64(), touchPublishTime = Number(r64()), touchSlot = ru64(), resolved = rb();
  return { address, market, yesMint, strike, below, startTs, endTs, touched, touchPrice, touchPublishTime, touchSlot, resolved };
}

export async function fetchPolicies(conn: Connection): Promise<Policy[]> {
  const accs = await conn.getProgramAccounts(WICK_ID, {
    filters: [{ memcmp: { offset: 0, bytes: require("bs58").encode(POLICY_DISC) } }],
  });
  return accs.map((a) => decodePolicy(a.pubkey, a.account.data as Buffer));
}

/** Decodes Pyth PriceUpdateV2 (Full verification). Returns price in USD. */
export function decodePyth(d: Buffer) {
  if (d[40] !== 1) throw new Error("not fully verified");
  const o = 41;
  const price = d.readBigInt64LE(o + 32), conf = d.readBigUInt64LE(o + 40), expo = d.readInt32LE(o + 48);
  const publishTime = Number(d.readBigInt64LE(o + 52));
  const scale = Math.pow(10, expo);
  return { raw: price, price: Number(price) * scale, conf: Number(conf) * scale, expo, publishTime };
}

/** pm-AMM touch price seed: reflection principle 2·Φ(ln(K/S)/(σ√τ)) for a down-touch. */
export function touchProbability(spot: number, strike: number, sigmaAnnual: number, seconds: number, below = true) {
  const s = sigmaAnnual * Math.sqrt(seconds / (365 * 24 * 3600));
  const x = below ? Math.log(strike / spot) : Math.log(spot / strike);
  return Math.min(1, 2 * normCdf(x / s));
}
export function normCdf(x: number) {
  // Abramowitz–Stegun 7.1.26
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return 0.5 * (1 + Math.sign(x) * y);
}
