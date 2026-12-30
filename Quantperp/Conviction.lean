import Std

/- Conviction v3 arithmetic, in millionths of a trading point. The inputs are
   eligible weights in descending remainder order. Totals hold in any order.
   This model does not verify event ingestion, ranking order or wallet identity. -/
namespace Quantperp.Conviction

def budget : Nat := 400000 * 1000000
def timed (fee ms : Nat) := fee * min ms 300000

theorem time_bound (fee ms : Nat) : timed fee ms ≤ fee * 300000 :=
  Nat.mul_le_mul_left fee (Nat.min_le_right _ _)

theorem time_matures (fee ms : Nat) (h : 300000 ≤ ms) : timed fee ms = fee * 300000 := by
  unfold timed; congr 1; omega

theorem time_monotone (fee a b : Nat) (h : a ≤ b) : timed fee a ≤ timed fee b :=
  Nat.mul_le_mul_left fee (by omega)

def floors (d : Nat) (ws : List Nat) := (ws.map (fun w => budget * w / d)).sum

private theorem bounds (d : Nat) (hd : 0 < d) (ws : List Nat) :
    d * floors d ws ≤ budget * ws.sum ∧
    budget * ws.sum ≤ d * (floors d ws + ws.length) := by
  induction ws with
  | nil => simp [floors]
  | cons w ws ih =>
    have lo := Nat.mul_div_le (budget * w) d
    have hi := Nat.mod_lt (budget * w) hd
    have eq := Nat.mod_add_div (budget * w) d
    have step : floors d (w :: ws) = budget * w / d + floors d ws := by simp [floors]
    rw [step, List.sum_cons, List.length_cons]
    simp only [Nat.mul_add, Nat.mul_one] at ih ⊢
    omega

-- Award one extra unit to each of the first k rows.
def distribute (d : Nat) : List Nat → Nat → List Nat
  | [], _ => []
  | w :: ws, k => (budget * w / d + min k 1) :: distribute d ws (k - 1)

private theorem distributed (d k : Nat) (ws : List Nat) (h : k ≤ ws.length) :
    (distribute d ws k).sum = floors d ws + k := by
  induction ws generalizing k with
  | nil => simp at h; simp [h, distribute, floors]
  | cons w ws ih =>
    rw [List.length_cons] at h
    rw [distribute, List.sum_cons, ih (k-1) (by omega)]
    simp only [floors, List.map_cons, List.sum_cons]
    omega

def allocate (ws : List Nat) : List Nat :=
  if ws.sum = 0 then [] else distribute ws.sum ws (budget - floors ws.sum ws)

theorem weekly_total (ws : List Nat) (h : 0 < ws.sum) : (allocate ws).sum = budget := by
  obtain ⟨lo, hi⟩ := bounds ws.sum h ws
  rw [Nat.mul_comm budget ws.sum] at lo hi
  have a := Nat.le_of_mul_le_mul_left lo h
  have b := Nat.le_of_mul_le_mul_left hi h
  rw [allocate, ite_eq_right (by omega), distributed _ _ _ (by omega)]
  omega

theorem empty_week (ws : List Nat) (h : ws.sum = 0) : allocate ws = [] := by
  simp [allocate, h]

-- One direct inviter per row. Each unit of referral credit represents
-- one quarter of a millionth of a point. Clamp the eligible part to the total.
def credits : List Nat → List (Nat × Nat) → Nat
  | u :: us, (part, total) :: rest =>
    u * min part total / total + credits us rest
  | _, _ => 0

private theorem credits_le (us : List Nat) (shares : List (Nat × Nat)) :
    credits us shares ≤ us.sum := by
  induction us generalizing shares with
  | nil => simp [credits]
  | cons u us ih =>
    cases shares with
    | nil => simp [credits]
    | cons pair rest =>
      obtain ⟨part, total⟩ := pair
      rw [credits, List.sum_cons]
      apply Nat.add_le_add _ (ih rest)
      apply Nat.div_le_of_le_mul
      rw [Nat.mul_comm total u]
      exact Nat.mul_le_mul_left u (Nat.min_le_right _ _)

theorem referral_ceiling (ws : List Nat) (shares : List (Nat × Nat)) :
    credits (allocate ws) shares ≤ 100000 * 1000000 * 4 := by
  apply Nat.le_trans (credits_le _ _)
  by_cases h : ws.sum = 0
  · simp [empty_week ws h]
  · rw [weekly_total ws (by omega)]
    decide

end Quantperp.Conviction
