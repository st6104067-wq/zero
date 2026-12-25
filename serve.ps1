$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$port = 8080
$prefix = "http://localhost:$port/"

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($prefix)
$listener.Start()

Write-Output "Zero-Field Operative server running at $prefix"
Write-Output "Serving files from: $root"

$mimeTypes = @{
    '.html' = 'text/html; charset=utf-8'
    '.css'  = 'text/css; charset=utf-8'
    '.js'   = 'application/javascript; charset=utf-8'
    '.mjs'  = 'application/javascript; charset=utf-8'
    '.json' = 'application/json; charset=utf-8'
    '.svg'  = 'image/svg+xml'
    '.png'  = 'image/png'
    '.webp' = 'image/webp'
    '.ico'  = 'image/x-icon'
}

try {
    while ($listener.IsListening) {
        $context = $listener.GetContext()
        $request = $context.Request
        $response = $context.Response

        try {
            $urlPath = [Uri]::UnescapeDataString($request.Url.AbsolutePath)
            if ($urlPath -eq '/' -or [string]::IsNullOrWhiteSpace($urlPath)) {
                $urlPath = '/index.html'
            }

            $relativePath = $urlPath.TrimStart('/').Replace('/', [IO.Path]::DirectorySeparatorChar)
            $fullPath = [IO.Path]::GetFullPath((Join-Path $root $relativePath))
            $rootPrefix = [IO.Path]::GetFullPath($root)
            if (-not $rootPrefix.EndsWith([IO.Path]::DirectorySeparatorChar)) {
                $rootPrefix += [IO.Path]::DirectorySeparatorChar
            }

            if (-not $fullPath.StartsWith($rootPrefix, [StringComparison]::OrdinalIgnoreCase)) {
                $response.StatusCode = 403
                $bytes = [Text.Encoding]::UTF8.GetBytes('Forbidden')
                $response.OutputStream.Write($bytes, 0, $bytes.Length)
            } elseif (Test-Path -LiteralPath $fullPath -PathType Leaf) {
                $ext = [IO.Path]::GetExtension($fullPath).ToLowerInvariant()
                $contentType = if ($mimeTypes.ContainsKey($ext)) { $mimeTypes[$ext] } else { 'application/octet-stream' }
                $bytes = [IO.File]::ReadAllBytes($fullPath)

                $response.StatusCode = 200
                $response.ContentType = $contentType
                $response.Headers.Add('Cache-Control', 'no-cache, no-store, must-revalidate')
                $response.ContentLength64 = $bytes.LongLength
                if ($request.HttpMethod -ne 'HEAD') {
                    $response.OutputStream.Write($bytes, 0, $bytes.Length)
                }
            } elseif ($urlPath -eq '/favicon.ico') {
                $response.StatusCode = 204
            } else {
                $response.StatusCode = 404
                $bytes = [Text.Encoding]::UTF8.GetBytes('Not Found')
                $response.OutputStream.Write($bytes, 0, $bytes.Length)
            }
        } catch {
            try {
                $response.StatusCode = 500
            } catch {
                # ignore closed connection errors
            }
        } finally {
            try {
                $response.OutputStream.Close()
            } catch {
                # ignore closed stream errors
            }
        }
    }
} finally {
    if ($listener.IsListening) {
        $listener.Stop()
    }
    $listener.Close()
}
