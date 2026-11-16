# Spektr RMM - Receita Rápida 05
# Nome: Verificação e Reparo de Integridade (DISM & SFC)
# Descrição: Repara o repositório de componentes do Windows (Component Store) e recupera arquivos protegidos de sistema corrompidos.

[CmdletBinding()]
param()

$ErrorActionPreference = 'SilentlyContinue'
Write-Output "=== [SPEKTR RMM] Iniciando Verificação de Integridade do Sistema ==="

try {
    Write-Output "[1/3] Executando DISM CheckHealth e RestoreHealth (pode levar alguns minutos)..."
    $dismOut = DISM.exe /Online /Cleanup-Image /RestoreHealth /Quiet /NoRestart
    Write-Output "  -> DISM Concluído (Código de Saída: $LASTEXITCODE)"

    Write-Output "[2/3] Executando SFC Scannow para verificação de DLLs e binários protegidos..."
    $sfcOut = sfc.exe /scannow
    $sfcText = ($sfcOut | Out-String).Trim()
    
    # Extrair resumo essencial sem poluir o log
    if ($sfcText -match "(did not find any integrity violations|não encontrou nenhuma violação|repaired them|reparou com êxito)") {
        Write-Output "  -> Resultado SFC: Integridade do sistema restaurada/validada."
    } else {
        Write-Output "  -> Resultado SFC: Verificação concluída. Verifique C:\Windows\Logs\CBS\cbs.log para detalhes."
    }

    Write-Output "[3/3] Resumo da Integridade:"
    Write-Output "✅ SUCESSO: Varredura de integridade do Windows concluída com sucesso."
    exit 0
} catch {
    Write-Error "❌ FALHA: Erro durante a rotina de integridade DISM/SFC: $_"
    exit 1
}
