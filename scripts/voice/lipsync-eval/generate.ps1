# I-286 step 1: ground truth for lip-sync scoring from Windows' built-in voices (System.Speech, offline, free).
# ASCII only on purpose (PowerShell 5.1 mangles UTF-8 source); the sentence file is read as UTF-8 explicitly.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts/voice/lipsync-eval/generate.ps1 [-OutDir .local/lipsync-eval] [-Only zh|en]
param(
  [string]$OutDir = "",
  [string]$Only = ""
)
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = (Resolve-Path (Join-Path $here "..\..\..")).Path
if ($OutDir -eq "") { $OutDir = Join-Path $root ".local\lipsync-eval" }
New-Item -ItemType Directory -Force $OutDir | Out-Null

Add-Type -AssemblyName System.Speech
Add-Type -ReferencedAssemblies System.Speech -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Speech.Synthesis;
public class VisemeRecorder {
  public List<double[]> Visemes = new List<double[]>();   // start ms, viseme id, duration ms, next viseme id
  public List<string> Phonemes = new List<string>();      // "start|duration|phoneme|emphasis"
  public VisemeRecorder(SpeechSynthesizer s) {
    s.VisemeReached += delegate(object o, VisemeReachedEventArgs e) {
      Visemes.Add(new double[] { e.AudioPosition.TotalMilliseconds, e.Viseme, e.Duration.TotalMilliseconds, e.NextViseme });
    };
    s.PhonemeReached += delegate(object o, PhonemeReachedEventArgs e) {
      Phonemes.Add(e.AudioPosition.TotalMilliseconds.ToString("0.###") + "|" + e.Duration.TotalMilliseconds.ToString("0.###") + "|" + e.Phoneme + "|" + e.Emphasis);
    };
  }
}
"@

$sentences = [IO.File]::ReadAllText((Join-Path $here "sentences.json"), [Text.Encoding]::UTF8) | ConvertFrom-Json
$voices = @(
  @{ name = "Microsoft Huihui Desktop"; lang = "zh"; short = "huihui" },
  @{ name = "Microsoft Zira Desktop";   lang = "en"; short = "zira" },
  @{ name = "Microsoft David Desktop";  lang = "en"; short = "david" }
)
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(24000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$recorder = New-Object VisemeRecorder($synth)
$summary = @()
foreach ($v in $voices) {
  if ($Only -ne "" -and $Only -ne $v.lang) { continue }
  $synth.SelectVoice($v.name)
  $items = $sentences.($v.lang)
  $i = 0
  foreach ($item in $items) {
    $i++
    $id = "{0}-{1:00}" -f $v.short, $i
    $wav = Join-Path $OutDir ($id + ".wav")
    $recorder.Visemes.Clear(); $recorder.Phonemes.Clear()
    $synth.SetOutputToWaveFile($wav, $fmt)
    $synth.Speak($item.text)
    $synth.SetOutputToNull()
    $vis = @()
    foreach ($r in $recorder.Visemes) { $vis += ,@([double]$r[0], [int]$r[1], [double]$r[2], [int]$r[3]) }
    # Measured on 12-08: with a 24 kHz output SAPI's AudioPosition (event start times) runs 1.5 times too fast, as if bytes were divided by
    # a 16 kHz rate, while the Duration fields and the wav are true. positionScale puts the start times back in real time (score.mjs applies it).
    $obj = [ordered]@{ id = $id; voice = $v.name; lang = $v.lang; text = $item.text; tags = $item.tags; sampleRate = 24000; positionScale = (16000.0 / 24000.0); visemes = $vis; phonemes = @($recorder.Phonemes) }
    $json = $obj | ConvertTo-Json -Depth 6 -Compress
    [IO.File]::WriteAllText((Join-Path $OutDir ($id + ".json")), $json, (New-Object Text.UTF8Encoding($false)))
    $summary += ("{0} visemes={1} phonemes={2}" -f $id, $recorder.Visemes.Count, $recorder.Phonemes.Count)
  }
}
$summary | ForEach-Object { Write-Host $_ }
Write-Host ("done: " + $summary.Count + " sentences -> " + $OutDir)
