# 대시보드 자동 실행 끄기: 시작프로그램 폴더의 바로가기를 지웁니다.
$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) '가락시장 대시보드.lnk'
if (Test-Path $lnk) {
  Remove-Item $lnk -Force
  Write-Host '대시보드 자동 실행을 껐습니다.' -ForegroundColor Green
} else {
  Write-Host '자동 실행이 이미 꺼져 있습니다.'
}
