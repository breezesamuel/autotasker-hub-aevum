<#!
.SYNOPSIS
  Batch Bazaar metadata refresh for all revenue-relevant products (no funds move).
  2026-11-24: 13 endpoints incl. trending_check / cross_platform / weibo_hot_search / cn_hot_quick,
  plus eastmoney_ashare / eastmoney_index (A-share quotes + mainland indices).

.DESCRIPTION
  The single-endpoint wrapper (bazaar-refresh-and-verify.ps1) defaults to `uuid`,
  which buyers never search. This batch refreshes every endpoint whose Bazaar row
  matters for revenue: hotlist (full board), per-board hot searches, and atomic
  data tools. Each iteration signs a local EIP-3009 authorization and calls ONLY
  POST /verify (which catalogs metadata). /settle is NEVER called: no USDC moves.

  IMPORTANT: run this AFTER the serviceName/tags metadata patch is deployed,
  otherwise the catalog keeps the old unsearchable signboard.

.HARD BOUNDARIES
  - REFRESH_PRIVATE_KEY is read from env only, never printed or stored.
  - Only POST /verify is called. No /settle, no broadcast, no self-buy.
  - payTo and facilitator are untouched.

.EXAMPLE
  $env:REFRESH_PRIVATE_KEY = "0xYOURKEY"
  .\scripts-prod\bazaar-refresh-hotsearch.ps1
#>
param()

$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$refreshJs = Join-Path $scriptDir "bazaar-verify-refresh.js"
$snapshotJs= Join-Path $scriptDir "bazaar-catalog-snapshot.js"

if (-not $env:REFRESH_PRIVATE_KEY) {
  Write-Error "REFRESH_PRIVATE_KEY is not set. Nothing was done."
  exit 2
}
if (-not (Test-Path $refreshJs) -or -not (Test-Path $snapshotJs)) {
  Write-Error "Helper scripts missing. Nothing was done."
  exit 2
}

$base = "https://autotasker.highkingflower.com"
# 2026-11-24: expanded from 5 to 13 — added demand-match endpoints that now hold
# SOR rank1 on semantic buyer queries, plus the $0.005 entry SKU. Each is signed
# POST /verify only (metadata catalog); /settle is NEVER called.
# 2026-11-24 (deep dive): +2 A-share/finance endpoints. On-chain trace proved the
# same 2 buyer wallets buy BOTH our trending data AND cn-data-x402's A-share data
# in adjacent blocks (bundle purchase). Our eastmoney_ashare/eastmoney_index existed
# but were NEVER cataloged -> invisible in `A-share`/`stock quote`/`IPO` searches
# that cn-data-x402 monopolizes with 16 rows. Cataloging these lets a bundle buyer
# find our finance data too. Pure discovery surface; no funds move.
$resources = @(
  "$base/api/x402/hotlist",
  "$base/api/x402/util/baidu_hot",
  "$base/api/x402/util/douyin_hot",
  "$base/api/x402/util/tencent_quote",
  "$base/api/x402/util/ithome_news",
  "$base/api/x402/util/trending_check",
  "$base/api/x402/util/cross_platform",
  "$base/api/x402/util/weibo_hot_search",
  "$base/api/x402/util/cn_hot_quick",
  "$base/api/x402/util/hash",
  "$base/api/x402/util/uuid",
  "$base/api/x402/util/eastmoney_ashare",
  "$base/api/x402/util/eastmoney_index"
)

$i = 0
$total = $resources.Count
foreach ($resource in $resources) {
  $i++
  Write-Host ""
  Write-Host ("[{0}/{1}] {2}" -f $i, $total, $resource)

  Write-Host "  BEFORE:"
  & node $snapshotJs $resource | ConvertFrom-Json | ForEach-Object {
    foreach ($kw in $_.search.PSObject.Properties.Name) {
      $s = $_.search.$kw
      Write-Host ("    {0,-30} rank={1,-3} https={2,-5} serviceName={3}" -f $kw, $s.rank, $s.is_https, $s.serviceName)
    }
  }

  & node $refreshJs $resource
  if ($LASTEXITCODE -ne 0) { Write-Warning "  refresh failed for $resource; continuing."; continue }

  Start-Sleep -Seconds 5

  Write-Host "  AFTER:"
  & node $snapshotJs $resource | ConvertFrom-Json | ForEach-Object {
    foreach ($kw in $_.search.PSObject.Properties.Name) {
      $s = $_.search.$kw
      Write-Host ("    {0,-30} rank={1,-3} https={2,-5} serviceName={3}" -f $kw, $s.rank, $s.is_https, $s.serviceName)
    }
  }
}

Write-Host ""
Write-Host "Done. Final cross-check (GET-only):"
Write-Host "  https://facilitator.payai.network/discovery/search?query=baidu%20hot%20search&limit=100"
Write-Host "  https://facilitator.payai.network/discovery/search?query=china%20hot%20search&limit=100"
Write-Host "  https://facilitator.payai.network/discovery/search?query=is%20it%20trending%20in%20china&limit=100"
Write-Host "  https://facilitator.payai.network/discovery/search?query=cross%20platform%20consensus&limit=100"
