#!/usr/bin/env zsh
set -euo pipefail

BASE=${ISSUER:-http://localhost:3000}
CLIENT_ID=${CLIENT_ID:-api-client}
CLIENT_SECRET=${CLIENT_SECRET:-api-secret}
SUBJECT_TOKEN=${1:-}
MODE=${2:-jws} # jws|jwe
if [[ -z "$SUBJECT_TOKEN" ]]; then
  echo "Usage: $0 <SUBJECT_ACCESS_TOKEN> [jws|jwe]" >&2
  exit 1
fi

args=(
  -u "$CLIENT_ID:$CLIENT_SECRET"
  -H "Content-Type: application/x-www-form-urlencoded"
  -d "grant_type=urn:ietf:params:oauth:grant-type:token-exchange"
  -d "subject_token=$SUBJECT_TOKEN"
  -d "subject_token_type=urn:ietf:params:oauth:token-type:access_token"
)
if [[ "$MODE" == "jwe" ]]; then
  args+=( -d "is_encrypted_jwe=true" )
fi

BODY=$(curl -sS -X POST "$BASE/oauth/token" ${args[@]})
AT=$(echo "$BODY" | node -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{const j=JSON.parse(s);console.log(j.access_token||"")})')
PARTS=$(echo "$AT" | awk -F'.' '{print NF}')
echo "$AT"
echo "parts=$PARTS"
