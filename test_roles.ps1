$ErrorActionPreference = 'Stop'
foreach ($setting in @('ROLE_TEST_DATABASE_URL', 'ROLE_TEST_ADMIN_EMAIL', 'ROLE_TEST_ADMIN_PASSWORD')) {
    if (-not [Environment]::GetEnvironmentVariable($setting)) {
        throw "Set $setting to run the role checks against your test database."
    }
}

$apiDirectory = Join-Path $PSScriptRoot 'artifacts/api-server'
$process = Start-Process -WindowStyle Hidden -PassThru -FilePath 'node' -WorkingDirectory $apiDirectory `
    -ArgumentList 'dist/index.mjs' -Environment @{ DATABASE_URL = $env:ROLE_TEST_DATABASE_URL }

try {
    Start-Sleep -Seconds 8
    $loginBody = @{
        email = $env:ROLE_TEST_ADMIN_EMAIL
        password = $env:ROLE_TEST_ADMIN_PASSWORD
    } | ConvertTo-Json -Compress
    $loginResponse = Invoke-RestMethod -Uri 'http://localhost:3000/api/auth/admin/login' `
        -Method Post -ContentType 'application/json' -Body $loginBody
    $token = $loginResponse.token
    $headers = @{ "Authorization" = "Bearer $token" }

    Write-Host "Admin Token length: $($token.Length)"

    Write-Host "--- TEST ENDPOINTS ---"

    try { Invoke-RestMethod -Uri "http://localhost:3000/api/admins" -Method Get -Headers $headers; Write-Host "GET /admins: SUCCESS" } catch { Write-Host "GET /admins: $($_.Exception.Message)" }
    try { Invoke-RestMethod -Uri "http://localhost:3000/api/audit-log" -Method Get -Headers $headers; Write-Host "GET /audit-log: SUCCESS" } catch { Write-Host "GET /audit-log: $($_.Exception.Message)" }
    try { Invoke-RestMethod -Uri "http://localhost:3000/api/admin/transactions" -Method Get -Headers $headers; Write-Host "GET /admin/transactions: SUCCESS" } catch { Write-Host "GET /admin/transactions: $($_.Exception.Message)" }
    try { Invoke-RestMethod -Uri "http://localhost:3000/api/admin/payouts" -Method Get -Headers $headers; Write-Host "GET /admin/payouts: SUCCESS" } catch { Write-Host "GET /admin/payouts: $($_.Exception.Message)" }

    try { $res = Invoke-RestMethod -Uri "http://localhost:3000/api/ushers/1/status" -Method Patch -Headers $headers -ContentType "application/json" -Body '{"status":"pending"}'; Write-Host "PATCH /ushers/1/status (pending): SUCCESS" } catch { Write-Host "PATCH /ushers/1/status (pending): $($_.Exception.Message)" }
    try { $res = Invoke-RestMethod -Uri "http://localhost:3000/api/ushers/1/status" -Method Patch -Headers $headers -ContentType "application/json" -Body '{"status":"declined"}'; Write-Host "PATCH /ushers/1/status (declined): SUCCESS" } catch { Write-Host "PATCH /ushers/1/status (declined): $($_.Exception.Message)" }
    try { $res = Invoke-RestMethod -Uri "http://localhost:3000/api/ushers/1/status" -Method Patch -Headers $headers -ContentType "application/json" -Body '{"status":"active"}'; Write-Host "PATCH /ushers/1/status (active): SUCCESS" } catch { Write-Host "PATCH /ushers/1/status (active): $($_.Exception.Message)" }

    try { $res = Invoke-RestMethod -Uri "http://localhost:3000/api/admin/dashboard" -Method Get -Headers $headers; Write-Host "GET /admin/dashboard: $($res | ConvertTo-Json -Depth 2)" } catch { Write-Host "GET /admin/dashboard: $($_.Exception.Message)" }
} finally {
    if (!$process.HasExited) { Stop-Process -Id $process.Id -Force }
}
