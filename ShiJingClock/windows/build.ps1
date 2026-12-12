param(
    [string]$Output = (Join-Path $PSScriptRoot '..\build\windows\ShiJingClock.exe'),
    [string]$SdkPath,
    [string]$PdfArchive,
    [string]$PresentMonPath,
    [string]$BatteryHubPath,
    [ValidateSet('x64','x86')]
    [string]$Architecture = 'x64'
)

$ErrorActionPreference = 'Stop'
$version = '1.0.4022.49'
$repository = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$framework = Join-Path ([Environment]::GetFolderPath('Windows')) 'Microsoft.NET\Framework64\v4.0.30319'
$compiler = Join-Path $framework 'csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) {
    $framework = Join-Path ([Environment]::GetFolderPath('Windows')) 'Microsoft.NET\Framework\v4.0.30319'
    $compiler = Join-Path $framework 'csc.exe'
}
if (-not (Test-Path -LiteralPath $compiler)) { throw '请先安装 .NET Framework 4.8 或更新版本。' }
$windowsBase = Join-Path $framework 'WPF\WindowsBase.dll'
if (-not (Test-Path -LiteralPath $windowsBase)) { throw '缺少 .NET Framework WindowsBase.dll。' }

if (!$SdkPath) {
    $SdkPath = Join-Path $repository "build\windows-sdk\WebView2-$version"
    $sdkCore = Join-Path $SdkPath 'lib\net462\Microsoft.Web.WebView2.Core.dll'
    if (-not (Test-Path -LiteralPath $sdkCore)) {
        $null = New-Item -ItemType Directory -Path $SdkPath -Force
        $archive = Join-Path $SdkPath "Microsoft.Web.WebView2.$version.zip"
        $expectedHash = 'EE9DE67E5BB9EF3A96C5689B2EFC8188E2DF160A0E79234C0404243782FDE5FB'
        if (!(Test-Path -LiteralPath $archive) -or (Get-FileHash -LiteralPath $archive).Hash -ne $expectedHash) {
            $url = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg"
            Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $archive -TimeoutSec 45
        }
        if ((Get-FileHash -LiteralPath $archive).Hash -ne $expectedHash) {
            throw 'Microsoft WebView2 SDK 下载校验失败。'
        }
        Expand-Archive -LiteralPath $archive -DestinationPath $SdkPath -Force
    }
}
$SdkPath = (Resolve-Path -LiteralPath $SdkPath).Path
$assemblyDir = Join-Path $SdkPath 'lib\net462'
$core = Join-Path $assemblyDir 'Microsoft.Web.WebView2.Core.dll'
$winForms = Join-Path $assemblyDir 'Microsoft.Web.WebView2.WinForms.dll'
$loader = Join-Path $SdkPath "runtimes\win-$Architecture\native\WebView2Loader.dll"
$license = Join-Path $SdkPath 'LICENSE.txt'
$notice = Join-Path $SdkPath 'NOTICE.txt'
foreach ($dependency in @($core, $winForms, $loader, $license, $notice)) {
    if (!(Test-Path -LiteralPath $dependency -PathType Leaf)) { throw "WebView2 SDK 文件缺失：$dependency" }
}

$pdfVersion = '6.5.438'
$pdfHash = 'BE0F0FC35C7E0052B2E00303BE1B9697970E615F1DEBDF14A0400DA0516173BF61A970E7650AA7397A31C371C6F74ED61CE8352583AF2E13FBE7A6E875D171A4'
$pdfCache = Join-Path $repository "build\windows-sdk\pdfjs-$pdfVersion"
$null = New-Item -ItemType Directory -Path $pdfCache -Force
if (!$PdfArchive) {
    $PdfArchive = Join-Path $pdfCache "pdfjs-dist-$pdfVersion.tgz"
    if (!(Test-Path -LiteralPath $PdfArchive) -or
        (Get-FileHash -LiteralPath $PdfArchive -Algorithm SHA512).Hash -ne $pdfHash) {
        $uri = "https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-$pdfVersion.tgz"
        Invoke-WebRequest -Uri $uri -UseBasicParsing -OutFile $PdfArchive -TimeoutSec 45
    }
}
$PdfArchive = (Resolve-Path -LiteralPath $PdfArchive).Path
if ((Get-FileHash -LiteralPath $PdfArchive -Algorithm SHA512).Hash -ne $pdfHash) {
    throw 'PDF.js 下载校验失败。'
}
$pdfPaths = @('package/LICENSE', 'package/build/pdf.min.mjs', 'package/build/pdf.worker.min.mjs',
    'package/cmaps', 'package/standard_fonts', 'package/iccs', 'package/wasm')
