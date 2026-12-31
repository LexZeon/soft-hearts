# I-286 step 4: where each word of the eval sentences starts (SAPI SpeakProgress), for the system voice row of pipeline-eval.mjs: the
# browser reports exactly these word boundaries while it speaks. Writes words/<id>.json ([[first char, last char, ms], ...]) for each
# <id>.json of generate.ps1 (a subfolder: score.mjs reads every .json beside the wavs), from the same voice, text and format (the same sound). ASCII only (PowerShell 5.1 mangles UTF-8 source).
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts/voice/lipsync-eval/word-marks.ps1 [-OutDir .local/lipsync-eval]
param([string]$OutDir = "")
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = (Resolve-Path (Join-Path $here "..\..\..")).Path
if ($OutDir -eq "") { $OutDir = Join-Path $root ".local\lipsync-eval" }

Add-Type -AssemblyName System.Speech
Add-Type -ReferencedAssemblies System.Speech -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Speech.Synthesis;
public class WordRecorder {
  public List<double[]> Words = new List<double[]>();   // first char, char count, start ms (SAPI's AudioPosition)
  public WordRecorder(SpeechSynthesizer s) {
    s.SpeakProgress += delegate(object o, SpeakProgressEventArgs e) {
      Words.Add(new double[] { e.CharacterPosition, e.CharacterCount, e.AudioPosition.TotalMilliseconds });
    };
  }
}
"@

$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(24000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$recorder = New-Object WordRecorder($synth)
$count = 0
$wordsDir = Join-Path $OutDir "words"
New-Item -ItemType Directory -Force $wordsDir | Out-Null
foreach ($file in Get-ChildItem -Path $OutDir -Filter "*.json" | Where-Object { $_.Name -match "^[a-z]+-[0-9]+\.json$" }) {
  $item = [IO.File]::ReadAllText($file.FullName, [Text.Encoding]::UTF8) | ConvertFrom-Json
  $synth.SelectVoice($item.voice)
  $recorder.Words.Clear()
  $stream = New-Object IO.MemoryStream
  $synth.SetOutputToAudioStream($stream, $fmt)
  $synth.Speak([string]$item.text)
  $synth.SetOutputToNull()
  $stream.Dispose()
  # The same 24 kHz quirk as generate.ps1: AudioPosition runs 1.5 times fast; scale it back to real time here.
  $marks = @()
  foreach ($w in $recorder.Words) { $marks += ,@([int]$w[0], ([int]$w[0] + [int]$w[1] - 1), [math]::Round($w[2] * 16000.0 / 24000.0, 2)) }
  $json = ConvertTo-Json -InputObject $marks -Compress -Depth 4
  [IO.File]::WriteAllText((Join-Path $wordsDir ($item.id + ".json")), $json, (New-Object Text.UTF8Encoding($false)))
  $count++
}
Write-Host ("word marks: " + $count + " sentences -> " + $wordsDir)
