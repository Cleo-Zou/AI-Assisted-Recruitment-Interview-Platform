param([ValidateSet('zh-CN','en-US')][string]$Language)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$audio=[IO.MemoryStream]::new()
[Console]::OpenStandardInput().CopyTo($audio)
$audio.Position=0
$engine=[System.Speech.Recognition.SpeechRecognitionEngine]::new([Globalization.CultureInfo]::GetCultureInfo($Language))
try {
  $engine.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
  $format=[System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
  $engine.SetInputToAudioStream($audio,$format)
  for($i=0;$i -lt 150;$i++){
    try {
      $result=$engine.Recognize([TimeSpan]::FromSeconds(180))
    }catch [System.InvalidOperationException] {
      if($i -gt 0 -and $engine.AudioState -eq 'Stopped'){break}
      throw
    }
    if($null -eq $result){break}
    [Console]::WriteLine($result.Text)
  }
}finally{
  $engine.Dispose()
  $audio.Dispose()
}
