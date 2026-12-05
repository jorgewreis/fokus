# Installs the daily cleanup in the Windows Task Scheduler. Run it again after changing the scripts.
param(
  [Parameter(Mandatory)] [string] $Repository,
  [string] $At = '01:00'
)
$ErrorActionPreference = 'Stop'
$name = 'Fokus - limpeza diaria do ambiente'
$home_ = Join-Path $env:LOCALAPPDATA 'fokus-maintenance'
$logs = Join-Path $home_ 'logs'
New-Item -ItemType Directory -Force $logs | Out-Null
# A copy outside the repository keeps working whatever branch the checkout is on.
Copy-Item (Join-Path $PSScriptRoot 'clean-environment.mjs'), (Join-Path $PSScriptRoot 'cleanup-plan.mjs') $home_ -Force
$repo = (Resolve-Path $Repository).Path
$runner = Join-Path $home_ 'run.ps1'
@"
`$log = Join-Path '$logs' ((Get-Date -Format 'yyyy-MM-dd') + '.log')
Set-Location '$home_'
node '$(Join-Path $home_ 'clean-environment.mjs')' --repo '$repo' --apply *>> `$log
`$code = `$LASTEXITCODE
Get-ChildItem '$logs' -Filter *.log | Where-Object LastWriteTime -lt (Get-Date).AddDays(-30) | Remove-Item
exit `$code
"@ | Set-Content $runner -Encoding utf8

$shell = (Get-Command pwsh -ErrorAction SilentlyContinue).Source ?? (Get-Command powershell).Source
$action = New-ScheduledTaskAction -Execute $shell -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -File `"$runner`""
$trigger = New-ScheduledTaskTrigger -Daily -At $At
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Get-ScheduledTask -TaskName $name | Get-ScheduledTaskInfo | Select-Object TaskName, NextRunTime
Write-Output "Registros em $logs"
