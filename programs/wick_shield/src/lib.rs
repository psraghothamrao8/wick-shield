//! Wick Shield — liquidation-price insurance on top of PREDICT's pm-AMM.
//!
//! The program owns every insurance market it creates: a SOL-funded PDA is the
//! pm-AMM market authority, so nobody (not even us) can resolve a market by hand.
//! Anyone can call `record_touch` when Pyth's on-chain SOL/USD update shows the
//! price at or through the strike. Once a touch is latched the protocol vault
//! buys YES back at 99c so the trader is paid immediately; the market itself is
//! resolved after expiry, because pm-AMM only allows resolution after `end_ts`.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::solana_program::program::invoke_signed;
use anchor_spl::token::{self, MintTo, Token, TokenAccount, Transfer};

declare_id!("FCrFPcFxRKqMrryVQwu8xyqTsXq5mzis9xEtPEcBhkz2");

pub const PM_AMM_ID: Pubkey = pubkey!("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
pub const PYTH_RECEIVER_ID: Pubkey = pubkey!("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
/// Pyth SOL/USD feed id.
pub const SOL_USD_FEED: [u8; 32] = [
    0xef, 0x0d, 0x8b, 0x6f, 0xda, 0x2c, 0xeb, 0xa4, 0x1d, 0xa1, 0x5d, 0x40, 0x95, 0xd1, 0xda, 0x39,
    0x2a, 0x0d, 0x2f, 0x8e, 0xd0, 0xc6, 0xc7, 0xbc, 0x0f, 0x4c, 0xfa, 0xc8, 0xc2, 0x80, 0xb5, 0x6d,
];

pub const AUTHORITY_SEED: &[u8] = b"authority";
pub const POLICY_SEED: &[u8] = b"policy";
pub const CONFIG_SEED: &[u8] = b"config";
pub const FAUCET_SEED: &[u8] = b"faucet";
/// Devnet only: test USDC handed out per faucet call (6 decimals).
pub const FAUCET_AMOUNT: u64 = 100_000_000;

/// conf / |price| must be at most 0.5 % for a print to count.
pub const MAX_CONF_BPS: u64 = 50;
/// Latched YES is bought back at 99c.
pub const REFUND_BPS: u64 = 9_900;

// pm-AMM instruction discriminators (from the published IDL).
const IX_INITIALIZE_MARKET: [u8; 8] = [35, 35, 189, 193, 155, 48, 170, 203];
const IX_DEPOSIT_LIQUIDITY: [u8; 8] = [245, 99, 59, 25, 151, 71, 233, 249];
const IX_RESOLVE_MARKET: [u8; 8] = [155, 23, 80, 173, 46, 74, 23, 239];
const IX_CLAIM_WINNINGS: [u8; 8] = [161, 215, 24, 59, 14, 236, 242, 221];

// Offsets inside pm-AMM's `Market` account (8-byte discriminator first).
const MARKET_AUTHORITY_OFFSET: usize = 8;

#[program]
pub mod wick_shield {
    use super::*;

    /// One-time setup: records the admin and the collateral mint (mUSDC on devnet).
    pub fn initialize(ctx: Context<Initialize>) -> Result<()> {
        let cfg = &mut ctx.accounts.config;
        cfg.admin = ctx.accounts.admin.key();
        cfg.collateral_mint = ctx.accounts.collateral_mint.key();
        cfg.authority_bump = ctx.bumps.authority;
        cfg.bump = ctx.bumps.config;
        cfg.markets_created = 0;
        Ok(())
    }

    /// Creates a one-touch pm-AMM market owned by the program and its policy record.
    /// `strike` is in Pyth units (expo -8). `below = true` means "SOL trades at or below strike".
    pub fn create_touch_market(
        ctx: Context<CreateTouchMarket>,
        market_id: u64,
        end_ts: i64,
        name: String,
        initial_price_bps: u16,
        strike: i64,
        below: bool,
    ) -> Result<()> {
        require_keys_eq!(ctx.accounts.admin.key(), ctx.accounts.config.admin, WickError::Unauthorized);
        require!(strike > 0, WickError::BadStrike);

        let mut data = IX_INITIALIZE_MARKET.to_vec();
        data.extend_from_slice(&market_id.to_le_bytes());
        data.extend_from_slice(&end_ts.to_le_bytes());
        data.extend_from_slice(&(name.len() as u32).to_le_bytes());
        data.extend_from_slice(name.as_bytes());
        data.extend_from_slice(&initial_price_bps.to_le_bytes());

        let a = &ctx.accounts;
        let ix = Instruction {
            program_id: PM_AMM_ID,
            accounts: vec![
                AccountMeta::new(a.authority.key(), true),
                AccountMeta::new(a.market.key(), false),
                AccountMeta::new_readonly(a.collateral_mint.key(), false),
                AccountMeta::new(a.yes_mint.key(), false),
                AccountMeta::new(a.no_mint.key(), false),
                AccountMeta::new(a.market_vault.key(), false),
                AccountMeta::new(a.yes_metadata.key(), false),
                AccountMeta::new(a.no_metadata.key(), false),
                AccountMeta::new_readonly(a.token_metadata_program.key(), false),
                AccountMeta::new_readonly(a.system_program.key(), false),
                AccountMeta::new_readonly(a.token_program.key(), false),
                AccountMeta::new_readonly(a.rent.key(), false),
            ],
            data,
        };
        let seeds: &[&[u8]] = &[AUTHORITY_SEED, &[a.config.authority_bump]];
        invoke_signed(
            &ix,
            &[
                a.authority.to_account_info(),
                a.market.to_account_info(),
                a.collateral_mint.to_account_info(),
                a.yes_mint.to_account_info(),
                a.no_mint.to_account_info(),
                a.market_vault.to_account_info(),
                a.yes_metadata.to_account_info(),
                a.no_metadata.to_account_info(),
                a.token_metadata_program.to_account_info(),
                a.system_program.to_account_info(),
                a.token_program.to_account_info(),
                a.rent.to_account_info(),
                a.pm_amm_program.to_account_info(),
            ],
            &[seeds],
        )?;

        let now = Clock::get()?.unix_timestamp;
        let policy = &mut ctx.accounts.policy;
        policy.market = ctx.accounts.market.key();
        policy.yes_mint = ctx.accounts.yes_mint.key();
        policy.strike = strike;
        policy.below = below;
        policy.start_ts = now;
        policy.end_ts = end_ts;
        policy.touched = false;
        policy.touch_price = 0;
        policy.touch_publish_time = 0;
        policy.touch_slot = 0;
        policy.resolved = false;
        policy.bump = ctx.bumps.policy;

        let cfg = &mut ctx.accounts.config;
        cfg.markets_created = cfg.markets_created.saturating_add(1);

        emit!(MarketCreated { market: policy.market, strike, below, end_ts });
        Ok(())
    }

    /// Moves collateral held by the program authority into the market as liquidity.
    pub fn seed_liquidity(ctx: Context<SeedLiquidity>, amount: u64) -> Result<()> {
        require_keys_eq!(ctx.accounts.admin.key(), ctx.accounts.config.admin, WickError::Unauthorized);
        let a = &ctx.accounts;
        let mut data = IX_DEPOSIT_LIQUIDITY.to_vec();
        data.extend_from_slice(&amount.to_le_bytes());
        let ix = Instruction {
            program_id: PM_AMM_ID,
            accounts: vec![
                AccountMeta::new(a.authority.key(), true),
                AccountMeta::new(a.market.key(), false),
                AccountMeta::new_readonly(a.collateral_mint.key(), false),
                AccountMeta::new(a.market_vault.key(), false),
                AccountMeta::new(a.authority_usdc.key(), false),
                AccountMeta::new(a.lp_position.key(), false),
                AccountMeta::new_readonly(a.system_program.key(), false),
                AccountMeta::new_readonly(a.token_program.key(), false),
            ],
            data,
        };
        let seeds: &[&[u8]] = &[AUTHORITY_SEED, &[a.config.authority_bump]];
        invoke_signed(
            &ix,
            &[
                a.authority.to_account_info(),
                a.market.to_account_info(),
                a.collateral_mint.to_account_info(),
                a.market_vault.to_account_info(),
                a.authority_usdc.to_account_info(),
                a.lp_position.to_account_info(),
                a.system_program.to_account_info(),
                a.token_program.to_account_info(),
                a.pm_amm_program.to_account_info(),
            ],
            &[seeds],
        )?;
        Ok(())
    }

    /// Permissionless. Latches YES if the Pyth update shows a valid touch inside the window.
    pub fn record_touch(ctx: Context<RecordTouch>) -> Result<()> {
        let policy = &mut ctx.accounts.policy;
        require!(!policy.touched, WickError::AlreadyTouched);
        let p = read_pyth(&ctx.accounts.price_update)?;
        require!(
            p.publish_time >= policy.start_ts && p.publish_time <= policy.end_ts,
            WickError::OutsideWindow
        );
        require!(conf_ok(&p), WickError::ConfidenceTooWide);
        let hit = if policy.below { p.price <= policy.strike } else { p.price >= policy.strike };
        require!(hit, WickError::NoTouch);

        policy.touched = true;
        policy.touch_price = p.price;
        policy.touch_publish_time = p.publish_time;
        policy.touch_slot = Clock::get()?.slot;
        emit!(TouchRecorded {
            market: policy.market,
            price: p.price,
            publish_time: p.publish_time,
            slot: policy.touch_slot,
            cranker: ctx.accounts.cranker.key(),
        });
        Ok(())
    }

    /// After a latched touch, sell YES to the vault at 99c — the instant refund.
    pub fn instant_refund(ctx: Context<InstantRefund>, amount: u64) -> Result<()> {
        require!(ctx.accounts.policy.touched, WickError::NotTouched);
        require!(amount > 0, WickError::ZeroAmount);
        let payout = (amount as u128 * REFUND_BPS as u128 / 10_000u128) as u64;

        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.user_yes.to_account_info(),
                    to: ctx.accounts.authority_yes.to_account_info(),
                    authority: ctx.accounts.user.to_account_info(),
                },
            ),
            amount,
        )?;
        let seeds: &[&[u8]] = &[AUTHORITY_SEED, &[ctx.accounts.config.authority_bump]];
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.authority_usdc.to_account_info(),
                    to: ctx.accounts.user_usdc.to_account_info(),
                    authority: ctx.accounts.authority.to_account_info(),
                },
                &[seeds],
            ),
            payout,
        )?;
        emit!(Refunded { market: ctx.accounts.policy.market, user: ctx.accounts.user.key(), yes_in: amount, usdc_out: payout });
        Ok(())
    }

    /// Permissionless, after expiry. YES if latched; NO only with a post-expiry print that is not a touch.
    pub fn resolve(ctx: Context<Resolve>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let policy = &mut ctx.accounts.policy;
        require!(!policy.resolved, WickError::AlreadyResolved);
        require!(now >= policy.end_ts, WickError::TooEarly);

        let yes = if policy.touched {
            true
        } else {
            let p = read_pyth(&ctx.accounts.price_update)?;
            require!(p.publish_time >= policy.end_ts, WickError::NeedPostExpiryPrint);
            require!(conf_ok(&p), WickError::ConfidenceTooWide);
            let hit = if policy.below { p.price <= policy.strike } else { p.price >= policy.strike };
            if hit {
                // A touching print right at expiry still counts as a touch.
                policy.touched = true;
                policy.touch_price = p.price;
                policy.touch_publish_time = p.publish_time;
                policy.touch_slot = Clock::get()?.slot;
            }
            hit
        };

        let mut data = IX_RESOLVE_MARKET.to_vec();
        data.push(if yes { 0 } else { 1 }); // Side::Yes = 0, Side::No = 1
        let ix = Instruction {
            program_id: PM_AMM_ID,
            accounts: vec![
                AccountMeta::new_readonly(ctx.accounts.authority.key(), true),
                AccountMeta::new(ctx.accounts.market.key(), false),
            ],
            data,
        };
        let seeds: &[&[u8]] = &[AUTHORITY_SEED, &[ctx.accounts.config.authority_bump]];
        invoke_signed(
            &ix,
            &[
                ctx.accounts.authority.to_account_info(),
                ctx.accounts.market.to_account_info(),
                ctx.accounts.pm_amm_program.to_account_info(),
            ],
            &[seeds],
        )?;
        policy.resolved = true;
        emit!(Resolved { market: policy.market, yes });
        Ok(())
    }

    /// Devnet only: mints test USDC to the caller so anyone can try the app.
    /// The test mint's authority is the ["faucet"] PDA; mainnet collateral would never be set up this way.
    pub fn faucet(ctx: Context<Faucet>) -> Result<()> {
        let bump = ctx.bumps.faucet_authority;
        let seeds: &[&[u8]] = &[FAUCET_SEED, &[bump]];
        token::mint_to(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                MintTo {
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.user_usdc.to_account_info(),
                    authority: ctx.accounts.faucet_authority.to_account_info(),
                },
                &[seeds],
            ),
            FAUCET_AMOUNT,
        )?;
        Ok(())
    }

    /// Redeems the vault's winning tokens after resolution (YES bought back from refunds).
    pub fn vault_claim(ctx: Context<VaultClaim>) -> Result<()> {
        let a = &ctx.accounts;
        let mut data = IX_CLAIM_WINNINGS.to_vec();
        data.extend_from_slice(&0u64.to_le_bytes()); // amount is ignored on-chain
        let ix = Instruction {
            program_id: PM_AMM_ID,
            accounts: vec![
                AccountMeta::new(a.authority.key(), true),
                AccountMeta::new_readonly(a.market.key(), false),
                AccountMeta::new_readonly(a.collateral_mint.key(), false),
                AccountMeta::new(a.yes_mint.key(), false),
                AccountMeta::new(a.no_mint.key(), false),
                AccountMeta::new(a.market_vault.key(), false),
                AccountMeta::new(a.authority_yes.key(), false),
                AccountMeta::new(a.authority_no.key(), false),
                AccountMeta::new(a.authority_usdc.key(), false),
                AccountMeta::new_readonly(a.token_program.key(), false),
            ],
            data,
        };
        let seeds: &[&[u8]] = &[AUTHORITY_SEED, &[a.config.authority_bump]];
        invoke_signed(
            &ix,
            &[
                a.authority.to_account_info(),
                a.market.to_account_info(),
                a.collateral_mint.to_account_info(),
                a.yes_mint.to_account_info(),
                a.no_mint.to_account_info(),
                a.market_vault.to_account_info(),
                a.authority_yes.to_account_info(),
                a.authority_no.to_account_info(),
                a.authority_usdc.to_account_info(),
                a.token_program.to_account_info(),
                a.pm_amm_program.to_account_info(),
            ],
            &[seeds],
        )?;
        Ok(())
    }
}

