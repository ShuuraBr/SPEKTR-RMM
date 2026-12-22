'use client';
import { useEffect, useState } from 'react';
import { Download, Key, Monitor, Terminal, X, Zap } from 'lucide-react';
import { getApiBase } from '@/lib/auth';
import { CopyBtn } from './admin-shared';

const API = getApiBase();

export interface AgentKey {
  id: string;
  name: string;
  key_value: string;
  is_active: number;
}

export interface DownloadModalProps {
  clientId: string;
  clientName: string;
  keys: AgentKey[];
  onClose: () => void;
}

export function DownloadModal({ clientName, keys, onClose }: DownloadModalProps) {
  const activeKeys = keys.filter(k => k.is_active);
  const [selectedKey, setSelectedKey] = useState<AgentKey | null>(activeKeys[0] ?? null);
  const [downloading, setDownloading] = useState(false);
  const [agentMeta, setAgentMeta] = useState<{ version: string; size_bytes?: number | null } | null>(null);

  useEffect(() => {
    fetch(`${API}/api/agent/version`)
      .then(r => r.json())
      .then(d => { if (d?.version) setAgentMeta({ version: d.version, size_bytes: d.size_bytes ?? null }); })
      .catch(() => {});
  }, []);

  const downloadURL = selectedKey
    ? `${API}/api/agent/download/${selectedKey.id}`
    : '';

  const handleDownload = () => {
    if (!selectedKey) return;
    setDownloading(true);
    const a = document.createElement('a');
    a.href = downloadURL;
    const verSuffix = agentMeta?.version ? `-v${agentMeta.version}` : '';
    a.download = `Spektr-Agent${verSuffix}-${(clientName || 'Cliente').replace(/[^a-zA-Z0-9_-]/g, '_')}.exe`;
    a.click();
    setTimeout(() => setDownloading(false), 2000);
  };

  return (
    <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
      <div className="bg-gray-950 border border-gray-800 rounded-2xl w-full max-w-md">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-800">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-amber-500/10 rounded-lg flex items-center justify-center">
              <Download size={16} className="text-amber-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-white font-semibold text-sm">Instalador do Agente</h2>
                {agentMeta?.version && (
                  <span className="px-2 py-0.5 text-[11px] font-mono font-semibold rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                    v{agentMeta.version}
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-500">
                {clientName}
                {agentMeta?.size_bytes ? ` · ${(agentMeta.size_bytes / 1024 / 1024).toFixed(1)} MB` : ''}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-white"><X size={16} /></button>
        </div>

        <div className="p-6 space-y-5">
          {activeKeys.length === 0 ? (
            <div className="text-center py-4">
              <p className="text-sm text-red-400">Nenhuma chave ativa.</p>
              <p className="text-xs text-gray-500 mt-1">Crie uma chave na aba Chaves primeiro.</p>
            </div>
          ) : (
            <>
              <div>
                <p className="text-xs font-medium text-gray-400 mb-2 flex items-center gap-1.5">
                  <Key size={12} className="text-amber-400" /> Selecione a chave
                </p>
                <div className="space-y-2">
                  {activeKeys.map(k => (
                    <label
                      key={k.id}
                      className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-colors
                        ${selectedKey?.id === k.id
                          ? 'border-amber-500/50 bg-amber-500/5'
                          : 'border-gray-800 hover:border-gray-700'}`}
                    >
                      <input
                        type="radio"
                        name="key"
                        className="accent-amber-400"
                        checked={selectedKey?.id === k.id}
                        onChange={() => setSelectedKey(k)}
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-gray-200">{k.name}</p>
                        <p className="text-xs text-gray-600 font-mono truncate">{k.key_value}</p>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              <button
                onClick={handleDownload}
                disabled={!selectedKey || downloading}
                className="w-full flex items-center justify-center gap-2 py-3.5 bg-amber-500 text-black
                  rounded-xl font-bold text-sm hover:bg-amber-400 disabled:opacity-50 disabled:cursor-not-allowed
                  transition-colors"
              >
                {downloading
                  ? <><div className="w-4 h-4 border-2 border-black border-t-transparent rounded-full animate-spin" /> Preparando…</>
                  : <><Download size={16} /> {agentMeta?.version ? `Baixar Spektr-Agent v${agentMeta.version}.exe` : 'Baixar Spektr-Agent.exe'}</>}
              </button>

              {selectedKey && (
                <div>
                  <p className="text-xs text-gray-500 mb-1.5 flex items-center gap-1">
                    <Monitor size={11} /> Link direto (compartilhar com o cliente)
                  </p>
                  <div className="flex items-center gap-1 bg-gray-900 border border-gray-800 rounded-lg px-3 py-2">
                    <span className="flex-1 text-xs font-mono text-gray-400 truncate">{downloadURL}</span>
                    <CopyBtn text={downloadURL} />
                  </div>
                </div>
              )}

              <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-2">
                <p className="text-xs font-medium text-gray-300">Como instalar:</p>
                <div className="space-y-1.5 text-xs text-gray-500">
                  <p className="flex items-start gap-2">
                    <span className="w-4 h-4 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center text-xs flex-shrink-0 font-bold">1</span>
                    Envie o <span className="text-gray-300 font-medium mx-1">.exe</span> para a máquina do cliente
                  </p>
                  <p className="flex items-start gap-2">
                    <span className="w-4 h-4 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center text-xs flex-shrink-0 font-bold">2</span>
                    <span>Clique com botão direito → <span className="text-amber-400 font-medium">Executar como Administrador</span></span>
                  </p>
                  <p className="flex items-start gap-2">
                    <span className="w-4 h-4 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center text-xs flex-shrink-0 font-bold">✓</span>
                    A máquina aparece online no painel automaticamente
                  </p>
                </div>
              </div>

              {selectedKey && (
                <div className="bg-gradient-to-br from-amber-500/10 via-gray-900 to-gray-900 border border-amber-500/30 rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-amber-400 flex items-center gap-1.5">
                      <Zap size={14} className="text-amber-400" />
                      Spektr Switch — Migração Zero-Reboot (1 Clique)
                    </p>
                    <span className="text-[10px] bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded-full font-medium">
                      Multi-RMM
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-400 leading-relaxed">
                    Desinstala silenciosamente <strong>NinjaOne, Datto RMM, Atera, AnyDesk e TeamViewer</strong> e instala o Spektr nesta organização sem reiniciar o Windows.
                  </p>
                  <div>
                    <p className="text-[11px] text-gray-500 mb-1 flex items-center gap-1">
                      <Terminal size={11} /> Comando PowerShell (Copiar &amp; Colar):
                    </p>
                    <div className="flex items-center gap-2 bg-black/60 border border-gray-800 rounded-lg px-2.5 py-1.5">
                      <span className="flex-1 text-[11px] font-mono text-emerald-400 truncate">
                        {`powershell -ExecutionPolicy Bypass -Command "$t='${selectedKey.key_value}'; irm https://spektr.objetivaatacadista.com.br/download/spektr-switch.ps1 -OutFile $env:TEMP\\switch.ps1; & $env:TEMP\\switch.ps1 -TenantToken $t"`}
                      </span>
                      <CopyBtn text={`powershell -ExecutionPolicy Bypass -Command "$t='${selectedKey.key_value}'; irm https://spektr.objetivaatacadista.com.br/download/spektr-switch.ps1 -OutFile $env:TEMP\\switch.ps1; & $env:TEMP\\switch.ps1 -TenantToken $t"`} />
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-1 text-[11px] text-gray-500">
                    <span>✓ Compatível com GPO e AD</span>
                    <a
                      href="/download/spektr-switch.ps1"
                      download="spektr-switch.ps1"
                      className="text-amber-400 hover:underline flex items-center gap-1"
                    >
                      <Download size={11} /> Baixar script (.ps1)
                    </a>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
