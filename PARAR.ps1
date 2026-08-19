# Spektr RMM - Encerrar todos os processos
Write-Host "Encerrando Spektr RMM..." -ForegroundColor Yellow
Get-Process -Name "node" -ErrorAction SilentlyContinue | Stop-Process -Force
sc.exe stop SpektrAgent | Out-Null
Write-Host "Tudo encerrado." -ForegroundColor Green