// ---------------------------------------------------------------- Pyth parsing

pub struct PythPrice {
    pub price: i64,
    pub conf: u64,
    pub publish_time: i64,
}

/// Reads a Pyth `PriceUpdateV2` account without pulling in the Pyth SDK.
/// Layout: disc(8) write_authority(32) verification_level(enum: Partial{u8}=2 bytes | Full=1 byte)
/// then feed_id(32) price(i64) conf(u64) exponent(i32) publish_time(i64) ...
fn read_pyth(acc: &UncheckedAccount) -> Result<PythPrice> {
    require_keys_eq!(*acc.owner, PYTH_RECEIVER_ID, WickError::BadPriceAccount);
    let data = acc.try_borrow_data()?;
    require!(data.len() >= 8 + 32 + 1 + 32 + 8 + 8 + 4 + 8, WickError::BadPriceAccount);
    // Only fully verified updates are accepted.
    require!(data[40] == 1, WickError::NotFullyVerified);
    let o = 41;
    require!(data[o..o + 32] == SOL_USD_FEED, WickError::WrongFeed);
    let rd_i64 = |at: usize| i64::from_le_bytes(data[at..at + 8].try_into().unwrap());
    let price = rd_i64(o + 32);
    let conf = u64::from_le_bytes(data[o + 40..o + 48].try_into().unwrap());
    let expo = i32::from_le_bytes(data[o + 48..o + 52].try_into().unwrap());
    require!(expo == -8, WickError::WrongExponent);
    let publish_time = rd_i64(o + 52);
    require!(price > 0, WickError::BadPriceAccount);
    Ok(PythPrice { price, conf, publish_time })
}

