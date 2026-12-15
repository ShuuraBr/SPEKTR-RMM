'use client';
import { useEffect, useState } from 'react';
import { X, Download, Copy, Check, Key, Monitor, Terminal } from 'lucide-react';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

interface AgentKey { id: string; name: string; key_value: string; is_active: number; }
interface Props {
  clientId: string;
  clientName: string;
  keys: AgentKey[];
  onClose: () => void;
}

function CopyBtn({ text }: { text: string }) {
  const [ok, setOk] = useState(false);

  const copy = async () => {
    try {
      // Tenta clipboard API (funciona em HTTPS)
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback para HTTP — usa execCommand
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0;pointer-events:none';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      try { document.execCommand('copy'); } catch {}
      document.body.removeChild(ta);
    }
    setOk(true);
    setTimeout(() => setOk(false), 1500);
  };

  return (
    <button onClick={copy} className="p-1.5 text-gray-500 hover:text-amber-400 transition-colors">
      {ok ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
    </button>
  );
}

export default function DownloadModal({ clientId, clientName, keys, onClose }: Props) {
  const activeKeys = keys.filter(k => k.is_active);
  const [selectedKey, setSelectedKey] = useState<AgentKey | null>(activeKeys[0] ?? null);
  const [platform, setPlatform] = useState<'windows' | 'linux' | 'macos'>('windows');
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');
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
  const unixInstallCmd = selectedKey
    ? `curl -sSL "${API}/api/agent/install.sh?keyId=${selectedKey.id}" | sudo bash`
    : '';

  const handleDownload = async () => {
    if (!selectedKey) return;
    setDownloading(true);
    setError('');
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('spektr_token') : null;
      const res = await fetch(downloadURL, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error(`Erro ${res.status}: ${await res.text()}`);

      const blob  = await res.blob();
      const url   = URL.createObjectURL(blob);
      const a     = document.createElement('a');
      a.href      = url;

      // Prioriza o nome vindo do backend (com a empresa correta) ou calcula do cliente
      const disposition = res.headers.get('content-disposition');
      let filename = `Spektr-Agent-${(clientName || 'Empresa').replace(/[^a-zA-Z0-9_-]/g, '_')}.exe`;
      if (disposition && disposition.includes('filename=')) {
        const match = disposition.match(/filename=["']?([^"';]+)["']?/);
        if (match && match[1]) {
          filename = match[1];
        }
      }
      a.download  = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (e: any) {
      setError(e.message ?? 'Falha no download');
    } finally {
      setTimeout(() => setDownloading(false), 1000);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
      <div className="bg-gray-950 border border-gray-800 rounded-2xl w-full max-w-md">

        {/* Header */}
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
              <p className="text-xs text-gray-500 mt-1">Crie uma chave no painel Admin primeiro.</p>
            </div>
          ) : (
            <>
              {/* Seleção de chave */}
              <div>
                <p className="text-xs font-medium text-gray-400 mb-2 flex items-center gap-1.5">
                  <Key size={12} className="text-amber-400" /> Selecione a chave
                </p>
                <div className="space-y-2">
                  {activeKeys.map(k => (
                    <label key={k.id}
                      className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-colors
                        ${selectedKey?.id === k.id
                          ? 'border-amber-500/50 bg-amber-500/5'
                          : 'border-gray-800 hover:border-gray-700'}`}>
                      <input type="radio" name="key" className="accent-amber-400"
                        checked={selectedKey?.id === k.id}
                        onChange={() => setSelectedKey(k)} />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-gray-200">{k.name}</p>
                        <p className="text-xs text-gray-600 font-mono truncate">{k.key_value}</p>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {/* Seleção de Sistema Operacional */}
              <div className="grid grid-cols-3 gap-1.5 bg-gray-900 p-1 rounded-xl border border-gray-800">
                {([
                  ['windows', 'Windows (.exe)'],
                  ['linux', 'Linux (systemd)'],
                  ['macos', 'macOS (launchd)'],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPlatform(key)}
                    className={`py-1.5 px-2 rounded-lg text-xs font-medium transition-colors ${
                      platform === key
                        ? 'bg-amber-500 text-black font-bold'
                        : 'text-gray-400 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Erro */}
              {error && (
                <div className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
                  {error}
                </div>
              )}

              {platform === 'windows' ? (
                <>
                  {/* Botão de download */}
                  <button onClick={handleDownload} disabled={!selectedKey || downloading}
                    className="w-full flex items-center justify-center gap-2 py-3.5 bg-amber-500 text-black
                      rounded-xl font-bold text-sm hover:bg-amber-400 disabled:opacity-50 disabled:cursor-not-allowed
                      transition-colors">
                    {downloading
                      ? <><div className="w-4 h-4 border-2 border-black border-t-transparent rounded-full animate-spin" /> Baixando...</>
                      : <><Download size={16} /> {agentMeta?.version ? `Baixar Spektr-Agent v${agentMeta.version}.exe` : 'Baixar Spektr-Agent.exe'}</>}
                  </button>

                  {/* Link direto */}
                  {selectedKey && (
                    <div>
                      <p className="text-xs text-gray-500 mb-1.5 flex items-center gap-1">
                        <Monitor size={11} /> Link direto
                      </p>
                      <div className="flex items-center gap-1 bg-gray-900 border border-gray-800 rounded-lg px-3 py-2">
                        <span className="flex-1 text-xs font-mono text-gray-400 truncate">{downloadURL}</span>
                        <CopyBtn text={downloadURL} />
                      </div>
                    </div>
                  )}

                  {/* Instruções */}
                  <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-2">
                    <p className="text-xs font-medium text-gray-300">Como instalar:</p>
                    <div className="space-y-1.5 text-xs text-gray-500">
                      <p className="flex items-start gap-2">
                        <span className="w-4 h-4 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center text-xs flex-shrink-0 font-bold">1</span>
                        Envie o <span className="text-gray-300 font-medium mx-1">.exe</span> para a máquina do cliente
                      </p>
                      <p className="flex items-start gap-2">
                        <span className="w-4 h-4 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center text-xs flex-shrink-0 font-bold">2</span>
                        Clique direito → <span className="text-amber-400 font-medium">Executar como Administrador</span>
                      </p>
                      <p className="flex items-start gap-2">
                        <span className="w-4 h-4 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center text-xs flex-shrink-0 font-bold">✓</span>
                        A máquina aparece online no painel automaticamente
                      </p>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <p className="text-xs text-gray-400 mb-1.5 flex items-center gap-1.5">
                      <Terminal size={12} className="text-emerald-400" />
                      Instalação 1-Linha ({platform === 'linux' ? 'Ubuntu, Debian, RHEL, Rocky, CentOS' : 'macOS Intel & Apple Silicon'})
                    </p>
                    <div className="flex items-center gap-1 bg-gray-900 border border-emerald-500/30 rounded-xl px-3 py-2.5">
                      <code className="flex-1 text-[11px] font-mono text-emerald-300 break-all">{unixInstallCmd}</code>
                      <CopyBtn text={unixInstallCmd} />
                    </div>
                  </div>
                  <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-1.5 text-xs text-gray-400">
                    <p className="text-gray-200 font-medium">O que o instalador faz automaticamente:</p>
                    <p>• Detecta arquitetura (<code className="text-gray-300">amd64</code> / <code className="text-gray-300">arm64</code>) e baixa binário Go nativo.</p>
                    <p>• Grava <code className="text-gray-300">/etc/spektr/agent.conf</code> (<code className="text-gray-300">chmod 600</code>) e registra daemon {platform === 'linux' ? 'systemd' : 'launchd'}.</p>
                    <p>• Inicia telemetria, inventário, Backstage, Terminal e auditoria de postura de segurança.</p>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
