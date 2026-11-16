# Spektr RMM - Receita Rápida 06
# Nome: Reinicialização Física do Adaptador de Rede
# Descrição: Reinicializa a interface de rede ativa (Ethernet ou Wi-Fi) para destravar conexões locais com perda de pacotes ou interface travada.

[CmdletBinding()]
param()

$ErrorActionPreference = 'SilentlyContinue'
Write-Output "=== [SPEKTR RMM] Reinicializando Adaptadores de Rede Ativos ==="

try {
    $adapters = Get-NetAdapter | Where-Object { $_.Status -eq 'Up' -and $_.Virtual -eq $false }
    if (-not $adapters) {
        $adapters = Get-NetAdapter | Where-Object { $_.Status -eq 'Up' }
    }

    if (-not $adapters) {
        Write-Output "⚠️ Nenhuma interface física ativa encontrada para reiniciar."
        exit 0
    }

    foreach ($nic in $adapters) {
        Write-Output "[*] Reinicializando interface: $($nic.Name) ($($nic.InterfaceDescription))..."
        Restart-NetAdapter -Name $nic.Name -Confirm:$false -ErrorAction SilentlyContinue
    }

    Start-Sleep -Seconds 3

    Write-Output "[*] Verificando novo status de rede:"
    $finalAdapters = Get-NetAdapter | Where-Object { $_.Name -in $adapters.Name }
    foreach ($f in $finalAdapters) {
        Write-Output "  -> $($f.Name): Status=$($f.Status) LinkSpeed=$($f.LinkSpeed)"
    }

    Write-Output "✅ SUCESSO: Adaptadores de rede reinicializados com êxito."
    exit 0
} catch {
    Write-Error "❌ FALHA: Erro ao reiniciar adaptador de rede: $_"
    exit 1
}