& tar.exe -xf $PdfArchive -C $pdfCache @pdfPaths
if ($LASTEXITCODE -ne 0) { throw 'PDF.js 资源解包失败。' }

if ($Architecture -eq 'x64') {
    $presentMonVersion = '2.6.0'
    $presentMonHash = 'B2A706BC6AD475749E3B7E3409263AA1E6906D45BDCF993F6DBC0F660188F1AF'
    $presentMonLicenseHash = '4C949341B1893C8C6AD82F7FB4EEDF622CD1FD9C22A9AF8F19B2DAC19D1947B6'
    $downloadPresentMon = [string]::IsNullOrWhiteSpace($PresentMonPath)
    if ($downloadPresentMon) {
        $PresentMonPath = Join-Path $repository "build\windows-sdk\PresentMon-$presentMonVersion"
        $null = New-Item -ItemType Directory -Path $PresentMonPath -Force
    }
    $presentMon = Join-Path $PresentMonPath 'PresentMon.exe'
    $presentMonLicense = Join-Path $PresentMonPath 'PresentMon-LICENSE.txt'
    if ($downloadPresentMon -and (!(Test-Path -LiteralPath $presentMon -PathType Leaf) -or
        (Get-FileHash -LiteralPath $presentMon -Algorithm SHA256).Hash -ne $presentMonHash)) {
        $uri = "https://github.com/GameTechDev/PresentMon/releases/download/v$presentMonVersion/PresentMon-$presentMonVersion-x64.exe"
        Invoke-WebRequest -Uri $uri -UseBasicParsing -OutFile $presentMon -TimeoutSec 45
    }
    if ($downloadPresentMon -and (!(Test-Path -LiteralPath $presentMonLicense -PathType Leaf) -or
        (Get-FileHash -LiteralPath $presentMonLicense -Algorithm SHA256).Hash -ne $presentMonLicenseHash)) {
        $uri = "https://raw.githubusercontent.com/GameTechDev/PresentMon/v$presentMonVersion/LICENSE.txt"
        Invoke-WebRequest -Uri $uri -UseBasicParsing -OutFile $presentMonLicense -TimeoutSec 45
    }
    if (!(Test-Path -LiteralPath $presentMon -PathType Leaf) -or
        (Get-FileHash -LiteralPath $presentMon -Algorithm SHA256).Hash -ne $presentMonHash -or
        !(Test-Path -LiteralPath $presentMonLicense -PathType Leaf) -or
        (Get-FileHash -LiteralPath $presentMonLicense -Algorithm SHA256).Hash -ne $presentMonLicenseHash) {
        throw 'PresentMon 文件缺失或校验失败。'
    }
}

