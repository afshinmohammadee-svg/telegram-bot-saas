param(
    [switch]$Apply
)

$ErrorActionPreference = "Stop"

function Read-SecretEnv([string]$Name) {
    $secure = Read-Host "Enter $Name" -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try {
        [Environment]::SetEnvironmentVariable(
            $Name,
            [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr),
            "Process"
        )
    }
    finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
        $secure.Dispose()
    }
}

try {
    Read-SecretEnv "TARGET_DATABASE_URL"
    Read-SecretEnv "BOT_TOKEN_ENCRYPTION_KEY"

    if ($Apply) {
        Write-Host "Applying production webhook reconnection..."
        & npx.cmd tsx scripts/reconnect-production-webhooks.ts --apply
    }
    else {
        Write-Host "Running webhook preflight (DRY RUN only)..."
        & npx.cmd tsx scripts/reconnect-production-webhooks.ts
    }

    if ($LASTEXITCODE -ne 0) {
        throw "Webhook operation failed with exit code $LASTEXITCODE"
    }
}
finally {
    [Environment]::SetEnvironmentVariable("TARGET_DATABASE_URL", $null, "Process")
    [Environment]::SetEnvironmentVariable("BOT_TOKEN_ENCRYPTION_KEY", $null, "Process")
}
