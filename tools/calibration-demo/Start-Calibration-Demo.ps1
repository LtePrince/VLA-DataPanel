param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$front = (Get-Item -LiteralPath $PSScriptRoot).Parent.Parent.FullName
$workspace = Split-Path $front -Parent
$back = Join-Path $workspace 'VLA-DataCenter'
if (!(Test-Path -LiteralPath $back)) { $back = Join-Path $workspace 'UMall-DataCenter' }
$out = Join-Path (Split-Path $workspace -Parent) 'outputs\calibration-local'
$zip = Join-Path $out 'UMALL-X3-Gemini-20261229.zip'
$db = Join-Path $out 'records'
$node = (Get-Command node.exe).Source
$python = Join-Path $back '.venv\Scripts\python.exe'
$env:DATACENTER_BACKEND_URL=' '
$env:MANAGER_BACKEND_URL=' '
$env:CALIBRATION_DEMO_URL='http://127.0.0.1:18341'
$env:NEXT_TELEMETRY_DISABLED='1'
$site = 'http://127.0.0.1:3100'
function Test-LocalCalibration([string]$Origin) {
    try {
        $data = Invoke-RestMethod -Uri "$Origin/api/calibration/active" -TimeoutSec 2 -MaximumRedirection 0
        return ($data.demo -eq $true -and $data.targets.P6.Count -eq 7)
    } catch { return $false }
}
function Start-DemoComponent($Origin,$Exe,$Folder,$Options,$Name) {
    if (Test-LocalCalibration $Origin) { return }
    if (Get-NetTCPConnection -State Listen -LocalPort ([uri]$Origin).Port -ErrorAction SilentlyContinue) {
        throw "Port in use. $Origin"
    }
    $p = Start-Process -WindowStyle Hidden -PassThru -FilePath $Exe -WorkingDirectory $Folder -ArgumentList $Options -RedirectStandardOutput "$out\$Name.out.log" -RedirectStandardError "$out\$Name.err.log"
    for ($i=0;$i -lt 40;$i++) {
        Start-Sleep -Milliseconds 350
        if ($p.HasExited) { break }
        if (Test-LocalCalibration $Origin) {
            Set-Content -LiteralPath "$out\$Name.pid" -Encoding Ascii -Value $p.Id
            return
        }
    }
    throw "Local demo unavailable. Check $out\$Name.err.log"
}
if (!(Test-Path -LiteralPath $zip)) { throw "Sample archive missing. $zip" }
if (!(Test-Path -LiteralPath "$front\.next\BUILD_ID")) {
    Push-Location $front
    try {
        & $node node_modules/next/dist/bin/next build
        if ($LASTEXITCODE -ne 0) { throw 'Next build failed' }
    } finally { Pop-Location }
}
Start-DemoComponent $env:CALIBRATION_DEMO_URL $python $back @('-B','-m','test.calibration_demo',('"{0}"' -f $zip),('"{0}"' -f $db),'--port','18341') 'demo'
Start-DemoComponent $site $node $front @('node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port','3100') 'panel'
Write-Host "$site/calibration"
if (!$NoBrowser) { Start-Process "$site/calibration" }
