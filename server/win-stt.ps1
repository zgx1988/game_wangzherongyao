param(
  [int]$TimeoutSeconds = 7
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

try {
  Add-Type -AssemblyName System.Speech
  $culture = [System.Globalization.CultureInfo]::GetCultureInfo('zh-CN')
  $rec = New-Object System.Speech.Recognition.SpeechRecognitionEngine($culture)

  # Load freeform Chinese dictation grammar
  $dictation = New-Object System.Speech.Recognition.DictationGrammar
  $dictation.Name = 'ChineseDictation'
  $rec.LoadGrammar($dictation)

  # Configure natural responsiveness for tactical voice commands
  $rec.InitialSilenceTimeout = [TimeSpan]::FromSeconds($TimeoutSeconds)
  $rec.BabbleTimeout = [TimeSpan]::FromSeconds($TimeoutSeconds + 2)
  $rec.EndSilenceTimeout = [TimeSpan]::FromMilliseconds(950)
  $rec.EndSilenceTimeoutAmbiguous = [TimeSpan]::FromMilliseconds(1100)

  $rec.SetInputToDefaultAudioDevice()
  $result = $rec.Recognize([TimeSpan]::FromSeconds($TimeoutSeconds + 4))
  $rec.Dispose()

  if ($null -ne $result -and -not [string]::IsNullOrWhiteSpace($result.Text)) {
    $b64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($result.Text.Trim()))
    Write-Output ("OK:" + $b64)
  } else {
    Write-Output "EMPTY"
  }
} catch {
  $errMsg = $_.Exception.Message
  $b64Err = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($errMsg))
  Write-Output ("ERR:" + $b64Err)
}
