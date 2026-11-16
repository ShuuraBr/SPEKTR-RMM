# Spektr RMM - Receita Rápida 09
# Nome: Bloqueio Preventivo de Armazenamento USB (Compliance LGPD)
# Descrição: Bloqueia ou desbloqueia dispositivos de armazenamento USB (Pen Drives, HDs Externos) via registro sem afetar teclado, mouse ou webcams.

[CmdletBinding()]
param(
    [ValidateSet('Bloquear', 'Desbloquear')]
    [string]$Acao = 'Bloquear'
)

$ErrorActionPreference = 'SilentlyContinue'
Write-Output "=== [SPEKTR RMM] Segurança & LGPD: Controle de Armazenamento USB ==="

$regPath = "HKLM:\SYSTEM\CurrentControlSet\Services\USBSTOR"

try {
    if (-not (Test-Path $regPath)) {
        Write-Error "Chave de registro USBSTOR não encontrada."
        exit 1
    }

    $currentVal = (Get-ItemProperty -Path $regPath -Name "Start").Start

    if ($Acao -eq 'Bloquear') {
        Write-Output "[*] Aplicando política de bloqueio de USB Mass Storage (Start=4)..."
        Set-ItemProperty -Path $regPath -Name "Start" -Value 4 -Type DWord
        Write-Output "✅ SUCESSO: Armazenamento USB bloqueado. Dispositivos de armazenamento não serão montados."
        Write-Output "   (Teclados, mouses, leitores de código e webcams continuam funcionando normalmente)"
    } else {
        Write-Output "[*] Restaurando liberação de USB Mass Storage (Start=3)..."
        Set-ItemProperty -Path $regPath -Name "Start" -Value 3 -Type DWord
        Write-Output "✅ SUCESSO: Armazenamento USB reativado e liberado para uso."
    }

    $newVal = (Get-ItemProperty -Path $regPath -Name "Start").Start
    Write-Output "[*] Valor atual da chave USBSTOR\Start: $newVal"
    exit 0
} catch {
    Write-Error "❌ FALHA: Erro ao aplicar política de USB: $_"
    exit 1
}
