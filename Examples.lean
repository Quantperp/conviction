import Quantperp
open Quantperp.Conviction

-- Equal fees of 10 USDC in millionths. The first fill was held for a minute.
def weights := [timed 10000000 60000, timed 10000000 300000]
example : allocate weights = [66666666667, 333333333333] := by decide

-- A direct referral represents 2% of total weight, all of it eligible.
example : allocate [2, 98] = [8000000000, 392000000000] := by decide
example : credits (allocate [2, 98]) [(2, 2), (0, 98)] = 8000000000 := by decide

-- Equal remainders go to the first row in the supplied order.
example : allocate [1, 1, 1] = [133333333334, 133333333333, 133333333333] := by decide
example : allocate [0, 0] = [] := by decide
example : timed 10000000 0 = 0 := by decide
example : timed 10000000 600000 = timed 10000000 300000 := by decide
example : credits (allocate [1]) [(1, 1)] = 400000000000 := by decide
