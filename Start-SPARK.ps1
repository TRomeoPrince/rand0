$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$python = Get-Command py -ErrorAction SilentlyContinue
$pythonArgs = @()
if ($python) {
  $pythonExe = $python.Source
  $pythonArgs = @("-3", "-m", "http.server")
} else {
  $python = Get-Command python -ErrorAction SilentlyContinue
  if (-not $python) {
    Write-Host "Python was not found. Install Python 3, then run Start-SPARK.bat again." -ForegroundColor Red
    exit 1
  }
  $pythonExe = $python.Source
  $pythonArgs = @("-m", "http.server")
}

$port = 8080
$listener = $null
while ($port -le 8090) {
  try {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $port)
    $listener.Start()
    $listener.Stop()
    break
  } catch {
    if ($listener) { try { $listener.Stop() } catch {} }
    $listener = $null
    $port++
  }
}
if (-not $listener) {
  Write-Host "Ports 8080–8090 are busy. Close an old SPARK/Python server and try again." -ForegroundColor Red
  exit 1
}

$pythonArgs += @("$port", "--bind", "127.0.0.1")
Write-Host "Starting SPARK from: $root" -ForegroundColor Green
Write-Host "This is the repository root, so /spark/ will resolve correctly."
$server = Start-Process -FilePath $pythonExe -ArgumentList $pythonArgs -WorkingDirectory $root -PassThru
$url = "http://127.0.0.1:$port/spark/"
$ready = $false
for ($attempt = 0; $attempt -lt 30; $attempt++) {
  Start-Sleep -Milliseconds 250
  try {
    $client = [System.Net.Sockets.TcpClient]::new()
    $client.Connect("127.0.0.1", $port)
    $client.Close()
    $ready = $true
    break
  } catch {}
}
if (-not $ready) {
  Write-Host "The local server did not become ready. Check that Python is installed." -ForegroundColor Red
  exit 1
}
Write-Host "SPARK is running at $url" -ForegroundColor Green
Start-Process $url
Write-Host "Keep the server window open while using SPARK. Close it to stop the server."