fn conf_ok(p: &PythPrice) -> bool {
    (p.conf as u128) * 10_000u128 <= (p.price as u128) * MAX_CONF_BPS as u128
}

fn market_authority(market: &AccountInfo) -> Result<Pubkey> {
    let d = market.try_borrow_data()?;
    Ok(Pubkey::new_from_array(d[MARKET_AUTHORITY_OFFSET..MARKET_AUTHORITY_OFFSET + 32].try_into().unwrap()))
}

// ---------------------------------------------------------------- accounts

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub collateral_mint: Pubkey,
    pub markets_created: u64,
    pub authority_bump: u8,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Policy {
    pub market: Pubkey,
    pub yes_mint: Pubkey,
    pub strike: i64,
    pub below: bool,
    pub start_ts: i64,
    pub end_ts: i64,
    pub touched: bool,
    pub touch_price: i64,
    pub touch_publish_time: i64,
    pub touch_slot: u64,
    pub resolved: bool,
    pub bump: u8,
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [CONFIG_SEED, collateral_mint.key().as_ref()], bump)]
    pub config: Account<'info, Config>,
    /// CHECK: system-owned PDA that signs pm-AMM CPIs and pays their rent.
    #[account(seeds = [AUTHORITY_SEED], bump)]
    pub authority: UncheckedAccount<'info>,
    /// CHECK: mint recorded in config; pm-AMM validates it on use.
    pub collateral_mint: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(market_id: u64)]
