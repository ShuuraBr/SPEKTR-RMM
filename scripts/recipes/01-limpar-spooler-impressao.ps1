# Spektr RMM - Receita Rápida 01
# Nome: Limpeza e Reinício do Spooler de Impressão
# Descrição: Resolve filas de impressão travadas, interrompendo o serviço, limpando os arquivos .SPL/.SHD e reiniciando o Spooler.

[CmdletBinding()]
param()

$ErrorActionPreference = 'SilentlyContinue'
Write-Output "=== [SPEKTR RMM] Iniciando Reparo do Spooler de Impressão ==="

try {
    Write-Output "[1/4] Interrompendo o serviço Spooler..."
    Stop-Service -Name "Spooler" -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2

    $spoolPath = "$env:SystemRoot\System32\spool\PRINTERS"
    if (Test-Path $spoolPath) {
        $files = Get-ChildItem -Path $spoolPath -File -Recurse -Force
        $count = $files.Count
        Write-Output "[2/4] Removendo $count arquivos temporários de impressão em $spoolPath..."
        $files | Remove-Item -Force -ErrorAction SilentlyContinue
    } else {
        Write-Output "[2/4] Diretório de spool não encontrado ou já vazio."
    }

    Write-Output "[3/4] Reiniciando o serviço Spooler..."
    Start-Service -Name "Spooler" -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 1

    $status = (Get-Service -Name "Spooler").Status
    Write-Output "[4/4] Status final do serviço Spooler: $status"

    if ($status -eq 'Running') {
        Write-Output "✅ SUCESSO: Spooler de impressão normalizado e fila limpa com êxito."
        exit 0
    } else {
        Write-Output "⚠️ ALERTA: O serviço Spooler não pôde ser iniciado automaticamente."
        exit 1
    }
} catch {
    Write-Error "❌ FALHA: Erro ao reparar o Spooler: $_"
    exit 1
}
