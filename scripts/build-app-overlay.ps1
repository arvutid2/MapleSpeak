$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location $projectRoot
try {
  if (-not (Get-Command cl.exe -ErrorAction SilentlyContinue)) {
    $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio/Installer/vswhere.exe'
    $vsRoot = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
    if (-not $vsRoot) { throw 'MSVC C++ build tools are required for a developer overlay build.' }
    & (Join-Path $vsRoot 'Common7/Tools/Launch-VsDevShell.ps1') -Arch amd64 -HostArch amd64 -SkipAutomaticLocation -NoLogo
  }
  & cargo test --locked -p mapleocr-overlay --manifest-path external/mpl-ocr/Cargo.toml --target-dir .local/app-overlay
  if ($LASTEXITCODE -ne 0) { throw 'Overlay regression tests failed.' }
  & cargo build --release --locked -p mapleocr-overlay --manifest-path external/mpl-ocr/Cargo.toml --target-dir .local/app-overlay
  if ($LASTEXITCODE -ne 0) { throw 'Overlay build failed.' }
} finally { Pop-Location }
