# Windows PowerShell 5.1+. Run as the Windows user who plays the games.
# -ScanOnly [-SteamRoot PATH] is read-only. -Prepare PATH creates a DPAPI file and
# prints only its token's SHA-256 digest. -Install [-TokenFile PATH | -Token SECURESTRING]
# registers the per-user task and synchronizes once. -SyncNow forces a fresh upload.
# -Uninstall removes the task and installed files. Revoke the server token separately.
[CmdletBinding(DefaultParameterSetName = 'Scheduled')]
param(
    [Parameter(Mandatory, ParameterSetName = 'Scan')][switch]$ScanOnly,
    [Parameter(ParameterSetName = 'Scan')][string]$SteamRoot,
    [Parameter(Mandatory, ParameterSetName = 'Prepare')][string]$Prepare,
    [Parameter(Mandatory, ParameterSetName = 'Install')][switch]$Install,
    [Parameter(ParameterSetName = 'Install')][securestring]$Token,
    [Parameter(ParameterSetName = 'Install')][string]$TokenFile,
    [Parameter(Mandatory, ParameterSetName = 'Uninstall')][switch]$Uninstall,
    [Parameter(ParameterSetName = 'Scheduled')][switch]$SyncNow
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if ([Environment]::OSVersion.Platform -ne 'Win32NT') { throw 'Windows is required for this scanner and DPAPI storage.' }

function Get-SteamRoot {
    foreach ($key in @('HKCU:\Software\Valve\Steam', 'HKLM:\Software\WOW6432Node\Valve\Steam', 'HKLM:\Software\Valve\Steam')) {
        try {
            $name = if ($key.StartsWith('HKCU')) { 'SteamPath' } else { 'InstallPath' }
            $value = Get-ItemPropertyValue -LiteralPath $key -Name $name
            if ($value) { return $value }
        } catch { continue }
    }
    return Join-Path ${env:ProgramFiles(x86)} 'Steam'
}

# Steam generates quoted keys with either a quoted value or a nested group.
# Reject truncated files and duplicate keys instead of accepting a partial list.
function Read-SteamVdf([string]$Path) {
    $raw = Get-Content -LiteralPath $Path -Raw -Encoding UTF8
    $stack = New-Object System.Collections.Stack
    $node = @{}
    $key = $null
    $end = 0
    foreach ($match in [regex]::Matches($raw, '\G\s*("(?:\\.|[^"\\])*"|[{}])')) {
        $end += $match.Length
        $part = $match.Groups[1].Value
        if ($part -eq '{' -and $key) {
            $stack.Push($node)
            $node[$key] = @{}
            $node = $node[$key]
            $key = $null
        } elseif ($part -eq '}' -and !$key -and $stack.Count) {
            $node = $stack.Pop()
        } elseif ($part.StartsWith('"')) {
            $value = $part.Substring(1, $part.Length - 2).Replace('\\', '\').Replace('\"', '"')
            if ($key) {
                $node[$key] = $value
                $key = $null
            } elseif ($value -and !$node.ContainsKey($value)) {
                $key = $value
            } else { throw 'Invalid Steam property.' }
        } else { throw 'Invalid Steam group.' }
    }
    if ($stack.Count -or $key -or !$end -or $raw.Substring($end).Trim()) { throw 'Incomplete Steam data.' }
    return $node
}

function Get-SteamSnapshot([string]$Root) {
    if (!$Root) { $Root = Get-SteamRoot }
    $rootPath = [IO.Path]::GetFullPath($Root)
    $folders = (Read-SteamVdf (Join-Path $rootPath 'steamapps\libraryfolders.vdf')).libraryfolders
    $slots = @($folders.Keys | Where-Object { $_ -match '^\d+$' })
    if ($folders -isnot [hashtable] -or !$slots.Count) { throw 'No Steam libraries found.' }
    $libraries = @{ $rootPath = @{} }
    foreach ($slot in $slots) {
        $entry = $folders[$slot]
        if ($entry -is [string]) { $entry = @{ path = $entry } } # Older Steam format
        if (!$entry.path -or ![IO.Path]::IsPathRooted($entry.path) -or
            ($entry.ContainsKey('apps') -and $entry.apps -isnot [hashtable])) { throw 'Incomplete Steam library entry.' }
        $libraries[[IO.Path]::GetFullPath($entry.path)] = $entry
    }

    $installed = @{}
    $pending = @{}
    foreach ($path in $libraries.Keys) {
        $apps = Join-Path $path 'steamapps'
        $seen = @{}
        foreach ($file in Get-ChildItem -LiteralPath $apps -File -Filter 'appmanifest_*.acf' -Force) {
            $app = (Read-SteamVdf $file.FullName).AppState
            $id = [int]$app.appid
            if ($id -le 0 -or $file.Name -ne "appmanifest_$id.acf" -or $app.StateFlags -notmatch '^\d+$') {
                throw 'Invalid Steam manifest.'
            }
            $seen["$id"] = $true
            if ($id -in 228980, 250820) { continue } # Shared redistributables and SteamVR
            $flags = [long]$app.StateFlags
            # Require FullyInstalled. Exclude uninstalled, encrypted, locked, missing or corrupt content.
            if (!($flags -band 4) -or ($flags -band (1 + 8 + 16 + 32 + 128)) -or $app.SizeOnDisk -eq '0') {
                $pending[$id] = $true
                continue
            }
            if (!$app.installdir -or $app.installdir -match '[\\/:]|^\.\.?$') { throw 'Invalid Steam game folder.' }
            $folder = Join-Path $apps ('common\' + $app.installdir)
            if (![IO.Directory]::Exists($folder) -or ![IO.Directory]::GetFileSystemEntries($folder).Length) {
                throw "Steam app $id has no usable game folder."
            }
            $installed[$id] = $true
        }
        foreach ($id in $libraries[$path].apps.Keys) {
            if (!$seen.ContainsKey($id)) { throw 'Steam library references missing manifests.' }
        }
    }
    if (!$installed.Count) { throw 'No installed games found. Refusing to replace prior observations with an empty scan.' }
    foreach ($id in $installed.Keys) { $pending.Remove($id) }
    return @{
        roots = [string[]]@($libraries.Keys | Sort-Object)
        pending = $pending
        appIds = [int[]]@($installed.Keys | Sort-Object)
    }
}

function New-InstallationToken([string]$Path) {
    $Path = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Path)
    $sourceRoot = (Split-Path -Parent $PSScriptRoot) + '\'
    if ((Test-Path -LiteralPath ($sourceRoot + 'package.json')) -and
        $Path.StartsWith($sourceRoot, [StringComparison]::OrdinalIgnoreCase)) { throw 'Choose a token file outside the repository.' }
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        $bytes = New-Object byte[] 32
        $rng.GetBytes($bytes)
        $text = [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
        $cipher = ConvertTo-SecureString $text -AsPlainText -Force | ConvertFrom-SecureString
        New-Item -ItemType File -Path $Path -Value $cipher | Out-Null
        return [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::ASCII.GetBytes($text))).Replace('-', '').ToLowerInvariant()
    } finally {
        $rng.Dispose()
        $sha.Dispose()
    }
}

if ($Prepare) { New-InstallationToken $Prepare; return }
if ($ScanOnly) {
    $snapshot = Get-SteamSnapshot $SteamRoot
    ConvertTo-Json -InputObject @{ appIds = $snapshot.appIds } -Compress
    return
}

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$task = 'Steam Backlog Installations ' + $identity.User.Value
$directory = Join-Path $env:LOCALAPPDATA 'GameBacklogManager\SteamInstallations'
$agent = Join-Path $directory 'steam-installations.ps1'
$credential = Join-Path $directory 'token.dpapi'
$previous = Join-Path $directory 'last-sync.json'

if ($Uninstall) {
    $existing = Get-ScheduledTask -TaskPath '\' | Where-Object { $_.TaskName -eq $task }
    if ($existing) {
        if ($existing.State -eq 'Running') { Stop-ScheduledTask -InputObject $existing }
        Unregister-ScheduledTask -InputObject $existing -Confirm:$false
    }
    foreach ($file in @($credential, $previous, $agent)) {
        if (Test-Path -LiteralPath $file -PathType Leaf) { Remove-Item -LiteralPath $file }
    }
    if ((Test-Path -LiteralPath $directory) -and !(Get-ChildItem -LiteralPath $directory -Force)) {
        [IO.Directory]::Delete($directory)
    }
    return
}

$snapshot = Get-SteamSnapshot
if ($Install) {
    if ($TokenFile -and $Token) { throw 'Choose -Token or -TokenFile.' }
    if ($TokenFile) { $Token = (Get-Content -LiteralPath $TokenFile -Raw).Trim() | ConvertTo-SecureString }
    if (!$Token) { $Token = Read-Host 'Installation sync token' -AsSecureString }
    if ([Net.NetworkCredential]::new('', $Token).Password -cnotmatch '^[a-f0-9]{64}$') { throw 'Invalid installation token.' }
    $shell = if ($PSVersionTable.PSEdition -eq 'Core') { "$PSHOME\pwsh.exe" } else { "$PSHOME\powershell.exe" }
    $action = New-ScheduledTaskAction -Execute $shell `
        -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -File "' + $agent + '"')
    $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(30) -RepetitionInterval (New-TimeSpan -Minutes 30)
    $principal = New-ScheduledTaskPrincipal -UserId $identity.Name -LogonType Interactive -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 3) `
        -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Settings $settings -Principal $principal `
        -Description 'Report installed Steam app IDs to Steam Backlog Tracker when changed, or daily.' -Force | Out-Null
    [IO.Directory]::CreateDirectory($directory) | Out-Null
    if ($PSCommandPath -ne $agent) { Copy-Item -LiteralPath $PSCommandPath -Destination $agent -Force }
    $Token | ConvertFrom-SecureString | Set-Content -LiteralPath $credential -Encoding ASCII
}

$now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
if (!$Install -and (Test-Path -LiteralPath $previous)) {
    $last = Get-Content -Raw -LiteralPath $previous -Encoding UTF8 | ConvertFrom-Json
    foreach ($root in $last.roots) {
        if ($root -notin $snapshot.roots) { throw 'A previously scanned Steam library is missing. Reinstall after a deliberate library removal.' }
    }
    foreach ($id in $last.appIds) {
        if ($snapshot.pending.ContainsKey([int]$id)) { throw 'A previously installed game is in transition. Retrying on the next scan.' }
    }
    if (!$SyncNow -and ($now - $last.sent) -lt 86400 -and ($last.appIds -join ',') -eq ($snapshot.appIds -join ',')) { return }
}

$secret = (Get-Content -LiteralPath $credential -Raw).Trim() | ConvertTo-SecureString
$bearer = [Net.NetworkCredential]::new('', $secret).Password
if ($bearer -cnotmatch '^[a-f0-9]{64}$') { throw 'Invalid installation token.' }
$body = ConvertTo-Json -InputObject @{ appIds = $snapshot.appIds } -Compress
try {
    $response = Invoke-WebRequest -UseBasicParsing -Uri 'https://video-game-play-tracker.vercel.app/api/steam/installations' `
        -Method Post -Headers @{ Authorization = 'Bearer ' + $bearer } -ContentType 'application/json' -Body $body `
        -MaximumRedirection 0 -TimeoutSec 30 -UserAgent 'SteamBacklogTracker'
    if ($response.StatusCode -lt 200 -or $response.StatusCode -ge 300) { throw 'Unsuccessful response.' }
} catch {
    throw 'Steam installation upload failed. Check the connection and installation token. The scheduled task will retry.'
}
ConvertTo-Json -InputObject @{ appIds = $snapshot.appIds; roots = $snapshot.roots; sent = $now } -Compress |
    Set-Content -LiteralPath $previous -Encoding UTF8
