#Requires -Version 5.1
[CmdletBinding()]
param(
    [switch]$CheckOnly,
    [switch]$NoLaunch,
    # After the usual start: install or update the development desktop channel and refresh both shortcuts.
    [switch]$UpdateDesktop,
    # Alone: make the current development version the stable version (promote-to-stable.cmd).
    [switch]$PromoteStable,
    # Alone: make (or remove) the desktop shortcut that starts this folder (scripts/desktop-shortcut.ps1). -DesktopFolder is for tests.
    [switch]$DesktopShortcut,
    [switch]$RemoveDesktopShortcut,
    [string]$DesktopFolder = '',
    # With -DesktopShortcut: replace a different shortcut of the same name (only after the user said so).
    [switch]$ReplaceExisting
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$projectRoot = Split-Path -Parent $PSScriptRoot
$runtimeRoot = Join-Path $projectRoot '.local\runtime'
$minimumNode = [version]'22.12.0'

function Get-NodeInfo([string]$Executable) {
    if (-not (Test-Path -LiteralPath $Executable -PathType Leaf)) { return $null }
    try {
        $details = & $Executable -p 'JSON.stringify({version:process.versions.node,arch:process.arch})' 2>$null
        if ($LASTEXITCODE -ne 0) { return $null }
        $details = ($details -join '') | ConvertFrom-Json
        if ([version]$details.version -lt $minimumNode) { return $null }
        $directory = Split-Path -Parent $Executable
        $npm = $null
        $pnpm = $null
        foreach ($modules in @((Join-Path $directory 'node_modules'), (Join-Path (Split-Path -Parent $directory) 'node_modules'))) {
            $npmCandidate = Join-Path $modules 'npm\bin\npm-cli.js'
            if (Test-Path -LiteralPath $npmCandidate -PathType Leaf) { $npm = $npmCandidate }
            $pnpmPackage = Join-Path $modules 'pnpm\package.json'
            $pnpmCandidate = Join-Path $modules 'pnpm\bin\pnpm.cjs'
            if ((Test-Path -LiteralPath $pnpmPackage -PathType Leaf) -and (Test-Path -LiteralPath $pnpmCandidate -PathType Leaf)) {
                $installed = Get-Content -LiteralPath $pnpmPackage -Raw | ConvertFrom-Json
                if ($installed.version -eq $script:pnpmVersion) { $pnpm = $pnpmCandidate }
            }
        }
        if ($npm -or $pnpm) { return [pscustomobject]@{ Path = $Executable; Version = $details.version; Arch = $details.arch; Npm = $npm; Pnpm = $pnpm } }
    } catch { }
    return $null
}

function Find-Node {
    $candidates = @()
    $candidates += @(Get-Command node.exe -CommandType Application -All -ErrorAction SilentlyContinue | ForEach-Object { $_.Source })
    if (Test-Path -LiteralPath $runtimeRoot -PathType Container) {
        $candidates += @(Get-ChildItem -LiteralPath $runtimeRoot -Directory -Filter 'node-v*-win-*' | Sort-Object LastWriteTime -Descending | ForEach-Object { Join-Path $_.FullName 'node.exe' })
    }
    foreach ($base in @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA)) {
        if ($base) { $candidates += Join-Path $base 'nodejs\node.exe' }
    }
    foreach ($candidate in ($candidates | Select-Object -Unique)) {
        $found = Get-NodeInfo $candidate
        if ($found) { return $found }
    }
    return $null
}

# A parent Claude Code session's variables (docs/claude/2026-11-25-claude-env-from-session.md). The same two lists as
# shared/brain/claude-session-env.ts (tests/claude-env-launch.test.ts compares them). When this script runs inside a Claude Code
# session (a marker below is set), the programs it starts for the user (the app, "claude auth status") do not get that session's
# own variables, nor its endpoint and credential plumbing (the Claude desktop app points ANTHROPIC_BASE_URL at its local proxy).
# Without a marker nothing is removed: those are the user's own settings. Only this process and its children are touched, for the
# length of one start; no user or system environment setting is changed, and no value is ever printed.
$claudeSessionMarkers = @('CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SSE_PORT', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_HOST_SESSION_ID',
    'CLAUDE_CODE_EXECPATH', 'CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_CODE_DESKTOP_APP_VERSION', 'CLAUDE_AGENT_SDK_VERSION')
