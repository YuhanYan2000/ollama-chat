$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$install = Split-Path -Parent $project
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$inputFile = Join-Path $PSScriptRoot 'Launcher.cs'
$destination = Join-Path $install 'Ollama-Chat.exe'
$staging = Join-Path $install ('OllamaChat-build-' + [guid]::NewGuid().ToString('N') + '.exe')
$iconPath = Join-Path $PSScriptRoot 'OllamaChat.ico'

# Preserve the existing Vue favicon in Explorer at multiple Windows display scales.
Add-Type -AssemblyName WindowsBase, PresentationCore
[xml]$svg = Get-Content -LiteralPath (Join-Path $project 'public\favicon.svg') -Raw -Encoding UTF8
$brush = [Windows.Media.BrushConverter]::new()
$art = [Windows.Media.DrawingVisual]::new()
$canvas = $art.RenderOpen()
try {
    $canvas.DrawRoundedRectangle($brush.ConvertFromString($svg.svg.rect.fill), $null,
        [Windows.Rect]::new(0,0,64,64), [double]$svg.svg.rect.rx, [double]$svg.svg.rect.rx)
    $canvas.DrawGeometry($brush.ConvertFromString($svg.svg.path.fill), $null,
        [Windows.Media.Geometry]::Parse($svg.svg.path.d))
} finally {
    $canvas.Close()
}
$sizes = 16,24,32,48,64,128,256
$entries = foreach ($pixels in $sizes) {
    $bitmap = [Windows.Media.Imaging.RenderTargetBitmap]::new($pixels,$pixels,96*$pixels/64,96*$pixels/64,[Windows.Media.PixelFormats]::Pbgra32)
    $bitmap.Render($art)
    $encoder = [Windows.Media.Imaging.PngBitmapEncoder]::new()
    $encoder.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($bitmap))
    $stream = [IO.MemoryStream]::new()
    try {
        $encoder.Save($stream)
        [pscustomobject]@{ size = $pixels; data = $stream.ToArray() }
    } finally { $stream.Dispose() }
}
$writer = [IO.BinaryWriter]::new([IO.File]::Create($iconPath))
try {
    $writer.Write([uint16]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]$entries.Count)
    $offset = 6 + 16 * $entries.Count
    foreach ($img in $entries) {
        $writer.Write([byte]($img.size % 256))
        $writer.Write([byte]($img.size % 256))
        $writer.Write([uint16]0)
        $writer.Write([uint16]1)
        $writer.Write([uint16]32)
        $writer.Write([int]$img.data.Length)
        $writer.Write([int]$offset)
        $offset += $img.data.Length
    }
    foreach ($img in $entries) { $writer.Write([byte[]]$img.data) }
} finally { $writer.Dispose() }

try {
    & $compiler /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 /utf8output /reference:System.Windows.Forms.dll /reference:System.Web.Extensions.dll "/win32icon:$iconPath" "/out:$staging" $inputFile
    if ($LASTEXITCODE -ne 0) { throw 'Compilation failed.' }
    $probe = Start-Process -FilePath $staging -ArgumentList '--check' -WorkingDirectory $install -WindowStyle Hidden -Wait -PassThru
    if ($probe.ExitCode -ne 0) { throw 'Missing runtime dependencies. Check Node.js, Ollama, tsx and dist/index.html.' }
    if (Test-Path -LiteralPath $destination) {
        if ([Diagnostics.FileVersionInfo]::GetVersionInfo($destination).ProductName -ne '本地对话') {
            throw 'The destination contains a different application.'
        }
        $previous = $staging + '.previous'
        [IO.File]::Replace($staging,$destination,$previous)
        Remove-Item -LiteralPath $previous
    } else {
        [IO.File]::Move($staging,$destination)
    }
    Get-Item -LiteralPath $destination | Select-Object FullName,Length
} finally {
    if (Test-Path -LiteralPath $staging -PathType Leaf) { Remove-Item -LiteralPath $staging }
}
