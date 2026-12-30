# Quantperp Conviction

Quantperp Conviction is a Lean 4 model of weekly points allocation for trader markets on Solana. It calculates holding-time weights and proves the limits on trading and direct referral points.

In the [worked example](MECHANICS.md#example), two traders each pay 10 USDC in eligible fees. One holds for a minute and the other for five. With no other activity or referral boost, their allocations add up to **400,000 trading points**, down to the last millionth.

[Quick start](#quick-start) · [Verify](#verify) · [Scoring and rounding](MECHANICS.md) · [Tests and coverage](#tests-and-coverage)

## Architecture

```mermaid
flowchart LR
  fees["Eligible fee and holding time"] --> timed["Time weight"]
  timed --> inputs["Aggregate weights and order by remainder"]
  inputs --> weekly["Weekly allocation"]
  weekly --> trading["Trading points"]
  trading --> credits["Direct referral calculation"]
  shares["Eligible share per wallet"] --> credits
  credits --> referral["Referral points"]
```

The caller supplies eligible fees, aggregates the weights and orders the rows. Lean checks the arithmetic for any number of rows.

## Status

| Property | Result |
| --- | --- |
| Holding time | Weight increases up to five minutes and stays at full weight thereafter |
| Positive weekly weight | Exactly 400,000 trading points distributed |
| Zero weekly weight | No points issued |
| Direct referrals | At most 100,000 referral points per week |

## Verify

Use Lean 4.36.0, Lake, Node.js 24 and Bash. The checker runs offline with synthetic trades. It requires no wallet or RPC access.

```sh
./verify.sh
```

The script builds the proofs, lists their axioms, runs eight examples and compares TypeScript outputs with Lean. It also checks that incorrect results fail. See the [verification record](VERIFICATION.md) for the production source comparison.

## Quick start

Run the [examples](Examples.lean) after building. To inspect a different split, add the following line to that file and run `lake env lean Examples.lean` again.

```lean
#eval allocate [2, 98]
```

The result is `[8000000000, 392000000000]` in millionths of a point. The two wallets receive 8,000 and 392,000 trading points.

## Tests and coverage

Six public theorems cover the model. The production scorer matched Lean on **40,056 deterministic cases**.

| Comparison | Cases |
| --- | ---: |
| Holding time and fee precision | 20,044 |
| Two fills, a partial reduction and final close | 10,000 |
| Three fills and five close reasons | 5,000 |
| Weekly allocation and direct referral credits | 5,012 |

| Theorem | Guarantee |
| --- | --- |
| `time_bound` | A fill never exceeds its full fee weight |
| `time_monotone` | Holding longer cannot reduce the weight of a fixed fee |
| `time_matures` | Five minutes or more gives full weight |
| `weekly_total` | Rounding preserves the full budget for every positive total weight |
| `empty_week` | Zero total weight produces an empty allocation |
| `referral_ceiling` | Direct referral credits stay within the weekly ceiling |

The total holds for any row order. Selecting the right recipients for rounding units depends on the caller’s ordering. The proofs cover the Lean model. Event ingestion, eligibility, wallet ownership and equivalence with the website implementation remain outside their scope.

## Repository layout

| Path | Contents |
| --- | --- |
| [Quantperp/Conviction.lean](Quantperp/Conviction.lean) | Integer calculations and proofs |
| [Axioms.lean](Axioms.lean) | Proof dependency checks |
| [Check.lean](Check.lean) | Independent calculations and result comparison |
| [parity](parity) | TypeScript scorer snapshot, example configuration and case generator |
| [Examples.lean](Examples.lean) | Worked calculations and boundary cases |

## Documentation

[Scoring and rounding](MECHANICS.md) · [Proof inventory](Axioms.lean)

## Contributing and security

Include a worked example and rerun the proofs when changing the arithmetic. Report sensitive findings privately to the maintainers.

## License

[Apache-2.0](LICENSE). See [NOTICE](NOTICE) for attribution.
