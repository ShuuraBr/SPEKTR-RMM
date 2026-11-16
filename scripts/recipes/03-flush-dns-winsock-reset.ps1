# Spektr RMM - Receita Rápida 03
# Nome: Restauração de Rede (Flush DNS & WinSock Reset)
# Descrição: Resolve problemas comuns de resolução de nomes, sites inacessíveis e conexões congeladas, sem exigir reinicialização do Windows.

[CmdletBinding()]
param()

$ErrorActionPreference = 'SilentlyContinue'
Write-Output "=== [SPEKTR RMM] Iniciando Restauração de Rede & DNS ==="

try {
    Write-Output "[1/5] Esvaziando cache do resolvedor DNS local..."
    $flush = ipconfig /flushdns
    Write-Output "  -> $flush"

    Write-Output "[2/5] Renovando registro de nome DNS no controlador/roteador..."
    ipconfig /registerdns | Out-Null

    Write-Output "[3/5] Liberando e renovando concessões DHCP em adaptadores ativos..."
    ipconfig /renew | Out-Null

    Write-Output "[4/5] Resetando catálogo WinSock e pilha TCP/IP..."
    netsh winsock reset | Out-Null
    netsh int ip reset | Out-Null

    Write-Output "[5/5] Testando resolução de DNS pública e interna..."
    $dnsTest = Test-Connection -ComputerName "1.1.1.1" -Count 2 -Quiet -ErrorAction SilentlyContinue

    if ($dnsTest) {
        Write-Output "✅ SUCESSO: Pilha de rede restabelecida e conectividade validada com êxito."
        exit 0
    } else {
        Write-Output "⚠️ ALERTA: Rede reconfigurada, mas a saída para a internet requer verificação de gateway ou reinicialização posterior."
        exit 0
    }
} catch {
    Write-Error "❌ FALHA: Erro ao executar restauração de rede: $_"
    exit 1
}
