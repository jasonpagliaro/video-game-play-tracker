# Standalone filesystem test. No network, registry, token or scheduled task.
$ErrorActionPreference = 'Stop'
$scanner = Join-Path $PSScriptRoot 'steam-installations.ps1'
$temp = [IO.Path]::GetTempPath()
$fixture = Join-Path $temp ('steam-install-test-' + [Guid]::NewGuid().ToString('N'))
$steam = Join-Path $fixture 'Steam'
$extra = Join-Path $fixture 'More games'
$index = Join-Path $steam 'steamapps\libraryfolders.vdf'

function New-TestManifest([string]$Library, [int]$Id, [int]$Flags, [switch]$Empty) {
    $folder = Join-Path $Library "steamapps\common\Game $Id"
    [IO.Directory]::CreateDirectory($folder) | Out-Null
    if (!$Empty) { Set-Content -LiteralPath (Join-Path $folder 'test.dat') -Value 'test' }
    $file = Join-Path $Library "steamapps\appmanifest_$Id.acf"
    Set-Content -LiteralPath $file -Encoding UTF8 -Value @"
"AppState"
{
    "appid" "$Id"
    "StateFlags" "$Flags"
    "installdir" "Game $Id"
    "InstalledDepots" { "123" { "manifest" "12345678" } }
}
"@
}

function Assert-Scan([string]$Expected) {
    $result = @(& $scanner -ScanOnly -SteamRoot $steam)
    if ($result.Count -ne 1 -or $result[0] -cne $Expected) { throw "Expected $Expected, got $result." }
}

function Assert-ScanFailure([string]$Scenario) {
    try { & $scanner -ScanOnly -SteamRoot $steam | Out-Null } catch { return }
    throw "An unsafe scan was accepted for $Scenario."
}

try {
    New-TestManifest $steam 228980 4
    New-TestManifest $steam 250820 4
    New-TestManifest $steam 9 1024
    New-TestManifest $extra 8 32
    Set-Content -LiteralPath $index -Encoding UTF8 -Value @"
"libraryfolders"
{
    "0" { "path" "$($steam.Replace('\','\\'))" "apps" { "9" "100" } }
    "1" { "path" "$($extra.Replace('\','\\'))" "apps" { "8" "200" } }
}
"@
    Assert-ScanFailure 'no usable games'
    New-TestManifest $steam 9 4
    Assert-Scan '{"appIds":[9]}'
    New-TestManifest $extra 8 68
    New-TestManifest $extra 9 4
    New-TestManifest $extra 10 132
    Assert-Scan '{"appIds":[8,9]}'
    New-TestManifest $extra 7 4 -Empty
    Assert-ScanFailure 'empty game folder'
    New-TestManifest $extra 7 4
    Remove-Item -LiteralPath (Join-Path $extra 'steamapps\appmanifest_8.acf')
    Assert-ScanFailure 'missing indexed manifest'
    New-TestManifest $extra 8 4
    Set-Content -LiteralPath (Join-Path $extra 'steamapps\appmanifest_8.acf') -Value '"AppState" { "appid" "8"'
    Assert-ScanFailure 'truncated manifest'
    New-TestManifest $extra 8 4
    $indexText = Get-Content -LiteralPath $index -Raw -Encoding UTF8
    Set-Content -LiteralPath $index -Value $indexText.Replace('More games', 'Offline') -Encoding UTF8
    Assert-ScanFailure 'disconnected library'
    Set-Content -LiteralPath $index -Value '"libraryfolders" { "0" { "path" "x" }'
    Assert-ScanFailure 'truncated index'
    Write-Output 'Steam installation scan checks passed.'
} finally {
    $resolved = (Resolve-Path -LiteralPath $fixture).Path
    if ((Split-Path -Parent $resolved).TrimEnd('\') -eq $temp.TrimEnd('\') -and
        (Split-Path -Leaf $resolved) -match '^steam-install-test-[a-f0-9]{32}$') {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
