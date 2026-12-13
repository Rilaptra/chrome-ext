<#
.SYNOPSIS
    Lightweight Windows installer for Rilaptra/chrome-ext.
.DESCRIPTION
    Downloads the latest release (or main branch zip) of Rilaptra/chrome-ext,
    extracts it to $env:LOCALAPPDATA\Rilaptra\chrome-ext, and auto-loads all
    unpacked extensions into Google Chrome via Windows UI Automation (Chrome 137+).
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

# Register Native Messaging Host for 1-click Auto Update inside popup
$UpdaterPs1 = Join-Path $InstallDir "updater-host.ps1"
$UpdaterBat = Join-Path $InstallDir "updater-host.bat"
$UpdaterJson = Join-Path $InstallDir "com.rilaptra.updater.json"

@'
$ErrorActionPreference = "Stop"
$stdin = [Console]::OpenStandardInput()
$stdout = [Console]::OpenStandardOutput()

function Send-NativeResponse([hashtable]$obj) {
    $json = $obj | ConvertTo-Json -Compress
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
    $lenBytes = [System.BitConverter]::GetBytes([int32]$bytes.Length)
    $stdout.Write($lenBytes, 0, 4)
    $stdout.Write($bytes, 0, $bytes.Length)
    $stdout.Flush()
}

try {
    $lenBuf = New-Object byte[] 4
    $read = $stdin.Read($lenBuf, 0, 4)
    if ($read -eq 4) {
        $msgLen = [System.BitConverter]::ToInt32($lenBuf, 0)
        if ($msgLen -gt 0 -and $msgLen -lt 65536) {
            $msgBuf = New-Object byte[] $msgLen
            $null = $stdin.Read($msgBuf, 0, $msgLen)
        }
    }

    $installDir = Split-Path -Parent $MyInvocation.MyCommand.Path
    $tempZip = Join-Path $env:TEMP "rilaptra-autoupdate.zip"
    $tempExtract = Join-Path $env:TEMP "rilaptra-autoupdate-extract"
    if (Test-Path $tempZip) { Remove-Item $tempZip -Force }
    if (Test-Path $tempExtract) { Remove-Item $tempExtract -Recurse -Force }

    $release = Invoke-RestMethod -Uri "https://api.github.com/repos/Rilaptra/chrome-ext/releases/latest" -Headers @{ "User-Agent" = "Rilaptra-AutoUpdater" }
    $url = if ($release.zipball_url) { $release.zipball_url } else { "https://github.com/Rilaptra/chrome-ext/archive/refs/heads/main.zip" }
    Invoke-WebRequest -Uri $url -OutFile $tempZip -Headers @{ "User-Agent" = "Rilaptra-AutoUpdater" }
    Expand-Archive -Path $tempZip -DestinationPath $tempExtract -Force

    $inner = Get-ChildItem -Path $tempExtract -Directory | Select-Object -First 1
    $srcMaster = Join-Path $inner.FullName "rilaptra-master"
    $dstMaster = Join-Path $installDir "rilaptra-master"
    if (-not (Test-Path $srcMaster)) { throw "rilaptra-master not found in release." }

    New-Item -ItemType Directory -Path $dstMaster -Force | Out-Null
    Copy-Item -Path (Join-Path $srcMaster "*") -Destination $dstMaster -Recurse -Force
    Remove-Item $tempZip -Force -ErrorAction SilentlyContinue
    Remove-Item $tempExtract -Recurse -Force -ErrorAction SilentlyContinue

    Send-NativeResponse @{ ok = $true; tag = ($release.tag_name + "") }
} catch {
    Send-NativeResponse @{ ok = $false; error = $_.Exception.Message }
}
'@ | Set-Content -Path $UpdaterPs1 -Encoding UTF8

@"
@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0updater-host.ps1"
"@ | Set-Content -Path $UpdaterBat -Encoding ASCII

