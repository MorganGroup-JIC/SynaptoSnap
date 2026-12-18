<# SynaptoSnap integration tests from the command line (tests/README.md).
   Serves this folder to this computer only (http://localhost:47400/), runs tests/index.html in a headless Edge (or
   Chrome) with a throwaway profile, prints each result as it comes in, and exits with 0 when every test passed,
   1 when any failed or the run timed out, 2 when the tests could not be run at all.

     powershell -ExecutionPolicy Bypass -File tools\test.ps1                 every test
     powershell -ExecutionPolicy Bypass -File tools\test.ps1 -Grep "join|CZI" only tests whose area or name contains one
     powershell -ExecutionPolicy Bypass -File tools\test.ps1 -Quick          leave out the slow ones
     powershell -ExecutionPolicy Bypass -File tools\test.ps1 -Open           the test page in a browser window to watch
                                                                             (serving until Ctrl+C)
   -Out results.json keeps the full results (GitHub Actions keeps them with each run). #>
param(
  [int]$Port = 47400,
  [string]$Grep = '',
  [switch]$Quick,
  [switch]$Open,
  [int]$TimeoutMinutes = 20,
  [string]$Browser = '',
  [string]$Out = ''
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

if (-not $Browser) {
  $Browser = @(
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
  ) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
}
if (-not $Browser) { Write-Host 'No Edge or Chrome found: give one with -Browser <path to msedge.exe or chrome.exe>.'; exit 2 }

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
try { $listener.Start() } catch { Write-Host "Port $Port is in use: run with -Port <another number>."; exit 2 }

$query = @(if ($Open) { 'run' } else { 'auto' })
if ($Grep) { $query += 'grep=' + [Uri]::EscapeDataString($Grep) }
if ($Quick) { $query += 'quick' }
$url = "http://localhost:$Port/tests/index.html?" + ($query -join '&')

# only the app's and the tests' own files are served (never data that may lie in this folder)
$types = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.css' = 'text/css'; '.json' = 'application/json'
            '.webmanifest' = 'application/manifest+json'; '.png' = 'image/png'; '.svg' = 'image/svg+xml'; '.ico' = 'image/x-icon'; '.woff2' = 'font/woff2' }
$allowed = '^(index\.html|manifest\.webmanifest|icon\.(svg|ico)|js/(vendor/)?[\w.-]+\.js|icons/[\w.-]+\.png|fonts/[\w.-]+\.woff2|tests/[\w./-]+\.(html|js|json))$'

$proc = $null
$profileDir = Join-Path ([IO.Path]::GetTempPath()) ('synaptosnap-tests-' + [Guid]::NewGuid().ToString('N'))
if ($Open) {
  Write-Host "Test page: $url (Ctrl+C stops the server)"
  Start-Process $Browser $url
} else {
  $browserArgs = @('--headless=new', "--user-data-dir=`"$profileDir`"", '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--window-size=1600,1000', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', $url)
  $proc = Start-Process $Browser -ArgumentList $browserArgs -PassThru
  Write-Host "Running the tests in $(Split-Path -Leaf $Browser) (headless) ..."
}

$deadline = (Get-Date).AddMinutes($TimeoutMinutes)
$result = $null
try {
  while ($listener.IsListening) {
    $next = $listener.GetContextAsync()
    while (-not $next.Wait(500)) {
      if (-not $Open -and (Get-Date) -gt $deadline) { throw "timed out after $TimeoutMinutes minutes" }
      if ($proc -and $proc.HasExited -and -not $result) { throw 'the browser closed before the tests finished' }
    }
    $ctx = $next.Result; $req = $ctx.Request; $res = $ctx.Response
    try {
      $rel = [Uri]::UnescapeDataString($req.Url.AbsolutePath.TrimStart('/'))
      if ($req.HttpMethod -eq 'POST') {
        $body = (New-Object IO.StreamReader($req.InputStream, [Text.Encoding]::UTF8)).ReadToEnd()
        if ($rel -eq '__log') {
          $color = if ($body.StartsWith('FAIL')) { 'Red' } elseif ($body.StartsWith('ok')) { 'Green' } else { 'DarkGray' }
          Write-Host $body -ForegroundColor $color
        } elseif ($rel -eq '__results') { $result = $body }
        $res.StatusCode = 204
      } elseif ($rel -match $allowed -and $rel -notmatch '\.\.') {
        $path = Join-Path $root $rel
        if (Test-Path -LiteralPath $path -PathType Leaf) {
          $bytes = [IO.File]::ReadAllBytes($path)
          $res.ContentType = $types[[IO.Path]::GetExtension($path).ToLower()]
          $res.Headers['Cache-Control'] = 'no-store'
          $res.ContentLength64 = $bytes.Length
          $res.OutputStream.Write($bytes, 0, $bytes.Length)
        } else { $res.StatusCode = 404 }
      } else { $res.StatusCode = 404 }
    } catch { $res.StatusCode = 500 } finally { $res.Close() }
    if ($result -and -not $Open) { break }
  }
} catch {
  Write-Host "Test run stopped: $($_.Exception.Message)" -ForegroundColor Red
  $result = $null
} finally {
  $listener.Stop()
  if ($proc -and -not $proc.HasExited) { & taskkill.exe /PID $proc.Id /T /F 2>&1 | Out-Null }
  for ($i = 0; $i -lt 10 -and (Test-Path $profileDir); $i++) { try { Remove-Item -Recurse -Force $profileDir -ErrorAction Stop } catch { Start-Sleep -Milliseconds 300 } }
}

if (-not $result) { exit 1 }
if ($Out) {
  $outPath = if ([IO.Path]::IsPathRooted($Out)) { $Out } else { Join-Path (Get-Location) $Out }
  [IO.File]::WriteAllText($outPath, $result, (New-Object Text.UTF8Encoding($false)))
}
$r = $result | ConvertFrom-Json
Write-Host ''
$summary = "$($r.passed) passed, $($r.failed) failed, $($r.skipped) skipped in $($r.seconds) s"
if ($r.failed -gt 0) {
  Write-Host $summary -ForegroundColor Red
  foreach ($t in @($r.results | Where-Object { $_.status -eq 'fail' })) { Write-Host "  FAIL $($t.suite) > $($t.name)`n       $($t.error)" -ForegroundColor Red }
  exit 1
}
Write-Host $summary -ForegroundColor Green
exit 0
