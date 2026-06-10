# يقرأ منفذ TCP من السجل لمثيلات SQL Server (للاستخدام في SQL_SERVER_PORT داخل MQ/.env)
# تشغيل:  powershell -File MQ/server/tools/show-sqlexpress-tcp-port.ps1

$base = 'HKLM:\SOFTWARE\Microsoft\Microsoft SQL Server'
if (-not (Test-Path $base)) {
  Write-Host 'SQL Server registry folder not found.'
  exit 0
}

$names = Join-Path $base 'Instance Names\SQL'
if (-not (Test-Path $names)) {
  Write-Host 'No Instance Names\SQL — SQL Server may not be installed.'
  exit 0
}

$instances = Get-ItemProperty $names
$found = $false
$instances.PSObject.Properties | Where-Object { $_.Name -notmatch '^PS' } | ForEach-Object {
  $instName = $_.Name
  $folder = [string]$_.Value
  if ([string]::IsNullOrWhiteSpace($folder)) { return }
  $tcp = Join-Path $base "$folder\MSSQLServer\SuperSocketNetLib\Tcp\IPAll"
  if (-not (Test-Path $tcp)) { return }
  $ip = Get-ItemProperty $tcp
  $static = [string]$ip.TcpPort
  $dyn = [string]$ip.TcpDynamicPorts
  $found = $true
  Write-Host "Instance: $instName  (folder $folder)"
  Write-Host "  TcpPort:           $static"
  Write-Host "  TcpDynamicPorts:   $dyn"
  Write-Host ""
}

if (-not $found) {
  Write-Host 'Could not read TCP ports. Use SQL Server Configuration Manager -> TCP/IP -> IPAll.'
} else {
  Write-Host 'In MQ/.env set e.g.:'
  Write-Host '  SQL_SERVER_HOST=127.0.0.1'
  Write-Host '  SQL_SERVER_PORT=<number from TcpPort or TcpDynamicPorts>'
  Write-Host 'Leave SQL_SERVER_INSTANCE commented when using SQL_SERVER_PORT.'
}
