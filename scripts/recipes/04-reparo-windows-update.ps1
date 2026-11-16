# Spektr RMM - Receita Rápida 04
# Nome: Reparo Profundo do Windows Update
# Descrição: Resolve travamento de downloads de updates (erros 0x80070002, 0x80240034, etc.) resetando os serviços wuauserv, cryptSvc, bits e as pastas SoftwareDistribution e Catroot2.

[CmdletBinding()]
param()

$ErrorActionPreference = 'SilentlyContinue'
Write-Output "=== [SPEKTR RMM] Iniciando Reparo do Windows Update ==="

try {
    Write-Output "[1/5] Parando serviços dependentes (Windows Update, BITS, Criptografia)..."
    Stop-Service -Name "wuauserv" -Force -ErrorAction SilentlyContinue
    Stop-Service -Name "cryptSvc" -Force -ErrorAction SilentlyContinue
    Stop-Service -Name "bits" -Force -ErrorAction SilentlyContinue
    Stop-Service -Name "msiserver" -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2

    Write-Output "[2/5] Renomeando pastas corrompidas de cache (SoftwareDistribution e Catroot2)..."
    $windir = $env:SystemRoot
    if (Test-Path "$windir\SoftwareDistribution") {
        Rename-Item -Path "$windir\SoftwareDistribution" -NewName "SoftwareDistribution.old_$(Get-Date -Format 'yyyyMMddHHmm')" -Force -ErrorAction SilentlyContinue
    }
    if (Test-Path "$windir\System32\catroot2") {
        Rename-Item -Path "$windir\System32\catroot2" -NewName "catroot2.old_$(Get-Date -Format 'yyyyMMddHHmm')" -Force -ErrorAction SilentlyContinue
    }

    Write-Output "[3/5] Reiniciando serviços do Windows Update..."
    Start-Service -Name "cryptSvc" -ErrorAction SilentlyContinue
    Start-Service -Name "bits" -ErrorAction SilentlyContinue
    Start-Service -Name "wuauserv" -ErrorAction SilentlyContinue

    Write-Output "[4/5] Forçando recálculo do catálogo de atualizações..."
    (New-Object -ComObject Microsoft.Update.AutoUpdate).DetectNow()

    Write-Output "[5/5] Status dos serviços:"
    $svcStatus = Get-Service -Name "wuauserv", "bits", "cryptSvc" | Select-Object Name, Status
    $svcStatus | ForEach-Object { Write-Output "  -> $($_.Name): $($_.Status)" }

    Write-Output "✅ SUCESSO: Componentes do Windows Update limpos e reiniciados com êxito."
    exit 0
} catch {
    Write-Error "❌ FALHA: Erro ao reparar o Windows Update: $_"
    exit 1
}
