$ErrorActionPreference = "Stop"
$port = 8765
$root = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$rootPrefix = $root.TrimEnd([System.IO.Path]::DirectorySeparatorChar) + [System.IO.Path]::DirectorySeparatorChar
$listener = New-Object System.Net.HttpListener
$prefix = "http://127.0.0.1:$port/"
$listener.Prefixes.Add($prefix)

$mimeTypes = @{
  ".css" = "text/css; charset=utf-8"
  ".csv" = "text/csv; charset=utf-8"
  ".html" = "text/html; charset=utf-8"
  ".ico" = "image/x-icon"
  ".js" = "text/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
  ".map" = "application/json; charset=utf-8"
  ".png" = "image/png"
  ".svg" = "image/svg+xml"
  ".txt" = "text/plain; charset=utf-8"
  ".webmanifest" = "application/manifest+json; charset=utf-8"
  ".webp" = "image/webp"
  ".woff" = "font/woff"
  ".woff2" = "font/woff2"
}

function Send-TextResponse($response, [int]$statusCode, [string]$message) {
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($message)
  $response.StatusCode = $statusCode
  $response.ContentType = "text/plain; charset=utf-8"
  $response.ContentLength64 = $bytes.Length
  $response.OutputStream.Write($bytes, 0, $bytes.Length)
  $response.Close()
}

try {
  $listener.Start()
} catch {
  Write-Error "Tidak bisa membuka $prefix. Pastikan port $port belum dipakai. Detail: $($_.Exception.Message)"
  exit 1
}

Write-Host "ECOBINSMART demo berjalan di $prefix"
Write-Host "Tekan Ctrl+C untuk menghentikan server."
try {
  Start-Process "$($prefix)data/index.html?mode=demo"
} catch {
  Write-Warning "Browser tidak dapat dibuka otomatis. Buka $($prefix)data/index.html?mode=demo secara manual."
}

try {
  while ($listener.IsListening) {
    $context = $listener.GetContext()
    $request = $context.Request
    $response = $context.Response

    if ($request.HttpMethod -ne "GET" -and $request.HttpMethod -ne "HEAD") {
      Send-TextResponse $response 405 "Metode tidak didukung."
      continue
    }

    try {
      $relativePath = [System.Uri]::UnescapeDataString($request.Url.AbsolutePath).TrimStart("/")
      if ([string]::IsNullOrWhiteSpace($relativePath)) {
        $relativePath = "index.html"
      }
      $relativePath = $relativePath.Replace("/", [System.IO.Path]::DirectorySeparatorChar)
      $filePath = [System.IO.Path]::GetFullPath((Join-Path $root $relativePath))
      if (-not $filePath.StartsWith($rootPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
        Send-TextResponse $response 404 "File tidak ditemukan."
        continue
      }
      if (Test-Path -LiteralPath $filePath -PathType Container) {
        $filePath = Join-Path $filePath "index.html"
      }
      if (-not (Test-Path -LiteralPath $filePath -PathType Leaf)) {
        Send-TextResponse $response 404 "File ECOBINSMART tidak ditemukan."
        continue
      }

      $bytes = [System.IO.File]::ReadAllBytes($filePath)
      $extension = [System.IO.Path]::GetExtension($filePath).ToLowerInvariant()
      $contentType = $mimeTypes[$extension]
      if (-not $contentType) { $contentType = "application/octet-stream" }
      $response.StatusCode = 200
      $response.ContentType = $contentType
      $response.ContentLength64 = $bytes.Length
      $response.Headers["Cache-Control"] = "no-store"
      if ($request.HttpMethod -eq "GET" -and $bytes.Length -gt 0) {
        $response.OutputStream.Write($bytes, 0, $bytes.Length)
      }
      $response.Close()
    } catch {
      Write-Warning "Permintaan file gagal: $($_.Exception.Message)"
      $response.Abort()
    }
  }
} finally {
  if ($listener.IsListening) { $listener.Stop() }
  $listener.Close()
}
