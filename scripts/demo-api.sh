#!/usr/bin/env zsh
# End-to-end API-mode flow: authorize -> register -> authorize -> token -> userinfo -> refresh -> token-exchange (JWS/JWE)
set -euo pipefail

# Config
BASE=${ISSUER:-http://localhost:3000}
MONGO=${MONGODB_URI:-mongodb://localhost:27017/ex5_node_oauth}
CLIENT_ID=${CLIENT_ID:-api-client}
CLIENT_SECRET=${CLIENT_SECRET:-api-secret}
SCOPES=${SCOPES:-"openid profile email offline_access"}

json_field() {
  node -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{const j=JSON.parse(s);console.log(j[process.argv[1]]||"")})' "$1"
}

b64url() {
  node -e 'const s=Buffer.from(process.argv[1]||"", "utf8").toString("base64").replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");console.log(s)' "$1"
}

random_b64url() {
  node -e 'console.log(require("crypto").randomBytes(64).toString("base64").replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/, ""))'
}

sha256_b64url() {
  node -e 'const c=require("crypto");const d=c.createHash("sha256").update(process.argv[1]).digest("base64").replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");console.log(d)' "$1"
}

uuid() { node -e 'console.log(require("crypto").randomUUID())'; }

echo "# Seeding API client (${CLIENT_ID})"
pnpm tsx src/scripts/seed-client.ts \
  --mongo "$MONGO" \
  --client-id "$CLIENT_ID" \
  --client-secret "$CLIENT_SECRET" \
  --redirect-uris "http://localhost:5173/callback" \
  --type confidential \
  --require-pkce true \
  --auth-method api >/dev/null

echo "# Generate PKCE + correlation"
CODE_VERIFIER=$(random_b64url)
CODE_CHALLENGE=$(sha256_b64url "$CODE_VERIFIER")
SID=$(uuid)
TID=$(uuid)

echo "# 1) authorize (expect login_required)"
A1=$(curl -sS -i -G "$BASE/oauth/authorize" \
  --data-urlencode "response_type=code" \
  --data-urlencode "client_id=$CLIENT_ID" \
  --data-urlencode "scope=$SCOPES" \
  --data-urlencode "code_challenge=$CODE_CHALLENGE" \
  --data-urlencode "code_challenge_method=S256" \
  -H "x-session-id: $SID" -H "x-transaction-id: $TID")
echo "$A1" | head -n 1

echo "# 2) register user"
USERNAME="user_$(random_b64url | cut -c1-12)"
EMAIL="$USERNAME@example.com"
R1=$(curl -sS -i -X POST "$BASE/api/auth/register" \
  -H "Content-Type: application/json" \
  -H "x-session-id: $SID" -H "x-transaction-id: $TID" \
  -d '{"username":"'"$USERNAME"'","email":"'"$EMAIL"'","password":"P@ssw0rd!"}')
echo "$R1" | head -n 1
# Ensure registration succeeded
if ! echo "$R1" | grep -q "HTTP/[0-9.]* 201"; then
  echo "ERROR: Registration failed" >&2
  exit 1
fi

echo "# 3) authorize (issue code)"
A2_BODY=$(curl -sS -G "$BASE/oauth/authorize" \
  --data-urlencode "response_type=code" \
  --data-urlencode "client_id=$CLIENT_ID" \
  --data-urlencode "scope=$SCOPES" \
  --data-urlencode "code_challenge=$CODE_CHALLENGE" \
  --data-urlencode "code_challenge_method=S256" \
  -H "x-session-id: $SID" -H "x-transaction-id: $TID")
CODE=$(echo "$A2_BODY" | json_field code)
if [[ -z "$CODE" ]]; then
  echo "ERROR: No code issued" >&2
  echo "$A2_BODY" >&2
  exit 1
fi
echo "code=$CODE"

echo "# 4) token (authorization_code)"
T1_BODY=$(curl -sS -X POST "$BASE/oauth/token" \
  -u "$CLIENT_ID:$CLIENT_SECRET" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "grant_type=authorization_code" \
  -d "code=$CODE" \
  -d "code_verifier=$CODE_VERIFIER")
ACCESS_TOKEN=$(echo "$T1_BODY" | json_field access_token)
REFRESH_TOKEN=$(echo "$T1_BODY" | json_field refresh_token)
ID_TOKEN=$(echo "$T1_BODY" | json_field id_token)
if [[ -z "$ACCESS_TOKEN" ]]; then
  echo "ERROR: No access token issued" >&2
  echo "$T1_BODY" >&2
  exit 1
fi
AT_PARTS=$(echo "$ACCESS_TOKEN" | awk -F'.' '{print NF}')
echo "access_token(parts)=$AT_PARTS refresh_token_set=$([[ -n $REFRESH_TOKEN ]] && echo yes || echo no) id_token_set=$([[ -n $ID_TOKEN ]] && echo yes || echo no)"

echo "# 5) userinfo"
curl -sS -H "authorization: Bearer $ACCESS_TOKEN" "$BASE/userinfo" | node -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{const j=JSON.parse(s);console.log(JSON.stringify({sub:j.sub,preferred_username:j.preferred_username,email:j.email},null,2))})'

echo "# 6) refresh token"
T2_BODY=$(curl -sS -X POST "$BASE/oauth/token" \
  -u "$CLIENT_ID:$CLIENT_SECRET" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "grant_type=refresh_token" \
  -d "refresh_token=$REFRESH_TOKEN")
NEW_REFRESH=$(echo "$T2_BODY" | json_field refresh_token)
NEW_ACCESS=$(echo "$T2_BODY" | json_field access_token)
echo "new_refresh_set=$([[ -n $NEW_REFRESH ]] && echo yes || echo no)"

echo "# 7) token-exchange (JWS subject -> JWS access)"
X1=$(curl -sS -X POST "$BASE/oauth/token" \
  -u "$CLIENT_ID:$CLIENT_SECRET" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "grant_type=urn:ietf:params:oauth:grant-type:token-exchange" \
  -d "subject_token=$ACCESS_TOKEN" \
  -d "subject_token_type=urn:ietf:params:oauth:token-type:access_token")
X1_AT=$(echo "$X1" | json_field access_token)
X1_PARTS=$(echo "$X1_AT" | awk -F'.' '{print NF}')
echo "exchange_jws_parts=$X1_PARTS"

echo "# 8) token-exchange (JWS subject -> JWE access)"
X2=$(curl -sS -X POST "$BASE/oauth/token" \
  -u "$CLIENT_ID:$CLIENT_SECRET" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "grant_type=urn:ietf:params:oauth:grant-type:token-exchange" \
  -d "subject_token=$ACCESS_TOKEN" \
  -d "subject_token_type=urn:ietf:params:oauth:token-type:access_token" \
  -d "is_encrypted_jwe=true")
X2_AT=$(echo "$X2" | json_field access_token)
X2_PARTS=$(echo "$X2_AT" | awk -F'.' '{print NF}')
echo "exchange_jwe_parts=$X2_PARTS (expected 5)"

echo -e "\n# 9) Standalone token-exchange script test (JWS)"
SCRIPT_DIR=$(dirname "$0")
"$SCRIPT_DIR/token-exchange.sh" "$ACCESS_TOKEN" jws | head -n 2

echo -e "\n# 10) Standalone token-exchange script test (JWE)"
"$SCRIPT_DIR/token-exchange.sh" "$ACCESS_TOKEN" jwe | head -n 2

echo -e "\n# 11) Standalone userinfo script test"
"$SCRIPT_DIR/userinfo.sh" "$ACCESS_TOKEN"

echo -e "\nDone."
