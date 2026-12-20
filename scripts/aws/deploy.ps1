# Windows PowerShell equivalent of deploy.sh (Profile A). Asks before creating billable resources.
# Usage: .\scripts\aws\deploy.ps1 -Tag <tag> [-Environment development]
param(
  [Parameter(Mandatory)][string]$Tag,
  [string]$Environment = "development"
)
$ErrorActionPreference = "Stop"
$Region = if ($env:AWS_REGION) { $env:AWS_REGION } else { "ap-south-1" }
$env:AWS_REGION = $Region; $env:AWS_DEFAULT_REGION = $Region
$Root = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$Cdk = Join-Path $Root "infrastructure\cdk"
$Account = aws sts get-caller-identity --query Account --output text
$env:CDK_DEFAULT_ACCOUNT = $Account; $env:CDK_DEFAULT_REGION = $Region
$Stack = "DrishtiAI-$Environment-AppHost"

$SecretFile = Join-Path $Cdk ".origin-verify-$Environment"
if (-not (Test-Path $SecretFile)) {
  $bytes = New-Object byte[] 32
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  ($bytes | ForEach-Object { $_.ToString("x2") }) -join "" | Set-Content -NoNewline $SecretFile
}
$OriginVerify = (Get-Content $SecretFile -Raw).Trim()
$PrefixList = aws ec2 describe-managed-prefix-lists `
  --filters Name=prefix-list-name,Values=com.amazonaws.global.cloudfront.origin-facing `
  --query "PrefixLists[0].PrefixListId" --output text

function Get-AppUrl {
  $url = aws cloudformation describe-stacks --stack-name $Stack `
    --query "Stacks[0].Outputs[?OutputKey=='AppUrl'].OutputValue" --output text 2>$null
  if ($LASTEXITCODE -ne 0 -or -not $url -or $url -eq "None") { return $null }
  return $url
}
$Origin = Get-AppUrl
if (-not $Origin) { $Origin = "https://pending-first-deploy.invalid" }

Write-Host "Account $Account, region $Region, environment $Environment, images $Tag, origin $Origin"
$ok = Read-Host "This creates or updates billable AWS resources. Continue? [y/N]"
if ($ok -notmatch "^[Yy]$") { exit 1 }

function Invoke-Deploy([string]$FrontendOrigin) {
  npx cdk deploy --all --require-approval broadening `
    --context env=$Environment --context frontendOrigin=$FrontendOrigin `
    --context workerImageTag=$Tag --context backendImageTag=$Tag `
    --context aiImageTag=$Tag --context frontendImageTag=$Tag `
    --context originVerify=$OriginVerify --context cloudFrontPrefixListId=$PrefixList `
    --outputs-file "outputs-$Environment.json"
  if ($LASTEXITCODE -ne 0) { throw "cdk deploy failed" }
}
Push-Location $Cdk
try {
  npm ci
  npx cdk bootstrap "aws://$Account/$Region"
  Invoke-Deploy $Origin
  $Real = Get-AppUrl
  if ($Real -and $Real -ne $Origin) {
    Write-Host "Second pass with the real origin $Real"
    $Origin = $Real
    Invoke-Deploy $Origin
  }
  # Apply the new host configuration and images (no instance replacement).
  $Instance = aws cloudformation describe-stacks --stack-name $Stack `
    --query "Stacks[0].Outputs[?OutputKey=='InstanceId'].OutputValue" --output text
  aws ssm send-command --instance-ids $Instance --document-name AWS-RunShellScript `
    --comment "DrishtiAI restart after deploy" `
    --parameters 'commands=["systemctl restart drishtiai"]' --query Command.CommandId --output text
} finally { Pop-Location }
Write-Host "App: $Origin   Outputs: infrastructure\cdk\outputs-$Environment.json"
Write-Host "Next: store the Gemini key (AWS_DEPLOYMENT_GUIDE.md, Step 7)."