pub struct CreateTouchMarket<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED, config.collateral_mint.as_ref()], bump = config.bump)]
    pub config: Account<'info, Config>,
    /// CHECK: program authority PDA (system-owned, funded with SOL).
    #[account(mut, seeds = [AUTHORITY_SEED], bump = config.authority_bump)]
    pub authority: UncheckedAccount<'info>,
    #[account(init, payer = admin, space = 8 + Policy::INIT_SPACE, seeds = [POLICY_SEED, market.key().as_ref()], bump)]
    pub policy: Account<'info, Policy>,
    /// CHECK: created by pm-AMM (seeds ["market", market_id]).
    #[account(mut)]
    pub market: UncheckedAccount<'info>,
    /// CHECK: must equal config.collateral_mint.
    #[account(address = config.collateral_mint)]
    pub collateral_mint: UncheckedAccount<'info>,
    /// CHECK: created by pm-AMM.
    #[account(mut)]
    pub yes_mint: UncheckedAccount<'info>,
    /// CHECK: created by pm-AMM.
    #[account(mut)]
    pub no_mint: UncheckedAccount<'info>,
    /// CHECK: created by pm-AMM.
    #[account(mut)]
    pub market_vault: UncheckedAccount<'info>,
    /// CHECK: created by Metaplex inside pm-AMM.
    #[account(mut)]
    pub yes_metadata: UncheckedAccount<'info>,
    /// CHECK: created by Metaplex inside pm-AMM.
    #[account(mut)]
    pub no_metadata: UncheckedAccount<'info>,
    /// CHECK: Metaplex token metadata program.
    #[account(address = pubkey!("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s"))]
    pub token_metadata_program: UncheckedAccount<'info>,
    /// CHECK: pm-AMM program.
    #[account(address = PM_AMM_ID)]
    pub pm_amm_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
    pub rent: Sysvar<'info, Rent>,
}

