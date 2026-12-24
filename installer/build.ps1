# Run in PowerShell from installer/ or the repository root.
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
$previousEncoding = [Console]::OutputEncoding
try {
    # build.cmd uses windeployqt --no-compiler-runtime. On a fresh build
    # stage only the redistributable CRT libraries from the selected SDK.
    $vs = if ($env:VS_ROOT) { $env:VS_ROOT } else { "${env:ProgramFiles(x86)}\Microsoft Visual Studio\2019\Community" }
    $crt = if ($env:VC_REDIST) { $env:VC_REDIST } else { "$vs\VC\Redist\MSVC\14.29.30133\x64\Microsoft.VC142.CRT" }
    if (-not (Test-Path 'dist\VisionLab\VisionLab.exe')) { throw 'Run build.cmd first.' }
    if (Test-Path -LiteralPath $crt) {
        foreach ($runtime in @('concrt140','msvcp140','msvcp140_1','msvcp140_2','msvcp140_atomic_wait',
            'msvcp140_codecvt_ids','vccorlib140','vcruntime140','vcruntime140_1')) {
            $targetDll = "dist\VisionLab\$runtime.dll"
            if (-not (Test-Path -LiteralPath $targetDll)) {
                Copy-Item -LiteralPath "$crt\$runtime.dll" -Destination $targetDll
            }
        }
    }
    $tools = if ($env:WIX_TOOLS) { $env:WIX_TOOLS } else { '.\build\wix-nuget\tools' }
    $stage = Join-Path (Get-Location).Path 'build\msi-stage'
    $target = 'dist\VisionLab-0.2.1-x64.msi'
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    [Console]::OutputEncoding = $utf8
    [void][IO.Directory]::CreateDirectory($stage)
    $json = node installer\prepare.mjs
    if ($LASTEXITCODE) { throw 'Cannot prepare the installer files.' }
    $data = $json | ConvertFrom-Json
    foreach ($file in $data.texts.PSObject.Properties) {
        [IO.File]::WriteAllText((Join-Path $stage $file.Name), $file.Value, $utf8)
    }
    [IO.File]::WriteAllBytes("$stage\icon.ico", [Convert]::FromBase64String($data.icon))
    $files = $data.texts.'manifest.json' | ConvertFrom-Json
    Write-Host "Staging $($files.Count) files"
    & "$tools\candle.exe" -nologo -arch x64 -out "$stage\VisionLab.wixobj" "$stage\VisionLab.wxs"
    if ($LASTEXITCODE) { throw 'WiX compile failed.' }
    & "$tools\light.exe" -nologo -ext "$tools\WixUIExtension.dll" -cultures:zh-cn -spdb -out $target "$stage\VisionLab.wixobj"
    if ($LASTEXITCODE) { throw 'WiX linking failed.' }
    Get-Item $target | Format-List FullName,Length
    Get-FileHash $target | Format-List Hash
} finally {
    [Console]::OutputEncoding = $previousEncoding
    Pop-Location
}
