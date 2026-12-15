'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Folder, FileText, HardDrive, Upload, Download, Trash2, FolderPlus,
  RefreshCw, ArrowUp, Search, Play, Square, RotateCw, Database,
  Layers, CheckCircle, AlertTriangle, Plus, Loader, KeyRound, ChevronRight,
} from 'lucide-react';
import MachineSelect from '@/components/MachineSelect';
import { authFetch } from '@/lib/auth';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

interface Machine {
  id: string;
  hostname: string;
  status: string;
  os_name?: string;
}

interface FSEntry {
  name: string;
  path: string;
  is_dir: boolean;
  is_drive?: boolean;
  size: number;
  mod_time: string;
}

interface SvcItem {
  name: string;
  display_name: string;
  status: string;
  start_type: string;
  binary_path: string;
}

interface RegVal {
  name: string;
  type: string;
  value: string;
}

const REG_PRESETS = [
  { label: 'Inicialização (HKLM Run)', key: 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run' },
  { label: 'Programas (Uninstall)', key: 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall' },
  { label: 'Política USB (USBSTOR)', key: 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\USBSTOR' },
  { label: 'Windows Update', key: 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate' },
  { label: 'Spektr / Serviços', key: 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\SpektrAgent' },
];

function fmtBytes(n: number) {
  if (!n || n <= 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export default function BackstagePage() {
  const [machines, setMachines] = useState<Machine[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [tab, setTab] = useState<'files' | 'services' | 'registry'>('files');
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // ── Files state ──
  const [curPath, setCurPath] = useState('');
  const [parentPath, setParentPath] = useState('');
  const [entries, setEntries] = useState<FSEntry[]>([]);
  const [fsLoading, setFsLoading] = useState(false);
  const [fsSearch, setFsSearch] = useState('');
  const [fsQuery, setFsQuery] = useState('');
  const [pathInput, setPathInput] = useState('');
  const [newFolderName, setNewFolderName] = useState('');
  const [showMkdir, setShowMkdir] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // ── Services state ──
  const [services, setServices] = useState<SvcItem[]>([]);
  const [svcLoading, setSvcLoading] = useState(false);
  const [svcSearch, setSvcSearch] = useState('');
  const [svcQuery, setSvcQuery] = useState('');
  const [svcStatusFilter, setSvcStatusFilter] = useState<'all' | 'running' | 'stopped'>('all');
  const [svcBusy, setSvcBusy] = useState<string | null>(null);
  const [svcPage, setSvcPage] = useState(1);

  // ── Registry state ──
  const [regKey, setRegKey] = useState(REG_PRESETS[0].key);
  const [regKeyInput, setRegKeyInput] = useState(REG_PRESETS[0].key);
  const [regSubkeys, setRegSubkeys] = useState<string[]>([]);
  const [regValues, setRegValues] = useState<RegVal[]>([]);
  const [regLoading, setRegLoading] = useState(false);
  const [regEdit, setRegEdit] = useState<{ name: string; type: 'REG_SZ' | 'REG_EXPAND_SZ' | 'REG_DWORD' | 'REG_QWORD'; value: string } | null>(null);
  const [regSaving, setRegSaving] = useState(false);

  const flash = (ok: boolean, text: string) => {
    setNotice({ ok, text });
    setTimeout(() => setNotice(prev => (prev?.text === text ? null : prev)), 5000);
  };

  useEffect(() => {
    authFetch(`${API}/api/machines`)
      .then(r => r.json())
      .then(data => {
        const online = Array.isArray(data) ? data.filter((m: Machine) => m.status === 'online') : [];
        setMachines(online);
      })
      .catch(() => {});
  }, []);

  // Debounce 300ms nas buscas (Mandamento 4 Ultra-Performance)
  useEffect(() => {
    const t = setTimeout(() => setFsQuery(fsSearch.trim().toLowerCase()), 300);
    return () => clearTimeout(t);
  }, [fsSearch]);

  useEffect(() => {
    const t = setTimeout(() => { setSvcQuery(svcSearch.trim().toLowerCase()); setSvcPage(1); }, 300);
    return () => clearTimeout(t);
  }, [svcSearch]);

  useEffect(() => {
    if (!selectedId) return;
    if (tab === 'files') loadDir('');
    else if (tab === 'services') loadServices();
    else if (tab === 'registry') loadRegistry(regKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, tab]);

  // ── Files actions ──
  const loadDir = async (targetPath: string) => {
    if (!selectedId) return;
    setFsLoading(true);
    try {
      const r = await authFetch(`${API}/api/machines/${selectedId}/backstage/fs?path=${encodeURIComponent(targetPath)}`);
      const d = await r.json();
      if (!r.ok || !d.ok) {
        flash(false, d.error || 'Falha ao listar diretório');
        return;
      }
      setCurPath(d.path ?? '');
      setPathInput(d.path ?? '');
      setParentPath(d.parent ?? '');
      setEntries(Array.isArray(d.entries) ? d.entries : []);
    } catch {
      flash(false, 'Timeout ou erro de rede ao consultar arquivos');
    } finally {
      setFsLoading(false);
    }
  };

  const downloadFile = async (entry: FSEntry) => {
    if (!selectedId) return;
    try {
      const r = await authFetch(`${API}/api/machines/${selectedId}/backstage/fs/download`, {
        method: 'POST',
        body: JSON.stringify({ path: entry.path }),
      });
      const d = await r.json();
      if (!r.ok || !d.ok || !d.content_base64) {
        flash(false, d.error || 'Falha ao baixar arquivo');
        return;
      }
      const bin = atob(d.content_base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = d.filename || entry.name;
      a.click();
      URL.revokeObjectURL(url);
      flash(true, `Arquivo "${entry.name}" baixado (${fmtBytes(d.size)})`);
    } catch {
      flash(false, 'Erro ao baixar arquivo');
    }
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedId || !curPath) return;
    if (file.size > 10 * 1024 * 1024) {
      flash(false, 'Arquivo excede limite máximo de 10 MB');
      return;
    }
    setUploading(true);
    try {
      const b64: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const s = String(reader.result || '');
          const i = s.indexOf(',');
          resolve(i >= 0 ? s.slice(i + 1) : s);
        };
        reader.onerror = () => reject(new Error('Falha ao ler arquivo'));
        reader.readAsDataURL(file);
      });
      const r = await authFetch(`${API}/api/machines/${selectedId}/backstage/fs/upload`, {
        method: 'POST',
        body: JSON.stringify({ dir: curPath, filename: file.name, content_base64: b64 }),
      });
      const d = await r.json();
      if (!r.ok || !d.ok) {
        flash(false, d.error || 'Erro ao enviar arquivo');
      } else {
        flash(true, `Enviado para ${d.path}`);
        loadDir(curPath);
      }
    } catch {
      flash(false, 'Falha no upload');
    } finally {
      setUploading(false);
    }
  };

  const createFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newFolderName.trim();
    if (!name || !curPath || !selectedId) return;
    const sep = curPath.endsWith('\\') ? '' : '\\';
    const full = `${curPath}${sep}${name}`;
    const r = await authFetch(`${API}/api/machines/${selectedId}/backstage/fs/mkdir`, {
      method: 'POST',
      body: JSON.stringify({ path: full }),
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.ok) {
      setNewFolderName('');
      setShowMkdir(false);
      flash(true, `Pasta criada: ${full}`);
      loadDir(curPath);
    } else {
      flash(false, d.error || 'Falha ao criar pasta');
    }
  };

  const deleteEntry = async (entry: FSEntry) => {
    if (!selectedId) return;
    if (!window.confirm(`Remover "${entry.path}" na máquina remota? (Pastas precisam estar vazias)`)) return;
    const r = await authFetch(`${API}/api/machines/${selectedId}/backstage/fs`, {
      method: 'DELETE',
      body: JSON.stringify({ path: entry.path }),
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.ok) {
      flash(true, `Removido: ${entry.name}`);
      loadDir(curPath);
    } else {
      flash(false, d.error || 'Falha ao remover');
    }
  };

  // ── Services actions ──
  const loadServices = async () => {
    if (!selectedId) return;
    setSvcLoading(true);
    try {
      const r = await authFetch(`${API}/api/machines/${selectedId}/backstage/services`);
      const d = await r.json();
      if (!r.ok || !d.ok) {
        flash(false, d.error || 'Falha ao listar serviços');
        return;
      }
      setServices(Array.isArray(d.services) ? d.services : []);
    } catch {
      flash(false, 'Erro ao consultar serviços');
    } finally {
      setSvcLoading(false);
    }
  };

  const controlService = async (name: string, action: 'start' | 'stop' | 'restart') => {
    if (!selectedId) return;
    if (action === 'stop' && !window.confirm(`Parar o serviço "${name}" na máquina remota?`)) return;
    setSvcBusy(`${name}:${action}`);
    try {
      const r = await authFetch(`${API}/api/machines/${selectedId}/backstage/services/control`, {
        method: 'POST',
        body: JSON.stringify({ name, action }),
      });
      const d = await r.json();
      if (r.ok && d.ok) {
        setServices(prev => prev.map(s => (s.name === name ? { ...s, status: d.status || s.status } : s)));
        flash(true, `Serviço "${name}" (${action}) -> ${d.status}`);
      } else {
        flash(false, d.error || 'Falha ao controlar serviço');
      }
    } catch {
      flash(false, 'Erro de comunicação ao controlar serviço');
    } finally {
      setSvcBusy(null);
    }
  };

  // ── Registry actions ──
  const loadRegistry = async (targetKey: string) => {
    if (!selectedId || !targetKey.trim()) return;
    setRegLoading(true);
    try {
      const r = await authFetch(`${API}/api/machines/${selectedId}/backstage/registry?key=${encodeURIComponent(targetKey)}`);
      const d = await r.json();
      if (!r.ok || !d.ok) {
        flash(false, d.error || 'Falha ao ler registro');
        return;
      }
      setRegKey(d.key || targetKey);
      setRegKeyInput(d.key || targetKey);
      setRegSubkeys(Array.isArray(d.subkeys) ? d.subkeys : []);
      setRegValues(Array.isArray(d.values) ? d.values : []);
    } catch {
      flash(false, 'Erro ao consultar registro Windows');
    } finally {
      setRegLoading(false);
    }
  };

  const goParentReg = () => {
    const idx = regKey.lastIndexOf('\\');
    if (idx > 0) loadRegistry(regKey.slice(0, idx));
  };

  const saveRegValue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regEdit || !selectedId) return;
    setRegSaving(true);
    try {
      const r = await authFetch(`${API}/api/machines/${selectedId}/backstage/registry`, {
        method: 'POST',
        body: JSON.stringify({ key: regKey, name: regEdit.name, type: regEdit.type, value: regEdit.value }),
      });
      const d = await r.json();
      if (r.ok && d.ok) {
        flash(true, `Registro salvo: ${regEdit.name || '(Padrão)'}`);
        setRegEdit(null);
        loadRegistry(regKey);
      } else {
        flash(false, d.error || 'Falha ao salvar valor no registro');
      }
    } finally {
      setRegSaving(false);
    }
  };

  const filteredEntries = useMemo(() => {
    if (!fsQuery) return entries;
    return entries.filter(e => e.name.toLowerCase().includes(fsQuery));
  }, [entries, fsQuery]);

  const filteredServices = useMemo(() => {
    return services.filter(s => {
      if (svcStatusFilter !== 'all' && s.status !== svcStatusFilter) return false;
      if (!svcQuery) return true;
      return s.name.toLowerCase().includes(svcQuery) || s.display_name.toLowerCase().includes(svcQuery);
    });
  }, [services, svcQuery, svcStatusFilter]);

  const PAGE_SIZE = 50;
  const pagedServices = filteredServices.slice(0, svcPage * PAGE_SIZE);

  return (
    <div className="w-full space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2.5">
            <Layers size={22} className="text-[#00965E]" />
            Backstage (Gerência em Segundo Plano)
          </h1>
          <p className="text-gray-400 text-sm mt-0.5">
            Acesse arquivos, serviços Windows (SCM) e Registro (Regedit) sem interromper a tela do usuário.
          </p>
        </div>
        <div className="w-72">
          <MachineSelect
            machines={machines}
            value={selectedId}
            onChange={(id) => setSelectedId(id)}
            placeholder="Selecione uma máquina online..."
          />
        </div>
      </div>

      {notice && (
        <div className={`px-4 py-2.5 rounded-xl border text-sm flex items-center gap-2 ${
          notice.ok
            ? 'bg-[#00965E]/15 border-[#00965E]/40 text-emerald-300'
            : 'bg-red-500/15 border-red-500/40 text-red-300'
        }`}>
          {notice.ok ? <CheckCircle size={15} /> : <AlertTriangle size={15} />}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 border-b border-gray-800">
        {([
          ['files', 'File Explorer', Folder],
          ['services', `Serviços Windows${services.length ? ` (${services.length})` : ''}`, RefreshCw],
          ['registry', 'Registro (Regedit)', Database],
        ] as const).map(([id, label, Icon]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`px-4 py-2.5 text-sm flex items-center gap-2 border-b-2 -mb-px transition-colors ${
              tab === id
                ? 'border-[#0E2E9B] text-white font-semibold'
                : 'border-transparent text-gray-400 hover:text-gray-200'
            }`}
          >
            <Icon size={14} className={tab === id ? 'text-[#00965E]' : ''} />
            {label}
          </button>
        ))}
      </div>

      {!selectedId ? (
        <div className="bg-[#000928]/80 border border-gray-800 rounded-2xl p-12 text-center space-y-2">
          <Layers size={36} className="mx-auto text-[#0E2E9B]" />
          <p className="text-white font-medium">Selecione uma máquina online acima</p>
          <p className="text-gray-500 text-xs">
            Todas as operações Backstage rodam via API nativa Windows em segundo plano e são registradas na Auditoria SHA-256.
          </p>
        </div>
      ) : (
        <>
          {/* ── TAB 1: FILE EXPLORER ── */}
          {tab === 'files' && (
            <div className="bg-[#000928]/80 border border-gray-800 rounded-2xl overflow-hidden">
              <div className="p-3.5 border-b border-gray-800 flex flex-wrap items-center gap-2">
                <button
                  onClick={() => loadDir('')}
                  className="px-2.5 py-1.5 rounded-lg bg-gray-900 hover:bg-gray-800 border border-gray-700 text-xs text-gray-200 flex items-center gap-1"
                  title="Listar unidades (C:, D:)"
                >
                  <HardDrive size={13} className="text-[#00965E]" /> Unidades
                </button>
                <button
                  onClick={() => loadDir(parentPath)}
                  disabled={!curPath}
                  className="px-2.5 py-1.5 rounded-lg bg-gray-900 hover:bg-gray-800 border border-gray-700 text-xs text-gray-200 disabled:opacity-40 flex items-center gap-1"
                >
                  <ArrowUp size={13} /> Subir
                </button>
                <form
                  onSubmit={(e) => { e.preventDefault(); loadDir(pathInput); }}
                  className="flex-1 min-w-[200px] flex gap-1.5"
                >
                  <input
                    value={pathInput}
                    onChange={(e) => setPathInput(e.target.value)}
                    placeholder="C:\Users\Public"
                    className="flex-1 bg-gray-950 border border-gray-700 rounded-lg px-3 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-[#0E2E9B]"
                  />
                  <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#0E2E9B] hover:bg-blue-800 text-xs text-white font-medium">
                    Ir
                  </button>
                </form>
                <div className="relative">
                  <Search size={12} className="absolute left-2.5 top-2 text-gray-500" />
                  <input
                    value={fsSearch}
                    onChange={(e) => setFsSearch(e.target.value)}
                    placeholder="Filtrar..."
                    className="w-36 bg-gray-950 border border-gray-700 rounded-lg pl-7 pr-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#0E2E9B]"
                  />
                </div>
                <input ref={fileInputRef} type="file" className="hidden" onChange={handleUploadFile} />
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={!curPath || uploading}
                  className="px-3 py-1.5 rounded-lg bg-[#00965E] hover:bg-emerald-600 text-xs text-white font-medium disabled:opacity-40 flex items-center gap-1.5"
                >
                  <Upload size={13} /> {uploading ? 'Enviando...' : 'Upload'}
                </button>
                <button
                  onClick={() => setShowMkdir(v => !v)}
                  disabled={!curPath}
                  className="px-2.5 py-1.5 rounded-lg bg-gray-900 hover:bg-gray-800 border border-gray-700 text-xs text-gray-200 disabled:opacity-40 flex items-center gap-1"
                >
                  <FolderPlus size={13} /> Pasta
                </button>
                <button
                  onClick={() => loadDir(curPath)}
                  className="p-1.5 rounded-lg bg-gray-900 hover:bg-gray-800 border border-gray-700 text-gray-300"
                  title="Atualizar"
                >
                  <RefreshCw size={13} className={fsLoading ? 'animate-spin' : ''} />
                </button>
              </div>

              {showMkdir && curPath && (
                <form onSubmit={createFolder} className="px-4 py-2.5 bg-gray-950/70 border-b border-gray-800 flex items-center gap-2">
                  <input
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder="Nome da nova pasta..."
                    className="flex-1 max-w-xs bg-gray-900 border border-gray-700 rounded-lg px-3 py-1.5 text-xs text-white"
                  />
                  <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#0E2E9B] text-xs text-white">Criar</button>
                  <button type="button" onClick={() => setShowMkdir(false)} className="px-2.5 py-1.5 text-xs text-gray-400">Cancelar</button>
                </form>
              )}

              {fsLoading ? (
                <div className="p-6 space-y-2.5">
                  {[1, 2, 3, 4, 5].map(i => (
                    <div key={i} className="h-9 bg-gray-900/70 rounded-lg animate-pulse" />
                  ))}
                </div>
              ) : (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-gray-800 text-gray-500 uppercase">
                      <th className="text-left px-4 py-2.5">Nome</th>
                      <th className="text-right px-4 py-2.5">Tamanho</th>
                      <th className="text-left px-4 py-2.5">Modificado</th>
                      <th className="text-right px-4 py-2.5">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredEntries.length === 0 ? (
                      <tr><td colSpan={4} className="px-4 py-8 text-center text-gray-500">Pasta vazia ou sem itens correspondentes.</td></tr>
                    ) : (
                      filteredEntries.map((entry) => (
                        <tr key={entry.path} className="border-b border-gray-800/50 hover:bg-white/5">
                          <td className="px-4 py-2.5">
                            {entry.is_dir ? (
                              <button
                                onClick={() => loadDir(entry.path)}
                                className="flex items-center gap-2 text-blue-300 hover:text-white font-medium"
                              >
                                {entry.is_drive ? <HardDrive size={14} className="text-[#00965E]" /> : <Folder size={14} className="text-amber-400" />}
                                <span>{entry.name}</span>
                              </button>
                            ) : (
                              <div className="flex items-center gap-2 text-gray-200">
                                <FileText size={14} className="text-gray-500" />
                                <span>{entry.name}</span>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-gray-400">
                            {entry.is_dir ? 'Pasta' : fmtBytes(entry.size)}
                          </td>
                          <td className="px-4 py-2.5 text-gray-500">
                            {entry.mod_time ? new Date(entry.mod_time).toLocaleString('pt-BR') : '—'}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {!entry.is_dir && (
                                <button
                                  onClick={() => downloadFile(entry)}
                                  className="px-2 py-1 rounded bg-gray-900 hover:bg-[#0E2E9B] border border-gray-700 text-gray-200 flex items-center gap-1"
                                  title="Baixar arquivo (até 10 MB)"
                                >
                                  <Download size={11} /> Baixar
                                </button>
                              )}
                              {!entry.is_drive && (
                                <button
                                  onClick={() => deleteEntry(entry)}
                                  className="p-1 rounded bg-gray-900 hover:bg-red-600/80 border border-gray-700 text-gray-400 hover:text-white"
                                  title="Excluir"
                                >
                                  <Trash2 size={11} />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* ── TAB 2: WINDOWS SERVICES ── */}
          {tab === 'services' && (
            <div className="bg-[#000928]/80 border border-gray-800 rounded-2xl overflow-hidden">
              <div className="p-3.5 border-b border-gray-800 flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search size={13} className="absolute left-3 top-2.5 text-gray-500" />
                  <input
                    value={svcSearch}
                    onChange={(e) => setSvcSearch(e.target.value)}
                    placeholder="Buscar serviço (ex: Spooler, wuauserv, MSSQL)..."
                    className="w-full bg-gray-950 border border-gray-700 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white focus:outline-none focus:border-[#0E2E9B]"
                  />
                </div>
                {(['all', 'running', 'stopped'] as const).map(st => (
                  <button
                    key={st}
                    onClick={() => { setSvcStatusFilter(st); setSvcPage(1); }}
                    className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${
                      svcStatusFilter === st
                        ? 'bg-[#0E2E9B] border-blue-500 text-white font-medium'
                        : 'bg-gray-900 border-gray-700 text-gray-400 hover:text-white'
                    }`}
                  >
                    {st === 'all' ? 'Todos' : st === 'running' ? 'Em Execução' : 'Parados'}
                  </button>
                ))}
                <button
                  onClick={loadServices}
                  className="px-3 py-1.5 rounded-lg bg-gray-900 hover:bg-gray-800 border border-gray-700 text-xs text-gray-200 flex items-center gap-1.5"
                >
                  <RefreshCw size={12} className={svcLoading ? 'animate-spin' : ''} /> Atualizar
                </button>
              </div>

              {svcLoading ? (
                <div className="p-6 space-y-2.5">
                  {[1, 2, 3, 4, 5].map(i => (
                    <div key={i} className="h-10 bg-gray-900/70 rounded-lg animate-pulse" />
                  ))}
                </div>
              ) : (
                <>
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-gray-800 text-gray-500 uppercase">
                        <th className="text-left px-4 py-2.5">Serviço</th>
                        <th className="text-left px-4 py-2.5">Nome de Exibição</th>
                        <th className="text-left px-4 py-2.5">Status</th>
                        <th className="text-left px-4 py-2.5">Início</th>
                        <th className="text-right px-4 py-2.5">Controle</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedServices.map(s => (
                        <tr key={s.name} className="border-b border-gray-800/50 hover:bg-white/5">
                          <td className="px-4 py-2.5 font-mono text-white font-medium">{s.name}</td>
                          <td className="px-4 py-2.5 text-gray-300 max-w-xs truncate" title={s.binary_path || s.display_name}>
                            {s.display_name}
                          </td>
                          <td className="px-4 py-2.5">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              s.status === 'running'
                                ? 'bg-[#00965E]/20 text-emerald-300 border border-[#00965E]/40'
                                : 'bg-gray-800 text-gray-400 border border-gray-700'
                            }`}>
                              {s.status}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-gray-400 uppercase text-[10px]">{s.start_type}</td>
                          <td className="px-4 py-2.5 text-right">
                            <div className="inline-flex items-center gap-1">
                              {s.status !== 'running' && (
                                <button
                                  onClick={() => controlService(s.name, 'start')}
                                  disabled={svcBusy !== null}
                                  className="px-2 py-1 rounded bg-[#00965E]/20 hover:bg-[#00965E] text-emerald-300 hover:text-white border border-[#00965E]/40 flex items-center gap-1 disabled:opacity-40"
                                >
                                  <Play size={10} /> Iniciar
                                </button>
                              )}
                              <button
                                onClick={() => controlService(s.name, 'restart')}
                                disabled={svcBusy !== null}
                                className="px-2 py-1 rounded bg-blue-500/15 hover:bg-[#0E2E9B] text-blue-300 hover:text-white border border-blue-500/30 flex items-center gap-1 disabled:opacity-40"
                              >
                                <RotateCw size={10} className={svcBusy === `${s.name}:restart` ? 'animate-spin' : ''} /> Reiniciar
                              </button>
                              {s.status === 'running' && (
                                <button
                                  onClick={() => controlService(s.name, 'stop')}
                                  disabled={svcBusy !== null}
                                  className="px-2 py-1 rounded bg-red-500/15 hover:bg-red-600 text-red-300 hover:text-white border border-red-500/30 flex items-center gap-1 disabled:opacity-40"
                                >
                                  <Square size={10} /> Parar
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {pagedServices.length < filteredServices.length && (
                    <div className="p-3 text-center border-t border-gray-800">
                      <button
                        onClick={() => setSvcPage(p => p + 1)}
                        className="px-4 py-1.5 rounded-lg bg-gray-900 hover:bg-gray-800 border border-gray-700 text-xs text-gray-300"
                      >
                        Carregar mais ({pagedServices.length} de {filteredServices.length})
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* ── TAB 3: REGISTRY (REGEDIT) ── */}
          {tab === 'registry' && (
            <div className="bg-[#000928]/80 border border-gray-800 rounded-2xl overflow-hidden">
              <div className="p-3.5 border-b border-gray-800 space-y-2.5">
                <div className="flex flex-wrap gap-1.5">
                  {REG_PRESETS.map(p => (
                    <button
                      key={p.key}
                      onClick={() => loadRegistry(p.key)}
                      className={`text-[11px] px-2.5 py-1 rounded-lg border transition-colors ${
                        regKey === p.key
                          ? 'bg-[#0E2E9B] border-blue-500 text-white'
                          : 'bg-gray-900 border-gray-700 text-gray-400 hover:text-white'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <form onSubmit={(e) => { e.preventDefault(); loadRegistry(regKeyInput); }} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={goParentReg}
                    className="px-2.5 py-1.5 rounded-lg bg-gray-900 hover:bg-gray-800 border border-gray-700 text-xs text-gray-200 flex items-center gap-1"
                  >
                    <ArrowUp size={13} /> Subir
                  </button>
                  <input
                    value={regKeyInput}
                    onChange={(e) => setRegKeyInput(e.target.value)}
                    className="flex-1 bg-gray-950 border border-gray-700 rounded-lg px-3 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-[#0E2E9B]"
                  />
                  <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#0E2E9B] hover:bg-blue-800 text-xs text-white font-medium">
                    Consultar
                  </button>
                  <button
                    type="button"
                    onClick={() => setRegEdit({ name: '', type: 'REG_SZ', value: '' })}
                    className="px-3 py-1.5 rounded-lg bg-[#00965E] hover:bg-emerald-600 text-xs text-white font-medium flex items-center gap-1"
                  >
                    <Plus size={13} /> Novo Valor
                  </button>
                </form>
              </div>

              {regEdit && (
                <form onSubmit={saveRegValue} className="p-4 bg-gray-950/80 border-b border-gray-800 grid grid-cols-1 md:grid-cols-4 gap-2.5 items-end">
                  <div>
                    <label className="block text-[10px] text-gray-400 mb-1">Nome do Valor</label>
                    <input
                      value={regEdit.name}
                      onChange={e => setRegEdit({ ...regEdit, name: e.target.value })}
                      placeholder="Ex: Start"
                      className="w-full bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-gray-400 mb-1">Tipo</label>
                    <select
                      value={regEdit.type}
                      onChange={e => setRegEdit({ ...regEdit, type: e.target.value as any })}
                      className="w-full bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value="REG_SZ">REG_SZ</option>
                      <option value="REG_EXPAND_SZ">REG_EXPAND_SZ</option>
                      <option value="REG_DWORD">REG_DWORD</option>
                      <option value="REG_QWORD">REG_QWORD</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-gray-400 mb-1">Dados</label>
                    <input
                      value={regEdit.value}
                      onChange={e => setRegEdit({ ...regEdit, value: e.target.value })}
                      placeholder="Valor..."
                      className="w-full bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono"
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={regSaving}
                      className="flex-1 px-3 py-1.5 rounded-lg bg-[#00965E] text-xs text-white font-medium disabled:opacity-50"
                    >
                      {regSaving ? <Loader size={12} className="animate-spin mx-auto" /> : 'Salvar'}
                    </button>
                    <button type="button" onClick={() => setRegEdit(null)} className="px-3 py-1.5 rounded-lg bg-gray-800 text-xs text-gray-300">
                      Cancelar
                    </button>
                  </div>
                </form>
              )}

              {regLoading ? (
                <div className="p-6 space-y-2.5">
                  {[1, 2, 3, 4].map(i => <div key={i} className="h-9 bg-gray-900/70 rounded-lg animate-pulse" />)}
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-gray-800">
                  <div className="p-3 space-y-1 max-h-[500px] overflow-y-auto">
                    <p className="text-[10px] uppercase tracking-wider text-gray-500 px-2 pb-1">Subchaves ({regSubkeys.length})</p>
                    {regSubkeys.length === 0 ? (
                      <p className="text-xs text-gray-500 px-2 py-3">Nenhuma subchave.</p>
                    ) : (
                      regSubkeys.map(sk => (
                        <button
                          key={sk}
                          onClick={() => loadRegistry(`${regKey}\\${sk}`)}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-white/5 text-xs text-blue-300 flex items-center gap-1.5 truncate"
                        >
                          <ChevronRight size={12} className="text-gray-500 shrink-0" />
                          <span className="truncate font-mono">{sk}</span>
                        </button>
                      ))
                    )}
                  </div>
                  <div className="lg:col-span-2 overflow-x-auto max-h-[500px] overflow-y-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-gray-800 text-gray-500 uppercase">
                          <th className="text-left px-4 py-2">Nome</th>
                          <th className="text-left px-4 py-2">Tipo</th>
                          <th className="text-left px-4 py-2">Valor</th>
                          <th className="text-right px-4 py-2">Editar</th>
                        </tr>
                      </thead>
                      <tbody>
                        {regValues.length === 0 ? (
                          <tr><td colSpan={4} className="px-4 py-8 text-center text-gray-500">Nenhum valor nesta chave.</td></tr>
                        ) : (
                          regValues.map(rv => (
                            <tr key={rv.name || '__default__'} className="border-b border-gray-800/50 hover:bg-white/5">
                              <td className="px-4 py-2.5 font-mono text-white flex items-center gap-1.5">
                                <KeyRound size={11} className="text-amber-400 shrink-0" />
                                {rv.name || '(Padrão)'}
                              </td>
                              <td className="px-4 py-2.5 text-gray-400 font-mono text-[10px]">{rv.type}</td>
                              <td className="px-4 py-2.5 font-mono text-gray-300 max-w-md break-all">{rv.value}</td>
                              <td className="px-4 py-2.5 text-right">
                                {['REG_SZ', 'REG_EXPAND_SZ', 'REG_DWORD', 'REG_QWORD'].includes(rv.type) && (
                                  <button
                                    onClick={() => setRegEdit({ name: rv.name, type: rv.type as any, value: rv.value })}
                                    className="px-2 py-0.5 rounded bg-gray-900 hover:bg-[#0E2E9B] border border-gray-700 text-gray-300 hover:text-white"
                                  >
                                    Editar
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
