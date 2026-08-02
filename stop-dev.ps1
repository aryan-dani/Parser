<#
.SYNOPSIS
  Stop local Parser (Next.js) and Semantic Search (uvicorn) processes.

.EXAMPLE
  .\stop-dev.ps1
#>
[CmdletBinding()]
param(
    [int[]]$SearchPorts = @(8001, 8002, 8010),
    [int[]]$ParserPorts = @(3000)
)

$ErrorActionPreference = "SilentlyContinue"

function Stop-Listeners([int[]]$Ports, [string]$Label) {
    foreach ($port in $Ports) {
        $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
        foreach ($c in $conns) {
            $procId = $c.OwningProcess
            if ($procId) {
                Write-Host "[stop-dev] Stopping $Label PID $procId (port $port)" -ForegroundColor Yellow
                Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
            }
        }
    }
}

Write-Host "[stop-dev] Stopping Semantic Search / Parser listeners..." -ForegroundColor Cyan
Stop-Listeners -Ports $SearchPorts -Label "Search"
Stop-Listeners -Ports $ParserPorts -Label "Parser"

# Also stop next/uvicorn by command line when possible
Get-CimInstance Win32_Process |
    Where-Object {
        $_.CommandLine -like "*uvicorn*app.main*" -or
        $_.CommandLine -like "*next*dev*" -or
        $_.CommandLine -like "*next-server*"
    } |
    ForEach-Object {
        Write-Host "[stop-dev] Stopping PID $($_.ProcessId)" -ForegroundColor Yellow
        Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
    }

Start-Sleep -Seconds 1
Write-Host "[stop-dev] Done." -ForegroundColor Green
