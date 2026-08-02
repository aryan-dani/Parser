# Start Parser + Semantic Search in two console windows.
# Usage:  .\start-dev.ps1
#         .\start-dev.ps1 -SearchPort 8002 -ParserPort 3000

param(
    [int]$SearchPort = 8010,
    [int]$ParserPort = 3000,
    [switch]$SkipSearch,
    [switch]$SkipParser
)

$ErrorActionPreference = "Stop"

$ParserRoot = $PSScriptRoot
$SearchRoot = Join-Path (Split-Path $ParserRoot -Parent) "SemanticSearch"
$SearchBackend = Join-Path $SearchRoot "candidate-discovery-engine\backend"
$Uvicorn = Join-Path $SearchBackend ".venv\Scripts\uvicorn.exe"
$SearchEnvFile = Join-Path $SearchRoot ".env"
$ParserEnvLocal = Join-Path $ParserRoot ".env.local"
$LaunchDir = Join-Path $ParserRoot ".dev-launch"

function Write-Step([string]$Message) {
    Write-Host "[start-dev] $Message" -ForegroundColor Cyan
}
function Write-WarnMsg([string]$Message) {
    Write-Host "[start-dev] $Message" -ForegroundColor Yellow
}
function Write-ErrMsg([string]$Message) {
    Write-Host "[start-dev] $Message" -ForegroundColor Red
}

function Clear-Port([int]$Port) {
    $conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    foreach ($c in $conns) {
        $procId = $c.OwningProcess
        if (-not $procId) { continue }
        $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
        $name = if ($proc) { $proc.ProcessName } else { "unknown" }
        Write-WarnMsg "Port $Port in use by PID $procId ($name) - stopping it"
        Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
    }
    Start-Sleep -Milliseconds 500
}

Write-Host ""
Write-Host "=== Parser + Semantic Search launcher ===" -ForegroundColor Green
Write-Host "Parser:  $ParserRoot"
Write-Host "Search:  $SearchBackend"
Write-Host ""

if (-not (Test-Path -LiteralPath $SearchRoot)) {
    Write-ErrMsg "SemanticSearch repo not found next to Parser at: $SearchRoot"
    exit 1
}

# Free ports from previous runs so EADDRINUSE does not happen
if (-not $SkipSearch) { Clear-Port -Port $SearchPort }
if (-not $SkipParser) { Clear-Port -Port $ParserPort }

if (-not (Test-Path -LiteralPath $LaunchDir)) {
    New-Item -ItemType Directory -Path $LaunchDir | Out-Null
}

$searchUrl = "http://127.0.0.1:$SearchPort"

# Sync Parser env URL with this launch port
if (Test-Path -LiteralPath $ParserEnvLocal) {
    $lines = Get-Content -LiteralPath $ParserEnvLocal
    $found = $false
    $newLines = foreach ($line in $lines) {
        if ($line -match '^\s*NEXT_PUBLIC_SEMANTIC_SEARCH_URL\s*=') {
            $found = $true
            "NEXT_PUBLIC_SEMANTIC_SEARCH_URL=$searchUrl"
        } else {
            $line
        }
    }
    if (-not $found) {
        $newLines = @($newLines) + "" + "NEXT_PUBLIC_SEMANTIC_SEARCH_URL=$searchUrl"
    }
    $newLines | Set-Content -LiteralPath $ParserEnvLocal
    Write-Step "Updated .env.local -> NEXT_PUBLIC_SEMANTIC_SEARCH_URL=$searchUrl"
} else {
    "NEXT_PUBLIC_SEMANTIC_SEARCH_URL=$searchUrl" | Set-Content -LiteralPath $ParserEnvLocal
    Write-WarnMsg "Created .env.local with Search URL only. Copy other keys from .env.example if needed."
}

if (-not $SkipSearch) {
    if (-not (Test-Path -LiteralPath $Uvicorn)) {
        Write-ErrMsg "uvicorn not found at: $Uvicorn"
        Write-ErrMsg "Create the Search venv first, then re-run this script."
        exit 1
    }
    if (-not (Test-Path -LiteralPath $SearchEnvFile)) {
        Write-WarnMsg "Missing SemanticSearch\.env - copy from .env.example and set OPENAI_API_KEY."
    }

    $searchScript = Join-Path $LaunchDir "run-search.ps1"
    @(
        "`$Host.UI.RawUI.WindowTitle = 'Semantic Search :$SearchPort'"
        "`$env:PYTHONUTF8 = '1'"
        "`$env:PYTHONIOENCODING = 'utf-8'"
        "Set-Location -LiteralPath '$SearchBackend'"
        "Write-Host 'Starting Semantic Search on http://127.0.0.1:$SearchPort' -ForegroundColor Green"
        "Write-Host 'Swagger: http://127.0.0.1:$SearchPort/docs' -ForegroundColor DarkGray"
        "& '$Uvicorn' app.main:app --reload --port $SearchPort --log-level info"
    ) | Set-Content -LiteralPath $searchScript -Encoding UTF8

    Start-Process -FilePath "powershell.exe" -ArgumentList @(
        "-NoExit",
        "-ExecutionPolicy", "Bypass",
        "-File", $searchScript
    )
    Write-Step "Started Semantic Search window (port $SearchPort)"
}

if (-not $SkipParser) {
    $nodeModules = Join-Path $ParserRoot "node_modules"
    if (-not (Test-Path -LiteralPath $nodeModules)) {
        Write-WarnMsg "node_modules missing - running npm install..."
        Push-Location -LiteralPath $ParserRoot
        try {
            npm install
        } finally {
            Pop-Location
        }
    }

    $parserScript = Join-Path $LaunchDir "run-parser.ps1"
    @(
        "`$Host.UI.RawUI.WindowTitle = 'Parser :$ParserPort'"
        "`$env:NEXT_PUBLIC_SEMANTIC_SEARCH_URL = '$searchUrl'"
        "Set-Location -LiteralPath '$ParserRoot'"
        "Write-Host 'Starting Parser on http://127.0.0.1:$ParserPort' -ForegroundColor Green"
        "Write-Host 'Search API expected at $searchUrl' -ForegroundColor DarkGray"
        "Write-Host 'Tip: keep Ollama running (ollama serve) for parse/enrich.' -ForegroundColor DarkGray"
        "npx next dev --port $ParserPort"
    ) | Set-Content -LiteralPath $parserScript -Encoding UTF8

    Start-Process -FilePath "powershell.exe" -ArgumentList @(
        "-NoExit",
        "-ExecutionPolicy", "Bypass",
        "-File", $parserScript
    )
    Write-Step "Started Parser window (port $ParserPort)"
}

Write-Host ""
Write-Host "Ready:" -ForegroundColor Green
if (-not $SkipParser) {
    Write-Host "  Parser UI:     http://127.0.0.1:$ParserPort"
}
if (-not $SkipSearch) {
    Write-Host "  Search API:    http://127.0.0.1:$SearchPort"
    Write-Host "  Search docs:   http://127.0.0.1:$SearchPort/docs"
}
Write-Host ""
Write-Host "Upload a resume in Parser - after parse you should see a Semantic Search candidate id." -ForegroundColor DarkGray
Write-Host "Close each window (or run .\stop-dev.ps1) to shut services down." -ForegroundColor DarkGray
Write-Host ""