#[derive(Accounts)]
pub struct SeedLiquidity<'info> {
    pub admin: Signer<'info>,
    #[account(seeds = [CONFIG_SEED, config.collateral_mint.as_ref()], bump = config.bump)]
    pub config: Account<'info, Config>,
    /// CHECK: program authority PDA.
    #[account(mut, seeds = [AUTHORITY_SEED], bump = config.authority_bump)]
    pub authority: UncheckedAccount<'info>,
    /// CHECK: pm-AMM market owned by our authority.
    #[account(mut, constraint = market_authority(&market)? == authority.key() @ WickError::NotOurMarket)]
    pub market: UncheckedAccount<'info>,
    /// CHECK: config mint.
    #[account(address = config.collateral_mint)]
    pub collateral_mint: UncheckedAccount<'info>,
    /// CHECK: pm-AMM vault.
    #[account(mut)]
    pub market_vault: UncheckedAccount<'info>,
    #[account(mut, token::authority = authority, token::mint = config.collateral_mint)]
    pub authority_usdc: Account<'info, TokenAccount>,
    /// CHECK: pm-AMM LP position PDA (["lp", market, authority]).
    #[account(mut)]
    pub lp_position: UncheckedAccount<'info>,
    /// CHECK: pm-AMM program.
    #[account(address = PM_AMM_ID)]
    pub pm_amm_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct RecordTouch<'info> {
    pub cranker: Signer<'info>,
    #[account(mut, seeds = [POLICY_SEED, policy.market.as_ref()], bump = policy.bump)]
    pub policy: Account<'info, Policy>,
    /// CHECK: owner, feed id and verification are checked in `read_pyth`.
    pub price_update: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct InstantRefund<'info> {
    pub user: Signer<'info>,
    #[account(seeds = [CONFIG_SEED, config.collateral_mint.as_ref()], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(seeds = [POLICY_SEED, policy.market.as_ref()], bump = policy.bump)]
    pub policy: Account<'info, Policy>,
    /// CHECK: program authority PDA.
    #[account(seeds = [AUTHORITY_SEED], bump = config.authority_bump)]
    pub authority: UncheckedAccount<'info>,
    #[account(mut, token::authority = user, token::mint = policy.yes_mint)]
    pub user_yes: Account<'info, TokenAccount>,
    #[account(mut, token::authority = authority, token::mint = policy.yes_mint)]
    pub authority_yes: Account<'info, TokenAccount>,
    #[account(mut, token::mint = config.collateral_mint)]
    pub user_usdc: Account<'info, TokenAccount>,
    #[account(mut, token::authority = authority, token::mint = config.collateral_mint)]
    pub authority_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Resolve<'info> {
    pub caller: Signer<'info>,
    #[account(seeds = [CONFIG_SEED, config.collateral_mint.as_ref()], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [POLICY_SEED, policy.market.as_ref()], bump = policy.bump)]
    pub policy: Account<'info, Policy>,
    /// CHECK: program authority PDA.
    #[account(seeds = [AUTHORITY_SEED], bump = config.authority_bump)]
    pub authority: UncheckedAccount<'info>,
    /// CHECK: must be the policy's market.
    #[account(mut, address = policy.market)]
    pub market: UncheckedAccount<'info>,
    /// CHECK: Pyth price update, read only when the policy was not touched.
    pub price_update: UncheckedAccount<'info>,
    /// CHECK: pm-AMM program.
    #[account(address = PM_AMM_ID)]
    pub pm_amm_program: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct VaultClaim<'info> {
    pub caller: Signer<'info>,
    #[account(seeds = [CONFIG_SEED, config.collateral_mint.as_ref()], bump = config.bump)]
    pub config: Account<'info, Config>,
    /// CHECK: program authority PDA.
    #[account(mut, seeds = [AUTHORITY_SEED], bump = config.authority_bump)]
    pub authority: UncheckedAccount<'info>,
    /// CHECK: pm-AMM market owned by our authority.
    #[account(constraint = market_authority(&market)? == authority.key() @ WickError::NotOurMarket)]
    pub market: UncheckedAccount<'info>,
    /// CHECK: config mint.
    #[account(address = config.collateral_mint)]
    pub collateral_mint: UncheckedAccount<'info>,
    /// CHECK: pm-AMM YES mint.
    #[account(mut)]
    pub yes_mint: UncheckedAccount<'info>,
    /// CHECK: pm-AMM NO mint.
    #[account(mut)]
    pub no_mint: UncheckedAccount<'info>,
    /// CHECK: pm-AMM vault.
    #[account(mut)]
    pub market_vault: UncheckedAccount<'info>,
    #[account(mut, token::authority = authority)]
    pub authority_yes: Account<'info, TokenAccount>,
    #[account(mut, token::authority = authority)]
    pub authority_no: Account<'info, TokenAccount>,
    #[account(mut, token::authority = authority, token::mint = config.collateral_mint)]
    pub authority_usdc: Account<'info, TokenAccount>,
    /// CHECK: pm-AMM program.
    #[account(address = PM_AMM_ID)]
    pub pm_amm_program: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Faucet<'info> {
    pub user: Signer<'info>,
    #[account(seeds = [CONFIG_SEED, config.collateral_mint.as_ref()], bump = config.bump)]
    pub config: Account<'info, Config>,
    /// CHECK: config mint; its mint authority must be the faucet PDA.
    #[account(mut, address = config.collateral_mint)]
    pub mint: UncheckedAccount<'info>,
    /// CHECK: PDA that holds the test mint's authority.
    #[account(seeds = [FAUCET_SEED], bump)]
    pub faucet_authority: UncheckedAccount<'info>,
    #[account(mut, token::mint = config.collateral_mint, token::authority = user)]
    pub user_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

