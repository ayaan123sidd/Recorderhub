# RecordHub Chrome Extension Packager
# This script packages the WhatsApp Web Tracker extension for distribution

$extensionPath = "extensions\whatsapp-web-tracker"
$outputPath = "RecordHub-WhatsApp-Tracker-v1.0.8.zip"

Write-Host ""
Write-Host "=====================================" -ForegroundColor Cyan
Write-Host "RecordHub Extension Packager" -ForegroundColor Cyan
Write-Host "=====================================" -ForegroundColor Cyan
Write-Host ""

# Check if extension folder exists
if (-not (Test-Path $extensionPath)) {
    Write-Host "❌ Error: Extension folder not found!" -ForegroundColor Red
    Write-Host "   Looking for: $extensionPath" -ForegroundColor Yellow
    exit 1
}

# Remove old ZIP if exists
if (Test-Path $outputPath) {
    Write-Host "🗑️  Removing old package..." -ForegroundColor Yellow
    Remove-Item $outputPath -Force
}

Write-Host "📦 Packaging extension..." -ForegroundColor Cyan

# Create ZIP file
try {
    Compress-Archive -Path "$extensionPath\*" -DestinationPath $outputPath -Force
    Write-Host "✅ Extension packaged successfully!" -ForegroundColor Green
} catch {
    Write-Host "❌ Error packaging extension: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}

Write-Host ""
Write-Host "=====================================" -ForegroundColor Cyan
Write-Host "Package Details" -ForegroundColor Cyan
Write-Host "=====================================" -ForegroundColor Cyan
Write-Host "📦 File: $outputPath" -ForegroundColor White
Write-Host "📏 Size: $([math]::Round((Get-Item $outputPath).Length / 1KB, 2)) KB" -ForegroundColor White
Write-Host "🌐 Default Server: http://65.2.4.209" -ForegroundColor White
Write-Host "📌 Version: 1.0.8" -ForegroundColor White
Write-Host ""

Write-Host "=====================================" -ForegroundColor Cyan
Write-Host "Next Steps" -ForegroundColor Cyan
Write-Host "=====================================" -ForegroundColor Cyan
Write-Host "1. Test the extension locally first" -ForegroundColor White
Write-Host "2. Distribute ZIP to your team" -ForegroundColor White
Write-Host "3. Users extract and load in Chrome" -ForegroundColor White
Write-Host ""

$openFolder = Read-Host "Open containing folder? (Y/N)"
if ($openFolder -eq "Y" -or $openFolder -eq "y") {
    explorer.exe .
}

Write-Host ""
Write-Host "✅ Done!" -ForegroundColor Green
Write-Host ""
