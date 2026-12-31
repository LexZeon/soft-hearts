# The machine's nonpaged kernel pool in bytes (psapi GetPerformanceInfo). No admin rights, no WMI (a cold WMI answer took 13 s here), no
# compiler: the one Windows call is defined with reflection, so this is a PowerShell start and nothing else. ASCII only (PowerShell 5.1).
$ErrorActionPreference = 'Stop'
$name = New-Object System.Reflection.AssemblyName 'SoftHeartsPool'
$module = [AppDomain]::CurrentDomain.DefineDynamicAssembly($name, 'Run').DefineDynamicModule('m')
$type = $module.DefineType('Native', 'Public,Class')
$method = $type.DefinePInvokeMethod('GetPerformanceInfo', 'psapi.dll', 'Public,Static,PinvokeImpl', 'Standard', [bool], @([byte[]], [int]), 'Winapi', 'Unicode')
$method.SetImplementationFlags('PreserveSig')
$native = $type.CreateType()
# PERFORMANCE_INFORMATION: DWORD cb, then SIZE_T fields; KernelNonpaged is the 9th of them, PageSize the 10th.
$word = [IntPtr]::Size
$size = $word * 11 + 12; if ($word -eq 8) { $size = 104 }
$buffer = New-Object byte[] $size
[BitConverter]::GetBytes([int]$size).CopyTo($buffer, 0)
if (-not $native::GetPerformanceInfo($buffer, $size)) { throw 'GetPerformanceInfo failed' }
function Read-Word([int]$index) { if ($word -eq 8) { [BitConverter]::ToInt64($buffer, $word * $index) } else { [int64][BitConverter]::ToUInt32($buffer, $word * $index) } }
[Console]::Out.WriteLine((Read-Word 9) * (Read-Word 10))
