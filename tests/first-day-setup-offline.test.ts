// A new computer with no network (docs/claude/2026-12-25-night-firstday.md): the installer says so, not only PowerShell's own words.
// The real function is read out of scripts/setup.ps1 and run with a download that fails; nothing is fetched or installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

test('the installer names the network when it cannot download Node.js', { skip: process.platform !== 'win32' }, () => {
  const setup = path.resolve('scripts/setup.ps1').replaceAll("'", "''");
  const script = `$ProgressPreference = 'SilentlyContinue'; $ErrorActionPreference = 'Stop'; Set-StrictMode -Version Latest
    $ast = [Management.Automation.Language.Parser]::ParseFile('${setup}', [ref]$null, [ref]$null)
    foreach ($name in 'Invoke-Download', 'Install-PortableNode') {
      $found = $ast.Find({ param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name }, $true)
      if ($found) { . ([scriptblock]::Create($found.Extent.Text)) }
    }
    $offlineHint = $ast.Find({ param($node) $node -is [Management.Automation.Language.AssignmentStatementAst] -and $node.Left.Extent.Text -eq '$offlineHint' }, $true)
    if ($offlineHint) { . ([scriptblock]::Create($offlineHint.Extent.Text)) }
    function Invoke-RestMethod { throw 'The remote name could not be resolved' }
    try { Install-PortableNode 'x64' | Out-Null } catch { Write-Output $_.Exception.Message }`;
  const said = execFileSync('powershell.exe', ['-NoProfile', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  assert.match(said, /Check that this computer is online/);
  assert.match(said, /The remote name could not be resolved/, 'the original reason stays');
});
