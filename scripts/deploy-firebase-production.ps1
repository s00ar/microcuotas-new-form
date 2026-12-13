param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("functions:blockSolicitudesFromReport", "functions:manageBlockedContact", "functions:listBlockedContacts", "functions:submitSolicitud", "firestore:rules", "firestore:indexes")]
  [string[]]$Only,
  [string]$FrontendReleaseManifest,
  [switch]$ValidateOnly
)

$ErrorActionPreference = "Stop"
$ExpectedProjectId = "microcuotas-dev"
$FrontendUrl = "https://app.microcuotas.com.ar/"
$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$RcPath = Join-Path $ProjectRoot ".firebaserc"
$LocalFirebaseCli = Join-Path $ProjectRoot "tests\firestore\node_modules\.bin\firebase.cmd"

$requiresFrontendParity = @("functions:submitSolicitud", "firestore:rules") | Where-Object { $Only -contains $_ }
if ($requiresFrontendParity) {
  if ([string]::IsNullOrWhiteSpace($FrontendReleaseManifest)) {
    throw "Deployment blocked: submitSolicitud and Firestore Rules require -FrontendReleaseManifest matching the published Hostinger bundle."
  }

  $ManifestPath = (Resolve-Path -LiteralPath $FrontendReleaseManifest).Path
  $Manifest = Get-Content -LiteralPath $ManifestPath -Raw | ConvertFrom-Json
  if ($Manifest.firebaseProjectId -ne $ExpectedProjectId) {
    throw "Deployment blocked: release manifest targets a different Firebase project."
  }
  $CurrentCommit = (& git -C $ProjectRoot rev-parse HEAD).Trim()
  if ($Manifest.gitHead -ne $CurrentCommit) {
    throw "Deployment blocked: rebuild the frontend from the current commit and provide its release manifest."
  }

  $ExpectedJs = @($Manifest.files | Where-Object { $_.path -match '^static/js/main\.[^/]+\.js$' })
  $ExpectedCss = @($Manifest.files | Where-Object { $_.path -match '^static/css/main\.[^/]+\.css$' })
  if ($ExpectedJs.Count -ne 1 -or $ExpectedCss.Count -ne 1) {
    throw "Deployment blocked: release manifest must contain exactly one main JavaScript and CSS bundle."
  }

  foreach ($asset in @($ExpectedJs[0], $ExpectedCss[0])) {
    $localPath = Join-Path $ProjectRoot ("build/" + $asset.path.Replace("/", "\"))
    if (-not (Test-Path -LiteralPath $localPath)) {
      throw "Deployment blocked: a release bundle listed in the manifest is missing from the local build."
    }
    $localHash = (Get-FileHash -LiteralPath $localPath -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($localHash -ne $asset.sha256) {
      throw "Deployment blocked: the local build bundle does not match the release manifest."
    }
  }

  Add-Type -AssemblyName System.Net.Http
  $Client = [System.Net.Http.HttpClient]::new()
  $Client.DefaultRequestHeaders.CacheControl = [System.Net.Http.Headers.CacheControlHeaderValue]::new()
  $Client.DefaultRequestHeaders.CacheControl.NoCache = $true
  $Client.DefaultRequestHeaders.Pragma.ParseAdd("no-cache")
  try {
    $HtmlBytes = $Client.GetByteArrayAsync($FrontendUrl).GetAwaiter().GetResult()
    $Html = [System.Text.Encoding]::UTF8.GetString($HtmlBytes)
    $JsMatch = [regex]::Match($Html, '(?i)src=["''](?<url>[^"'']*static/js/main\.[^"'']+\.js)["'']')
    $CssMatch = [regex]::Match($Html, '(?i)href=["''](?<url>[^"'']*static/css/main\.[^"'']+\.css)["'']')
    if (-not $JsMatch.Success -or -not $CssMatch.Success) {
      throw "Deployment blocked: the public site does not reference the expected main JavaScript and CSS bundles."
    }

    foreach ($asset in @(
      @{ match = $JsMatch; expected = $ExpectedJs[0] },
      @{ match = $CssMatch; expected = $ExpectedCss[0] }
    )) {
      $uri = [Uri]::new([Uri]$FrontendUrl, $asset.match.Groups["url"].Value)
      $livePath = $uri.AbsolutePath.TrimStart("/")
      if ($livePath -ne $asset.expected.path) {
        throw "Deployment blocked: the published bundle name does not match the release manifest."
      }
      $bytes = $Client.GetByteArrayAsync($uri).GetAwaiter().GetResult()
      $sha = [System.Security.Cryptography.SHA256]::Create()
      try {
        $actualHash = [BitConverter]::ToString($sha.ComputeHash($bytes)).Replace("-", "").ToLowerInvariant()
      } finally {
        $sha.Dispose()
      }
      if ($actualHash -ne $asset.expected.sha256) {
        throw "Deployment blocked: the published bundle hash does not match the release manifest."
      }
    }
  } finally {
    $Client.Dispose()
  }
}

if (-not (Test-Path -LiteralPath $RcPath)) {
  throw "Deployment blocked: .firebaserc was not found."
}

$FirebaseRc = Get-Content -LiteralPath $RcPath -Raw | ConvertFrom-Json
if ($FirebaseRc.projects.default -ne $ExpectedProjectId -or $FirebaseRc.projects.prod -ne $ExpectedProjectId) {
  throw "Deployment blocked: both Firebase aliases must target $ExpectedProjectId."
}

# Firebase CLI's predeploy hooks require this explicit target even when
# --project is supplied, so the shared production guard sees the same ID.
$env:GCLOUD_PROJECT = $ExpectedProjectId
$env:MICROCUOTAS_APPROVED_DEPLOYMENT = "1"
$env:MICROCUOTAS_DEPLOY_TARGETS = $Only -join ","
$env:MICROCUOTAS_FRONTEND_PARITY_VERIFIED = if ($requiresFrontendParity) { "1" } else { "0" }

if ($ValidateOnly) {
  Write-Host "Preflight passed for $($Only -join ',') in $ExpectedProjectId. No deployment was run."
  exit 0
}

if (Test-Path -LiteralPath $LocalFirebaseCli) {
  $FirebaseCommand = $LocalFirebaseCli
} else {
  $FirebaseCommandInfo = Get-Command firebase -ErrorAction SilentlyContinue
  if (-not $FirebaseCommandInfo) {
    throw "Firebase CLI is unavailable. Install it or restore tests/firestore/node_modules first."
  }
  $FirebaseCommand = $FirebaseCommandInfo.Source
}

& $FirebaseCommand deploy --project $ExpectedProjectId --only ($Only -join ",") --non-interactive
if ($LASTEXITCODE -ne 0) {
  exit $LASTEXITCODE
}
