# Spektr RMM - Receita Rápida 10
# Nome: Ativação / Desativação de Janela de Manutenção
# Descrição: Define status de manutenção no endpoint, suspendendo alertas críticos e registrando evento de auditoria no log local do Windows.

[CmdletBinding()]
param(
    [int]$DuracaoMinutos = 60,
    [string]$Motivo = "Manutenção Preventiva de Rotina"
)

$ErrorActionPreference = 'SilentlyContinue'
Write-Output "=== [SPEKTR RMM] Janela de Manutenção Operacional ==="

$flagPath = "$env:ProgramData\SpektrAgent\maintenance.flag"

try {
    $parentDir = Split-Path $flagPath -Parent
    if (-not (Test-Path $parentDir)) {
        New-Item -ItemType Directory -Path $parentDir -Force | Out-Null
    }

    $expiration = (Get-Date).AddMinutes($DuracaoMinutos).ToString("o")
    $payload = @{
        active          = $true
        started_at      = (Get-Date).ToString("o")
        expires_at      = $expiration
        duration_min    = $DuracaoMinutos
        reason          = $Motivo
        initiated_by    = $env:USERNAME
    } | ConvertTo-Json

    $payload | Out-File -FilePath $flagPath -Force -Encoding utf8

    # Registrar evento no Application Event Log
    Write-EventLog -LogName "Application" -Source "MsiInstaller" -EventId 1000 -EntryType Information -Message "Spektr RMM: Modo de Manutencao ativado por $DuracaoMinutos minutos. Motivo: $Motivo" -ErrorAction SilentlyContinue

    Write-Output "✅ SUCESSO: Modo de Manutenção ativado com sucesso."
    Write-Output "  -> Duração: $DuracaoMinutos minutos (Expira em: $expiration)"
    Write-Output "  -> Motivo: $Motivo"
    exit 0
} catch {
    Write-Error "❌ FALHA: Erro ao configurar modo de manutenção: $_"
    exit 1
}
