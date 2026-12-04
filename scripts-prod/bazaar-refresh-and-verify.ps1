<#!
.SYNOPSIS
  One-command Bazaar metadata refresh + automatic before/after verification.

.DESCRIPTION
  Forces a signed /verify (which catalogs metadata but NEVER moves funds) against one of
  our x402 endpoints, then automatically re-checks the PayAI Bazaar catalog and prints a
  before/after verdict. This is the "one signed /verify" unlock step identified in the
  2026-11-22 root-cause recon: our 402 challenge is already 100% correct
  (https resource + serviceName + tags + schema), but the catalog row is a stale 2026-11-19
  snapshot. A signed /verify makes the catalog re-read the current challenge.

  HARD BOUNDARIES (enforced by the underlying scripts, not just this wrapper):
    - The refresh script calls ONLY POST /verify. It NEVER calls /settle. No funds move.
    - Your private key is read from $env:REFRESH_PRIVATE_KEY, used only for a LOCAL EIP-3009
      signature, and is NEVER printed, logged, or stored by this wrapper.
    - This wrapper itself performs ONLY GET requests (snapshots). It never signs.
    - It does NOT self-buy, does NOT fake settlement, does NOT change payTo/facilitator.

.PARAMETER Resource
  The x402 endpoint whose Bazaar row to refresh. Default: the uuid atomic tool.

.EXAMPLE
  $env:REFRESH_PRIVATE_KEY = "0x..."      # your own wallet that holds USDC on Base
  .\scripts-prod\bazaar-refresh-and-verify.ps1
#>
param(
  [string]$Resource = "https://autotasker.highkingflower.com/api/x402/util/uuid"
)

$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot  = Split-Path -Parent $scriptDir
$refreshJs = Join-Path $scriptDir "bazaar-verify-refresh.js"
$snapshotJs= Join-Path $scriptDir "bazaar-catalog-snapshot.js"

if (-not $env:REFRESH_PRIVATE_KEY) {
  Write-Error "REFRESH_PRIVATE_KEY is not set. Set it to YOUR wallet (holds USDC on Base) before running. Nothing was done."
  exit 2
}
if (-not (Test-Path $refreshJs) -or -not (Test-Path $snapshotJs)) {
  Write-Error "Helper scripts missing next to this wrapper. Nothing was done."
  exit 2
}

function Snapshot([string]$tag) {
  $json = & node $snapshotJs $Resource
  if ($LASTEXITCODE -ne 0) { Write-Error "snapshot ($tag) failed"; exit 1 }
  return ($json -join "`n") | ConvertFrom-Json
}

Write-Host "============================================================"
Write-Host " BEFORE snapshot (GET-only)"
Write-Host "============================================================"
$before = Snapshot "before"
Write-Host ("  listing_status.http = " + $before.listing_status.http)
foreach ($kw in $before.search.PSObject.Properties.Name) {
  $s = $before.search.$kw
  Write-Host ("  {0,-34} rank={1,-3} https={2,-5} serviceName={3}" -f $kw, $s.rank, $s.is_https, $s.serviceName)
}

Write-Host ""
Write-Host "============================================================"
Write-Host " SIGNED /verify  (your key signs locally; /settle NEVER called;"
Write-Host " no USDC moves; key is never printed)"
Write-Host "============================================================"
Push-Location $repoRoot
try {
  & node $refreshJs $Resource
  $rc = $LASTEXITCODE
} finally {
  Pop-Location
}
if ($rc -ne 0) { Write-Error "refresh script exited $rc; aborting verification."; exit $rc }

Write-Host ""
Write-Host "Waiting 15s for catalog propagation..."
Start-Sleep -Seconds 15

Write-Host ""
Write-Host "============================================================"
Write-Host " AFTER snapshot (GET-only)"
Write-Host "============================================================"
$after = Snapshot "after"
Write-Host ("  listing_status.http = " + $after.listing_status.http)
foreach ($kw in $after.search.PSObject.Properties.Name) {
  $s = $after.search.$kw
  Write-Host ("  {0,-34} rank={1,-3} https={2,-5} serviceName={3}" -f $kw, $s.rank, $s.is_https, $s.serviceName)
}

Write-Host ""
Write-Host "============================================================"
Write-Host " VERDICT"
Write-Host "============================================================"
$statusBefore = $before.listing_status.http
$statusAfter  = $after.listing_status.http
$refreshed = ($statusBefore -eq 404 -and $statusAfter -eq 200)
$identifiedCount = 0
foreach ($kw in $after.search.PSObject.Properties.Name) {
  $s = $after.search.$kw
  if ($s.rank -gt 0 -and $s.is_https -and $s.identified) { $identifiedCount++ }
}
if ($refreshed) {
  Write-Host "  [OK] catalog row went 404 -> 200 : the https resource is now cataloged."
} elseif ($statusAfter -eq 404) {
  Write-Host "  [..] listing-status still 404. If /verify returned a 'processing' extension,"
  Write-Host "       propagation can take a few minutes; re-run just the AFTER snapshot:"
  Write-Host "       node scripts-prod/bazaar-catalog-snapshot.js $Resource"
} else {
  Write-Host "  [??] unexpected listing_status transition $statusBefore -> $statusAfter"
}
Write-Host ("  live https+identified keyword hits after refresh: " + $identifiedCount)
Write-Host ""
Write-Host "  Manual cross-check:"
Write-Host ("  https://facilitator.payai.network/discovery/listing-status?resource=" + [uri]::EscapeDataString($Resource))
Write-Host "  https://facilitator.payai.network/discovery/search?query=uuid&limit=100"
