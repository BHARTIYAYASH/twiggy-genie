# Multilingual microphone verification

## Device check

Use HTTPS or localhost with Sarvam configured. Open the microphone menu and select **Test my microphone**. Pick a prompt, tap **Record sample** and read the line after “Listening” appears. Pause to finish. Compare the transcript and word errors. Repeat at least three times per language, including one noisy environment. Check quantities and exclusions individually even on a low error rate. The chosen practice language does not change chat preferences.

The 24 choices cover English, Hindi, Marathi, Hinglish and the other 20 supported Indian languages. Hinglish uses the Hindi speech locale. The smaller prompts use native menu phrases. Different scripts, transliteration and spellings can score differently for the same meaning.

The test uses the same microphone, 16 kHz audio worklet, silence detection and authenticated /api/hear endpoint as conversation mode. The browser stops recording before transcription. Each submitted sample goes to Sarvam and may use provider credit. Cancel before the pause to avoid sending a sample. Closing the dialog, leaving the tab or pressing Escape aborts the check. No chat or checkout capability is passed to the test module. Twiggy keeps no test history. Never read private information.

## Measurement

Word error rate = (substitutions + deletions + insertions) / reference word count. Word comparison normalizes Unicode, casing, punctuation and digit scripts. Rates can exceed 100% when a transcript adds words. This measures transcription only. A low rate does not prove dietary correctness or order safety.

## Reproduce offline

Run node --test tests/mic-check.test.js tests/voice-ui.test.js. For Chrome, make an isolated synthetic fixture in PowerShell, assuming the existing Playwright environment.

```powershell
New-Item -ItemType Directory -Force .tmp | Out-Null
$voice = New-Object -ComObject SAPI.SpVoice
$audio = New-Object -ComObject SAPI.SpFileStream
$audio.Open((Join-Path (Get-Location) '.tmp/mic-dosa.wav'), 3, $false)
try {
  $voice.AudioOutputStream = $audio
  $voice.Speak('Show me two dosas without peanuts. <silence msec="1600"/>', 8)
} finally { $audio.Close() }
node tests/mic-browser.mjs
```

The browser test accepts another synthetic WAV path as its first argument. Include a trailing pause of at least 1.2 seconds. The browser test passed with a virtual microphone and Windows synthetic speech. All 24 prompts fitted at 320 pixels. Two recordings passed WAV validation. Mock transcription exercised exact and imperfect scoring. Escape stopped a third recording. No chat requests occurred. This run provides no measured human microphone or Sarvam accuracy. Physical recordings need a consenting speaker at the device.
