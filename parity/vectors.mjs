import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const source = process.argv[2] ? pathToFileURL(process.argv[2]).href : "./points.ts";
const { foldFees, weekPoints, holdingStart, SEASON, WEEK_MS } = await import(source);
const start = Date.parse("2027-01-04T00:00:00Z");
assert.equal(holdingStart, start);
const at = start + 86400000;
let seed = 137;
function rand(n) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed % n;
}
const emit = (...fields) => process.stdout.write(fields.join(" ") + "\n");
const event = (slot, time, name, data) => ({
  sig: "s" + slot, slot, order: 0, time, name, data: { position: "p", user: "w", ...data },
});
const open = (fee, size, time) => [
  event(1, time, "orderrequested", { open: true, margin: fee + 1000000n }),
  event(2, time, "positionopened", { fee, notional: size }),
];
function single(fee, age, end = at) {
  const close = event(3, end, "positionclosed", { reason: 1, pnl: 0, paid: 1000000 });
  return foldFees([...open(fee, 1000000n, end-age), close], () => undefined).vested[0];
}

for (const age of [0,1,29999,30000,45000,60000,90000,299999,300000,300001,WEEK_MS]) {
  for (const fee of [1n, 1000000n, 9007199254740993n, 18446744073709551615n-1000000n]) {
    emit("time", fee, age, single(fee, age).weightedFeeMs);
  }
}
for (let i = 0; i < 20000; i++) {
  const fee = BigInt(rand(1000000000)+1), age = rand(600001);
  emit("time", fee, age, single(fee, age).weightedFeeMs);
}

for (let i = 0; i < 10000; i++) {
  const a = BigInt(rand(1000000)+1), b = BigInt(rand(1000000)+1);
  const u = BigInt(rand(100000000)+1), v = BigInt(rand(100000000)+1);
  const x = rand(700000), y = rand(x+1), p = i%99+1, delay = rand(310000);
  const e = rand(10000)+1, f = rand(10000)+1;
  const margin = 20000*p, remainingMargin = 2000000-margin;
  const events = [
    ...open(a, u, at-x),
    event(3, at-y, "positionadded", { fee:b, notional:v, margin:b+1000000n, totalMargin:2000000 }),
    event(4, at, "positionreduced", { margin, remainingMargin, pnl:0, paid:margin-e }),
    event(5, at+delay, "positionclosed", { reason:1, pnl:0, paid:remainingMargin-f }),
  ];
  const { vested, pending } = foldFees([...events.reverse(), ...events], () => undefined);
  assert.equal(pending.size, 0);
  assert.equal(vested.length, 2);
  assert.equal(vested[0].fees + vested[1].fees, a+b+BigInt(e+f));
  emit("lots",a,b,u,v,x,y,p,delay,e,f,vested[0].weightedFeeMs,vested[1].weightedFeeMs);
}

let wallets = 0;
function week(inputs) {
  const links = new Map(), fees = [];
  const key = i => String(i).padStart(6, "0");
  for (const [i, [fee, part, age, parent]] of inputs.entries()) {
    const user = key(i);
    if (parent) links.set(user, "parent"+parent);
    for (const amount of [fee-part, part]) {
      if (!amount) continue;
      fees.push({ ...single(amount,age), user, referred:0n });
    }
    if (part) fees.at(-1).referred = part;
  }
  const extra = { user:"ignored", fees:1n, referred:0n };
  fees.push({...extra, at:start-1}, {...extra, at:at+1},
    {...extra, at, user:SEASON.excluded[0]});
  const { rows } = weekPoints(3, fees.reverse(), u => links.get(u), at);
  const results = new Map(rows.map(r => [r.user,r]));
  const referral = i => Math.round((results.get("parent"+i)?.referral ?? 0)*4000000);
  const fields = inputs.flatMap((input,i) => {
    const r = results.get(key(i));
    if (r) assert.equal(r.referral,0);
    return [i,...input,Math.round((r?.trading ?? 0)*1000000)];
  });
  assert.ok(!results.has("ignored") && !results.has(SEASON.excluded[0]));
  for (const r of rows) {
    assert.equal(Math.round(r.total*4000000),Math.round(r.trading*1000000)*4 + Math.round(r.referral*4000000));
  }
  emit("week",referral(1),referral(2),...fields);
  wallets += inputs.length;
}
for (const n of [0,1,3,7,2000,2001,10000]) {
  week(Array.from({length:n},(_,i)=>[1n,1n,300000,i%2+1]));
}
week([[1n,0n,0,0],[1n,1n,0,1]]);
week([[1n,0n,1,0],[999999999999999999n,123456789012345678n,300001,2]]);
for (let i=0;i<5000;i++) {
  week(Array.from({length:rand(24)+1},()=>{
    const amount = rand(1000000)+1, parent = rand(3);
    return [BigInt(amount),BigInt(parent ? rand(amount+1) : 0),rand(500000),parent];
  }));
}


// Three equal notionals, two increases and every close reason.
for (let i=0;i<5000;i++) {
  const [a,b,c] = Array.from({length:3}, () => BigInt(rand(999)+1));
  const x = rand(900001), y = rand(x+1), z = rand(y+1);
  const reason = i%5+1, charge = rand(1000), returned = i%2 ? c : 0n;
  const paid = reason === 3 ? 3000000n+returned : BigInt(3000000-charge);
  const events = [
    ...open(a, 1000000n, at-x),
    event(3, at-y, "positionadded", {fee:b, notional:1000000, margin:1000000n+b, totalMargin:2000000}),
    event(4, at-z, "positionadded", {fee:c, notional:1000000, margin:1000000n+c, totalMargin:3000000}),
    event(5, at, "positionclosed", {reason, pnl:0, paid}),
  ];
  const { vested, pending } = foldFees(events, () => undefined);
  assert.equal(pending.size, 0);
  assert.equal(vested.length, reason === 4 ? 0 : 1);
  emit("close",a,b,c,x,y,z,reason,charge,returned,vested[0]?.fees ?? 0n,vested[0]?.weightedFeeMs ?? 0n);
}

// Isolate the activation instant with one short and one mature fill.
for (const ms of [-1,0,1]) {
  const end = start + ms;
  const fees = [45000,300000].map((age,i) => ({...single(1n, age, end), user:String(i)}));
  const { rows } = weekPoints(ms < 0 ? 2 : 3, fees, () => undefined, end);
  wallets += fees.length;
  const units = i => Math.round(rows.find(r => r.user === String(i)).trading*1000000);
  emit("week",0,0,0,1,0,ms < 0 ? 300000 : 45000,0,units(0),1,1,0,300000,0,units(1));
}
console.error(wallets+" wallet inputs across the weekly cases");
