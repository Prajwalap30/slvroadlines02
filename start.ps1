$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$Port = 8050
Write-Host "Starting SLV Roadlines Billing Portal on http://127.0.0.1:$Port ..." -ForegroundColor Cyan
python -m uvicorn app:app --host 127.0.0.1 --port $Port
