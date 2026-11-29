function Set-SecureProcessEnv([string]$Name) {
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

$names = @(
    "SOURCE_DATABASE_URL",
    "TARGET_DATABASE_URL",
    "SOURCE_S3_ACCESS_KEY_ID",
    "SOURCE_S3_SECRET_ACCESS_KEY",
    "TARGET_S3_ACCESS_KEY_ID",
    "TARGET_S3_SECRET_ACCESS_KEY"
)

try {
    foreach ($name in $names) { Set-SecureProcessEnv $name }

    $env:SOURCE_S3_REGION = "eu-central-1"
    $env:TARGET_S3_REGION = "eu-central-1"
    $env:SOURCE_S3_ENDPOINT = "https://br-icy-shape-bh6tzhqa.storage.c-10.eu-central-1.aws.neon.tech"
    $env:TARGET_S3_ENDPOINT = "https://br-empty-truth-bhpa13hm.storage.c-10.eu-central-1.aws.neon.tech"

    Write-Host "Transferring and verifying the single Production banner..."
    & npx.cmd tsx scripts/transfer-production-banner.ts
    if ($LASTEXITCODE -ne 0) { throw "Banner transfer failed. See the error above." }
}
finally {
    foreach ($name in $names) {
        [Environment]::SetEnvironmentVariable($name, $null, "Process")
    }
    Remove-Item Env:SOURCE_S3_REGION, Env:TARGET_S3_REGION, Env:SOURCE_S3_ENDPOINT, Env:TARGET_S3_ENDPOINT -ErrorAction SilentlyContinue
}
