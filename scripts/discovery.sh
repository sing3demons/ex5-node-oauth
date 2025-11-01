#!/usr/bin/env zsh
set -euo pipefail

BASE=${ISSUER:-http://localhost:3000}

echo "# GET /.well-known/openid-configuration"
curl -sS "${BASE}/.well-known/openid-configuration" | node -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{const j=JSON.parse(s);console.log(JSON.stringify({issuer:j.issuer, token_endpoint:j.token_endpoint, jwks_uri:j.jwks_uri, userinfo_endpoint:j.userinfo_endpoint, code_challenge_methods_supported:j.code_challenge_methods_supported},null,2))})'

echo "\n# GET /.well-known/jwks.json (kid list)"
curl -sS "${BASE}/.well-known/jwks.json" | node -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{const j=JSON.parse(s);console.log(j.keys.map(k=>k.kid).join("\n"))})'
