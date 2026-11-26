param(
  [switch]$AllowUnconfigured
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$sourceData = Join-Path $root "data"
$sourceVendor = Join-Path $root "assets\vendor"
$outputRoot = Join-Path $root "public-site"
$outputData = Join-Path $outputRoot "data"
$outputVendor = Join-Path $outputRoot "assets\vendor"
$configPath = Join-Path $sourceData "supabase-config.js"

$configReady = $false
if (Test-Path $configPath) {
  $configText = Get-Content -Raw $configPath
  $configReady = $configText -notmatch "PROJECT_REF|REPLACE_WITH|service_role"
}
if (!$configReady -and !$AllowUnconfigured) {
  throw "Konfigurasi Supabase belum valid. Isi data\supabase-config.js dengan URL + anon key publik atau gunakan -AllowUnconfigured untuk sinkronisasi sumber tanpa config."
}

New-Item -ItemType Directory -Force $outputData, $outputVendor | Out-Null
Copy-Item (Join-Path $root "index.html") $outputRoot -Force

$dataFiles = @(
  "index.html", "style.css", "app.js", "manifest.webmanifest", "sw.js",
  "supabase-auth.js", "supabase-config.js", "supabase-piket.js",
  "supabase-sensor.js", "three-bg.js"
)
foreach ($file in $dataFiles) {
  if ($file -eq "supabase-config.js" -and !$configReady) { continue }
  Copy-Item (Join-Path $sourceData $file) $outputData -Force
}

if (!$configReady) {
  $publicIndex = Join-Path $outputData "index.html"
  $indexText = [System.IO.File]::ReadAllText($publicIndex)
  $indexText = [regex]::Replace($indexText, '(?m)^\s*<script src="supabase-config\.js"></script>\r?\n', '')
  [System.IO.File]::WriteAllText($publicIndex, $indexText, (New-Object System.Text.UTF8Encoding))
}

$vendorFiles = @(
  "supabase-js.umd.2.57.4.js", "qrcode-generator-2.0.4.js",
  "qr-scanner-1.4.2.umd.min.js", "qr-scanner-1.4.2-worker.min.js",
  "SUPABASE-LICENSE.txt",
  "QRCODE-GENERATOR-LICENSE.txt", "QR-SCANNER-LICENSE.txt"
)
foreach ($file in $vendorFiles) {
  Copy-Item (Join-Path $sourceVendor $file) $outputVendor -Force
}

Remove-Item (Join-Path $outputData "firebase.js") -ErrorAction SilentlyContinue
Remove-Item (Join-Path $outputData "firebase-config.js") -ErrorAction SilentlyContinue
Remove-Item (Join-Path $outputVendor "three.core.js") -ErrorAction SilentlyContinue
Remove-Item (Join-Path $outputVendor "three.r180.module.js") -ErrorAction SilentlyContinue
Remove-Item (Join-Path $outputVendor "THREE-LICENSE.txt") -ErrorAction SilentlyContinue
if ($configReady) {
  Write-Host "Bundle publik Supabase siap di public-site\. Pastikan config hanya berisi anon key publik."
} else {
  Write-Warning "Sumber bundle diperbarui tanpa config. Isi data\supabase-config.js lalu jalankan ulang tanpa -AllowUnconfigured sebelum deploy."
}
