# Replaces Copper on Windows after it has closed, and opens it again. If that fails, the old version is put back.
# Only names that the new version has are replaced, so other files in the folder stay.
$ErrorActionPreference = 'Stop'

# The first start still shares files and connections that the old version had open. A second one does not.
if (-not $env:COPPER_FREE) {
  $env:COPPER_FREE = '1'
  $again = '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$env:COPPER_SCRIPT`""
  Start-Process (Get-Process -Id $PID).Path -WindowStyle Hidden -ArgumentList $again
  exit
}

$app = $env:COPPER_APP; $new = $env:COPPER_NEW; $old = Join-Path $app '.old'
$failed = Join-Path $env:COPPER_UPDATES 'failed.txt'

function Move-Entry($from, $to) {
  # A program that is still closing, or a virus scanner, can hold a file for a moment.
  for ($i = 0; ; $i++) {
    try {
      if ([IO.Directory]::Exists($from)) { [IO.Directory]::Move($from, $to) } else { [IO.File]::Move($from, $to) }
      return
    } catch {
      if ($i -ge 60) { throw }
      Start-Sleep -Milliseconds 500
    }
  }
}

Wait-Process -Id $env:COPPER_PID -Timeout 60 -ErrorAction SilentlyContinue
Start-Sleep -Seconds 1
# Language servers and other helpers that Copper started from its own folder.
Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith("$app\", 'OrdinalIgnoreCase') } | Stop-Process -Force -ErrorAction SilentlyContinue

$names = @()
try {
  if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Recurse -Force }
  [void][IO.Directory]::CreateDirectory($old)
  foreach ($entry in Get-ChildItem -LiteralPath $new -Force) {
    $names += $entry.Name
    $target = Join-Path $app $entry.Name
    if (Test-Path -LiteralPath $target) { Move-Entry $target (Join-Path $old $entry.Name) }
    Move-Entry $entry.FullName $target
  }
} catch {
  $_ | Out-String | Set-Content -LiteralPath $failed -Encoding UTF8
  foreach ($name in $names) {
    $target = Join-Path $app $name; $kept = Join-Path $old $name
    if (Test-Path -LiteralPath $kept) {
      if (Test-Path -LiteralPath $target) { Move-Entry $target (Join-Path $new $name) }
      Move-Entry $kept $target
    }
  }
}
# The version that Windows shows under Apps, when this copy came from Setup.
if (-not (Test-Path -LiteralPath $failed)) {
  $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Copper'
  try {
    if ((Get-ItemProperty $key).InstallLocation -eq $app) {
      $about = Get-Content -LiteralPath (Join-Path $app 'resources\app\package.json') -Raw | ConvertFrom-Json
      Set-ItemProperty $key DisplayVersion $about.version
    }
  } catch { }
}
$flags = @($env:COPPER_FLAGS -split ' ' | Where-Object { $_ })
$start = @{ FilePath = (Join-Path $app 'Copper.exe'); WorkingDirectory = $app }
if ($flags.Count) { $start.ArgumentList = $flags }
Start-Process @start
foreach ($folder in $old, $new) { Remove-Item -LiteralPath $folder -Recurse -Force -ErrorAction SilentlyContinue }
