import Quantperp
open Quantperp.Conviction

-- Input uses natural numbers throughout. Wallet IDs are fixed-width decimal
-- strings in TypeScript, so numeric comparison gives the same tie order.
structure Row where
  id : Nat
  weight : Nat
  referred : Nat
  parent : Nat
  units : Nat

def parseRows (xs : List Nat) : Option (List Row) := do
  let mut rows := #[]
  let mut rest := xs
  for _ in [:xs.length / 6] do
    let id :: fee :: part :: age :: parent :: units :: tail := rest | none
    guard (part ≤ fee && parent ≤ 2 && (parent != 0 || part == 0))
    let ref := timed part age * 10500
    let w := timed (fee - part) age * 10000 + ref
    if w > 0 then rows := rows.push ⟨id,w,ref,parent,units⟩
    else guard (units == 0)
    rest := tail
  guard rest.isEmpty
  return rows.toList

def week (first second : Nat) (xs : List Nat) : Bool := Id.run do
  let some rows := parseRows xs | return false
  let total := (rows.map Row.weight).sum
  let rem := fun (r : Row) => budget * r.weight % total
  let sorted := rows.mergeSort fun a b =>
    if rem a == rem b then a.id ≤ b.id else rem a > rem b
  let result := allocate (sorted.map Row.weight)
  let forParent := fun p => credits result (sorted.map fun r =>
    (if r.parent == p then r.referred else 0, r.weight))
  return result == sorted.map Row.units && forParent 1 == first && forParent 2 == second

-- Two fills, one proportional reduction, then a full close. Exit fee weight
-- follows remaining notional. Entry-fee rounding follows cumulative shares.
def exitWeight (fee a b x y : Nat) :=
  fee * (timed a x + timed b y) / (a + b)

def check (line : String) : Option Bool := do
  let tag :: fields := line.trimAscii.toString.splitOn " " | none
  let ns ← fields.mapM String.toNat?
  match tag, ns with
  | "time", [fee, age, out] => some (timed fee age == out)
  | "week", r :: s :: rest => some (week r s rest)
  | "close", [a,b,c,x,y,z,reason,charge,returned,raw,out] =>
    -- Three equal-size fills. Settlement can return the latest fill's fee.
    guard (reason ≥ 1 && reason ≤ 5 && returned ≤ c)
    let refund := if reason == 3 then returned else 0
    let exitFee := if reason == 1 then charge else 0
    let entry := timed a x + timed b y + timed (c-refund) z
    let exit := exitFee * (timed 1 x + timed 1 y + timed 1 z) / 3
    if reason == 4 then some (raw == 0 && out == 0)
    else some (raw == a+b+c-refund+exitFee && out == entry+exit)
  | "lots", [a,b,u,v,x,y,p,delay,e,f,out1,out2] =>
    let left := a * p / 100
    let right := (a+b) * p / 100 - left
    let one := timed left x + timed right y + exitWeight e u v x y
    let two := timed (a-left) (x+delay) + timed (b-right) (y+delay) +
      exitWeight f (u-u*p/100) (v-v*p/100) (x+delay) (y+delay)
    some (one == out1 && two == out2)
  | _, _ => none

def main : IO Unit := do
  let input ← IO.getStdin
  let mut count := 0
  repeat
    let line ← input.getLine
    if line.isEmpty then break
    unless check line == some true do
      throw (IO.userError s!"Malformed case or mismatch at line {count+1}: {line.take 180}")
    count := count + 1
  if count == 0 then throw (IO.userError "No cases")
  IO.println s!"{count} cases matched"
