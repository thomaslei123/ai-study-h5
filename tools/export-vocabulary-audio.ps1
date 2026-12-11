param([Parameter(Mandatory=$true)][string]$Queue,
      [Parameter(Mandatory=$true)][string]$Ffmpeg,
      [Parameter(Mandatory=$true)][string]$Scratch)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$repoRoot=Split-Path $PSScriptRoot -Parent
$destination=Join-Path $repoRoot 'assets/word-audio'
[IO.Directory]::CreateDirectory($destination) | Out-Null
[IO.Directory]::CreateDirectory($Scratch) | Out-Null
$items=Get-Content -LiteralPath $Queue -Raw -Encoding UTF8 | ConvertFrom-Json
$speaker=New-Object System.Speech.Synthesis.SpeechSynthesizer
$speaker.SelectVoice('Microsoft Zira Desktop')
$speaker.Rate=0
$speaker.Volume=100
$wave=Join-Path $Scratch 'word.wav'
$count=0
try {
  foreach($item in $items){
    $mp3=Join-Path $destination ($item.id+'.mp3')
    if(!(Test-Path -LiteralPath $mp3)){
      $speaker.SetOutputToWaveFile($wave)
      $speaker.Speak([string]$item.text)
      $speaker.SetOutputToNull()
      & $Ffmpeg -hide_banner -loglevel error -y -i $wave -af 'loudnorm=I=-18:TP=-1.5:LRA=7' -ar 24000 -ac 1 -b:a 64k -map_metadata -1 $mp3
      if($LASTEXITCODE -ne 0){throw "Encoding failed for $($item.id)"}
    }
    $count++
    if($count % 250 -eq 0){Write-Output "$count / $($items.Count) audio files ready"}
  }
} finally {$speaker.Dispose()}
Write-Output "Completed: $count audio files."
