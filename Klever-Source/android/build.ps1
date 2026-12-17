# Windows PowerShell 5.1 or PowerShell 7, JDK 17, Android SDK Platform 35 and Build Tools 35.0.0.
[CmdletBinding()]
param(
    [string] $JavaHome = $env:JAVA_HOME,
    [string] $AndroidHome = $env:ANDROID_HOME,
    [string] $ProjectRoot = $PSScriptRoot,
    [string] $Shared,
    [string] $BuildRoot,
    [string] $KeyRoot
)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
if (!$JavaHome) { $JavaHome = Join-Path $Root 'toolchain/jdk17' }
if (!$AndroidHome) { $AndroidHome = $env:ANDROID_SDK_ROOT }
if (!$AndroidHome) { $AndroidHome = Join-Path $Root 'toolchain/android-sdk' }
if (!$Shared) { $Shared = Join-Path $Root 'shared' }
if (!$BuildRoot) { $BuildRoot = Join-Path $Root 'build' }
if (!$KeyRoot) { $KeyRoot = Join-Path $Root 'private' }

function Invoke-CheckedCommand {
    param([string] $Program)
    & $Program @args
    if ($LASTEXITCODE -ne 0) { throw "$Program exited with code $LASTEXITCODE" }
}
$Bin = Join-Path $JavaHome 'bin'
$Tools = Join-Path $AndroidHome 'build-tools/35.0.0'
$Platform = Join-Path $AndroidHome 'platforms/android-35/android.jar'
$Aapt = Join-Path $Tools 'aapt2.exe'
$Align = Join-Path $Tools 'zipalign.exe'
$Dexdump = Join-Path $Tools 'dexdump.exe'
$D8 = Join-Path $Tools 'lib/d8.jar'
$Signer = Join-Path $Tools 'lib/apksigner.jar'
$Java = Join-Path $Bin 'java.exe'
$Manifest = Join-Path $ProjectRoot 'AndroidManifest.xml'
$Res = Join-Path $ProjectRoot 'res'
$Src = Join-Path $ProjectRoot 'src'
foreach ($Required in @("$Bin/javac.exe", "$Bin/jar.exe", "$Bin/keytool.exe", $Java,
                        $Platform, $Aapt, $Align, $Dexdump, $D8, $Signer, $Manifest, $Res, $Src, $Shared)) {
    if (!(Test-Path -LiteralPath $Required)) { throw "Required file or directory missing: $Required" }
}
$Index = Get-Content -LiteralPath (Join-Path $Shared 'index.html') -Raw -Encoding UTF8
foreach ($Match in [regex]::Matches($Index, '<(?:link|script|img)\b[^>]*?\b(?:src|href)="([^"]+)"')) {
    $AssetName = $Match.Groups[1].Value
    if (!(Test-Path -LiteralPath (Join-Path $Shared $AssetName) -PathType Leaf)) {
        throw "Local UI resource missing: $AssetName"
    }
}
# A separate staging directory on each run prevents stale classes, assets and resources.
$Stage = Join-Path $BuildRoot ('apk-' + [Guid]::NewGuid().ToString('N').Substring(0,8))
$Generated = Join-Path $Stage 'gen'
$Classes = Join-Path $Stage 'classes'
$Dex = Join-Path $Stage 'dex'
$Output = Join-Path $BuildRoot 'Klever.apk'
$Signed = Join-Path $Stage 'signed.apk'
New-Item -ItemType Directory -Force -Path $Generated, $Classes, $Dex, $KeyRoot | Out-Null
$Stage = (Resolve-Path -LiteralPath $Stage).Path

Invoke-CheckedCommand $Aapt compile --dir $Res -o "$Stage/res.zip"
Invoke-CheckedCommand $Aapt link -o "$Stage/base.apk" -I $Platform --manifest $Manifest --java $Generated -A $Shared "$Stage/res.zip"
$Sources = @(Get-ChildItem -LiteralPath $Src,$Generated -File -Recurse -Filter '*.java' |
    Select-Object -ExpandProperty FullName)