$AllowedOrigins = @("chrome-extension://mbhoalkbnfbipffgodbaalommoiicafj/")
$userDataDir = Join-Path $env:LOCALAPPDATA "Google\Chrome\User Data"
if (Test-Path $userDataDir) {
    Get-ChildItem -Path $userDataDir -Directory -ErrorAction SilentlyContinue | ForEach-Object {
        $spPath = Join-Path $_.FullName "Secure Preferences"
        if (Test-Path $spPath) {
            try {
                $spJson = Get-Content $spPath -Raw | ConvertFrom-Json
                $spJson.extensions.settings.PSObject.Properties | Where-Object { $_.Value.path -like "*rilaptra-master*" } | ForEach-Object {
                    $origin = "chrome-extension://$($_.Name)/"
                    if ($AllowedOrigins -notcontains $origin) { $AllowedOrigins += $origin }
                }
            } catch { }
        }
    }
}

@{
    name = "com.rilaptra.updater"
    description = "Rilaptra Master Suite Auto-Updater"
    path = $UpdaterBat
    type = "stdio"
    allowed_origins = $AllowedOrigins
} | ConvertTo-Json | Set-Content -Path $UpdaterJson -Encoding UTF8

$RegPath = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.rilaptra.updater"
New-Item -Path $RegPath -Force | Out-Null
Set-ItemProperty -Path $RegPath -Name "(Default)" -Value $UpdaterJson
Write-Host "Registered 1-click Auto-Updater Native Messaging Host." -ForegroundColor Green

# Collect all extension directories containing manifest.json
$ExtDirs = Get-ChildItem -Path $InstallDir -Directory | Where-Object {
    Test-Path (Join-Path $_.FullName "manifest.json")
} | ForEach-Object { $_.FullName }

if (-not $ExtDirs) {
    Write-Warning "No extension folders with manifest.json found in $InstallDir."
    exit 1
}

Write-Host "Found $($ExtDirs.Count) extensions:" -ForegroundColor Green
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

# Determine target profile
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

# Prompt before restarting Chrome if already running (needed for --force-renderer-accessibility)
$runningChrome = Get-Process -Name "chrome" -ErrorAction SilentlyContinue
if ($runningChrome) {
    $ans = Read-Host "Chrome is currently running. Restart Chrome to auto-load extensions? [Y/n]"
    if ($ans -match "^[nN]") {
        Write-Host "Skipping Chrome restart. Open chrome://extensions/ and load unpacked from: $InstallDir" -ForegroundColor Yellow
        exit 0
    }
    Stop-Process -Name "chrome" -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2
}

$ProfileArg = "--profile-directory=`"$profileDir`""
Write-Host "Launching Chrome ($profileDir) with accessibility enabled..." -ForegroundColor Cyan
$chromeCmd = "`"$ChromeExe`" $ProfileArg --force-renderer-accessibility --no-first-run --no-default-browser-check chrome://extensions/"
try {
    Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $chromeCmd } | Out-Null
} catch {
    Start-Process -FilePath $ChromeExe -ArgumentList $ProfileArg, "--force-renderer-accessibility", "--no-first-run", "--no-default-browser-check", "chrome://extensions/"
}

# Load UI Automation assemblies
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Windows.Forms

$Root = [System.Windows.Automation.AutomationElement]::RootElement

function Find-ChromeWindow {
    param([int]$TimeoutSec = 15)
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        $wins = $Root.FindAll(
            [System.Windows.Automation.TreeScope]::Children,
            [System.Windows.Automation.Condition]::TrueCondition
        )
        foreach ($w in $wins) {
            if ($w.Current.ClassName -like "Chrome_WidgetWin*" -and $w.Current.Name -like "*Google Chrome*") {
                return $w
            }
        }
        Start-Sleep -Milliseconds 400
    }
    return $null
}

function Find-UIAElement {
    param(
        [System.Windows.Automation.AutomationElement]$Parent,
        [string]$Name,
        [System.Windows.Automation.ControlType]$ControlType,
        [System.Windows.Automation.TreeScope]$Scope = [System.Windows.Automation.TreeScope]::Descendants
    )
    $condName = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::NameProperty, $Name
    )
    if ($ControlType) {
        $condType = New-Object System.Windows.Automation.PropertyCondition(
            [System.Windows.Automation.AutomationElement]::ControlTypeProperty, $ControlType
        )
        $cond = New-Object System.Windows.Automation.AndCondition($condName, $condType)
    } else {
        $cond = $condName
    }
    return $Parent.FindFirst($Scope, $cond)
}

