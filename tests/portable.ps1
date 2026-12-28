param([string]$Source='release\win-unpacked',
      [string]$TestRoot=[System.IO.Path]::GetTempPath(),
      [string]$OutputDir="$PWD\release")
$ErrorActionPreference='Stop'
$version=(Get-Content package.json -Raw -Encoding UTF8 | ConvertFrom-Json).version
$zip=Join-Path $OutputDir "PrismPlay-Portable-$version-x64.zip"
$work=Join-Path $TestRoot "portable-$([guid]::NewGuid())"
$staging="$work\PrismPlay"
New-Item -ItemType Directory -Path $work | Out-Null
Copy-Item $Source $staging -Recurse
Set-Content "$staging\portable.flag" 'Portable' -Encoding ascii
$launcher='@echo off
setlocal
set "ELECTRON_RUN_AS_NODE="
set "ELECTRON_NO_ASAR="
cd /d "%~dp0"
set "TEMP=%~dp0Temp"
set "TMP=%TEMP%"
if not exist "%TEMP%" mkdir "%TEMP%"
if not exist "%TEMP%" goto failed
if not exist "%~dp0PrismPlay.exe" goto failed
if not exist "%~dp0resources\app.asar" goto failed
echo %date% %time% starting PrismPlay >>"%~dp0StartupCheck.log"
set "check="
if "%~1"=="--smoke-test" set "check=--smoke-test"
start "" /wait "%~dp0PrismPlay.exe" --safe-mode %check% --user-data-dir="%~dp0Data"
set "result=%errorlevel%"
echo Exit code %result% >>"%~dp0StartupCheck.log"
if not "%result%"=="0" (
  echo PrismPlay exited with code %result%. See StartupCheck.log.
  if "%result%"=="-2147483645" echo Try extracting the whole ZIP to a short writable local path such as D:\PrismPlay.
  echo If normal startup fails, try SafeMode.cmd.
  if not defined check pause
)
exit /b %result%
:failed
echo Extract the entire ZIP to a writable folder before starting PrismPlay.
if not "%~1"=="--smoke-test" pause
exit /b 1'
Set-Content "$staging\SafeMode.cmd" $launcher -Encoding ascii
Set-Content "$staging\Start.cmd" ($launcher.Replace('--safe-mode ','')) -Encoding ascii
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($staging,"$work\package.zip",[System.IO.Compression.CompressionLevel]::Fastest,$true)
[System.IO.Compression.ZipFile]::ExtractToDirectory("$work\package.zip","$work\check")
$dir="$work\check\PrismPlay"
& {
  $env:TEMP="$dir\Temp"
  $env:TMP=$env:TEMP
  New-Item $env:TEMP -ItemType Directory | Out-Null
  "Starting unpacked application" | Set-Content "$work\StartupCheck.log"
  $p=Start-Process "$dir\Start.cmd" -ArgumentList '--smoke-test' -WorkingDirectory $dir -PassThru -WindowStyle Hidden
  if(!$p.WaitForExit(45000)){throw 'Startup timeout'}
  "Exit code: $($p.ExitCode)" | Add-Content "$work\StartupCheck.log"
  if($p.ExitCode -ne 0 -or !(Select-String -Path "$dir\Temp\pp-test-*\startup.log" -Pattern 'smoke passed' -Quiet)){throw "Startup failed: $($p.ExitCode)"}
}
Move-Item "$work\package.zip" $zip -Force
Write-Output $zip
