    'use client';
import { useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Terminal, Play, Square, ChevronLeft, Shield, Cpu, Clock, AlertTriangle } from 'lucide-react';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

function authFetch(url: string, opts: RequestInit = {}) {
  const token = typeof window !== 'undefined' ? localStorage.getItem('spektr_token') : null;
  return fetch(url, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.headers ?? {}),
    },
  });
}


type Line = { type: 'input'|'output'|'error'|'info'; text: string; time: string };

export default function TerminalPage() {
  const { id } = useParams();
  const router  = useRouter();

  const [machine, setMachine]     = useState<any>(null);
  const [shell, setShell]         = useState<'cmd'|'powershell'>('powershell');
  const [mode, setMode]           = useState<'silent'|'authorized'>('silent');
  const [sessionId, setSessionId] = useState<string>('');
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [command, setCommand]     = useState('');
  const [lines, setLines]         = useState<Line[]>([]);
  const [sequence, setSequence]   = useState(0);
  const [sessions, setSessions]   = useState<any[]>([]);
  const [tab, setTab]             = useState<'terminal'|'history'>('terminal');

  const outputRef  = useRef<HTMLDivElement>(null);
  const inputRef   = useRef<HTMLInputElement>(null);
  const sseRef     = useRef<EventSource | null>(null);
  const historyRef = useRef<string[]>([]);
  const histIdxRef = useRef(-1);

  const now = () => new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  const addLine = (type: Line['type'], text: string) => {
    setLines(l => [...l, { type, text, time: now() }]);
    setTimeout(() => outputRef.current?.scrollTo(0, outputRef.current.scrollHeight), 50);
  };

  // Carrega dados da máquina
  useEffect(() => {
    authFetch(`${API}/api/machines/${id}`)
      .then(r => r.json())
      .then(d => setMachine(d.machine));
    loadSessions();
  }, [id]);

  const loadSessions = () => {
    authFetch(`${API}/api/machines/${id}/terminal/sessions`)
      .then(r => r.json())
      .then(d => setSessions(Array.isArray(d) ? d : []));
  };

  const connect = async () => {
    setConnecting(true);
    addLine('info', `Iniciando sessão ${shell.toUpperCase()} [modo: ${mode}]...`);

    try {
      const res = await authFetch(`${API}/api/machines/${id}/terminal/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shell, mode, operator_name: 'Administrador' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Erro ao conectar');

      const sid = data.session_id;
      setSessionId(sid);

      // Abre SSE para receber output em tempo real
      const sse = new EventSource(`${API}/api/machines/${id}/terminal/stream/${sid}`);
      sseRef.current = sse;

      sse.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.type === 'remote_shell_ready') {
          setConnected(true);
          setConnecting(false);
          addLine('info', `✓ Conectado — ${shell.toUpperCase()} pronto. Digite um comando.`);
          inputRef.current?.focus();
        } else if (msg.type === 'remote_shell_auth_result') {
          if (msg.payload.authorized) {
            setConnected(true);
            setConnecting(false);
            addLine('info', '✓ Autorizado pelo usuário. Terminal pronto.');
            inputRef.current?.focus();
          } else {
            setConnecting(false);
            addLine('error', '✗ Acesso negado pelo usuário da máquina remota.');
            sse.close();
          }
        } else if (msg.type === 'remote_command_output') {
          const out = msg.payload.output ?? '';
          const code = msg.payload.exit_code ?? 0;
          if (out.trim()) addLine('output', out);
          if (code !== 0) addLine('error', `[exit code: ${code}]`);
        }
      };

      sse.onerror = () => {
        if (connected) addLine('error', 'Conexão SSE perdida.');
      };

    } catch (err: any) {
      addLine('error', `Erro: ${err.message}`);
      setConnecting(false);
    }
  };

  const disconnect = async () => {
    if (!sessionId) return;
    sseRef.current?.close();
    await authFetch(`${API}/api/machines/${id}/terminal/end`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: sessionId }),
    });
    setConnected(false);
    setSessionId('');
    setSequence(0);
    addLine('info', '— Sessão encerrada.');
    loadSessions();
  };

  const sendCommand = async () => {
    if (!command.trim() || !connected) return;
    const cmd = command.trim();
    historyRef.current = [cmd, ...historyRef.current.slice(0, 49)];
    histIdxRef.current = -1;
    addLine('input', `${shell === 'powershell' ? 'PS>' : 'CMD>'} ${cmd}`);
    setCommand('');
    const seq = sequence + 1;
    setSequence(seq);
    await authFetch(`${API}/api/machines/${id}/terminal/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: sessionId, command: cmd, sequence: seq }),
    });
  };

  const handleKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') { sendCommand(); return; }
    if (e.key === 'ArrowUp') {
      const idx = Math.min(histIdxRef.current + 1, historyRef.current.length - 1);
      histIdxRef.current = idx;
      setCommand(historyRef.current[idx] ?? '');
    }
    if (e.key === 'ArrowDown') {
      const idx = Math.max(histIdxRef.current - 1, -1);
      histIdxRef.current = idx;
      setCommand(idx === -1 ? '' : historyRef.current[idx]);
    }
  };

  const prompt = shell === 'powershell' ? 'PS C:\\>' : 'C:\\>';

  return (
    <div className="w-full h-full flex flex-col space-y-4">

      {/* Header */}
      <div className="flex items-center gap-3 flex-wrap">
        <button onClick={() => router.back()} className="text-gray-500 hover:text-gray-300 transition-colors">
          <ChevronLeft size={20}/>
        </button>
        <div className="flex-1">
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <Terminal size={18} className="text-amber-400"/>
            Terminal Remoto — {machine?.hostname ?? id}
          </h1>
          <p className="text-gray-500 text-xs mt-0.5">{machine?.os_name} · {machine?.cpu_model}</p>
        </div>
        <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${
          connected ? 'bg-emerald-500/20 text-emerald-400' : 'bg-gray-700/50 text-gray-500'
        }`}>
          {connected ? '● Conectado' : '○ Desconectado'}
        </span>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-gray-800">
        {[['terminal','Terminal'],['history','Histórico de Sessões']].map(([k,l]) => (
          <button key={k} onClick={() => setTab(k as any)}
            className={`px-4 py-2 text-sm transition-colors border-b-2 -mb-px ${
              tab === k ? 'border-amber-400 text-amber-400 font-medium' : 'border-transparent text-gray-500 hover:text-gray-300'
            }`}>{l}</button>
        ))}
      </div>

      {/* Terminal Tab */}
      {tab === 'terminal' && (
        <div className="flex flex-col flex-1 gap-3">

          {/* Config bar */}
          {!connected && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
              <div className="flex items-center gap-4 flex-wrap">
                <div>
                  <label className="text-xs text-gray-500 mb-1.5 block">Shell</label>
                  <div className="flex gap-2">
                    {(['powershell','cmd'] as const).map(s => (
                      <button key={s} onClick={() => setShell(s)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                          shell === s ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30' : 'bg-gray-800 text-gray-400 border border-transparent hover:text-gray-200'
                        }`}>
                        {s === 'powershell' ? '⚡ PowerShell' : '> CMD'}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="text-xs text-gray-500 mb-1.5 block">Modo</label>
                  <div className="flex gap-2">
                    <button onClick={() => setMode('silent')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 ${
                        mode === 'silent' ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30' : 'bg-gray-800 text-gray-400 border border-transparent hover:text-gray-200'
                      }`}>
                      <Cpu size={11}/> Silencioso
                    </button>
                    <button onClick={() => setMode('authorized')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 ${
                        mode === 'authorized' ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30' : 'bg-gray-800 text-gray-400 border border-transparent hover:text-gray-200'
                      }`}>
                      <Shield size={11}/> Com autorização
                    </button>
                  </div>
                </div>
                <div className="ml-auto">
                  <button onClick={connect} disabled={connecting}
                    className="flex items-center gap-2 px-4 py-2 bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-400 rounded-lg text-sm font-medium transition-colors disabled:opacity-50">
                    <Play size={13}/>{connecting ? 'Conectando...' : 'Conectar'}
                  </button>
                </div>
              </div>
              {mode === 'authorized' && (
                <div className="mt-3 flex items-center gap-2 text-xs text-amber-400/80 bg-amber-500/5 border border-amber-500/20 rounded-lg px-3 py-2">
                  <AlertTriangle size={12}/>
                  O usuário da máquina remota verá um popup pedindo autorização antes da conexão ser estabelecida.
                </div>
              )}
            </div>
          )}

          {/* Terminal output */}
          <div
            ref={outputRef}
            onClick={() => inputRef.current?.focus()}
            className="flex-1 bg-gray-950 border border-gray-800 rounded-xl p-4 font-mono text-xs overflow-y-auto cursor-text min-h-[400px] max-h-[500px]"
            style={{ scrollbarWidth: 'thin', scrollbarColor: '#374151 #030712' }}>
            {lines.length === 0 && (
              <p className="text-gray-700">Configure o shell e clique em Conectar para iniciar a sessão.</p>
            )}
            {lines.map((line, i) => (
              <div key={i} className="mb-0.5 leading-5">
                <span className="text-gray-700 select-none mr-2">{line.time}</span>
                <span className={
                  line.type === 'input'  ? 'text-amber-400' :
                  line.type === 'error'  ? 'text-red-400' :
                  line.type === 'info'   ? 'text-blue-400' :
                  'text-gray-200'
                }>
                  {line.text.split('\n').map((l, j) => (
                    <span key={j}>{l}{j < line.text.split('\n').length - 1 && <br/>}</span>
                  ))}
                </span>
              </div>
            ))}
          </div>

          {/* Input */}
          <div className={`flex items-center gap-2 bg-gray-950 border rounded-xl px-4 py-3 ${
            connected ? 'border-amber-500/30' : 'border-gray-800 opacity-50'
          }`}>
            <span className="text-amber-400 font-mono text-xs shrink-0">{prompt}</span>
            <input
              ref={inputRef}
              value={command}
              onChange={e => setCommand(e.target.value)}
              onKeyDown={handleKey}
              disabled={!connected}
              placeholder={connected ? 'Digite um comando... (↑↓ para histórico)' : 'Conecte primeiro'}
              className="flex-1 bg-transparent text-gray-200 font-mono text-xs focus:outline-none placeholder-gray-700"
            />
            <div className="flex gap-2 shrink-0">
              {connected && (
                <>
                  <button onClick={sendCommand} disabled={!command.trim()}
                    className="p-1.5 text-emerald-400 hover:bg-emerald-500/20 rounded-lg transition-colors disabled:opacity-30">
                    <Play size={13}/>
                  </button>
                  <button onClick={disconnect}
                    className="p-1.5 text-red-400 hover:bg-red-500/20 rounded-lg transition-colors">
                    <Square size={13}/>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* History Tab */}
      {tab === 'history' && (
        <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-800 text-gray-500 text-xs uppercase">
                <th className="text-left px-4 py-3">Operador</th>
                <th className="text-left px-4 py-3">Shell</th>
                <th className="text-left px-4 py-3">Modo</th>
                <th className="text-left px-4 py-3">Início</th>
                <th className="text-left px-4 py-3">Duração</th>
                <th className="text-left px-4 py-3">Comandos</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s, i) => (
                <tr key={i} className="border-b border-gray-800/50 hover:bg-white/5 text-xs">
                  <td className="px-4 py-3 text-gray-200">{s.operator_name}</td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 rounded text-xs ${
                      s.shell_type === 'powershell' ? 'bg-blue-500/20 text-blue-400' : 'bg-gray-700 text-gray-400'
                    }`}>{s.shell_type}</span>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 rounded text-xs ${
                      s.mode === 'authorized' ? 'bg-amber-500/20 text-amber-400' : 'bg-gray-700 text-gray-400'
                    }`}>{s.mode}</span>
                  </td>
                  <td className="px-4 py-3 text-gray-400">
                    {new Date(s.started_at).toLocaleString('pt-BR')}
                  </td>
                  <td className="px-4 py-3 text-gray-400 flex items-center gap-1">
                    <Clock size={11}/>{s.duration_seconds ? `${s.duration_seconds}s` : 'ativo'}
                  </td>
                  <td className="px-4 py-3 text-gray-400">{s.commands_count}</td>
                </tr>
              ))}
              {sessions.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-600">Nenhuma sessão registrada ainda.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}