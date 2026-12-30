#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
lake build Quantperp check
lake env lean Axioms.lean
lake env lean Examples.lean
node parity/vectors.mjs > "$tmp/snapshot"
if [[ $# -gt 0 ]]; then
  node parity/vectors.mjs "$1" > "$tmp/source"
  cmp "$tmp/snapshot" "$tmp/source"
  echo "Source and snapshot produced identical vectors"
fi
check=.lake/build/bin/check
awk '{counts[$1]++} END {exit !(counts["time"]==20044 && counts["week"]==5012 && counts["lots"]==10000 && counts["close"]==5000 && NR==40056)}' "$tmp/snapshot"
"$check" < "$tmp/snapshot"
# A one-unit error in each family, malformed input and an empty stream must fail.
for tag in time lots week close; do
  awk -v tag="$tag" '$1==tag && NF>3 {$NF=sprintf("%.0f",$NF+1); print; exit}' "$tmp/snapshot" > "$tmp/bad"
  test -s "$tmp/bad"
  if "$check" < "$tmp/bad" > /dev/null 2>&1; then echo "Accepted bad $tag"; exit 1; fi
done
if "$check" < /dev/null 2>/dev/null || echo invalid | "$check" 2>/dev/null; then exit 1; fi
echo "6 negative controls passed"