// ---------------------------------------------------------------- events & errors

#[event]
pub struct MarketCreated { pub market: Pubkey, pub strike: i64, pub below: bool, pub end_ts: i64 }
#[event]
pub struct TouchRecorded { pub market: Pubkey, pub price: i64, pub publish_time: i64, pub slot: u64, pub cranker: Pubkey }
#[event]
pub struct Refunded { pub market: Pubkey, pub user: Pubkey, pub yes_in: u64, pub usdc_out: u64 }
#[event]
pub struct Resolved { pub market: Pubkey, pub yes: bool }

#[error_code]
pub enum WickError {
    #[msg("Only the admin can do that")] Unauthorized,
    #[msg("Strike must be positive")] BadStrike,
    #[msg("Not a Pyth PriceUpdateV2 account")] BadPriceAccount,
    #[msg("Price update is not fully verified")] NotFullyVerified,
    #[msg("Price update is not SOL/USD")] WrongFeed,
    #[msg("Unexpected price exponent")] WrongExponent,
    #[msg("Price update is outside the cover window")] OutsideWindow,
    #[msg("Pyth confidence interval is too wide")] ConfidenceTooWide,
    #[msg("Price has not touched the strike")] NoTouch,
    #[msg("Touch already recorded")] AlreadyTouched,
    #[msg("No touch recorded yet")] NotTouched,
    #[msg("Amount must be positive")] ZeroAmount,
    #[msg("Already resolved")] AlreadyResolved,
    #[msg("Cover window has not ended")] TooEarly,
    #[msg("Need a Pyth update published after expiry")] NeedPostExpiryPrint,
    #[msg("Market is not owned by Wick Shield")] NotOurMarket,
    #[msg("Token mint mismatch")] WrongMint,
}
