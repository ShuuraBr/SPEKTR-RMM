# Spektr RMM - Script de inicializacao v2.48.0
# Uso: powershell -ExecutionPolicy Bypass -File INICIAR.ps1

$ROOT = "C:\Users\breno.vilela\Downloads\spektr-rmm"

Write-Host ""
Write-Host "======================================" -ForegroundColor Cyan
Write-Host "  SPEKTR RMM - Inicializacao v2.48.0" -ForegroundColor Cyan
Write-Host "======================================" -ForegroundColor Cyan
Write-Host ""

# 1. AGENTE
Write-Host "[1/4] Verificando agente Windows..." -ForegroundColor Yellow
$svc = Get-Service -Name "SpektrAgent" -ErrorAction SilentlyContinue
if ($null -eq $svc) {
    Write-Host "  AVISO: Servico SpektrAgent nao instalado." -ForegroundColor Red
    Write-Host "  Compile e instale o agente primeiro." -ForegroundColor Red
} elseif ($svc.Status -ne "Running") {
    Write-Host "  Iniciando agente..." -ForegroundColor Yellow
    sc.exe start SpektrAgent | Out-Null
    Start-Sleep 2
    Write-Host "  OK - Agente iniciado." -ForegroundColor Green
} else {
    Write-Host "  OK - Agente ja esta rodando." -ForegroundColor Green
}

# 2. BACKEND - Compilar TypeScript
Write-Host ""
Write-Host "[2/4] Compilando backend..." -ForegroundColor Yellow
Set-Location "$ROOT\backend"
npx tsc --project tsconfig.json
if ($LASTEXITCODE -ne 0) {
    Write-Host "  ERRO na compilacao. Verifique os erros acima." -ForegroundColor Red
    Read-Host "Enter para sair"
    exit 1
}
Write-Host "  OK - Backend compilado." -ForegroundColor Green

# 3. BACKEND - Iniciar
Write-Host ""
Write-Host "[3/4] Iniciando backend na porta 3001..." -ForegroundColor Yellow

# Parar processos node antigos
$nodeProcs = Get-Process -Name "node" -ErrorAction SilentlyContinue
if ($nodeProcs) {
    $nodeProcs | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep 2
    Write-Host "  Processos node anteriores encerrados." -ForegroundColor Gray
}

$backendJob = Start-Process `
    -FilePath "node" `
    -ArgumentList "-r", "dotenv/config", "dist/index.js" `
    -WorkingDirectory "$ROOT\backend" `
    -RedirectStandardOutput "$ROOT\backend\backend.log" `
    -RedirectStandardError "$ROOT\backend\backend-error.log" `
    -PassThru -WindowStyle Hidden

Start-Sleep 4
Write-Host "  OK - Backend iniciado (PID $($backendJob.Id))." -ForegroundColor Green
Write-Host "  Log: $ROOT\backend\backend.log" -ForegroundColor Gray

# 4. FRONTEND - Build e iniciar
Write-Host ""
Write-Host "[4/4] Iniciando frontend na porta 3002..." -ForegroundColor Yellow
Set-Location "$ROOT\frontend"

if (-not (Test-Path ".next")) {
    Write-Host "  Pasta .next ausente. Fazendo build (aguarde ~2min)..." -ForegroundColor Yellow
    npm run build
    if ($LASTEXITCODE -ne 0) {
        Write-Host "  ERRO no build do frontend." -ForegroundColor Red
        Read-Host "Enter para sair"
        exit 1
    }
}

$frontendJob = Start-Process `
    -FilePath "cmd.exe" `
    -ArgumentList "/c", "npm start -- -p 3002 >> `"$ROOT\frontend\frontend.log`" 2>&1" `
    -WorkingDirectory "$ROOT\frontend" `
    -PassThru -WindowStyle Hidden

Start-Sleep 5

# RESUMO
Write-Host ""
Write-Host "======================================" -ForegroundColor Green
Write-Host "  SPEKTR RMM INICIADO COM SUCESSO" -ForegroundColor Green
Write-Host "======================================" -ForegroundColor Green
Write-Host ""
Write-Host "  Painel:  http://192.168.2.16:3002" -ForegroundColor White
Write-Host "  API:     http://192.168.2.16:3001" -ForegroundColor White
Write-Host ""
Write-Host "  Backend PID:  $($backendJob.Id)" -ForegroundColor Gray
Write-Host "  Frontend PID: $($frontendJob.Id)" -ForegroundColor Gray
Write-Host ""

Start-Process "http://192.168.2.16:3002"

Write-Host "Pressione Enter para encerrar tudo..." -ForegroundColor Yellow
Read-Host

Stop-Process -Id $backendJob.Id -ErrorAction SilentlyContinue
Stop-Process -Id $frontendJob.Id -ErrorAction SilentlyContinue
Write-Host "Encerrado." -ForegroundColor Yellow
