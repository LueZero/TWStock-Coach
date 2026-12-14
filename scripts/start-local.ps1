param([switch]$Rebuild)
$ErrorActionPreference = 'Stop'
$originalPath = $env:Path
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    $tools = Join-Path (Get-Location) '.tmp\build-tools'
    $nodeBin = Join-Path $tools 'node_modules\node-win-x64\bin'
    $pnpmBin = Join-Path $tools 'node_modules\.bin'
    if (!(Test-Path "$nodeBin\node.exe") -or !(Test-Path "$pnpmBin\pnpm.cmd")) {
        npm.cmd install --prefix $tools --no-audit --no-fund --save-exact node-win-x64@22.22.0 pnpm@10.33.0
        if ($LASTEXITCODE) { throw 'Cannot install project-local Node.js and pnpm.' }
    }
    $env:Path = "$nodeBin;$pnpmBin;$originalPath"
    if ($Rebuild -or !(Test-Path '.output\server\index.mjs') -or !(Test-Path 'node_modules\@agent-native\core')) {
        pnpm.cmd install --frozen-lockfile
        if ($LASTEXITCODE) { throw 'Dependency installation failed.' }
        pnpm.cmd build
        if ($LASTEXITCODE) { throw 'Build failed.' }
    }
    pnpm.cmd local
    if ($LASTEXITCODE) { throw 'Local server stopped.' }
} finally {
    $env:Path = $originalPath
    Pop-Location
}