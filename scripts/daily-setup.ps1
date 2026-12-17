# 매일 09:00 에 즐겨찾기 엑셀을 갱신하는 작업을 Windows 작업 스케줄러에 등록합니다.
# 그 시각에 PC가 꺼져 있었으면, 다음에 켰을 때 바로 실행합니다.
$ErrorActionPreference = 'Stop'
$bat = Join-Path $PSScriptRoot 'daily-export.bat'
$time = '09:00'
try {
  $action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument "/c `"$bat`""
  $trigger = New-ScheduledTaskTrigger -Daily -At $time
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
  Register-ScheduledTask -TaskName 'GarakFavoritesExcel' -Action $action -Trigger $trigger -Settings $settings `
    -Description '경락가 대시보드: 즐겨찾기 품목 엑셀 매일 갱신' -Force | Out-Null
  Write-Host ''
  Write-Host "매일 $time 엑셀 자동 갱신을 켰습니다." -ForegroundColor Green
  Write-Host '지금 한 번 바로 실행해서 엑셀 파일을 만듭니다...'
  Start-ScheduledTask -TaskName 'GarakFavoritesExcel'
  Start-Sleep -Seconds 2
  Write-Host ''
  Write-Host ('엑셀 파일 위치: ' + (Join-Path (Split-Path $PSScriptRoot -Parent) '엑셀\즐겨찾기_경락가.xlsx'))
  Write-Host '1~2분 뒤 위 폴더를 열어 확인해 주세요. 끄려면 daily-remove.bat 를 실행하세요.'
} catch {
  Write-Host ''
  Write-Host ('등록하지 못했습니다: ' + $_.Exception.Message) -ForegroundColor Red
}
