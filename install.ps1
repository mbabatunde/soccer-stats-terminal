# Installs the `soccer` command on Windows:
#   irm https://raw.githubusercontent.com/mbabatunde/soccer-stats-terminal/main/install.ps1 | iex
# Options (environment): $env:SOCCER_VERSION = "v1.0.0" to pin a release, $env:SOCCER_INSTALL_DIR to choose the folder.
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$repo = "mbabatunde/soccer-stats-terminal"
$version = if ($env:SOCCER_VERSION) { $env:SOCCER_VERSION } else { "latest" }
$dir = if ($env:SOCCER_INSTALL_DIR) { $env:SOCCER_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA "Programs\soccer" }

$arch = $env:PROCESSOR_ARCHITECTURE
if ($arch -ne "AMD64" -and $arch -ne "ARM64") { throw "Unsupported processor: $arch" }
# Windows on ARM runs the x64 build through emulation.
$asset = "soccer-windows-x64.exe"
$url = if ($version -eq "latest") {
  "https://github.com/$repo/releases/latest/download/$asset"
} else {
  "https://github.com/$repo/releases/download/$version/$asset"
}

New-Item -ItemType Directory -Force -Path $dir | Out-Null
$target = Join-Path $dir "soccer.exe"
Write-Host "Downloading $asset ($version)..."
Invoke-WebRequest -Uri $url -OutFile $target -UseBasicParsing
Unblock-File -Path $target

$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
if (-not ($userPath -split ";" | Where-Object { $_ -eq $dir })) {
  [Environment]::SetEnvironmentVariable("Path", (($userPath, $dir) -join ";").Trim(";"), "User")
  $env:Path = "$env:Path;$dir"
  Write-Host "Added $dir to your PATH (open a new terminal to pick it up)."
}

$installed = & $target --version
Write-Host "Installed soccer $installed to $target"
Write-Host "Run: soccer   (Windows Terminal recommended for colors and emoji)"
Write-Host "Update later with: soccer update"
