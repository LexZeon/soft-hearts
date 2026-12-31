/**
 * I-286 step 4: the one fixed Windows PowerShell program behind the system voice's shadow (./host.ts). It stays running while the shadow
 * is in use and says, silently and into memory, the words the window asks for in the same OneCore voice the browser speaks with
 * (Windows.Media.SpeechSynthesis, the engine Chromium 156 reads with on Windows: measured on 12-08, docs/claude/2026-12-08-i286-lipsync-plan.md
 * "第 4 步"). No file, no network, no log: the sound goes back over its stdout as base64 and is dropped by the host once read.
 *
 * Lines in (stdin, ASCII only): {"id":n,"voice":index,"rate":speakingRate,"text":"<base64 of UTF-8>"}. Lines out (stdout, ASCII only):
 * first {"voices":[["<base64 name>","lang"],...]} (the voices' descriptions: the very names the browser lists), then one answer per
 * request, {"id":n,"wav":"<base64>","words":[[first,last,ms],...]} or {"id":n,"error":"word"}. It ends when its stdin closes (the app
 * went away) or on the first line it cannot read.
 * ASCII only on purpose: Windows PowerShell 5.1 reads -EncodedCommand as UTF-16, and the lines carry only base64, digits and words.
 */
export const SHADOW_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$out = [Console]::Out
$inv = [Globalization.CultureInfo]::InvariantCulture
function Send([string]$line) { $out.WriteLine($line); $out.Flush() }
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation` + '`' + String.raw`1' })[0]
  $null = [Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType = WindowsRuntime]
  $null = [Windows.Media.SpeechSynthesis.SpeechSynthesisStream, Windows.Media.SpeechSynthesis, ContentType = WindowsRuntime]
  $streamType = [Windows.Media.SpeechSynthesis.SpeechSynthesisStream]
  $synth = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
  $synth.Options.IncludeWordBoundaryMetadata = $true
  $voices = @([Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices)
} catch { Send '{"voices":[],"error":"engine"}'; exit 0 }
$list = @()
foreach ($v in $voices) { $list += ('["' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string]$v.Description)) + '","' + ([string]$v.Language -replace '[^A-Za-z0-9-]', '') + '"]') }
Send ('{"voices":[' + ($list -join ',') + ']}')
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $id = 0
  try {
    $req = $line | ConvertFrom-Json
    $id = [int]$req.id
    $index = [int]$req.voice
    if ($index -lt 0 -or $index -ge $voices.Count) { Send ('{"id":' + $id + ',"error":"voice"}'); continue }
    $text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([string]$req.text))
    $synth.Voice = $voices[$index]
    $synth.Options.SpeakingRate = [double]$req.rate
    $synth.Options.AudioPitch = 1.0
    $task = $asTask.MakeGenericMethod($streamType).Invoke($null, @($synth.SynthesizeTextToStreamAsync($text)))
    if (-not $task.Wait(8000)) { Send ('{"id":' + $id + ',"error":"timeout"}'); continue }
    $stream = $task.Result
    $words = @()
    foreach ($track in $stream.TimedMetadataTracks) {
      foreach ($cue in $track.Cues) {
        if ($null -eq $cue.StartPositionInInput) { continue }
        $words += ('[' + [int]$cue.StartPositionInInput + ',' + [int]$cue.EndPositionInInput + ',' + [math]::Round($cue.StartTime.TotalMilliseconds, 1).ToString($inv) + ']')
      }
    }
    $net = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)
    $mem = New-Object IO.MemoryStream
    $net.CopyTo($mem)
    $net.Dispose(); $stream.Dispose()
    Send ('{"id":' + $id + ',"wav":"' + [Convert]::ToBase64String($mem.ToArray()) + '","words":[' + ($words -join ',') + ']}')
    $mem.Dispose()
  } catch { Send ('{"id":' + $id + ',"error":"synth"}') }
}
`;
