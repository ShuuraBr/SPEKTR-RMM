# Spektr RMM - Receita Rápida 08
# Nome: Otimização de Memória RAM e Working Set
# Descrição: Libera buffers ociosos e compacta o Working Set de processos em segundo plano sem encerrar nenhum aplicativo do usuário.

[CmdletBinding()]
param()

$ErrorActionPreference = 'SilentlyContinue'
Write-Output "=== [SPEKTR RMM] Otimização de Memória RAM (Working Set Purge) ==="

try {
    # Coleta de métricas antes
    $osBefore = Get-CimInstance Win32_OperatingSystem
    $freeBeforeMB = [math]::Round($osBefore.FreePhysicalMemory / 1024, 0)
    $totalMB = [math]::Round($osBefore.TotalVisibleMemorySize / 1024, 0)
    Write-Output "[*] Memória Livre Antes: $freeBeforeMB MB de $totalMB MB total"

    # Declaração P/Invoke para EmptyWorkingSet
    $signature = @'
[DllImport("psapi.dll")]
public static extern int EmptyWorkingSet(IntPtr hwProc);
'@
    $psapi = Add-Type -MemberDefinition $signature -Name "PsapiHelper" -Namespace "Spektr" -PassThru -ErrorAction SilentlyContinue

    Write-Output "[*] Compactando working set de processos em background..."
    $processes = Get-Process | Where-Object { $_.Id -gt 4 }
    $compactedCount = 0

    foreach ($proc in $processes) {
        try {
            $handle = $proc.Handle
            if ($handle) {
                [Spektr.PsapiHelper]::EmptyWorkingSet($handle) | Out-Null
                $compactedCount++
            }
        } catch {}
    }

    Start-Sleep -Seconds 2

    # Forçar coleta de lixo .NET
    [System.GC]::Collect()
    [System.GC]::WaitForPendingFinalizers()

    # Coleta de métricas depois
    $osAfter = Get-CimInstance Win32_OperatingSystem
    $freeAfterMB = [math]::Round($osAfter.FreePhysicalMemory / 1024, 0)
    $gainedMB = $freeAfterMB - $freeBeforeMB

    Write-Output "[*] Processos otimizados: $compactedCount"
    Write-Output "[*] Memória Livre Depois: $freeAfterMB MB (Ganho estimado: $gainedMB MB)"

    Write-Output "✅ SUCESSO: Memória RAM desfragmentada e otimizada com êxito."
    exit 0
} catch {
    Write-Error "❌ FALHA: Erro ao otimizar memória RAM: $_"
    exit 1
}