$claudeSessionPlumbing = @('ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'ANTHROPIC_CUSTOM_HEADERS',
    'ANTHROPIC_BEDROCK_BASE_URL', 'ANTHROPIC_VERTEX_BASE_URL', 'ANTHROPIC_FOUNDRY_BASE_URL', 'ANTHROPIC_FOUNDRY_API_KEY',
    'ANTHROPIC_UNIX_SOCKET', 'CLAUDE_CODE_OAUTH_TOKEN')
# The user's own choices the app itself reads or passes on (CLAUDE_PATH picks the executable); kept even inside a session.
$claudeUserVariables = @('CLAUDE_PATH', 'CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_GIT_BASH_PATH', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX',
    'CLAUDE_CODE_USE_FOUNDRY', 'CLAUDE_CODE_SKIP_BEDROCK_AUTH', 'CLAUDE_CODE_SKIP_VERTEX_AUTH', 'CLAUDE_CODE_SKIP_FOUNDRY_AUTH')

# The variable names to leave out of a child started from here; empty when no marker is set.
function Get-ClaudeSessionVariables {
    $names = @([Environment]::GetEnvironmentVariables('Process').Keys | ForEach-Object { [string]$_ })
    $inSession = $false
    foreach ($name in $names) {
        if ($claudeSessionMarkers -contains $name.ToUpperInvariant() -and [Environment]::GetEnvironmentVariable($name, 'Process')) { $inSession = $true }
    }
    if (-not $inSession) { return @() }
    $drop = @()
    foreach ($name in $names) {
        $upper = $name.ToUpperInvariant()
        $plumbing = ($claudeSessionPlumbing -contains $upper) -or ($upper -match '^ANTHROPIC_[A-Z0-9_]*(_URL|_TOKEN|_KEY|_HEADERS|_SOCKET)$')
        $session = $upper.StartsWith('CLAUDE') -and -not ($claudeUserVariables -contains $upper)
        if ($plumbing -or $session) { $drop += $name }
    }
    return @($drop | Sort-Object -Unique)
}

