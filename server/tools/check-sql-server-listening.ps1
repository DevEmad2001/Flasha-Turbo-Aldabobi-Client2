# فحص سريع: هل SQL Server يستمع على TCP؟ (يشغّل من PowerShell)
#   cd MQ/server/tools
#   .\check-sql-server-listening.ps1
#   .\check-sql-server-listening.ps1 -Port 1433

param([int]$Port = 1433, [string]$Host = '127.0.0.1')

Write-Host "=== SQL-related Windows services (Running?) ===" -ForegroundColor Cyan
Get-Service -Name '*SQL*' -ErrorAction SilentlyContinue |
  Sort-Object Name |
  Format-Table Name, Status, StartType -AutoSize

Write-Host "`n=== TCP test ${Host}:$Port ===" -ForegroundColor Cyan
$t = Test-NetConnection -ComputerName $Host -Port $Port -WarningAction SilentlyContinue
if ($t.TcpTestSucceeded) {
  Write-Host "OK: something is accepting TCP on $Port" -ForegroundColor Green
} else {
  Write-Host "FAIL: no TCP listener on ${Host}:$Port (ESOCKET in Node will match this)" -ForegroundColor Red
  Write-Host "Fix: SQL Server Configuration Manager -> SQL Server Network Configuration ->"
  Write-Host "  Protocols for MSSQLSERVER (or your instance) -> TCP/IP -> Enabled -> restart SQL service."
  Write-Host "Then IP Addresses -> IPAll -> note TCP Port / TCP Dynamic Ports and set SQL_SERVER_PORT in .env"
}

Write-Host "`n=== Registry IPAll (all instances) ===" -ForegroundColor Cyan
& "$PSScriptRoot\show-sqlexpress-tcp-port.ps1"

Write-Host "`n=== sqlcmd (if installed) ===" -ForegroundColor Cyan
$exe = Get-Command sqlcmd -ErrorAction SilentlyContinue
if ($exe) {
  & sqlcmd -S "${Host},${Port}" -E -Q "SELECT @@VERSION" -W -h-1 2>&1
} else {
  Write-Host "sqlcmd not in PATH — install SQL Server Command Line Tools or use SSMS to test connection."
}