Invoke-CheckedCommand "$Bin/javac.exe" -encoding UTF-8 -source 8 -target 8 -bootclasspath "$Platform;$Tools/core-lambda-stubs.jar" -d $Classes @Sources
Invoke-CheckedCommand "$Bin/jar.exe" cf "$Stage/classes.jar" -C $Classes .
Invoke-CheckedCommand $Java -cp $D8 com.android.tools.r8.D8 --release --min-api 26 --lib $Platform --output $Dex "$Stage/classes.jar"
Invoke-CheckedCommand "$Bin/jar.exe" uf "$Stage/base.apk" -C $Dex .
Invoke-CheckedCommand $Align -f 4 "$Stage/base.apk" "$Stage/aligned.apk"

# The encrypted password is bound to this Windows account. Keep both files out of distributions.
$Store = Join-Path $KeyRoot 'Klever.p12'
$PasswordFile = Join-Path $KeyRoot 'Klever.dpapi'
if ((Test-Path -LiteralPath $Store) -and !(Test-Path -LiteralPath $PasswordFile)) {
    throw 'Missing Klever.dpapi for the existing signing key.'
}
if (!(Test-Path -LiteralPath $PasswordFile)) {
    $RandomBytes = New-Object byte[] 32
    $Rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $Rng.GetBytes($RandomBytes) } finally { $Rng.Dispose() }
    $Secure = ConvertTo-SecureString ([Convert]::ToBase64String($RandomBytes)) -AsPlainText -Force
    $Secure | ConvertFrom-SecureString | Set-Content -LiteralPath $PasswordFile -Encoding Ascii
    [Array]::Clear($RandomBytes, 0, $RandomBytes.Length)
}
$Secure = Get-Content -LiteralPath $PasswordFile | ConvertTo-SecureString
try {
    $env:KLEVER_APK_STOREPASS = [System.Net.NetworkCredential]::new('', $Secure).Password
    if (!(Test-Path -LiteralPath $Store)) {
        Invoke-CheckedCommand "$Bin/keytool.exe" -genkeypair -storetype PKCS12 -keystore $Store `
            '-storepass:env' KLEVER_APK_STOREPASS -alias klever -keyalg RSA -keysize 3072 `
            -validity 12000 -dname 'CN=Klever Browser'
    }
    Invoke-CheckedCommand $Java -jar $Signer sign --ks $Store --ks-key-alias klever `
        --ks-pass env:KLEVER_APK_STOREPASS --v4-signing-enabled false --out $Signed "$Stage/aligned.apk"
} finally {
    $env:KLEVER_APK_STOREPASS = $null
    $Secure.Dispose()
}
Invoke-CheckedCommand $Java -jar $Signer verify --verbose --print-certs $Signed
Invoke-CheckedCommand $Align -c 4 $Signed
$Badging = Invoke-CheckedCommand $Aapt dump badging $Signed
$Badging | Select-String '^(package:|(?:min)?sdkVersion:|targetSdkVersion:|launchable-activity:)'
$Launcher = [regex]::Match(($Badging -join "`n"), "launchable-activity: name='([^']+)'").Groups[1].Value
if (!$Launcher) { throw 'APK has no launcher activity' }
$Descriptor = "'L" + $Launcher.Replace('.', '/') + ";'"
$DexClasses = Invoke-CheckedCommand $Dexdump "$Dex/classes.dex" | Select-String 'Class descriptor'
if (!($DexClasses | Select-String -SimpleMatch $Descriptor)) { throw "Missing activity class $Launcher" }

# Ensure that all files in the local browser UI were packaged by aapt2.
Add-Type -AssemblyName System.IO.Compression.FileSystem
$Archive = [IO.Compression.ZipFile]::OpenRead($Signed)
try {
    $SharedBase = (Resolve-Path -LiteralPath $Shared).Path.TrimEnd('\', '/')
    foreach ($File in Get-ChildItem -LiteralPath $Shared -Recurse -File) {
        $Asset = 'assets/' + $File.FullName.Substring($SharedBase.Length + 1).Replace('\', '/')
        $Entry = $Archive.GetEntry($Asset)
        if (!$Entry -or $Entry.Length -ne $File.Length) { throw "APK missing asset or incorrect size: $Asset" }
    }
} finally {
    $Archive.Dispose()
}
Copy-Item -LiteralPath $Signed -Destination $Output -Force
Get-FileHash -LiteralPath $Output -Algorithm SHA256