# Runs $Action with those variables removed from this process, then puts them back (also on an error).
function Invoke-WithoutClaudeSession([scriptblock]$Action) {
    $saved = @{}
    foreach ($name in @(Get-ClaudeSessionVariables)) {
        $saved[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
        [Environment]::SetEnvironmentVariable($name, $null, 'Process')
    }
    try { return (& $Action) }
    finally { foreach ($name in $saved.Keys) { [Environment]::SetEnvironmentVariable($name, $saved[$name], 'Process') } }
}

# The Claude desktop app's own copy of Claude Code (same rule as scripts/claude-discovery.mjs isDesktopBundledClaude): not signed in
# on its own and gone when the desktop app updates, so it is never used.
function Test-DesktopBundledClaude([string]$File) {
    return [bool]($File -and $File -match '(?i)[\\/](?:Claude|Claude-Data[\\/][^\\/]+)[\\/]claude-code[\\/]\d+\.\d+\.\d+[^\\/]*[\\/]')
}

# The Microsoft Store version of the desktop app keeps its copy at %LOCALAPPDATA%\Claude-Data\<package>\claude-code\<version>\[<hash>\]claude.exe
# (same search as findStoreDesktopClaude in scripts/claude-discovery.mjs). Returns the newest file that exists, or $null; a missing
# file is never returned, and it is only used to say "the desktop app's copy is what is here", never to run it.
function Find-StoreBundledClaude {
    if (-not $env:LOCALAPPDATA) { return $null }
    $root = Join-Path $env:LOCALAPPDATA 'Claude-Data'
    $best = $null
    foreach ($package in @(Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue)) {
        $code = Join-Path $package.FullName 'claude-code'
        foreach ($folder in @(Get-ChildItem -LiteralPath $code -Directory -ErrorAction SilentlyContinue)) {
            if ($folder.Name -notmatch '^(\d+)\.(\d+)\.(\d+)') { continue }
            $version = [version]('{0}.{1}.{2}' -f $Matches[1], $Matches[2], $Matches[3])
            if ($best -and $version -le $best.Version) { continue }
            $file = Join-Path $folder.FullName 'claude.exe'
            if (-not (Test-Path -LiteralPath $file -PathType Leaf)) {
                $file = $null
                foreach ($hash in @(Get-ChildItem -LiteralPath $folder.FullName -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending)) {
                    $nested = Join-Path $hash.FullName 'claude.exe'
                    if (Test-Path -LiteralPath $nested -PathType Leaf) { $file = $nested; break }
                }
            }
            if ($file) { $best = [pscustomobject]@{ Version = $version; Path = $file } }
        }
    }
    if ($best) { return $best.Path }
    return $null
}

# Match the desktop host's discovery (scripts/claude-discovery.mjs) without logging in or reading credentials.
function Find-ClaudeExecutable {
    $override = [Environment]::GetEnvironmentVariable('CLAUDE_PATH', 'Process')
    if ($override) {
        if (Test-Path -LiteralPath $override -PathType Leaf) {
            if (Test-DesktopBundledClaude ([IO.Path]::GetFullPath($override))) { return [pscustomobject]@{ Path = $null; Status = 'desktop-bundled' } }
            return [pscustomobject]@{ Path = $override; Status = 'found' }
        }
        # An explicit override is authoritative, including when it is invalid.
        return [pscustomobject]@{ Path = $null; Status = 'invalid-override' }
    }
    $bundledSeen = $false
    foreach ($directory in @(([Environment]::GetEnvironmentVariable('PATH', 'Process') -split [IO.Path]::PathSeparator))) {
        $directory = $directory.Trim('"')
        if (-not $directory) { continue }
        $candidate = Join-Path $directory 'claude.exe'
        if (Test-Path -LiteralPath $candidate -PathType Leaf) {
            if (Test-DesktopBundledClaude $candidate) { $bundledSeen = $true; continue }
            return [pscustomobject]@{ Path = $candidate; Status = 'found' }
        }
    }
    $candidates = @()
    if ($env:USERPROFILE) { $candidates += Join-Path $env:USERPROFILE '.local\bin\claude.exe' }
    if ($env:LOCALAPPDATA) { $candidates += Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links\claude.exe' }
    if ($env:APPDATA) { $candidates += Join-Path $env:APPDATA 'npm\node_modules\@anthropic-ai\claude-code\bin\claude.exe' }
    foreach ($candidate in $candidates) {
        if (Test-Path -LiteralPath $candidate -PathType Leaf) { return [pscustomobject]@{ Path = $candidate; Status = 'found' } }
    }
    $execPath = [Environment]::GetEnvironmentVariable('CLAUDE_CODE_EXECPATH', 'Process')
    if ($bundledSeen -or ($execPath -and (Test-DesktopBundledClaude $execPath) -and (Test-Path -LiteralPath $execPath -PathType Leaf)) -or
        ($env:APPDATA -and (Test-Path -LiteralPath (Join-Path $env:APPDATA 'Claude\claude-code') -PathType Container))) {
        return [pscustomobject]@{ Path = $null; Status = 'desktop-bundled' }
    }
    if (Find-StoreBundledClaude) { return [pscustomobject]@{ Path = $null; Status = 'desktop-bundled' } }
    return [pscustomobject]@{ Path = $null; Status = 'missing' }
}

# I-246 shared pieces (item 3): the chat slot's agent, from the edition file (scripts/lib/edition-copy-lines.json keeps these two lines
# in step with shared/foundation/edition.json). The Claude edition keeps the check above; another edition's program is looked for by its
# command the way electron/brain/agent-program/discover.ts does (PATH .exe then the npm .cmd, then the usual install places).
$chatAgentProgram = 'DeepSeek Harness'
$chatAgentCommand = 'dsh'
function Find-AgentExecutable([string]$Command) {
    foreach ($directory in @(([Environment]::GetEnvironmentVariable('PATH', 'Process') -split [IO.Path]::PathSeparator))) {
        $directory = $directory.Trim('"')
        if (-not $directory) { continue }
        foreach ($name in @("$Command.exe", "$Command.cmd")) {
            $candidate = Join-Path $directory $name
            if (Test-Path -LiteralPath $candidate -PathType Leaf) { return [pscustomobject]@{ Path = $candidate; Status = 'found' } }
        }
    }
    $candidates = @()
    if ($env:USERPROFILE) { $candidates += Join-Path $env:USERPROFILE ".local\bin\$Command.exe" }
    if ($env:LOCALAPPDATA) { $candidates += Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Links\$Command.exe" }
    if ($env:APPDATA) { $candidates += Join-Path $env:APPDATA "npm\$Command.cmd" }
    # DeepSeek Harness's desktop install keeps dsh.cmd under its own program folder, not on PATH (electron/brain/chat-slot/deepseek-harness/program.ts).
    if ($Command -eq 'dsh' -and $env:LOCALAPPDATA) { $candidates += Join-Path $env:LOCALAPPDATA 'Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd' }
    foreach ($candidate in $candidates) {
        if (Test-Path -LiteralPath $candidate -PathType Leaf) { return [pscustomobject]@{ Path = $candidate; Status = 'found' } }
    }
    return [pscustomobject]@{ Path = $null; Status = 'missing' }
}

# Read-only: asks the official CLI whether it is signed in, without a parent Claude Code session's variables (inside the desktop
# app those would report the app's own connection, which soft hearts never uses). Never prints account details or touches credentials.
function Test-ClaudeLogin([string]$Executable) {
    try {
        $raw = Invoke-WithoutClaudeSession { & $Executable 'auth' 'status' 2>$null }
        if ($LASTEXITCODE -ne 0 -and -not $raw) { return $null }
        $status = ($raw -join '') | ConvertFrom-Json
        return [bool]$status.loggedIn
    } catch { return $null }
}

function Get-WindowsArch {
    try { $architecture = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString() }
    catch { $architecture = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE } }
    switch ($architecture.ToLowerInvariant()) {
        'arm64' { return 'arm64' }
        'x64' { return 'x64' }
        'amd64' { return 'x64' }
        default { throw "This preview requires Windows x64 or ARM64 (detected: $architecture)." }
    }
}

# Download/extraction cleanup is confined to the project's managed runtime folder.
function Assert-RuntimePath([string]$Target) {
    $absolute = [IO.Path]::GetFullPath($Target)
    $prefix = [IO.Path]::GetFullPath($runtimeRoot).TrimEnd('\') + '\'
    if (-not $absolute.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) {
        throw "Refusing a runtime operation outside $runtimeRoot"
    }
    return $absolute
}

function Install-PortableNode([string]$Architecture) {
    Write-Host 'Finding the current Node.js LTS from nodejs.org...'
    $releases = Invoke-RestMethod -Uri 'https://nodejs.org/dist/index.json' -TimeoutSec 60
    $release = $releases | Where-Object {
        $_.lts -and ($_.files -contains "win-$Architecture-zip") -and ([version]$_.version.TrimStart('v') -ge $minimumNode)
    } | Sort-Object { [version]$_.version.TrimStart('v') } -Descending | Select-Object -First 1
    if (-not $release) { throw "No supported official Node.js LTS ZIP was found for Windows $Architecture." }
    $version = $release.version
    if ($version -notmatch '^v\d+\.\d+\.\d+$') { throw 'Unexpected Node.js release metadata.' }
    $folderName = "node-$version-win-$Architecture"
    $archiveName = "$folderName.zip"
    $baseUrl = "https://nodejs.org/dist/$version"
    $manifest = (Invoke-WebRequest -UseBasicParsing -Uri "$baseUrl/SHASUMS256.txt" -TimeoutSec 60).Content
    if ($manifest -is [byte[]]) { $manifest = [Text.Encoding]::UTF8.GetString($manifest) }
    $entry = [regex]::Match($manifest, '(?m)^([a-fA-F0-9]{64})\s+\*?' + [regex]::Escape($archiveName) + '\s*$')
    if (-not $entry.Success) { throw "The official checksum manifest does not contain $archiveName." }
    $expected = $entry.Groups[1].Value
    New-Item -ItemType Directory -Path $runtimeRoot -Force | Out-Null
    $archive = Assert-RuntimePath (Join-Path $runtimeRoot $archiveName)
    $download = Assert-RuntimePath ("$archive.download-" + [guid]::NewGuid().ToString('N'))
    $extract = Assert-RuntimePath (Join-Path $runtimeRoot ('.extract-' + [guid]::NewGuid().ToString('N')))
    try {
        if (-not (Test-Path -LiteralPath $archive -PathType Leaf) -or (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $expected) {
            Write-Host "Downloading official $archiveName..."
            Invoke-WebRequest -UseBasicParsing -Uri "$baseUrl/$archiveName" -OutFile $download -TimeoutSec 300
            if ((Get-FileHash -LiteralPath $download -Algorithm SHA256).Hash -ne $expected) { throw 'Node.js ZIP SHA-256 verification failed; nothing was installed.' }
            Move-Item -LiteralPath $download -Destination $archive -Force
        }
        $target = Assert-RuntimePath (Join-Path $runtimeRoot $folderName)
        if (Test-Path -LiteralPath $target) { throw "An incomplete runtime already exists at $target. Ask Claude Code to inspect it before retrying." }
        Expand-Archive -LiteralPath $archive -DestinationPath $extract
        $unpacked = Assert-RuntimePath (Join-Path $extract $folderName)
        $verified = Get-NodeInfo (Join-Path $unpacked 'node.exe')
        if (-not $verified -or $verified.Version -ne $version.TrimStart('v') -or $verified.Arch -ne $Architecture) { throw 'The extracted Node.js runtime failed its version/architecture check.' }
        Move-Item -LiteralPath $unpacked -Destination $target
        return Get-NodeInfo (Join-Path $target 'node.exe')
    } finally {
        if (Test-Path -LiteralPath $download) { Remove-Item -LiteralPath (Assert-RuntimePath $download) -Force }
        if (Test-Path -LiteralPath $extract) { Remove-Item -LiteralPath (Assert-RuntimePath $extract) -Recurse -Force }
    }
}

function Invoke-Pnpm([string[]]$Arguments) {
    if ($script:node.Pnpm) { & $script:node.Path $script:node.Pnpm @Arguments }
    else { & $script:node.Path $script:node.Npm 'exec' '--yes' "--package=pnpm@$script:pnpmVersion" '--' 'pnpm' @Arguments }
    if ($LASTEXITCODE -ne 0) { throw "pnpm $($Arguments -join ' ') failed (exit $LASTEXITCODE)." }
}

# The type check. pnpm prints the "tsc --noEmit" line it is about to run on stderr; the script's own stderr is not redirected, but
# an agent or a wrapper that captures this script's stderr in Windows PowerShell 5.1 shows that harmless line as a red
# NativeCommandError, which looks like a failed install (found on a second computer, 2026-11-26). --silent drops only pnpm's own
# line: the compiler's output stays, and a non-zero exit still throws from Invoke-Pnpm with its message.
function Invoke-SetupTypecheck {
    Invoke-Pnpm -Arguments @('--silent', 'run', 'typecheck')
}

# The existing desktop:update path (scripts/update-desktop.mjs). It prints its own Chinese status; its output
# is not captured here, so Node writes straight to this console. If the host redirects it anyway, it is read as
# UTF-8 rather than the console code page (e.g. GBK). A failure only sets the exit code: the app is already running.
function Invoke-DesktopChannels([string]$Mode) {
    $consoleEncoding = [Console]::OutputEncoding
    try {
        [Console]::OutputEncoding = [Text.Encoding]::UTF8
        & $script:node.Path (Join-Path $projectRoot 'scripts\update-desktop.mjs') $Mode
        $script:desktopExitCode = $LASTEXITCODE
    } catch {
        [Console]::Error.WriteLine("soft hearts deep desktop channels: $($_.Exception.Message)")
        $script:desktopExitCode = 1
    } finally { [Console]::OutputEncoding = $consoleEncoding }
}

# Only the installed stable channel uses the real profile (%APPDATA%\soft-hearts-deep). The source app runs with the
# development profile (%APPDATA%\soft-hearts-deep-dev): scripts/source-profile.mjs seeds it once from stable and
# prints its folder as ASCII-only JSON, so no console code page can garble a non-ASCII path or its Chinese note.
function Get-SourceProfile {
    $raw = & $node.Path (Join-Path $projectRoot 'scripts\source-profile.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'The development profile for the source app could not be prepared (see above); the source app was not started.' }
    $answer = ($raw -join '') | ConvertFrom-Json
    $directory = [string]$answer.directory
    if (-not $directory -or -not [IO.Path]::IsPathRooted($directory) -or $directory.EndsWith('\') -or $directory.Contains('"') -or
        -not (Test-Path -LiteralPath $directory -PathType Container)) { throw 'The development profile for the source app is unavailable; the source app was not started.' }
    if ($answer.message) { Write-Host $answer.message }
    return $directory
}

# The usual start: the Electron runtime from node_modules runs this source folder with the development profile.
function Start-SourceApp {
    # Node prints UTF-8, but Windows PowerShell decodes native output with the console code page
    # (e.g. GBK), which garbles non-ASCII project paths (Chinese folder names). Read it as UTF-8.
    $consoleEncoding = [Console]::OutputEncoding
    try {
        [Console]::OutputEncoding = [Text.Encoding]::UTF8
        $electronExecutable = (& $node.Path '--input-type=commonjs' '-p' "require('electron')" | Out-String).Trim()
    } finally { [Console]::OutputEncoding = $consoleEncoding }
    if ($LASTEXITCODE -ne 0 -or -not $electronExecutable -or -not (Test-Path -LiteralPath $electronExecutable -PathType Leaf)) {
        # Fallback that needs no console decoding: electron records its binary name in path.txt.
        $pathFile = Join-Path $projectRoot 'node_modules\electron\path.txt'
        if (Test-Path -LiteralPath $pathFile -PathType Leaf) {
            $electronExecutable = Join-Path (Join-Path $projectRoot 'node_modules\electron\dist') ((Get-Content -LiteralPath $pathFile -Raw).Trim())
        }
    }
    if (-not $electronExecutable -or -not (Test-Path -LiteralPath $electronExecutable -PathType Leaf)) { throw 'Could not locate the prepared Electron executable.' }
    $projectArgument = '(?i)(?:^|\s)"?' + [regex]::Escape($projectRoot) + '"?(?:\s|$)'
    $existing = @(Get-CimInstance Win32_Process -Filter "Name = 'electron.exe'" | Where-Object {
        $_.ExecutablePath -and [string]::Equals($_.ExecutablePath, $electronExecutable, [StringComparison]::OrdinalIgnoreCase) -and
        $_.CommandLine -and $_.CommandLine -notmatch '--type=' -and $_.CommandLine -match $projectArgument
    })
    if ($existing.Count) {
        Write-Host "This source app is already running (PID $($existing[0].ProcessId)); no duplicate was launched."
        return
    }
    $sourceProfile = Get-SourceProfile
    # Do not pass a process-scoped PowerShell policy override into the real app.
    [Environment]::SetEnvironmentVariable('PSExecutionPolicyPreference', $null, 'Process')
    # Started from inside a Claude Code session: the app does not keep that session's variables (names only, never a value).
    $sessionVariables = @(Get-ClaudeSessionVariables)
    if ($sessionVariables.Count) { Write-Host "Started from inside a Claude Code session: these of its variables are not passed to the app: $($sessionVariables -join ', ')" }
    $launched = Invoke-WithoutClaudeSession { Start-Process -FilePath $electronExecutable -ArgumentList @(('"' + $projectRoot + '"'), ('"--user-data-dir=' + $sourceProfile + '"')) -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru }
    Write-Host "Started the soft hearts deep source app (PID $($launched.Id)) with the development profile $sourceProfile. Daily use belongs to the stable desktop shortcut, which keeps the real profile."
}

$previousPath = $env:PATH
$previousCache = $env:npm_config_cache
$previousNotifier = $env:npm_config_update_notifier
$previousElectronCache = $env:electron_config_cache
$previousElectronMode = $env:ELECTRON_RUN_AS_NODE
$previousProcessPolicy = [Environment]::GetEnvironmentVariable('PSExecutionPolicyPreference', 'Process')
$previousProtocol = [Net.ServicePointManager]::SecurityProtocol
$locationChanged = $false
try {
    if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) { throw 'Use this setup script on Windows x64 or ARM64. For another system, see START-HERE.md (the section just before step 1, titled about the system and who you are) and docs/PORTING.md section 4.' }
    $architecture = Get-WindowsArch
    $packageFile = Join-Path $projectRoot 'package.json'
    $package = Get-Content -LiteralPath $packageFile -Raw | ConvertFrom-Json
    if ($package.name -ne 'soft-hearts-deep' -or -not (Test-Path -LiteralPath (Join-Path $projectRoot 'pnpm-lock.yaml'))) { throw 'Open the complete soft hearts deep source folder, containing package.json and pnpm-lock.yaml.' }
    if ($package.packageManager -notmatch '^pnpm@(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(?:\+sha\d+\.[a-fA-F0-9]+)?$') { throw 'package.json must pin an exact pnpm version.' }
    $script:pnpmVersion = $Matches[1]
    if ($DesktopShortcut -or $RemoveDesktopShortcut) {
        # Shortcut only: no download, install, build or app launch.
        if ($CheckOnly -or $NoLaunch -or $UpdateDesktop -or $PromoteStable -or ($DesktopShortcut -and $RemoveDesktopShortcut)) { throw 'DesktopShortcut and RemoveDesktopShortcut run alone.' }
        $shortcutArguments = @('-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-File', (Join-Path $PSScriptRoot 'desktop-shortcut.ps1'), '-Action', $(if ($RemoveDesktopShortcut) { 'Remove' } else { 'Create' }), '-ProjectRoot', $projectRoot)
        if ($DesktopFolder) { $shortcutArguments += @('-DesktopFolder', $DesktopFolder) }
        if ($ReplaceExisting) { $shortcutArguments += '-Force' }
        & (Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe') @shortcutArguments
        exit $LASTEXITCODE
    }
    $script:node = Find-Node
    if ($PromoteStable) {
        # Promote only: no download, install, build or app launch. Nothing is rebuilt.
        if ($CheckOnly -or $NoLaunch -or $UpdateDesktop) { throw 'PromoteStable runs alone.' }
        if (-not $node) { throw 'Node.js was not found. Double-click start-soft-hearts.cmd once first; nothing was promoted.' }
        Invoke-DesktopChannels '--promote'
        exit $script:desktopExitCode
    }
    $claude = if ($chatAgentCommand -eq 'claude') { Find-ClaudeExecutable } else { Find-AgentExecutable $chatAgentCommand }
    Write-Host "soft hearts deep setup | Windows $architecture | pnpm $pnpmVersion"
    if ($chatAgentCommand -ne 'claude') {
        if ($claude.Status -eq 'found') { Write-Host "${chatAgentProgram}: $($claude.Path)" }
        else { Write-Warning "$chatAgentProgram ($chatAgentCommand) was not found. The app can start, but chat needs $chatAgentProgram installed and signed in (see START-HERE.md)." }
        # deep: ask Harness itself whether it is signed in (initialize, session/new and one setting with the app's chat-only patch, no prompt, no key;
        # scripts/editions/deep/harness-signed-in.mjs). Its own login files are never read here.
        if ($chatAgentCommand -eq 'dsh' -and $claude.Status -eq 'found' -and $node -and (Test-Path -LiteralPath (Join-Path $projectRoot 'scripts\editions\deep\harness-signed-in.mjs'))) {
            $signedIn = (& $node.Path (Join-Path $projectRoot 'scripts\editions\deep\harness-signed-in.mjs') $claude.Path | Out-String).Trim()
            if ($signedIn -eq 'account') { Write-Host 'DeepSeek Harness is signed in to your DeepSeek account. Chat will use it: no API key to paste.' }
            elseif ($signedIn -eq 'no-account') { Write-Warning 'DeepSeek Harness is not signed in to a DeepSeek account. Chat will work only if you saved a DeepSeek API key in Harness itself. Otherwise open DeepSeek Harness and sign in to your DeepSeek account (or, in Settings > Chat connection, switch to the direct API key).' }
            elseif ($signedIn -eq 'none') { Write-Warning 'DeepSeek Harness is installed but not signed in. Open DeepSeek Harness and sign in to your DeepSeek account, then chat will work. (Or, in Settings > Chat connection, switch to the direct API key.)' }
            else { Write-Warning 'Could not read whether DeepSeek Harness is signed in. If chat does not answer, open DeepSeek Harness and sign in to your DeepSeek account.' }
        }
    } elseif ($claude.Status -eq 'found') {
        Write-Host "Claude Code: $($claude.Path)"
        $loggedIn = Test-ClaudeLogin $claude.Path
        if ($loggedIn -eq $true) { Write-Host 'Claude Code reports that you are signed in. Chat will use your own login; this does not prove a reply works yet.' }
        elseif ($loggedIn -eq $false) { Write-Warning 'Claude Code is installed but not signed in. Sign in once: run "claude" in a terminal and finish the official sign-in (https://code.claude.com/docs/en/setup), then chat will work. The Claude desktop app''s own sign-in is not used.' }
        else { Write-Warning 'Could not read the Claude Code sign-in status. If chat fails, run "claude" in a terminal and sign in.' }
    } elseif ($claude.Status -eq 'desktop-bundled') {
        Write-Warning 'Only the Claude desktop app''s own copy of Claude Code was found. soft hearts cannot use it: it is not signed in on its own, and soft hearts never uses the desktop app''s connection or sign-in. Install the official Claude Code (https://code.claude.com/docs/en/setup) and sign in once by running "claude" in a terminal; then chat will work.'
    } elseif ($claude.Status -eq 'invalid-override') {
        Write-Warning 'CLAUDE_PATH points to a missing file. The app will not fall back to another executable; correct it before testing chat.'
    } else {
        Write-Warning 'Claude Code was not found. The app can start, but chat needs the official Claude Code (https://code.claude.com/docs/en/setup) and a sign-in.'
    }
    if ($CheckOnly) {
        if ($node) {
            Write-Host "Node.js $($node.Version) ($($node.Arch)): $($node.Path)"
            if ($node.Pnpm) { Write-Host "Pinned pnpm: $($node.Pnpm)" } else { Write-Host "npm: $($node.Npm)" }
        } else {
            Write-Host 'Node.js 22.12+ with npm or pinned pnpm is missing; normal setup can prepare the official portable LTS runtime.'
        }
        Write-Host "Dependencies present: $(Test-Path -LiteralPath (Join-Path $projectRoot 'node_modules'))"
        Write-Host "Build present: $(Test-Path -LiteralPath (Join-Path $projectRoot 'dist-electron\main.cjs'))"
        Write-Host 'Check only: no downloads, installs, builds, configuration changes or app launches.'
        return
    }
    [Net.ServicePointManager]::SecurityProtocol = $previousProtocol -bor [Net.SecurityProtocolType]::Tls12
    if (-not $node) { $script:node = Install-PortableNode $architecture }
    if (-not $node) { throw 'A working Node.js/npm runtime could not be prepared.' }
    Write-Host "Using Node.js $($node.Version) ($($node.Arch)): $($node.Path)"
    # These environment overrides apply only to this process and its children.
    $env:PATH = (Split-Path -Parent $node.Path) + [IO.Path]::PathSeparator + $previousPath
    $env:npm_config_cache = Join-Path $projectRoot '.local\npm-cache'
    # No "new version available" notices from npm or pnpm: they go to stderr, and an assisting agent that captures stderr in Windows PowerShell 5.1
    # sees them as red NativeCommandError lines that look like a failed install (found on a second computer, 2026-11-26).
    $env:npm_config_update_notifier = 'false'
    # Keep the Electron download inside this folder too.
    $env:electron_config_cache = Join-Path $projectRoot '.local\electron-cache'
    Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
    Push-Location -LiteralPath $projectRoot
    $locationChanged = $true
    Invoke-Pnpm -Arguments @('install', '--frozen-lockfile')
    # Electron 45 installs its binary on demand; prepare it without opening UI.
    & $node.Path '--input-type=commonjs' '-e' "require('electron')"
    if ($LASTEXITCODE -ne 0) { throw 'Electron runtime preparation failed. Keep the output and ask Claude Code to diagnose the download.' }
    # A type error must not keep the pet from starting, so the type check is only a warning here.
    # The development desktop channel update (scripts/update-desktop.mjs) still treats it as a hard gate.
    try { Invoke-SetupTypecheck }
    catch {
        Write-Warning 'The type check reported errors (see above). The pet still starts the usual way; the development desktop channel will not update until they are fixed. Keep this window and ask Claude to look at it.'
    }
    Invoke-Pnpm -Arguments @('run', 'build:app')
    if ($NoLaunch) { Write-Host 'Setup and build complete. No app was launched.' }
    else { Start-SourceApp }
    if ($UpdateDesktop) {
        Write-Host ''
        Write-Host 'soft hearts deep: installing or updating the development desktop channel and its shortcuts...'
        Invoke-DesktopChannels '--install'
        # 3 = the app was started the usual way; only the desktop channel update failed (its message is above).
        if ($script:desktopExitCode -ne 0) { exit 3 }
    }
} catch {
    [Console]::Error.WriteLine("soft hearts deep setup: $($_.Exception.Message)")
    exit 1
} finally {
    if ($locationChanged) { Pop-Location }
    $env:PATH = $previousPath
    $env:npm_config_cache = $previousCache
    $env:npm_config_update_notifier = $previousNotifier
    $env:electron_config_cache = $previousElectronCache
    $env:ELECTRON_RUN_AS_NODE = $previousElectronMode
    [Environment]::SetEnvironmentVariable('PSExecutionPolicyPreference', $previousProcessPolicy, 'Process')
    [Net.ServicePointManager]::SecurityProtocol = $previousProtocol
}
