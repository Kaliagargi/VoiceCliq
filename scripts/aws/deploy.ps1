# Windows PowerShell equivalent of deploy.sh (Profile A). Asks before creating billable resources.
# Usage: .\scripts\aws\deploy.ps1 -Tag <tag> -FrontendOrigin https://main.xxxx.amplifyapp.com [-Environment development]
param(
  [Parameter(Mandatory)][string]$Tag,
  [Parameter(Mandatory)][string]$FrontendOrigin,
  [string]$Environment = "development"
)
$ErrorActionPreference = "Stop"
$Region = if ($env:AWS_REGION) { $env:AWS_REGION } else { "ap-south-1" }
$env:AWS_DEFAULT_REGION = $Region
$Root = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$Account = aws sts get-caller-identity --query Account --output text
$env:CDK_DEFAULT_ACCOUNT = $Account; $env:CDK_DEFAULT_REGION = $Region

$SecretFile = Join-Path $Root "infrastructure\cdk\.origin-verify-$Environment"
if (-not (Test-Path $SecretFile)) {
  $bytes = New-Object byte[] 32
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  ($bytes | ForEach-Object { $_.ToString("x2") }) -join "" | Set-Content -NoNewline $SecretFile
}
$Origin = (Get-Content $SecretFile -Raw).Trim()
$PrefixList = aws ec2 describe-managed-prefix-lists --region $Region `
  --filters Name=prefix-list-name,Values=com.amazonaws.global.cloudfront.origin-facing `
  --query "PrefixLists[0].PrefixListId" --output text

Write-Host "Account $Account, region $Region, environment $Environment, images $Tag, frontend $FrontendOrigin"
$ok = Read-Host "This creates or updates billable AWS resources. Continue? [y/N]"
if ($ok -notmatch "^[Yy]$") { exit 1 }
Push-Location (Join-Path $Root "infrastructure\cdk")
try {
  npm ci
  npx cdk bootstrap "aws://$Account/$Region"
  npx cdk deploy --all --require-approval broadening `
    --context env=$Environment --context frontendOrigin=$FrontendOrigin `
    --context workerImageTag=$Tag --context backendImageTag=$Tag --context aiImageTag=$Tag `
    --context originVerify=$Origin --context cloudFrontPrefixListId=$PrefixList `
    --outputs-file "outputs-$Environment.json"
} finally { Pop-Location }
Write-Host "Outputs written to infrastructure\cdk\outputs-$Environment.json"
