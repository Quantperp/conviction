# Scoring and rounding

## Example

Two wallets each contribute one eligible fee of 10 USDC. Neither has a referral boost. The first position closes after one minute and the second after five minutes.

| Wallet | Time | Fee weight | Share | Trading points |
| --- | --- | --- | --- | --- |
| A | 60 seconds | 2 USDC | 1/6 | 66,666.666667 |
| B | 300 seconds | 10 USDC | 5/6 | 333,333.333333 |

Rounding down both shares leaves one millionth of a point. A has the larger fractional remainder and receives that unit. The two rows sum to 400,000 points. The weights affect scoring only. Both wallets paid the same fee.

## Holding time

For a fee measured in millionths of USDC, `timed fee ms` returns `fee × min(ms, 300000)`. Keeping the common factor of 300,000 until allocation avoids rounding each fill to a whole fee unit. A fill held for zero milliseconds has zero weight.

## Weekly allocation

The caller aggregates each wallet’s eligible weights, including any applicable referral boost, and sorts rows by decreasing fractional remainder. Equal remainders use ascending wallet address order.

For each row, divide 400,000,000,000 times its weight by the sum of all weights. Keep the integer quotient. Give one extra unit to each successive row until the budget is exhausted. With zero total weight, return an empty list.

## Direct referrals

Each row has at most one direct inviter. Supply a pair of eligible weight and total weight for each wallet in the same order. Use zero eligible weight for an unrelated wallet. The model caps the eligible part at the total and treats a zero denominator as zero credit.

The eligible fraction of the wallet’s trading allocation rounds down to whole millionths. Each such unit gives the inviter one quarter of a millionth of a point. If all 8,000 trading points qualify, the inviter earns 2,000 referral points and the trader keeps 8,000. Unused referral capacity stays unissued.

The model calculates aggregate credits. The caller resolves the referral relationships and assigns credits to individual inviters.
