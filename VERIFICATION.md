# TypeScript and Lean comparison

On 30 December 2026 we matched the SHA-256 digests of the TypeScript sources and season configuration against the running Quantperp web container. We executed that matching scoring module locally and compared its results with Lean. The server wrapper was identified by digest only.

| File | SHA-256 |
| --- | --- |
| Scorer | `77e23482214098616c0598604916f6d42ba9fae5068486b6318a789c96c1dc3c` |
| Season configuration | `de2905f3d8d8e45b909236bec9e3f7ec268c544222cf7cbb8488db8f31423212` |
| Server wrapper | `e4ede74daa9d89e48d114461db8ecc944e72d77a5cd577e69b62fbf6dd14dbbf` |

## Reproduce

Run `./verify.sh` from the repository root. With a separate checkout of the original scoring module and its adjacent season file, use the optional second run.

```sh
./verify.sh /path/to/points.ts
```

The included scorer omits an introductory comment and the private referral review function. A synthetic exclusion replaces the wallet list. For the optional run the script requires byte-identical output from both generators before checking the common stream in Lean.

## Results

All 40,056 cases matched using Node.js 24.5.0 and Lean 4.36.0. The weekly cases contain 77,247 wallet inputs, including groups of 2,000, 2,001 and 10,000. Each case counts once regardless of group size.

- **Time.** Zero, one millisecond, 45 and 90 seconds, both sides of the five-minute boundary, extended holds and integer values above JavaScript’s safe number range.
- **Reductions.** Unequal sizes, independently aged increases, all integer percentages from 1 through 99, repeated event delivery and reverse input order. Lean recomputes each release and the remaining size.
- **Closes.** Two increases followed by ordinary close, liquidation, settlement with or without a returned increase fee, refund or emergency close.
- **Weeks.** Empty and zero-weight weeks, ties, highly unequal weights, mixed referral eligibility, two direct inviters, the 5% boost and the activation boundary. Lean independently orders the rows by remainder and wallet identifier and calls the proved allocation and credit functions.
- **Negative controls.** The checker rejects an altered result in each family, a malformed record and empty input.

The generator uses seed 137. Cases use synthetic events through `foldFees` and `weekPoints`. Trading outputs are compared in millionths and referral outputs in quarter-millionths. Three of the weekly cases check the transition by supplying the expected effective duration on each side of the activation instant.

## Scope

The six theorems apply to the arithmetic in [Conviction.lean](Quantperp/Conviction.lean). The extra calculations in [Check.lean](Check.lean) are executable reference calculations. Matching sampled cases does not prove equivalence for every input. This run excludes live wallet histories, RPC responses, referral identity checks and server caching.
