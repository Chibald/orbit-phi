param([string]$action = 'watch', [int]$seconds = 0)
# Asks Windows what Spotify is playing (the media info shown with the volume controls).
# Needs Windows PowerShell 5.1: PowerShell 7 cannot load these Windows types this way.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$TIMEOUT_MS = 4000
$MAX_FAILURES = 10
# Spotify often updates the title before the cover, so read the cover again a few times.
$COVER_TICKS = @(0, 2, 4, 8)
$MAX_COVER_TICK = 20

# The JSON lines are plain ASCII; this is for error messages in other languages.
try { [Console]::OutputEncoding = New-Object Text.UTF8Encoding $false } catch { }

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Wait-Operation($operation, $type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
  if (-not $task.Wait($TIMEOUT_MS)) { throw 'Windows is not responding' }
  $task.Result
}
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStreamReference, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IContentTypeProvider, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IInputStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$managerType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$manager = Wait-Operation ($managerType::RequestAsync()) $managerType

function Get-SpotifySession { $manager.GetSessions() | Where-Object { $_.SourceAppUserModelId -match 'Spotify' } | Select-Object -First 1 }

# Returns the cover as a data URL. The interface methods are called through reflection,
# because PowerShell 5.1 sometimes sees these objects as a bare System.__ComObject.
function Read-Cover($thumbnail) {
  $open = [Windows.Storage.Streams.IRandomAccessStreamReference].GetMethod('OpenReadAsync')
  $stream = Wait-Operation ($open.Invoke($thumbnail, $null)) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
  $type = [Windows.Storage.Streams.IContentTypeProvider].GetProperty('ContentType').GetValue($stream)
  if (-not $type) { $type = 'image/png' }
  $asStream = [System.IO.WindowsRuntimeStreamExtensions].GetMethod('AsStreamForRead', [type[]]@([Windows.Storage.Streams.IInputStream]))
  $source = $asStream.Invoke($null, @($stream))
  try {
    $memory = New-Object IO.MemoryStream
    if (-not $source.CopyToAsync($memory).Wait($TIMEOUT_MS)) { throw 'Reading the cover takes too long' }
    if ($memory.Length -gt 0) { "data:$type;base64," + [Convert]::ToBase64String($memory.ToArray()) }
  } finally { $source.Dispose() }
}

# Escapes everything outside ASCII, so the console code page cannot damage names.
function ConvertTo-AsciiJson($value) {
  $escape = [Text.RegularExpressions.MatchEvaluator] { param($match) '\u{0:x4}' -f [int][char]$match.Value }
  [regex]::Replace(($value | ConvertTo-Json -Compress), '[^\x20-\x7E]', $escape)
}

if ($action -ne 'watch') {
  $session = Get-SpotifySession
  if ($session) {
    if ($action -eq 'play') { $null = Wait-Operation ($session.TryPlayAsync()) ([bool]) }
    if ($action -eq 'pause') { $null = Wait-Operation ($session.TryPauseAsync()) ([bool]) }
    if ($action -eq 'next') { $null = Wait-Operation ($session.TrySkipNextAsync()) ([bool]) }
    if ($action -eq 'previous') { $null = Wait-Operation ($session.TrySkipPreviousAsync()) ([bool]) }
    # Windows counts the position in units of 100 nanoseconds.
    if ($action -eq 'seek') { $null = Wait-Operation ($session.TryChangePlaybackPositionAsync([long]$seconds * 10000000)) ([bool]) }
  }
  exit 0
}

$coverKey = ''
$coverTick = 0
$sentCover = ''
$failures = 0
while ($true) {
  $result = @{ available = $false }
  try {
    $session = Get-SpotifySession
    if ($session) {
      $media = Wait-Operation ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
      if ($media.Title) {
        $timeline = $session.GetTimelineProperties()
        $playing = "$($session.GetPlaybackInfo().PlaybackStatus)" -eq 'Playing'
        $duration = $timeline.EndTime.TotalSeconds
        $position = $timeline.Position.TotalSeconds
        # Spotify only reports the position now and then; extrapolate from the last update.
        # An age longer than the track means the time of that update is not usable.
        if ($playing) {
          $age = ([DateTimeOffset]::Now - $timeline.LastUpdatedTime).TotalSeconds
          if ($age -gt 0 -and ($duration -le 0 -or $age -le $duration)) { $position += $age }
        }
        if ($duration -gt 0) { $position = [Math]::Min($position, $duration) }
        $result = @{ available = $true; playing = $playing; title = $media.Title; artist = $media.Artist
          duration = $duration; position = $position }

        $trackKey = "$($media.Artist)|$($media.Title)"
        if ($trackKey -ne $coverKey) { $coverKey = $trackKey; $coverTick = 0; $sentCover = '' }
        $isDue = ($COVER_TICKS -contains $coverTick) -or (-not $sentCover -and $coverTick -lt $MAX_COVER_TICK)
        $coverTick++
        if ($isDue -and $media.Thumbnail) {
          try {
            $cover = Read-Cover $media.Thumbnail
            if ($cover -and $cover -cne $sentCover) { $result.cover = $cover; $sentCover = $cover }
          } catch { [Console]::Error.WriteLine("cover: $($_.Exception.Message)") }
        }
      }
    }
    $failures = 0
  } catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    # Give up after a while; the app then starts a fresh process.
    $failures++
    if ($failures -ge $MAX_FAILURES) { exit 1 }
  }
  [Console]::Out.WriteLine((ConvertTo-AsciiJson $result))
  Start-Sleep -Milliseconds 500
}
