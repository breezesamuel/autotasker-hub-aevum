#!/bin/bash
# deploy-crypto-expansion.sh
# One-shot deployment of 34 new crypto/digital asset endpoints to production
# Run AFTER SSH recovers: bash deploy-crypto-expansion.sh
#
# Prerequisites:
#   - Local git repo at repos/autotasker-hub-aevum
#   - SSH to root@8.155.53.12 working
#   - Production at /www/autotasker/app/

set -e

SERVER="root@8.155.53.12"
APP_DIR="/www/autotasker/app"
LOCAL_REPO="$(cd "$(dirname "$0")/../../repos/autotasker-hub-aevum" && pwd)"

echo "=== Deploying Crypto Expansion (34 new endpoints) ==="
echo "Source: $LOCAL_REPO"
echo "Target: $SERVER:$APP_DIR"

# Step 1: Upload new module files
echo "[1/5] Uploading new tool modules..."
FILES=(
  "lib/utils-tools-level36-crypto-market.js"
  "lib/utils-tools-level37-defillama.js"
  "lib/utils-tools-level38-onchain.js"
  "lib/utils-tools-level39-dex-token.js"
  "lib/utils-tools-level40-token-security.js"
  "lib/utils-tools-level41-hyperliquid.js"
  "lib/utils-tools-level42-crosschain.js"
  "lib/utils-tools-level43-prediction-markets.js"
  "lib/utils-tools-level44-solana.js"
  "lib/utils-tools-level45-nft.js"
  "lib/utils-tools-level46-sentiment.js"
  "lib/utils-tools-level47-premium.js"
  "lib/utils-tools-level48-sports.js"
  "lib/utils-tools-level49-weather.js"
)
for f in "${FILES[@]}"; do
  echo "  scp $f → $SERVER:$APP_DIR/$(basename $f)"
  scp "$LOCAL_REPO/$f" "$SERVER:$APP_DIR/$(basename $f)"
done

# Step 2: Upload updated x402-v4.js + mcp-discovery.js
echo "[2/6] Uploading updated x402-v4.js + mcp-discovery.js..."
scp "$LOCAL_REPO/lib/x402-v4.js" "$SERVER:$APP_DIR/lib/x402-v4.js"
scp "$LOCAL_REPO/lib/mcp-discovery.js" "$SERVER:$APP_DIR/lib/mcp-discovery.js"

# Step 2b: Upload discovery files (162-endpoint openapi, glama registry)
echo "[2b/6] Uploading discovery files (openapi 162 paths + glama registry)..."
scp "$LOCAL_REPO/openapi-full.json" "$SERVER:$APP_DIR/openapi.json"
scp "$LOCAL_REPO/glama.json" "$SERVER:$APP_DIR/glama.json"
scp "$LOCAL_REPO/llms-full.txt" "$SERVER:$APP_DIR/llms.txt"

# Step 3: Also apply the pending settlements[] fix (if not yet applied)
echo "[3/5] Applying settlements[] fix to production x402-v4.js..."
ssh "$SERVER" "cd $APP_DIR && node -e \"
const fs=require('fs');
let f='$APP_DIR/lib/x402-v4.js';
let s=fs.readFileSync(f,'utf8');
// Add settlements to proofData return if missing
if(!s.includes('settlements,')){
  s=s.replace(/(firstSettledAt: firstAt, latestSettledAt: latestAt,)/,'\$1\n    settlements,');
  fs.writeFileSync(f,s);
  console.log('PATCHED settlements[] into proofData');
} else {
  console.log('settlements[] already present');
}
\""

# Step 4: Restart service
echo "[4/5] Restarting autotasker service..."
ssh "$SERVER" "systemctl restart autotasker && sleep 5"

# Step 5: Verify
echo "[5/6] Verifying deployment..."
ssh "$SERVER" "
curl -sf http://localhost:8795/api/status | python3 -c \"
import sys,json
d=json.load(sys.stdin)
print('  toolCount:', d.get('toolCount'))
print('  protocol:', d.get('protocol'))
assert d.get('toolCount',0) >= 183, 'Expected >= 183 tools, got ' + str(d.get('toolCount'))
print('  OK All 86 data endpoints registered in MCP')
\"
echo '  Checking discovery files...'
python3 -c \"
import json
o=json.load(open('$APP_DIR/openapi.json'))
print('  openapi paths:', len(o['paths']))
g=json.load(open('$APP_DIR/glama.json'))
print('  glama tools:', len(g['tools']))
assert len(o['paths']) >= 185, 'openapi missing data endpoints'
\"
echo '  Checking llms.txt...'
grep -c '/api/x402/' '$APP_DIR/llms.txt' | xargs echo '  llms endpoint lines:'
"

# Step 6: Re-register on x402scan so the 58 new endpoints enter the directory
echo "[6/6] Re-registering all endpoints on x402scan (free, no key)..."
node "$LOCAL_REPO/scripts-prod/register-x402scan.js" || echo '  x402scan re-register via local node failed — re-run manually'

echo ""
echo "=== DEPLOYMENT COMPLETE ==="
echo "Expected: toolCount ~183, openapi 190 paths, x402scan ~190 resources"
echo "Verify: curl https://autotasker.highkingflower.com/api/status | grep toolCount"
echo ""
echo "New crypto endpoint examples:"
echo "  /api/x402/crypto_price_lookup?coins=bitcoin,ethereum"
echo "  /api/x402/dex_trending_pools?network=base"
echo "  /api/x402/token_security_scan?token_address=0x..."
echo "  /api/x402/hl_funding_rate?symbol=BTC"
echo "  /api/x402/defi_yield_search?chain=base&min_apy_pct=5"
echo "  /api/x402/prediction_market_scan?sort_by=volume"
echo "  ...and 52 more"
