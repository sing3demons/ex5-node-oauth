#!/usr/bin/env zsh
set -euo pipefail

BASE=${ISSUER:-http://localhost:3000}
AT=${1:-}
if [[ -z "$AT" ]]; then
  echo "Usage: $0 <ACCESS_TOKEN>" >&2
  exit 1
fi

curl -sS -H "authorization: Bearer $AT" "$BASE/userinfo" | node -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{const j=JSON.parse(s);console.log(JSON.stringify(j,null,2))})'
