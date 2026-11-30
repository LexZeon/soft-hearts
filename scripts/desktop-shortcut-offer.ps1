#Requires -Version 5.1
# After the first successful start through start-soft-hearts.cmd (a ZIP unpacked by hand): offer the "soft hearts deep" desktop shortcut once.
# docs/claude/2026-11-26-install-small-fixes.md. The agent path (START-HERE.md) never goes through here; it runs setup.ps1 -DesktopShortcut itself.
#   One plain question in the console, in the user's language (the Windows display language: Chinese when it is zh, English otherwise).
#   Enter or Y = make it (scripts/desktop-shortcut.ps1 -Action Create, the same ownership rules: a shortcut the user made is never
#   overwritten, exit code 2 is reported and nothing changes). N = remembered in <project>\.local\desktop-shortcut-offer.txt, never asked again.
#   Once it has been answered or made, the same file keeps it quiet on later starts; deleting the shortcut later is harmless and is not re-asked.
#   No answer (input closed) = nothing happens and nothing is remembered. A failure here never fails the start (the cmd ignores the exit code).
# -DesktopFolder and -Language are for tests (they never touch the real desktop). ASCII only; Chinese text is written as \u escapes.
param(
    [string]$ProjectRoot = $env:SH_ROOT,
    [string]$DesktopFolder = '',
    [ValidateSet('auto', 'en', 'zh')][string]$Language = 'auto'
)
$ErrorActionPreference = 'Stop'
try {
    if (-not $ProjectRoot) { exit 0 }
    $ProjectRoot = [IO.Path]::GetFullPath($ProjectRoot).TrimEnd('\')
    $stateFile = Join-Path $ProjectRoot '.local\desktop-shortcut-offer.txt'
    if (Test-Path -LiteralPath $stateFile -PathType Leaf) { exit 0 }
    $maker = Join-Path $ProjectRoot 'scripts\desktop-shortcut.ps1'
    if (-not (Test-Path -LiteralPath $maker -PathType Leaf)) { exit 0 }
    $chinese = if ($Language -eq 'auto') { [Globalization.CultureInfo]::CurrentUICulture.Name -like 'zh*' } else { $Language -eq 'zh' }
    if ($chinese) {
        $ask = [regex]::Unescape('\u8981\u5728\u684c\u9762\u653e\u4e00\u4e2a\u201csoft hearts deep\u201d\u5feb\u6377\u65b9\u5f0f\u5417\uff1f\u4ee5\u540e\u53cc\u51fb\u5b83\u5c31\u80fd\u542f\u52a8\u5979\u3002[Y/n] ')
        $placed = [regex]::Unescape('\u5df2\u653e\u5728\u684c\u9762\uff1a')
        $declined = [regex]::Unescape('\u597d\u7684\uff0c\u4ee5\u540e\u4e0d\u518d\u95ee\u3002\u60f3\u8981\u7684\u8bdd\uff0c\u5728\u8fd9\u4e2a\u6587\u4ef6\u5939\u91cc\u8fd0\u884c ') + '.\scripts\setup.ps1 -DesktopShortcut' + [regex]::Unescape(' \u5c31\u884c\u3002')
        $kept = [regex]::Unescape('\u684c\u9762\u4e0a\u5df2\u7ecf\u6709\u4e00\u4e2a\u540c\u540d\u7684\u5feb\u6377\u65b9\u5f0f\uff08\u4e0d\u662f\u8fd9\u91cc\u505a\u7684\uff09\uff0c\u6ca1\u6709\u52a8\u5b83\u3002')
        $failed = [regex]::Unescape('\u6ca1\u80fd\u653e\u4e0a\u5feb\u6377\u65b9\u5f0f\uff0c\u4e0a\u9762\u6709\u539f\u56e0\uff1b\u4e0d\u5f71\u54cd\u5979\u8fd0\u884c\u3002')
    } else {
        $ask = 'Put a "soft hearts deep" shortcut on your desktop, so you can start her with a double-click? [Y/n] '
        $placed = 'The shortcut is on your desktop: '
        $declined = 'Okay, not asking again. To add it later, run .\scripts\setup.ps1 -DesktopShortcut in this folder.'
        $kept = 'There is already a shortcut with that name on your desktop (not made here); it was left alone.'
        $failed = 'The shortcut could not be made (the reason is above); she runs the same without it.'
    }
    function Save-Answer([string]$Word) {
        New-Item -ItemType Directory -Path (Split-Path -Parent $stateFile) -Force | Out-Null
        [IO.File]::WriteAllText($stateFile, $Word + "`r`n")
    }
    Write-Host ''
    [Console]::Write($ask)
    $answer = [Console]::In.ReadLine()
    if ($null -eq $answer) { exit 0 }
    $answer = $answer.Trim()
    if ($answer -match '^(?i:n|no)$') { Save-Answer 'declined'; Write-Host $declined; exit 0 }
    if ($answer -ne '' -and $answer -notmatch '^(?i:y|yes)$') { exit 0 }
    $target = if ($DesktopFolder) { $DesktopFolder } else { [Environment]::GetFolderPath('Desktop') }
    $arguments = @('-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-File', $maker, '-Action', 'Create', '-ProjectRoot', $ProjectRoot, '-DesktopFolder', $target)
    & (Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe') @arguments
    $code = $LASTEXITCODE
    if ($code -eq 0) { Save-Answer 'created'; Write-Host ($placed + $target) }
    elseif ($code -eq 2) { Save-Answer 'kept-existing'; Write-Host $kept }
    else { Write-Host $failed }
} catch {
    [Console]::Error.WriteLine("soft hearts deep desktop shortcut offer: $($_.Exception.Message)")
}
exit 0
