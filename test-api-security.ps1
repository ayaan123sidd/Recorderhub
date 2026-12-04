# API Security Test Script
# Run this to test if your API endpoints are properly secured

Write-Host "=====================================" -ForegroundColor Cyan
Write-Host "RecordHub API Security Test" -ForegroundColor Cyan
Write-Host "=====================================" -ForegroundColor Cyan
Write-Host ""

$prodUrl = "http://65.2.4.209"
$localUrl = "http://localhost:4000"

# Ask which environment to test
Write-Host "Which environment do you want to test?" -ForegroundColor Yellow
Write-Host "1. Production (65.2.4.209)"
Write-Host "2. Local (localhost:4000)"
$choice = Read-Host "Enter choice (1 or 2)"

if ($choice -eq "2") {
    $baseUrl = $localUrl
    Write-Host "Testing LOCAL environment: $baseUrl" -ForegroundColor Green
} else {
    $baseUrl = $prodUrl
    Write-Host "Testing PRODUCTION environment: $baseUrl" -ForegroundColor Red
}

Write-Host ""
Write-Host "=====================================" -ForegroundColor Cyan
Write-Host "TEST 1: Access without authentication" -ForegroundColor Cyan
Write-Host "=====================================" -ForegroundColor Cyan

try {
    $response = Invoke-WebRequest -Uri "$baseUrl/api/v1/calls" -Method GET -ErrorAction Stop
    Write-Host "❌ VULNERABILITY FOUND!" -ForegroundColor Red
    Write-Host "   The endpoint returned data WITHOUT authentication!" -ForegroundColor Red
    Write-Host "   Status Code: $($response.StatusCode)" -ForegroundColor Yellow
    Write-Host "   Response: $($response.Content.Substring(0, [Math]::Min(200, $response.Content.Length)))..." -ForegroundColor Yellow
} catch {
    if ($_.Exception.Response.StatusCode.Value__ -eq 401) {
        Write-Host "✅ SECURE!" -ForegroundColor Green
        Write-Host "   Endpoint correctly returned 401 Unauthorized" -ForegroundColor Green
    } else {
        Write-Host "⚠️  Unexpected error: $($_.Exception.Message)" -ForegroundColor Yellow
        Write-Host "   Status Code: $($_.Exception.Response.StatusCode.Value__)" -ForegroundColor Yellow
    }
}

Write-Host ""
Write-Host "=====================================" -ForegroundColor Cyan
Write-Host "TEST 2: Check health endpoint" -ForegroundColor Cyan
Write-Host "=====================================" -ForegroundColor Cyan

try {
    $response = Invoke-RestMethod -Uri "$baseUrl/api/v1" -Method GET
    Write-Host "✅ Health endpoint accessible (this is OK)" -ForegroundColor Green
    Write-Host "   Service: $($response.service)" -ForegroundColor Cyan
    Write-Host "   Status: $($response.status)" -ForegroundColor Cyan
} catch {
    Write-Host "❌ Cannot reach API server!" -ForegroundColor Red
    Write-Host "   Error: $($_.Exception.Message)" -ForegroundColor Red
}

Write-Host ""
Write-Host "=====================================" -ForegroundColor Cyan
Write-Host "TEST 3: Access with invalid token" -ForegroundColor Cyan
Write-Host "=====================================" -ForegroundColor Cyan

$headers = @{
    "Authorization" = "Bearer invalid-token-12345"
}

try {
    $response = Invoke-WebRequest -Uri "$baseUrl/api/v1/calls" -Method GET -Headers $headers -ErrorAction Stop
    Write-Host "❌ VULNERABILITY!" -ForegroundColor Red
    Write-Host "   Endpoint accepted an INVALID token!" -ForegroundColor Red
} catch {
    if ($_.Exception.Response.StatusCode.Value__ -eq 401) {
        Write-Host "✅ SECURE!" -ForegroundColor Green
        Write-Host "   Endpoint correctly rejected invalid token" -ForegroundColor Green
    } else {
        Write-Host "⚠️  Unexpected error: $($_.Exception.Message)" -ForegroundColor Yellow
    }
}

Write-Host ""
Write-Host "=====================================" -ForegroundColor Cyan
Write-Host "TEST SUMMARY" -ForegroundColor Cyan
Write-Host "=====================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "If all tests show ✅ SECURE, your API is protected." -ForegroundColor Green
Write-Host "If any test shows ❌ VULNERABILITY, check the security guide." -ForegroundColor Yellow
Write-Host ""
Write-Host "Next steps:" -ForegroundColor Cyan
Write-Host "1. Review TEST_API_SECURITY.md for detailed fixes" -ForegroundColor White
Write-Host "2. Test locally before deploying to production" -ForegroundColor White
Write-Host "3. Check JWT_SECRET environment variable" -ForegroundColor White
Write-Host ""

# Optional: Test with valid credentials
Write-Host "=====================================" -ForegroundColor Cyan
Write-Host "Do you want to test WITH authentication?" -ForegroundColor Yellow
Write-Host "=====================================" -ForegroundColor Cyan
$testAuth = Read-Host "Enter 'y' to test with credentials (or press Enter to skip)"

if ($testAuth -eq "y") {
    Write-Host ""
    $email = Read-Host "Enter email"
    $password = Read-Host "Enter password" -AsSecureString
    $passwordPlain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($password))
    
    $loginBody = @{
        email = $email
        password = $passwordPlain
    } | ConvertTo-Json
    
    try {
        Write-Host "Attempting login..." -ForegroundColor Cyan
        $loginResponse = Invoke-RestMethod -Uri "$baseUrl/api/v1/auth/login" -Method POST -Body $loginBody -ContentType "application/json"
        $token = $loginResponse.accessToken
        
        Write-Host "✅ Login successful!" -ForegroundColor Green
        Write-Host "Token: $($token.Substring(0, 20))..." -ForegroundColor Gray
        
        Write-Host ""
        Write-Host "Testing authenticated request..." -ForegroundColor Cyan
        $authHeaders = @{
            "Authorization" = "Bearer $token"
        }
        
        $callsResponse = Invoke-RestMethod -Uri "$baseUrl/api/v1/calls?limit=5" -Method GET -Headers $authHeaders
        Write-Host "✅ Authenticated request successful!" -ForegroundColor Green
        Write-Host "   Total calls: $($callsResponse.total)" -ForegroundColor Cyan
        Write-Host "   Items returned: $($callsResponse.items.Count)" -ForegroundColor Cyan
        
    } catch {
        Write-Host "❌ Authentication test failed!" -ForegroundColor Red
        Write-Host "   Error: $($_.Exception.Message)" -ForegroundColor Red
    }
}

Write-Host ""
Write-Host "Test complete!" -ForegroundColor Green
Write-Host ""
