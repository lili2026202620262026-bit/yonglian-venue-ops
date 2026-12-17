# Offline debug runner. Requires a JDK, Android SDK platform 35 and Build Tools 35+.
[CmdletBinding()]
param(
    [switch] $CheckOnly,
    [switch] $BuildApk,
    [switch] $Usb,
    [string] $Serial,
    [string] $Server,
    [ValidateRange(1, 65535)] [int] $Port = 8765
)
$ErrorActionPreference = 'Stop'
if ($BuildApk -and $CheckOnly) { throw 'Choose either -BuildApk or -CheckOnly.' }
$noInstall = $CheckOnly -or $BuildApk

function Find-ToolRoot([string[]] $Roots, [string] $File) {
    foreach ($candidate in $Roots) {
        if ($candidate -and (Test-Path -LiteralPath (Join-Path $candidate $File))) { return $candidate }
    }
    throw "Could not find $File. Set JAVA_HOME and ANDROID_HOME."
}

function Invoke-BuildTool([string] $Tool, [string[]] $Arguments) {
    & $Tool @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Tool failed (exit code $LASTEXITCODE)." }
}

function Get-LaptopAddress {
    $adapters = [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() |
        Where-Object { $_.OperationalStatus -eq 'Up' -and $_.GetIPProperties().GatewayAddresses.Count -gt 0 } |
        Sort-Object { $_.NetworkInterfaceType -ne 'Wireless80211' }
    foreach ($adapter in $adapters) {
        foreach ($item in $adapter.GetIPProperties().UnicastAddresses) {
            if ($item.Address.AddressFamily -eq 'InterNetwork' -and
                    $item.Address.ToString() -match '^(10\.|172\.(1[6-9]|2[0-9]|3[01])\.|192\.168\.)') {
                return $item.Address.ToString()
            }
        }
    }
}

$sdk = Find-ToolRoot @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, "$env:LOCALAPPDATA\Android\Sdk",
    "${env:ProgramFiles(x86)}\Android\android-sdk") 'platforms\android-35\android.jar'
$javaRoots = @($env:JAVA_HOME, "$env:ProgramFiles\Android\Android Studio\jbr")
$javaRoots += Get-ChildItem "$env:ProgramFiles\Android\openjdk", "$env:ProgramFiles\Java" -Directory -ErrorAction SilentlyContinue |
    Sort-Object Name -Descending | Select-Object -ExpandProperty FullName
$javaHome = Find-ToolRoot $javaRoots 'bin\javac.exe'
$java = "$javaHome\bin\java.exe"
$javac = "$javaHome\bin\javac.exe"
$build = Get-ChildItem -LiteralPath "$sdk\build-tools" -Directory |
    Where-Object { $_.Name -match '^\d+\.\d+\.\d+$' -and [version]$_.Name -ge [version]'35.0.0' } |
    Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1 -ExpandProperty FullName
if (!$build) { throw 'Missing Android SDK Build Tools 35 or newer.' }
$adb = "$sdk\platform-tools\adb.exe"
$platform = "$sdk\platforms\android-35\android.jar"
$src = "$PSScriptRoot\app\src\main"
$app = 'cn.yonglian.wenti'

if (!$noInstall) {
    $devices = @(Invoke-BuildTool $adb @('devices') | ForEach-Object {
        if ($_ -match '^(\S+)\s+device\s*$') { $Matches[1] }
    })
    if (!$devices.Count) { throw 'No authorized phone. Enable USB debugging, connect a data cable and allow the PC on your phone.' }
    if (!$Serial -and $devices.Count -gt 1) { throw "Use -Serial to select one device: $devices" }
    if (!$Serial) { $Serial = $devices[0] }
    if ($Serial -notin $devices) { throw "Device not connected: $Serial" }
    if ($Usb) { $Server = '127.0.0.1' }
    elseif (!$Server) { $Server = Get-LaptopAddress }
    if ($Server -and $Server -notmatch '^\d{1,3}(\.\d{1,3}){3}$') { throw 'Use -Server 192.168.43.102 -Port 8765' }
}

