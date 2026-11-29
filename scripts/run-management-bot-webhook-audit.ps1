param(
  [switch]$Apply
)

$ErrorActionPreference = "Stop"
$argsList = @("tsx", "scripts/audit-management-bot-webhook.ts")
if ($Apply) { $argsList += "--apply" }

Write-Host "Running secure Management Bot webhook audit..."
& npx @argsList
if ($LASTEXITCODE -ne 0) {
  throw "Webhook audit failed with exit code $LASTEXITCODE"
}
