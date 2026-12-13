param(
  [string]$FrontendReleaseManifest,
  [switch]$ValidateOnly
)

$ErrorActionPreference = "Stop"
$DeployScript = Join-Path $PSScriptRoot "deploy-firebase-production.ps1"
$DeployParameters = @{ Only = @("firestore:rules") }
if ($FrontendReleaseManifest) {
  $DeployParameters.FrontendReleaseManifest = $FrontendReleaseManifest
}
if ($ValidateOnly) {
  $DeployParameters.ValidateOnly = $true
}

& $DeployScript @DeployParameters
if ($LASTEXITCODE -ne 0) {
  exit $LASTEXITCODE
}
