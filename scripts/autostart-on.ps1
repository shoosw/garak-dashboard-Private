# PC를 켜고 로그인하면 대시보드(npm run dev)가 자동으로 켜지도록
# Windows 시작프로그램 폴더에 바로가기를 만듭니다.
$ErrorActionPreference = 'Stop'
try {
  $startup = [Environment]::GetFolderPath('Startup')
  $target = Join-Path $PSScriptRoot 'start-dashboard.bat'
  $lnk = Join-Path $startup '가락시장 대시보드.lnk'
  $sh = New-Object -ComObject WScript.Shell
  $s = $sh.CreateShortcut($lnk)
  $s.TargetPath = $target
  $s.WorkingDirectory = Split-Path $PSScriptRoot -Parent
  $s.WindowStyle = 7   # 최소화된 창으로 시작
  $s.Description = '가락시장 경매가 대시보드 자동 실행'
  $s.Save()
  Write-Host ''
  Write-Host 'PC를 켜면 대시보드가 자동으로 실행되도록 설정했습니다.' -ForegroundColor Green
  Write-Host ('바로가기 위치: ' + $lnk)
  Write-Host '작업 표시줄의 "Garak Dashboard" 검은 창은 닫지 마세요 (닫으면 대시보드가 꺼집니다).'
  Write-Host '끄려면 autostart-off.bat 를 실행하세요.'
} catch {
  Write-Host ''
  Write-Host ('설정하지 못했습니다: ' + $_.Exception.Message) -ForegroundColor Red
}
