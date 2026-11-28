# Windows OCR helper: the OCR built into Windows 10/11 (Windows.Media.Ocr), same protocol as tools/ocr.swift.
#   ocr.ps1 <image>     prints a JSON array of recognized lines with character boxes
#   ocr.ps1 serve       reads image paths from stdin (one per line) and writes one JSON object per line:
#                       {"lines":[...]} or {"error":"..."}; the OCR engine is created once for all images
# Line: {text, confidence, box, chars:[{i, c, box}]}. Boxes are normalized [x, y, w, h] with a top-left origin.
# Windows reports word boxes only: every character gets its word's box (the extractor splits shared boxes evenly,
# as it does for Vision). Windows reports no confidence: always 1.
# Runs on Windows PowerShell 5.1 (part of Windows): powershell -NoProfile -ExecutionPolicy Bypass -File ocr.ps1 ...
# The mode is "serve" without dashes: PowerShell takes any argument starting with "-" as a parameter name, so
# "--serve" fails with "A parameter cannot be found that matches parameter name '-serve'" before the script runs.
param([Parameter(Position = 0)][string]$Arg)
$ErrorActionPreference = 'Stop'
# UTF-8 streams on the raw standard handles. Not [Console]::InputEncoding/OutputEncoding or [Console]::In/Out:
# those need a console, and the desktop app starts this script without one ("The handle is invalid" -> exit 1).
$utf8 = New-Object System.Text.UTF8Encoding $false
$stdout = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput(), $utf8); $stdout.AutoFlush = $true
$stderr = New-Object System.IO.StreamWriter([Console]::OpenStandardError(), $utf8); $stderr.AutoFlush = $true
$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), $utf8)

try {
  if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') {
    throw "PowerShell runs in $($ExecutionContext.SessionState.LanguageMode) mode here (restricted by a system policy), which can't use Windows OCR"
  }
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
  $null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
  $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
  $null = [Windows.Media.Ocr.OcrEngine, Windows.Media.Ocr, ContentType = WindowsRuntime]
  $null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
} catch {
  $stderr.WriteLine("ocr: cannot load Windows OCR: $($_.Exception.Message)")
  exit 1
}

# WinRT async operations -> .NET tasks (PowerShell can't await them directly).
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
function Await($op, [Type]$type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  $null = $task.Wait(-1)
  $task.Result
}

function New-OcrEngine {
  $en = New-Object Windows.Globalization.Language 'en-US'
  if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($en)) { return [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($en) }
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  if (-not $engine) {
    throw 'No Windows OCR language is installed. Install English OCR (as administrator): Add-WindowsCapability -Online -Name "Language.OCR~~~en-US~0.0.1.0"'
  }
  $stderr.WriteLine("ocr: English OCR is not installed, using $($engine.RecognizerLanguage.LanguageTag). For best results run (as administrator): Add-WindowsCapability -Online -Name `"Language.OCR~~~en-US~0.0.1.0`"")
  $engine
}

function Round6([double]$v) { [math]::Round($v, 6) }

function Recognize($engine, [string]$path) {
  $full = [System.IO.Path]::GetFullPath($path)
  if (-not (Test-Path -LiteralPath $full -PathType Leaf)) { throw "cannot read image $path" }
  $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($full)) ([Windows.Storage.StorageFile])
  $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  try {
    $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $w = [double]$decoder.OrientedPixelWidth; $h = [double]$decoder.OrientedPixelHeight
    $max = [Windows.Media.Ocr.OcrEngine]::MaxImageDimension
    $transform = New-Object Windows.Graphics.Imaging.BitmapTransform
    if ($w -gt $max -or $h -gt $max) { # scale large images down to what the engine accepts (boxes are normalized anyway)
      $s = $max / [math]::Max($w, $h)
      $transform.ScaledWidth = [uint32][math]::Floor($w * $s); $transform.ScaledHeight = [uint32][math]::Floor($h * $s)
      $w = [double]$transform.ScaledWidth; $h = [double]$transform.ScaledHeight
    }
    $bitmap = Await ($decoder.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,
      [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied, $transform,
      [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation,
      [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
  } finally { $stream.Dispose() }

  $lines = New-Object System.Collections.ArrayList
  foreach ($line in $result.Lines) {
    $text = ''; $chars = New-Object System.Collections.ArrayList
    $x0 = [double]::MaxValue; $y0 = [double]::MaxValue; $x1 = 0.0; $y1 = 0.0
    foreach ($word in $line.Words) {
      if ($text.Length) { $text += ' ' }
      $r = $word.BoundingRect
      $box = @((Round6 ($r.X / $w)), (Round6 ($r.Y / $h)), (Round6 ($r.Width / $w)), (Round6 ($r.Height / $h)))
      $x0 = [math]::Min($x0, $r.X); $y0 = [math]::Min($y0, $r.Y)
      $x1 = [math]::Max($x1, $r.X + $r.Width); $y1 = [math]::Max($y1, $r.Y + $r.Height)
      for ($k = 0; $k -lt $word.Text.Length; $k++) {
        $c = $word.Text[$k]
        if (-not [char]::IsWhiteSpace($c)) { $null = $chars.Add([ordered]@{ i = $text.Length + $k; c = [string]$c; box = $box }) }
      }
      $text += $word.Text
    }
    if (-not $text.Length) { continue }
    $null = $lines.Add([ordered]@{
      text = $text; confidence = 1
      box = @((Round6 ($x0 / $w)), (Round6 ($y0 / $h)), (Round6 (($x1 - $x0) / $w)), (Round6 (($y1 - $y0) / $h)))
      chars = $chars.ToArray()
    })
  }
  , $lines.ToArray()
}

function ToJson($obj) { ConvertTo-Json -InputObject $obj -Compress -Depth 8 }

if ($Arg -eq 'serve' -or $Arg -eq '--serve') {
  # Without an engine every request gets the reason as its error (the caller shows it), instead of a silent exit.
  $engine = $null; $engineError = $null
  try { $engine = New-OcrEngine } catch { $engineError = $_.Exception.Message }
  while ($null -ne ($line = $stdin.ReadLine())) {
    $path = $line.Trim()
    if (-not $path) { continue }
    try {
      if ($engineError) { throw $engineError }
      $out = ToJson ([ordered]@{ lines = (Recognize $engine $path) })
    }
    catch { $out = ToJson @{ error = $_.Exception.Message } }
    $stdout.WriteLine($out)
  }
} elseif ($Arg) {
  try { $stdout.WriteLine((ToJson (Recognize (New-OcrEngine) $Arg))) }
  catch { $stderr.WriteLine($_.Exception.Message); exit 1 }
} else {
  $stderr.WriteLine('usage: ocr.ps1 <image> | ocr.ps1 serve'); exit 1
}
