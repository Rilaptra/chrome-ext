<#
.SYNOPSIS
    Lightweight Windows installer for Rilaptra/chrome-ext.
.DESCRIPTION
    Downloads the latest release (or main branch zip) of Rilaptra/chrome-ext,
    extracts it to $env:LOCALAPPDATA\Rilaptra\chrome-ext, and launches Chrome
    with --load-extension for every extension folder containing manifest.json.
#>

$ErrorActionPreference = "Stop"

$Repo = "Rilaptra/chrome-ext"
$InstallDir = Join-Path $env:LOCALAPPDATA "Rilaptra\chrome-ext"
$TempZip = Join-Path $env:TEMP "rilaptra-chrome-ext.zip"
$TempExtract = Join-Path $env:TEMP "rilaptra-chrome-ext-extract"

Write-Host "Installing $Repo to $InstallDir..." -ForegroundColor Cyan

# Determine download URL (latest release zipball, fallback to main branch zip)
$DownloadUrl = "https://github.com/$Repo/archive/refs/heads/main.zip"
try {
    $Release = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/latest" -Headers @{ "User-Agent" = "Rilaptra-Installer" }
    if ($Release.zipball_url) {
        $DownloadUrl = $Release.zipball_url
        Write-Host "Found release $($Release.tag_name)." -ForegroundColor Green
    }
} catch {
    Write-Host "No GitHub release found; falling back to main branch." -ForegroundColor Yellow
}

# Download and extract
if (Test-Path $TempZip) { Remove-Item $TempZip -Force }
if (Test-Path $TempExtract) { Remove-Item $TempExtract -Recurse -Force }

Invoke-WebRequest -Uri $DownloadUrl -OutFile $TempZip -Headers @{ "User-Agent" = "Rilaptra-Installer" }
Expand-Archive -Path $TempZip -DestinationPath $TempExtract -Force

# GitHub zips wrap contents in a single top-level folder
$InnerDir = Get-ChildItem -Path $TempExtract -Directory | Select-Object -First 1
if (-not $InnerDir) { throw "Extracted archive is empty." }

if (Test-Path $InstallDir) { Remove-Item $InstallDir -Recurse -Force }
New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
Copy-Item -Path (Join-Path $InnerDir.FullName "*") -Destination $InstallDir -Recurse -Force

Remove-Item $TempZip -Force -ErrorAction SilentlyContinue
Remove-Item $TempExtract -Recurse -Force -ErrorAction SilentlyContinue

# Collect all extension directories containing manifest.json
$ExtDirs = Get-ChildItem -Path $InstallDir -Directory | Where-Object {
    Test-Path (Join-Path $_.FullName "manifest.json")
} | ForEach-Object { $_.FullName }

if (-not $ExtDirs) {
    Write-Warning "No extension folders with manifest.json found in $InstallDir."
    exit 1
}

Write-Host "Loaded $($ExtDirs.Count) extensions:" -ForegroundColor Green
$ExtDirs | ForEach-Object { Write-Host "  - $_" }

# Locate Chrome executable
$ChromePaths = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
)
$ChromeExe = $ChromePaths | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $ChromeExe) {
    Write-Warning "Google Chrome executable not found. Load unpacked extensions manually from: $InstallDir"
    exit 0
}

$profileDir = "Default"
$localStatePath = Join-Path $env:LOCALAPPDATA "Google\Chrome\User Data\Local State"
if (Test-Path $localStatePath) {
    try {
        $localState = Get-Content -Path $localStatePath -Raw | ConvertFrom-Json
        $lastUsed = $localState.profile.last_used
        if ($lastUsed -and $lastUsed -ne "System Profile" -and $lastUsed -ne "Guest Profile") {
            $profileDir = $lastUsed
        } elseif ($localState.profile.info_cache) {
            $firstProfile = $localState.profile.info_cache.PSObject.Properties.Name | Where-Object { $_ -ne "System Profile" -and $_ -ne "Guest Profile" } | Select-Object -First 1
            if ($firstProfile) { $profileDir = $firstProfile }
        }
    } catch { }
}

$LoadArg = "--load-extension=" + ($ExtDirs -join ",")
$ProfileArg = "--profile-directory=`"$profileDir`""
Write-Host "Launching Chrome ($profileDir) with $LoadArg" -ForegroundColor Cyan
Start-Process -FilePath $ChromeExe -ArgumentList $ProfileArg, "`"$LoadArg`"", "--no-first-run", "--no-default-browser-check", "`"chrome://extensions/`""
