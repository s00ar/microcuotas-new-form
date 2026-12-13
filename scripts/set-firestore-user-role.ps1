param(
  [Parameter(Mandatory = $false)]
  [string]$Email,

  [Parameter(Mandatory = $false)]
  [string]$Uid,

  [Parameter(Mandatory = $true)]
  [ValidateSet("admin", "report")]
  [string]$Role
)

$ErrorActionPreference = "Stop"
$ExpectedProjectId = "microcuotas-dev"
$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$FirebaseRc = Get-Content -LiteralPath (Join-Path $ProjectRoot ".firebaserc") -Raw | ConvertFrom-Json
if ($FirebaseRc.projects.default -ne $ExpectedProjectId -or $FirebaseRc.projects.prod -ne $ExpectedProjectId) {
  throw "Operación bloqueada: los alias Firebase deben apuntar ambos a $ExpectedProjectId."
}
$ProjectId = $ExpectedProjectId

if ((-not $Email) -and (-not $Uid)) {
  throw "Debe especificar -Email o -Uid."
}

function Get-FirebaseUidByEmail {
  param(
    [string]$Email,
    [string]$ProjectId
  )

  $tmp = Join-Path $env:TEMP ("firebase-auth-export-" + [Guid]::NewGuid().ToString("N") + ".json")
  try {
    npx -y firebase-tools auth:export $tmp --format json --project $ProjectId --non-interactive | Out-Null
    $data = Get-Content -Encoding utf8 $tmp | ConvertFrom-Json
    $users = @($data.users)
    $match = $users | Where-Object { $_.email -and ($_.email.ToLowerInvariant() -eq $Email.ToLowerInvariant()) } | Select-Object -First 1
    if (-not $match) {
      throw "No se encontró la cuenta requerida en Authentication del proyecto autorizado."
    }
    if (-not $match.localId) {
      throw "El export no devolvió un identificador de cuenta."
    }
    return $match.localId
  } finally {
    if (Test-Path $tmp) {
      Remove-Item -LiteralPath $tmp -Force
    }
  }
}

function Upsert-FirestoreUserDoc {
  param(
    [string]$Uid,
    [string]$Email,
    [string]$Role,
    [string]$ProjectId
  )

  $token = (& gcloud auth print-access-token).Trim()
  if (-not $token) {
    throw "No se pudo obtener access token de gcloud. Ejecutá: gcloud auth login"
  }

  $headers = @{
    Authorization = "Bearer $token"
    "Content-Type" = "application/json"
  }

  $baseUrl = "https://firestore.googleapis.com/v1/projects/$ProjectId/databases/(default)/documents"
  $docUrl = "$baseUrl/users/$Uid"

  $body = @{
    fields = @{
      uid = @{ stringValue = $Uid }
      email = @{ stringValue = $Email }
      role = @{ stringValue = $Role }
    }
  } | ConvertTo-Json -Depth 20

  try {
    Invoke-RestMethod -Method Patch -Uri ($docUrl + "?updateMask.fieldPaths=uid&updateMask.fieldPaths=email&updateMask.fieldPaths=role") -Headers $headers -Body $body | Out-Null
  } catch {
    $status = $_.Exception.Response.StatusCode.value__
    if ($status -ne 404) {
      throw
    }
    Invoke-RestMethod -Method Post -Uri ($baseUrl + "/users?documentId=$Uid") -Headers $headers -Body $body | Out-Null
  }
}

$resolvedUid = $Uid
$resolvedEmail = $Email

if (-not $resolvedUid) {
  $resolvedUid = Get-FirebaseUidByEmail -Email $Email -ProjectId $ProjectId
}
if (-not $resolvedEmail) {
  $resolvedEmail = ""
}

Upsert-FirestoreUserDoc -Uid $resolvedUid -Email $resolvedEmail -Role $Role -ProjectId $ProjectId

Write-Host "OK: se actualizó el rol '$Role' en el proyecto productivo autorizado."