$chromeWin = Find-ChromeWindow -TimeoutSec 15
if (-not $chromeWin) {
    [System.Windows.Forms.Clipboard]::SetText($InstallDir)
    Write-Warning "Could not locate Google Chrome window. Path copied to clipboard: $InstallDir"
    exit 0
}

# Navigate to chrome://extensions/ if not already on Extensions page
if ($chromeWin.Current.Name -notlike "*Extensions*") {
    $addrBar = Find-UIAElement -Parent $chromeWin -Name "Address and search bar"
    if ($addrBar) {
        try {
            $valPat = $addrBar.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
            $valPat.SetValue("chrome://extensions/")
            $addrBar.SetFocus()
            [System.Windows.Forms.SendKeys]::SendWait("{ENTER}")
        } catch { }
    }
    $deadline = (Get-Date).AddSeconds(10)
    while ((Get-Date) -lt $deadline) {
        if ($chromeWin.Current.Name -like "*Extensions*") { break }
        Start-Sleep -Milliseconds 300
    }
}

Start-Sleep -Seconds 1

# Enable Developer mode toggle if off (do not restrict ControlType)
$devToggle = Find-UIAElement -Parent $chromeWin -Name "Developer mode"
if ($devToggle) {
    try {
        $togglePat = $devToggle.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern)
        if ($togglePat.Current.ToggleState -eq [System.Windows.Automation.ToggleState]::Off) {
            $togglePat.Toggle()
            Start-Sleep -Milliseconds 600
        }
    } catch { }
}

# Locate "Load unpacked" button
$loadBtn = Find-UIAElement -Parent $chromeWin -Name "Load unpacked" -ControlType ([System.Windows.Automation.ControlType]::Button)
if (-not $loadBtn) {
    [System.Windows.Forms.Clipboard]::SetText($InstallDir)
    Write-Warning "Could not locate 'Load unpacked' button (non-English UI or Developer mode off). Path copied to clipboard: $InstallDir"
    Write-Host "Enable Developer mode and click 'Load unpacked' for each folder in $InstallDir." -ForegroundColor Yellow
    exit 0
}

