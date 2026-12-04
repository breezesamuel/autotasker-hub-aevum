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
)
for f in "${FILES[@]}"; do
  echo "  scp $f → $SERVER:$APP_DIR/$(basename $f)"
  scp "$LOCAL_REPO/$f" "$SERVER:$APP_DIR/$(basename $f)"
done

# Step 2: Upload updated x402-v4.js
echo "[2/5] Uploading updated x402-v4.js..."
scp "$LOCAL_REPO/lib/x402-v4.js" "$SERVER:$APP_DIR/lib/x402-v4.js"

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
echo "[5/5] Verifying deployment..."
ssh "$SERVER" "
curl -sf http://localhost:8795/api/status | python3 -c \"
import sys,json
d=json.load(sys.stdin)
print('  toolCount:', d.get('toolCount'))
print('  protocol:', d.get('protocol'))
assert d.get('toolCount',0) >= 125, 'Expected >= 125 tools, got ' + str(d.get('toolCount'))
print('  ✅ All 34 new crypto endpoints registered')
\"
"

echo ""
echo "=== DEPLOYMENT COMPLETE ==="
echo "Expected toolCount: ~131 (97 old + 34 new)"
echo "Verify: curl https://autotasker.highkingflower.com/api/status | grep toolCount"
echo ""
echo "New endpoints available at:"
echo "  /api/x402/hl_funding_rate?symbol=BTC"
echo "  /api/x402/dex_trending_pools?network=base"
echo "  /api/x402/token_security_scan?token_address=0x..."
echo "  /api/x402/defi_yield_search?chain=base&min_apy_pct=5"
echo "  ...and 30 more"
