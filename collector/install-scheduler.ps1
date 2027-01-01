<#
.SYNOPSIS
    安裝或移除 AI Command Hub 的 Windows 工作排程（每 5 分鐘背景靜默同步一次）。
.EXAMPLE
    .\install-scheduler.ps1
    .\install-scheduler.ps1 -IntervalMinutes 15
    .\install-scheduler.ps1 -Uninstall
#>
param(
    [int]$IntervalMinutes = 5,
    [string]$ConfigPath = "$env:USERPROFILE\.ai-command-hub\config.json",
    [switch]$Uninstall
)

$TaskName = "AICommandHubSync"

if ($Uninstall) {
    if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
        Write-Host "已移除排程：$TaskName" -ForegroundColor Yellow
    } else {
        Write-Host "找不到排程：$TaskName" -ForegroundColor Gray
    }
    exit 0
}

$NodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $NodeCmd) {
    Write-Error "找不到 node.exe，請先安裝 Node.js 20+。"
    exit 1
}

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$SyncScript = Join-Path $ScriptDir "sync.mjs"
if (-not (Test-Path $SyncScript)) {
    Write-Error "找不到 sync.mjs：$SyncScript"
    exit 1
}

if (-not (Test-Path $ConfigPath)) {
    Write-Warning "尚未偵測到設定檔：$ConfigPath"
    Write-Warning "請先複製 config.example.json 至上述路徑並填入 gasUrl 與 token。"
} elseif ((Get-Content -Raw -Encoding UTF8 $ConfigPath) -match '<PASTE|YOUR_DEPLOYMENT_ID|REPLACE_WITH') {
    Write-Warning "設定檔仍是範本文字，填好 gasUrl 與 token 之前不會上傳任何資料：$ConfigPath"
}

$NodeArgs = "`"$SyncScript`" --config `"$ConfigPath`""
# 直接執行 node.exe 會讓 Windows 開出終端機視窗，每次排程都閃一下。
# 改由內建 conhost.exe 以 headless 模式執行；找不到時退回直接執行。
$Conhost = Join-Path $env:SystemRoot "System32\conhost.exe"
if (Test-Path $Conhost) {
    $Action = New-ScheduledTaskAction -Execute $Conhost -Argument "--headless `"$($NodeCmd.Source)`" $NodeArgs"
} else {
    $Action = New-ScheduledTaskAction -Execute $NodeCmd.Source -Argument $NodeArgs
}
$Trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
    -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes) `
    -RepetitionDuration (New-TimeSpan -Days 3650)
$Settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -Hidden `
    -StartWhenAvailable `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 4)

Register-ScheduledTask -TaskName $TaskName `
    -Action $Action `
    -Trigger $Trigger `
    -Settings $Settings `
    -Description "每 $IntervalMinutes 分鐘同步 AGY 額度、AI_TaskQueue 與 Claude Code 狀態至 AI Command Hub" `
    -Force | Out-Null

Write-Host "已註冊背景排程 '$TaskName'（每 $IntervalMinutes 分鐘執行一次）。" -ForegroundColor Green
Write-Host "手動測試指令：node `"$SyncScript`" --config `"$ConfigPath`"" -ForegroundColor Cyan