# All intermediate archives, including the transient signed package, are removed on exit.
$tmpRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
$tmp = Join-Path $tmpRoot ("yl-mobile-" + [guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($tmp)
Push-Location -LiteralPath $tmp
try {
    Write-Host '[1/4] Compiling resources and native Java ...'
    foreach ($folder in 'classes', 'generated', 'dex', 'test') {
        [void][IO.Directory]::CreateDirectory("$tmp\$folder")
    }
    # AGP adds the package from namespace. The stand-alone aapt2 pass needs it explicitly.
    $manifest = [IO.File]::ReadAllText("$src\AndroidManifest.xml")
    [IO.File]::WriteAllText("$tmp\AndroidManifest.xml", $manifest.Replace('<manifest ', ('<manifest package="' + $app + '" ')))
    # Keep native tools' input paths relative for Windows accounts with Chinese names.
    Copy-Item -LiteralPath "$src\res" -Destination "$tmp\res" -Recurse
    Invoke-BuildTool "$build\aapt2.exe" @('compile', '--dir', 'res', '-o', 'res.zip')
    $linkArgs = @('link', '--manifest', 'AndroidManifest.xml', '-I', $platform,
        '--min-sdk-version', '24', '--target-sdk-version', '35', '--version-name', '2.0', '--version-code', '2',
        '--java', 'generated', '-o', 'base.apk')
    if (!$BuildApk) { $linkArgs += '--debug-mode' }
    Invoke-BuildTool "$build\aapt2.exe" ($linkArgs + @('res.zip'))
    $sourceFiles = @(Get-ChildItem -Path "$src\java","$tmp\generated" -Recurse -File -Filter '*.java' |
        Select-Object -ExpandProperty FullName)
    Invoke-BuildTool $javac (@('-g', '-Xlint:-options', '-encoding', 'UTF-8', '--release', '8', '-classpath', $platform,
        '-d', "$tmp\classes") + $sourceFiles)
    if ($noInstall) {
        Invoke-BuildTool $javac @('-Xlint:-options', '-encoding', 'UTF-8', '--release', '8', '-cp', "$tmp\classes",
            '-d', "$tmp\test", "$PSScriptRoot\tests\ServerAddressTest.java")
        Invoke-BuildTool $java @('-cp', "$tmp\test;$tmp\classes", "$app.ServerAddressTest")
    }
    Write-Host '[2/4] Converting Java bytecode to DEX ...'
    Invoke-BuildTool "$javaHome\bin\jar.exe" @('cf', "$tmp\classes.jar", '-C', "$tmp\classes", '.')
    $dexMode = if ($BuildApk) { '--release' } else { '--debug' }
    Invoke-BuildTool $java @('-cp', "$build\lib\d8.jar", 'com.android.tools.r8.D8', $dexMode, '--min-api', '24',
        '--lib', $platform, '--output', "$tmp\dex", "$tmp\classes.jar")
    Invoke-BuildTool "$javaHome\bin\jar.exe" @('uf', "$tmp\base.apk", '-C', "$tmp\dex", 'classes.dex')
    Invoke-BuildTool "$build\zipalign.exe" @('-f', '4', 'base.apk', 'aligned.apk')

    Write-Host '[3/4] Signing and verifying the APK ...'
    $keydir = if ($CheckOnly) { $tmp } else { "$PSScriptRoot\.local" }
    [void][IO.Directory]::CreateDirectory($keydir)
    $key = "$keydir\debug.keystore"
    if (!(Test-Path -LiteralPath $key)) {
        Invoke-BuildTool "$javaHome\bin\keytool.exe" @('-J-Duser.language=en', '-genkeypair', '-keystore', $key, '-storepass', 'android',
            '-keypass', 'android', '-alias', 'androiddebugkey', '-dname', 'CN=Android Debug,O=Yonglian,C=CN',
            '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000')
    }
    $signer = "$build\lib\apksigner.jar"
    Invoke-BuildTool $java @('-jar', $signer, 'sign', '--ks', $key, '--ks-pass', 'pass:android',
        '--key-pass', 'pass:android', '--out', "$tmp\debug.apk", "$tmp\aligned.apk")
    Invoke-BuildTool $java @('-jar', $signer, 'verify', "$tmp\debug.apk")
    if ($noInstall) {
        Invoke-BuildTool "$build\zipalign.exe" @('-c', '4', 'debug.apk')
        $metadata = Invoke-BuildTool "$build\aapt2.exe" @('dump', 'badging', 'debug.apk')
        if (!($metadata -match "launchable-activity: name='$app.MainActivity'") -or
            ([bool]($metadata -match 'application-debuggable') -ne [bool]$CheckOnly) -or
            !($metadata -match "sdkVersion:'24'") -or !($metadata -match "versionCode='2' versionName='2.0'")) {
            throw 'Unexpected launcher activity, debug flag or Android version in compiled manifest.'
        }
        if ($BuildApk) {
            $strings = [xml][IO.File]::ReadAllText("$src\res\values\strings.xml")
            $label = $strings.SelectSingleNode("/resources/string[@name='app_name']").InnerText
            $output = Join-Path (Split-Path -Parent $PSScriptRoot) "$label-2.0.apk"
            Copy-Item -LiteralPath "$tmp\debug.apk" -Destination $output -Force
            Write-Host "[4/4] Verified APK: $output"
        } else {
            Write-Host '[4/4] Build verified. No device was modified.'
        }
    } else {
        Write-Host "[4/4] Installing and starting on $Serial ..."
        $deviceArgs = @('-s', $Serial)
        Invoke-BuildTool $adb ($deviceArgs + @('install', '-r', '-t', 'debug.apk'))
        if ($Usb) { Invoke-BuildTool $adb ($deviceArgs + @('reverse', "tcp:$Port", "tcp:$Port")) }
        $launch = $deviceArgs + @('shell', 'am', 'start', '-W', '-S', '-n', "$app/.MainActivity")
        if ($Server) {
            Write-Host "Suggested server on phone: ${Server}:$Port"
            $launch += @('--es', 'server', "${Server}:$Port")
        }
        Invoke-BuildTool $adb $launch
    }
} finally {
    Pop-Location
    $target = [IO.Path]::GetFullPath($tmp)
    if ([IO.Path]::GetDirectoryName($target) -eq $tmpRoot -and [IO.Path]::GetFileName($target) -match '^yl-mobile-[a-f0-9]{32}$') {
        Remove-Item -LiteralPath $target -Recurse -Force
    }
}
