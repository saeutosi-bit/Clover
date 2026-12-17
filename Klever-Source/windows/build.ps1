param([switch]$CompileOnly)
$ErrorActionPreference = 'Stop'
$workDir = Split-Path -Parent $PSScriptRoot
$sdk = Join-Path $workDir 'toolchain/webview2'
$archive = Join-Path $workDir 'toolchain/webview2.zip'
$hash = '5EA526BBD728ADDA0DA4D31219267E96460494A427E4894C4E09D9F320F4B9AA'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
$shared = Join-Path $workDir 'shared'
$icon = Join-Path $workDir 'art/klever.ico'
$output = Join-Path $workDir 'build/Klever.exe'
if (-not (Test-Path -LiteralPath $compiler)) { throw 'Required: .NET Framework 4.8 (x64) for Windows.' }
if (-not $CompileOnly) {
    if (-not (Test-Path -LiteralPath (Join-Path $shared 'index.html'))) { throw 'Missing shared/index.html' }
    if (-not (Test-Path -LiteralPath $icon)) { throw 'Missing art/klever.ico' }
}
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $output), (Split-Path -Parent $sdk) | Out-Null
if (-not (Test-Path -LiteralPath $archive)) {
    $ProgressPreference = 'SilentlyContinue'
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -UseBasicParsing -Uri 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.3537.50/microsoft.web.webview2.1.0.3537.50.nupkg' -OutFile $archive
}
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $hash) { throw 'Unexpected WebView2 package hash.' }
Expand-Archive -LiteralPath $archive -DestinationPath $sdk -Force
$core = Join-Path $sdk 'lib/net462/Microsoft.Web.WebView2.Core.dll'
$loader = Join-Path $sdk 'runtimes/win-x64/native/WebView2Loader.dll'
$flags = @(
  '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/codepage:65001', '/warn:4', "/out:$output",
  "/win32manifest:$PSScriptRoot/app.manifest", '/r:System.Web.Extensions.dll', '/r:System.Drawing.dll',
  '/r:System.Windows.Forms.dll', '/r:System.Core.dll', "/r:$core", "/resource:$core,WebView2.Core.dll",
  "/resource:$loader,WebView2Loader.dll", "/resource:$sdk/LICENSE.txt,WebView2.LICENSE.txt",
  "/resource:$sdk/NOTICE.txt,WebView2.NOTICE.txt"
)
if (Test-Path -LiteralPath $icon) { $flags += "/win32icon:$icon" }
foreach ($file in (Get-ChildItem -LiteralPath $shared -File -Recurse)) {
    $uri = $file.FullName.Substring($shared.Length + 1).Replace('\', '/')
    $flags += "/resource:$($file.FullName),ui/$uri"
}
foreach ($file in (Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.cs' -File)) {
    $flags += $file.FullName
}
& $compiler @flags
if ($LASTEXITCODE -ne 0) { throw "C# compilation failed ($LASTEXITCODE)." }
Get-Item -LiteralPath $output | Select-Object FullName, Length