$Output = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Output)
$destination = [IO.Path]::GetDirectoryName($Output)
[IO.Directory]::CreateDirectory($destination) | Out-Null
if ($BatteryHubPath) {
    $batteryHubReader = Join-Path $BatteryHubPath 'batteryhub-json.exe'
    $batteryHubLicense = Join-Path $BatteryHubPath 'BatteryHub-LICENSE.txt'
    $batteryHubSource = Join-Path $BatteryHubPath 'BatteryHub-Source.zip'
    foreach ($dependency in @($batteryHubReader, $batteryHubLicense, $batteryHubSource)) {
        if (!(Test-Path -LiteralPath $dependency -PathType Leaf)) { throw "BatteryHub 文件缺失：$dependency" }
    }
}
$args = @('/nologo', '/target:winexe', "/platform:$Architecture", '/langversion:5', '/codepage:65001',
    '/optimize+', "/out:$Output", '/r:System.dll', '/r:System.Core.dll', '/r:System.Drawing.dll',
    '/r:System.Windows.Forms.dll', '/r:System.Web.Extensions.dll', '/r:System.Security.dll',
    '/r:System.Management.dll', '/r:System.Net.Http.dll', '/r:System.IO.Compression.dll', "/r:$windowsBase", "/r:$core", "/r:$winForms")
$args += "/win32manifest:$(Join-Path $PSScriptRoot 'ShiJingClock.manifest')"

# Windows supports a PNG payload inside ICO. Reuse the Android launcher icon.
$launcher = Join-Path $repository 'app\main\res\mipmap-xxxhdpi\ic_launcher.png'
$iconFile = Join-Path $destination ('shijing-build-' + [Guid]::NewGuid() + '.ico')
try {
    if (Test-Path -LiteralPath $launcher) {
        $png = [IO.File]::ReadAllBytes($launcher)
        [byte[]]$iconHeader = @(0,0,1,0,1,0, $png[19],$png[23],0,0,1,0,32,0) +
            [BitConverter]::GetBytes([int]$png.Length) + @(22,0,0,0)
        [IO.File]::WriteAllBytes($iconFile, $iconHeader + $png)
        $args += "/win32icon:$iconFile"
    }
    $sources = @(Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.cs' -File |
        Sort-Object Name | ForEach-Object FullName)
    & $compiler @args @sources
    if ($LASTEXITCODE -ne 0) { throw 'Windows 版本编译失败。' }
} finally {
    if (Test-Path -LiteralPath $iconFile) { Remove-Item -LiteralPath $iconFile }
}

Copy-Item -LiteralPath $core,$winForms,$loader -Destination $destination -Force
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'ShiJingClock.exe.config') -Destination "$Output.config" -Force
Copy-Item -LiteralPath $license -Destination (Join-Path $destination 'WebView2-LICENSE.txt') -Force
Copy-Item -LiteralPath $notice -Destination (Join-Path $destination 'WebView2-NOTICE.txt') -Force
if ($Architecture -eq 'x64') {
    Copy-Item -LiteralPath $presentMon,$presentMonLicense -Destination $destination -Force
}
if ($BatteryHubPath) {
    $batteryHubNotices = Join-Path $destination 'third-party\BatteryHub'
    $null = New-Item -ItemType Directory -Path $batteryHubNotices -Force
    Copy-Item -LiteralPath $batteryHubReader -Destination $destination -Force
    Copy-Item -LiteralPath $batteryHubLicense,$batteryHubSource -Destination $batteryHubNotices -Force
}
$sharedAssets = Join-Path $repository 'app\main\assets\www'
$bundledAssets = Join-Path $destination 'www'
$null = New-Item -ItemType Directory -Path $bundledAssets -Force
Get-ChildItem -LiteralPath $sharedAssets -Force |
    Copy-Item -Destination $bundledAssets -Recurse -Force
$desktopAssets = Join-Path $PSScriptRoot 'web'
if (Test-Path -LiteralPath $desktopAssets) {
    Get-ChildItem -LiteralPath $desktopAssets -Force |
        Copy-Item -Destination $bundledAssets -Recurse -Force
}
$pdfAssets = Join-Path $bundledAssets 'pdfjs'
$null = New-Item -ItemType Directory -Path $pdfAssets -Force
Get-ChildItem -LiteralPath (Join-Path $pdfCache 'package') |
    Copy-Item -Destination $pdfAssets -Recurse -Force
Get-Item -LiteralPath $Output
