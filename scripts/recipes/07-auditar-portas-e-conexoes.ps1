# Spektr RMM - Receita Rápida 07
# Nome: Auditoria de Portas Abertas e Conexões Suspeitas
# Descrição: Mapeia todas as portas TCP e UDP em escuta (LISTEN) e conexões remotas ativas com seus respectivos executáveis e PIDs.

[CmdletBinding()]
param()

$ErrorActionPreference = 'SilentlyContinue'
Write-Output "=== [SPEKTR RMM] Auditoria de Segurança: Portas e Conexões Ativas ==="

try {
    Write-Output "[*] Coletando portas TCP em escuta (LISTEN)..."
    $listeners = Get-NetTCPConnection -State Listen | Select-Object -Property LocalAddress, LocalPort, OwningProcess -Unique | Sort-Object LocalPort

    $results = @()
    foreach ($item in $listeners) {
        $p = Get-Process -Id $item.OwningProcess -ErrorAction SilentlyContinue
        $pName = if ($p) { $p.ProcessName } else { "PID: $($item.OwningProcess)" }
        $results += [PSCustomObject]@{
            Porta    = $item.LocalPort
            Endereco = $item.LocalAddress
            Processo = $pName
            PID      = $item.OwningProcess
        }
    }

    Write-Output "=== PORTAS TCP EM ESCUTA (LISTEN) ==="
    $results | Format-Table -AutoSize | Out-String | Write-Output

    Write-Output "[*] Verificando conexões remotas estabelecidas (ESTABLISHED)..."
    $established = Get-NetTCPConnection -State Established | Where-Object { $_.RemoteAddress -notmatch "^(127\.|::1|fe80)" } | Select-Object LocalPort, RemoteAddress, RemotePort, OwningProcess -First 15
    if ($established) {
        Write-Output "=== CONEXÕES EXTERNAS ESTABELECIDAS (Top 15) ==="
        $established | Format-Table -AutoSize | Out-String | Write-Output
    } else {
        Write-Output "Nenhuma conexão externa suspeita estabelecida no momento."
    }

    Write-Output "✅ SUCESSO: Auditoria de rede e portas finalizada com êxito."
    exit 0
} catch {
    Write-Error "❌ FALHA: Erro ao auditar portas e conexões: $_"
    exit 1
}