foreach ($extPath in $ExtDirs) {
    Write-Host "Loading $extPath..." -ForegroundColor Cyan
    $loadBtn = Find-UIAElement -Parent $chromeWin -Name "Load unpacked" -ControlType ([System.Windows.Automation.ControlType]::Button)
    if (-not $loadBtn) {
        Write-Warning "Could not re-locate 'Load unpacked' button for $extPath"
        continue
    }
    try {
        $invokePat = $loadBtn.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
        $invokePat.Invoke()
    } catch {
        Write-Warning "Failed to click 'Load unpacked' for $extPath"
        continue
    }

    # Wait for Windows folder dialog (#32770 / "Select the extension directory.") as child of Chrome or Root
    $dialog = $null
    $condClass = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ClassNameProperty, "#32770"
    )
    $condTitle = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::NameProperty, "Select the extension directory."
    )
    $condDialog = New-Object System.Windows.Automation.OrCondition($condTitle, $condClass)
    $deadline = (Get-Date).AddSeconds(8)
    while ((Get-Date) -lt $deadline) {
        $dialog = $chromeWin.FindFirst([System.Windows.Automation.TreeScope]::Children, $condDialog)
        if (-not $dialog) {
            $dialog = $Root.FindFirst([System.Windows.Automation.TreeScope]::Children, $condDialog)
        }
        if ($dialog) { break }
        Start-Sleep -Milliseconds 200
    }

    if ($dialog) {
        Start-Sleep -Milliseconds 700
        $editBox = Find-UIAElement -Parent $dialog -Name "Folder:" -ControlType ([System.Windows.Automation.ControlType]::Edit) -Scope ([System.Windows.Automation.TreeScope]::Children)
        if (-not $editBox) {
            $editCond = New-Object System.Windows.Automation.PropertyCondition(
                [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
                [System.Windows.Automation.ControlType]::Edit
            )
            $editBox = $dialog.FindFirst([System.Windows.Automation.TreeScope]::Children, $editCond)
        }
        $setOk = $false
        if ($editBox) {
            try {
                $editBox.SetFocus()
                Start-Sleep -Milliseconds 150
                $valPat = $editBox.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
                $valPat.SetValue($extPath)
                Start-Sleep -Milliseconds 200
                if ($valPat.Current.Value -eq $extPath) {
                    $setOk = $true
                }
            } catch { }
        }
        if (-not $setOk) {
            [System.Windows.Forms.Clipboard]::SetText($extPath)
            Start-Sleep -Milliseconds 150
            [System.Windows.Forms.SendKeys]::SendWait("^a^v")
            Start-Sleep -Milliseconds 200
        }

        $selectBtn = Find-UIAElement -Parent $dialog -Name "Select Folder" -ControlType ([System.Windows.Automation.ControlType]::Button) -Scope ([System.Windows.Automation.TreeScope]::Children)
        for ($attempt = 0; $attempt -lt 8; $attempt++) {
            if ($selectBtn) {
                try {
                    $selPat = $selectBtn.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
                    $selPat.Invoke()
                } catch {
                    [System.Windows.Forms.SendKeys]::SendWait("{ENTER}")
                }
            } else {
                [System.Windows.Forms.SendKeys]::SendWait("{ENTER}")
            }

            Start-Sleep -Milliseconds 500
            $stillOpen = $chromeWin.FindFirst([System.Windows.Automation.TreeScope]::Children, $condDialog)
            if (-not $stillOpen) {
                $stillOpen = $Root.FindFirst([System.Windows.Automation.TreeScope]::Children, $condDialog)
            }
            if (-not $stillOpen) { break }
            $selectBtn = Find-UIAElement -Parent $stillOpen -Name "Select Folder" -ControlType ([System.Windows.Automation.ControlType]::Button) -Scope ([System.Windows.Automation.TreeScope]::Children)
        }
        if ($stillOpen) {
            try {
                $winPat = $stillOpen.GetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern)
                $winPat.Close()
            } catch { }
        }
        Start-Sleep -Milliseconds 600
    } else {
        Write-Warning "Folder dialog did not appear for $extPath"
    }
}

# Click Chrome's "Update" button to reload any already-installed unpacked extensions
$updateBtn = Find-UIAElement -Parent $chromeWin -Name "Update" -ControlType ([System.Windows.Automation.ControlType]::Button)
if ($updateBtn) {
    try {
        $updPat = $updateBtn.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
        $updPat.Invoke()
        Start-Sleep -Milliseconds 800
    } catch { }
}

# Refresh Native Messaging allowed_origins after Chrome registers the extension ID
$AllowedOrigins = @("chrome-extension://njnaiepbdebbekgaohnidjjplbabolmj/")
if (Test-Path $userDataDir) {
    Get-ChildItem -Path $userDataDir -Directory -ErrorAction SilentlyContinue | ForEach-Object {
        $spPath = Join-Path $_.FullName "Secure Preferences"
        if (Test-Path $spPath) {
            try {
                $spJson = Get-Content $spPath -Raw | ConvertFrom-Json
                $spJson.extensions.settings.PSObject.Properties | Where-Object { $_.Value.path -like "*rilaptra-master*" } | ForEach-Object {
                    $origin = "chrome-extension://$($_.Name)/"
                    if ($AllowedOrigins -notcontains $origin) { $AllowedOrigins += $origin }
                }
            } catch { }
        }
    }
}
@{
    name = "com.rilaptra.updater"
    description = "Rilaptra Master Suite Auto-Updater"
    path = $UpdaterBat
    type = "stdio"
    allowed_origins = $AllowedOrigins
} | ConvertTo-Json | Set-Content -Path $UpdaterJson -Encoding UTF8

Write-Host "Done! All extensions processed." -ForegroundColor Green
