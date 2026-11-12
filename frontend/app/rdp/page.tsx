'use client';
import { useEffect, useRef, useState, useCallback } from 'react';
import { Monitor, MonitorPlay, Square, RefreshCw, Maximize2, Minimize2, Wifi, Lock, Unlock, Eye, ClipboardCopy, ClipboardPaste } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import MachineSelect from '@/components/MachineSelect';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

import { authFetch } from '@/lib/auth';

interface Machine { id: string; hostname: string; status: string; os_name: string; }
interface RDPMonitor { index: number; x: number; y: number; width: number; height: number; name: string; }

export default function RDPPage() {
  const { t } = useI18n();
  const canvasRef    = useRef<HTMLCanvasElement>(null);
  const wrapRef      = useRef<HTMLDivElement>(null);
  const esRef        = useRef<EventSource|null>(null);
  const inputWsRef   = useRef<WebSocket|null>(null);
  const sessionRef   = useRef('');
  const machineRef   = useRef('');
  const fpsRef       = useRef(0);
  const statusRef    = useRef('idle');
  const imgRef       = useRef<HTMLImageElement | null>(null);
  const rafRef       = useRef<number>(0);

  const [machines, setMachines]     = useState<Machine[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [status, setStatus]         = useState<'idle'|'connecting'|'waiting_auth'|'connected'|'error'>('idle');
  const [monitors, setMonitors]     = useState<RDPMonitor[]>([]);
  const [activeMonitor, setActiveMonitor] = useState(0);
  const [scale, setScale]           = useState(75);
  const mode = 'authorized';
  const [fullscreen, setFullscreen] = useState(false);
  const [fps, setFps]               = useState(0);
  const [frameKB, setFrameKB]       = useState(0);
  const [inputEnabled, setInputEnabled] = useState(true);
  const [statusMsg, setStatusMsg]   = useState('');
  const [frameW, setFrameW]         = useState(0);
  const [frameH, setFrameH]         = useState(0);
  const [cursorPos, setCursorPos]   = useState({ x: 0, y: 0, visible: false });
  const [clipboardMsg, setClipboardMsg] = useState('');

  const setS = (s: typeof status, msg = '') => {
    statusRef.current = s; setStatus(s); if (msg) setStatusMsg(msg);
  };

  // Toggle real browser fullscreen (Fullscreen API) instead of a CSS-only
  // overlay — the Keyboard Lock API below (which is what lets OS-reserved
  // keys like the Windows key reach the remote machine instead of the
  // operator's own OS) only works while document.fullscreenElement is
  // actually set; CSS "fake fullscreen" never satisfies that.
  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      wrapRef.current?.requestFullscreen().catch(() => {});
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      const isFs = document.fullscreenElement === wrapRef.current;
      setFullscreen(isFs);
      if (!isFs) (navigator as any).keyboard?.unlock?.();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // Warn before unload if session active
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (statusRef.current === 'connected') {
        e.preventDefault();
        e.returnValue = 'Sessão RDP ativa. Tem certeza que deseja sair?';
      }
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, []);

  useEffect(() => {
    authFetch(`${API}/api/machines`)
      .then(r => r.json())
      .then(data => setMachines(Array.isArray(data) ? data.filter((m: Machine) => m.status === 'online') : []));
    const t = setInterval(() => { setFps(fpsRef.current); fpsRef.current = 0; }, 1000);
    return () => { clearInterval(t); cancelAnimationFrame(rafRef.current); };
  }, []);

  const scheduleFrame = useCallback((src: string, w: number, h: number) => {
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      const canvas = canvasRef.current; if (!canvas) return;
      const ctx = canvas.getContext('2d'); if (!ctx) return;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      const img = imgRef.current ?? new Image();
      imgRef.current = img;
      img.onload = () => ctx.drawImage(img, 0, 0, w, h);
      img.src = src;
    });
  }, []);

  const startRDP = async () => {
    if (!selectedId) return;
    setS('connecting', 'Iniciando conexão...');
    machineRef.current = selectedId;

    try {
      let operatorName = 'Administrador';
      try {
        const u = JSON.parse(localStorage.getItem('spektr_user') || '{}');
        if (u.name) operatorName = u.name;
        else if (u.email) operatorName = u.email.split('@')[0];
      } catch {}

      const res = await authFetch(`${API}/api/machines/${selectedId}/rdp/start`, {
        method: 'POST',
        body: JSON.stringify({ mode, operator_name: operatorName, monitor_idx: activeMonitor, scale }),
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      if (!data.session_id) throw new Error('Sem session_id');
      sessionRef.current = data.session_id;

      if (mode === 'authorized') setS('waiting_auth', 'Aguardando autorização na máquina remota...');

      // EventSource não suporta headers — token via query param
      const token = localStorage.getItem('spektr_token') ?? '';

      // Canal dedicado de input — evita 1 requisição HTTP (+ verificação de
      // JWT) por evento de mouse/teclado, que era a principal causa de
      // lag percebido. Autentica uma vez na conexão, depois é só stream.
      const wsBase = API.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:');
      const inputWs = new WebSocket(
        `${wsBase}/api/machines/${selectedId}/rdp/input-ws/${data.session_id}?token=${encodeURIComponent(token)}`
      );
      inputWsRef.current = inputWs;

      const es = new EventSource(
        `${API}/api/machines/${selectedId}/rdp/stream/${data.session_id}?token=${encodeURIComponent(token)}`
      );
      esRef.current = es;

      es.onmessage = (e) => {
        try {
          const msg = JSON.parse(e.data);

          if (msg.type === 'rdp_auth_result') {
            if (!msg.payload?.authorized) { setS('error', 'Acesso negado pelo usuário.'); es.close(); return; }
            setS('connecting', 'Autorizado — iniciando captura de tela...');
            return;
          }
          if (msg.type === 'rdp_ready') {
            setS('connected', '');
            if (msg.payload?.monitors?.length) setMonitors(msg.payload.monitors);
            requestAnimationFrame(() => canvasRef.current?.focus());
            return;
          }
          if (msg.type === 'rdp_clipboard') {
            const text = msg.payload?.text ?? '';
            navigator.clipboard?.writeText(text).then(
              () => setClipboardMsg(text ? 'Copiado da máquina remota ✓' : 'Clipboard remoto está vazio'),
              () => setClipboardMsg('Não foi possível acessar o clipboard do navegador'),
            );
            setTimeout(() => setClipboardMsg(''), 2500);
            return;
          }

          const frameData = msg.frame ?? msg.payload?.frame;
          const fw = msg.width  ?? msg.payload?.width;
          const fh = msg.height ?? msg.payload?.height;
          if (frameData && fw && fh) {
            if (statusRef.current !== 'connected') setS('connected', '');
            setFrameW(fw); setFrameH(fh);
            setFrameKB(Math.round(frameData.length * 0.75 / 1024));
            fpsRef.current++;
            scheduleFrame('data:image/jpeg;base64,' + frameData, fw, fh);
          }
        } catch {}
      };
      es.onerror = () => {
        if (statusRef.current !== 'connected') setS('error', 'Falha na conexão SSE.');
      };
    } catch (err: any) { setS('error', err.message ?? 'Erro desconhecido'); }
  };

  const stopRDP = async () => {
    esRef.current?.close(); esRef.current = null;
    inputWsRef.current?.close(); inputWsRef.current = null;
    cancelAnimationFrame(rafRef.current);
    if (sessionRef.current && machineRef.current) {
      authFetch(`${API}/api/machines/${machineRef.current}/rdp/stop`, {
        method: 'POST',
        body: JSON.stringify({ session_id: sessionRef.current }),
      }).catch(() => {});
    }
    sessionRef.current = '';
    setS('idle', ''); setMonitors([]); setFps(0); setFrameKB(0); setFrameW(0); setFrameH(0);
    const canvas = canvasRef.current;
    if (canvas) canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
  };

  const switchMonitor = async (idx: number) => {
    setActiveMonitor(idx);
    if (statusRef.current !== 'connected') return;
    authFetch(`${API}/api/machines/${machineRef.current}/rdp/monitor`, {
      method: 'POST',
      body: JSON.stringify({ session_id: sessionRef.current, monitor_idx: idx }),
    }).catch(() => {});
  };

  const copyFromRemote = async () => {
    if (statusRef.current !== 'connected' || !sessionRef.current) return;
    setClipboardMsg('Lendo clipboard remoto...');
    authFetch(`${API}/api/machines/${machineRef.current}/rdp/clipboard/get`, {
      method: 'POST',
      body: JSON.stringify({ session_id: sessionRef.current }),
    }).catch(() => setClipboardMsg('Falha ao pedir clipboard remoto'));
    // Resposta chega assíncrona via SSE (msg.type === 'rdp_clipboard')
  };

  const pasteToRemote = async () => {
    if (statusRef.current !== 'connected' || !sessionRef.current) return;
    try {
      const text = await navigator.clipboard.readText();
      await authFetch(`${API}/api/machines/${machineRef.current}/rdp/clipboard/set`, {
        method: 'POST',
        body: JSON.stringify({ session_id: sessionRef.current, text }),
      });
      setClipboardMsg('Enviado para a máquina remota ✓');
    } catch {
      setClipboardMsg('Não foi possível ler o clipboard do navegador');
    }
    setTimeout(() => setClipboardMsg(''), 2500);
  };

  const sendInput = useCallback((inputType: string, data: Record<string, unknown>) => {
    if (!inputEnabled || statusRef.current !== 'connected' || !sessionRef.current) return;
    const ws = inputWsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ input_type: inputType, data }));
      return;
    }
    // Fallback: WS ainda conectando (raro, só na primeira fração de segundo)
    authFetch(`${API}/api/machines/${machineRef.current}/rdp/input`, {
      method: 'POST',
      body: JSON.stringify({ session_id: sessionRef.current, input_type: inputType, data }),
    }).catch(() => {});
  }, [inputEnabled]);

  // Mapeia coordenadas CSS → pixels lógicos do canvas
  // Com maxWidth/maxHeight + width/height:auto, o canvas mantém aspect ratio exato
  // getBoundingClientRect() == área real do canvas, sem letterbox a compensar
  const getCanvasCoords = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current;
    if (!c || !c.width || !c.height) return { x: -1, y: -1 };
    const r = c.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right ||
        e.clientY < r.top  || e.clientY > r.bottom) return { x: -1, y: -1 };
    // scaleX/Y converte posição CSS → pixel do frame (ex: frame 1920, CSS 800 → scale=2.4)
    return {
      x: Math.round((e.clientX - r.left) * (c.width  / r.width)),
      y: Math.round((e.clientY - r.top)  * (c.height / r.height)),
    };
  }, []);

  // Throttles mousemove POSTs to roughly the capture frame rate (~15fps on
  // the agent side) — sending one HTTP request per raw mousemove event
  // (which can fire 60-240x/sec) was the main source of the reported input
  // lag, since every one of those competed with frame delivery on the same
  // connection budget for no visible benefit above the remote's own fps.
  const lastMoveSentRef = useRef(0);
  // Now that input rides the WS channel (no per-event HTTP+JWT overhead),
  // this can track the capture rate (~67ms/15fps) more closely without
  // adding real load — keeps the remote cursor from visibly lagging the
  // local overlay once frames catch up.
  const MOUSEMOVE_MIN_INTERVAL_MS = 33;

  const onMouseMove  = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const { x, y } = getCanvasCoords(e);
    if (x < 0) { setCursorPos(p => ({ ...p, visible: false })); return; }
    setCursorPos({ x: e.clientX, y: e.clientY, visible: true });
    const now = performance.now();
    if (now - lastMoveSentRef.current < MOUSEMOVE_MIN_INTERVAL_MS) return;
    lastMoveSentRef.current = now;
    sendInput('mousemove', { x, y });
  }, [sendInput, getCanvasCoords]);

  // Input só é capturado enquanto o ponteiro está sobre a tela remota —
  // ao sair, o foco volta pro operador (teclado/mouse locais voltam ao
  // normal) em vez de ficar "preso" mandando eventos pro agente.
  const onMouseEnter = useCallback(() => {
    canvasRef.current?.focus();
    // Reserved OS shortcuts (Windows key, Alt+Tab, etc.) only route to the
    // remote machine instead of the operator's own OS while both (a) the
    // page is genuinely fullscreen and (b) keyboard.lock() has been
    // granted — outside fullscreen this call rejects harmlessly and those
    // keys keep going to the local OS as before.
    if (document.fullscreenElement) {
      (navigator as any).keyboard?.lock?.().catch(() => {});
    }
  }, []);

  const onMouseLeave = useCallback(() => {
    setCursorPos(p => ({ ...p, visible: false }));
    // Mouse/click coordinates already only ever fire while actually over
    // the canvas — no extra gating needed there. Keyboard focus is NOT
    // released here: normal typing means clicking to position the cursor,
    // then moving the mouse away while still typing — blurring on every
    // hover-exit broke exactly that (regression from an earlier version
    // of this fix). Focus now only leaves when the browser's own default
    // behavior moves it elsewhere (clicking a different element), which
    // still satisfies "leaves the operator's keyboard alone once you're
    // not interacting with the remote screen at all".
  }, []);

  const onMouseDown  = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    // preventDefault() above also suppresses the browser's default
    // focus-on-click behavior, so without this the canvas can never
    // receive keyboard focus and onKeyDown/onKeyUp never fire.
    canvasRef.current?.focus();
    const { x, y } = getCanvasCoords(e);
    if (x < 0) return;
    sendInput('mousedown', { button: e.button === 2 ? 'right' : 'left', x, y });
  }, [sendInput, getCanvasCoords]);

  const onMouseUp    = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const { x, y } = getCanvasCoords(e);
    if (x < 0) return;
    sendInput('mouseup', { button: e.button === 2 ? 'right' : 'left', x, y });
  }, [sendInput, getCanvasCoords]);

  useEffect(() => {
    const handleGlobalKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    };
    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, []);

  const onKeyDown    = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
      return;
    }
    e.preventDefault();
    sendInput('keydown', { keyCode: e.keyCode, key: e.key });
  }, [sendInput]);

  const onKeyUp      = useCallback((e: React.KeyboardEvent) => {
    sendInput('keyup', { keyCode: e.keyCode, key: e.key });
  }, [sendInput]);

  const connected = status === 'connected';
  const pending   = status === 'connecting' || status === 'waiting_auth';

  return (
    <div className={`flex flex-col gap-3 ${fullscreen ? 'fixed inset-0 z-50 bg-gray-950 p-3' : 'w-full'}`}>
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3 flex-shrink-0">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <MonitorPlay size={18} className="text-amber-400"/> {t('rdp.title', 'Acesso Remoto RDP')}
          </h1>
        </div>
        <div className="flex items-center gap-3">
          {connected && (
            <div className="flex items-center gap-3 text-xs">
              <span className="text-emerald-400 font-medium flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block animate-pulse"/>
                {t('rdp.connected', 'Conectado')}
              </span>
              <span className="text-gray-500">{fps} fps · {frameKB} KB/frame</span>
              {frameW > 0 && <span className="text-gray-600">{frameW}×{frameH}</span>}
            </div>
          )}
          <button onClick={toggleFullscreen}
            className="p-2 bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-lg text-gray-400 hover:text-white transition-colors">
            {fullscreen ? <Minimize2 size={14}/> : <Maximize2 size={14}/>}
          </button>
        </div>
      </div>

      {/* Controls bar */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl px-4 py-3 flex flex-wrap items-center gap-3 flex-shrink-0">
        <MachineSelect
          machines={machines}
          value={selectedId}
          onChange={val => setSelectedId(val === 'all' ? '' : val)}
          placeholder={t('rdp.select_ph', 'Selecione uma máquina...')}
          showAllOption={false}
        />

        <div className="flex items-center gap-2 px-2.5 py-1.5 bg-amber-500/10 border border-amber-500/20 rounded-lg">
          <Lock size={11} className="text-amber-400"/>
          <span className="text-xs text-amber-400 font-medium">Autorizado</span>
          <span className="text-gray-600 text-[10px]">· exige autorização do usuário remoto</span>
        </div>

        <div className="flex items-center gap-1">
          <span className="text-xs text-gray-500">Escala:</span>
          {[50, 75, 100].map(s => (
            <button key={s} onClick={() => setScale(s)} disabled={connected || pending}
              className={`px-2 py-1.5 rounded text-xs font-medium transition-colors disabled:opacity-50 ${
                scale === s
                  ? 'bg-amber-500/20 border border-amber-500/30 text-amber-400'
                  : 'bg-gray-800 border border-gray-700 text-gray-400 hover:text-gray-200'
              }`}>
              {s}%
            </button>
          ))}
        </div>

        <div className="flex gap-2 ml-auto">
          {!connected && !pending && (
            <button onClick={startRDP} disabled={!selectedId}
              className="flex items-center gap-2 px-4 py-1.5 bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-400 rounded-lg text-sm font-medium transition-colors disabled:opacity-50">
              <MonitorPlay size={14}/> Conectar
            </button>
          )}
          {pending && (
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-2 px-3 py-1.5 bg-amber-500/10 border border-amber-500/30 text-amber-400 rounded-lg text-sm">
                <RefreshCw size={13} className="animate-spin"/>
                {status === 'waiting_auth' ? 'Aguardando autorização...' : 'Conectando...'}
              </div>
              <button onClick={stopRDP} className="px-3 py-1.5 bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-400 rounded-lg text-xs transition-colors">
                Cancelar
              </button>
            </div>
          )}
          {connected && (
            <>
              <button onClick={pasteToRemote} title="Enviar clipboard do navegador para a máquina remota"
                className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-300 rounded-lg text-xs font-medium transition-colors">
                <ClipboardPaste size={12}/> Colar no remoto
              </button>
              <button onClick={copyFromRemote} title="Copiar clipboard da máquina remota para o navegador"
                className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-300 rounded-lg text-xs font-medium transition-colors">
                <ClipboardCopy size={12}/> Copiar do remoto
              </button>
              <button onClick={() => setInputEnabled(v => !v)}
                className={`flex items-center gap-1.5 px-3 py-1.5 border rounded-lg text-xs font-medium transition-colors ${
                  inputEnabled
                    ? 'bg-blue-500/20 border-blue-500/30 text-blue-400'
                    : 'bg-gray-800 border-gray-700 text-gray-500'
                }`}>
                {inputEnabled ? <Unlock size={12}/> : <Lock size={12}/>}
                {inputEnabled ? 'Controle ativo' : 'Somente visualização'}
              </button>
              <button onClick={stopRDP}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-red-500/20 hover:bg-red-500/30 border border-red-500/30 text-red-400 rounded-lg text-xs font-medium transition-colors">
                <Square size={12}/> Encerrar
              </button>
            </>
          )}
        </div>

        {clipboardMsg && (
          <div className="w-full text-xs text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-1.5 mt-1">
            {clipboardMsg}
          </div>
        )}

        {monitors.length > 0 && (
          <div className="w-full flex gap-2 pt-2 border-t border-gray-800 mt-1 items-center flex-wrap">
            <span className="text-xs text-gray-500">
              {monitors.length > 1 ? 'Monitor:' : `Monitor: ${monitors[0]?.width}×${monitors[0]?.height}`}
            </span>
            {monitors.length > 1 && monitors.map(m => (
              <button key={m.index} onClick={() => switchMonitor(m.index)}
                disabled={!connected}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors disabled:opacity-50 ${
                  activeMonitor === m.index
                    ? 'bg-amber-500/20 border border-amber-500/30 text-amber-400'
                    : 'bg-gray-800 border border-gray-700 text-gray-400 hover:text-gray-200'
                }`}>
                <Monitor size={10}/>{m.name}
                <span className="text-gray-600 ml-1">({m.width}×{m.height})</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Canvas area */}
      <div ref={wrapRef}
        className="relative bg-black rounded-xl overflow-hidden border border-gray-800 flex items-center justify-center"
        style={{ flex: 1, minHeight: fullscreen ? 0 : 500 }}>

        {/* Floating Top HUD for Fullscreen Mode */}
        {fullscreen && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 px-3.5 py-1.5 bg-gray-950/90 backdrop-blur-md border border-gray-700/80 rounded-full shadow-2xl transition-opacity hover:opacity-100 opacity-80">
            <span className="text-emerald-400 text-xs font-semibold flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"/>
              {connected ? `${fps} fps · ${frameW}x${frameH}` : 'Conectando...'}
            </span>
            <span className="text-gray-700">|</span>
            <button
              onClick={() => setInputEnabled(v => !v)}
              className="text-xs text-gray-300 hover:text-white flex items-center gap-1 px-2 py-0.5 rounded bg-gray-800 border border-gray-700"
            >
              {inputEnabled ? <Unlock size={11} className="text-blue-400"/> : <Lock size={11} className="text-amber-400"/>}
              {inputEnabled ? 'Controle' : 'Visualização'}
            </button>
            <span className="text-gray-700">|</span>
            <button
              onClick={toggleFullscreen}
              className="text-xs text-amber-300 hover:text-white font-medium flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40"
              title="Sair da tela cheia (ou pressione ESC)"
            >
              <Minimize2 size={12}/> Sair da tela cheia (ESC)
            </button>
            {connected && (
              <>
                <span className="text-gray-700">|</span>
                <button
                  onClick={stopRDP}
                  className="text-xs text-red-400 hover:text-red-300 flex items-center gap-1 px-2 py-0.5 rounded bg-red-500/10 hover:bg-red-500/20 border border-red-500/20"
                  title="Encerrar sessão"
                >
                  <Square size={11}/> Encerrar
                </button>
              </>
            )}
          </div>
        )}

        {/* Custom cursor — rendered at full local framerate (not capped by
            the remote's ~15fps capture) so movement feels instant even
            though the frame content itself lags slightly behind. Tip of
            the arrow is the hotspot, so no centering transform here. */}
        {connected && inputEnabled && cursorPos.visible && (
          <div style={{
            position: 'fixed', left: cursorPos.x, top: cursorPos.y,
            pointerEvents: 'none', zIndex: 9999,
          }}>
            <svg width="22" height="22" viewBox="0 0 22 22" style={{ filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.6))' }}>
              <path d="M2 1 L2 17 L6.5 13.2 L9.2 19.5 L11.8 18.4 L9.1 12.1 L15 12 Z"
                fill="#F59E0B" stroke="white" strokeWidth="1.3" strokeLinejoin="round"/>
            </svg>
          </div>
        )}

        <canvas ref={canvasRef} tabIndex={0}
          className="outline-none"
          style={{
            display: connected ? 'block' : 'none',
            // objectFit:contain NÃO funciona em <canvas> — usar max-width/height
            // O canvas mantém o aspect ratio natural do frame recebido
            maxWidth: '100%',
            maxHeight: '100%',
            width: 'auto',
            height: 'auto',
            cursor: connected && inputEnabled ? 'none' : 'default',
            imageRendering: 'pixelated',
          }}
          onMouseEnter={onMouseEnter}
          onMouseMove={onMouseMove}
          onMouseLeave={onMouseLeave}
          onMouseDown={onMouseDown}
          onMouseUp={onMouseUp}
          onContextMenu={e => e.preventDefault()}
          onKeyDown={onKeyDown}
          onKeyUp={onKeyUp}
        />

        {!connected && (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="text-center space-y-4">
              <div className="w-24 h-24 bg-gray-900 rounded-full flex items-center justify-center mx-auto border border-gray-800">
                <MonitorPlay size={40} className="text-gray-600"/>
              </div>
              {status === 'idle' && <>
                <p className="text-gray-300 font-semibold">Nenhuma sessão ativa</p>
                <p className="text-gray-600 text-sm">Selecione uma máquina e clique em Conectar</p>
              </>}
              {status === 'connecting' && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-amber-400 justify-center font-medium">
                    <RefreshCw size={16} className="animate-spin"/> Conectando...
                  </div>
                  <p className="text-gray-600 text-sm">{statusMsg}</p>
                </div>
              )}
              {status === 'waiting_auth' && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-amber-400 justify-center font-medium">
                    <RefreshCw size={16} className="animate-spin"/> Aguardando autorização
                  </div>
                  <p className="text-gray-500 text-sm max-w-xs">
                    O popup aparecerá na máquina remota. O usuário deve clicar em{' '}
                    <strong className="text-gray-300">Autorizar</strong>.
                  </p>
                </div>
              )}
              {status === 'error' && (
                <div className="space-y-3">
                  <p className="text-red-400 font-semibold">Falha na conexão</p>
                  <p className="text-gray-600 text-sm">{statusMsg}</p>
                  <button onClick={() => setS('idle')}
                    className="px-4 py-2 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-lg text-sm transition-colors border border-gray-700">
                    Tentar novamente
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {connected && frameW === 0 && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none bg-black/50">
            <div className="flex items-center gap-2 text-emerald-400 font-medium">
              <RefreshCw size={16} className="animate-spin"/> Aguardando primeiro frame...
            </div>
          </div>
        )}

        {connected && !inputEnabled && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-2 px-4 py-2 bg-gray-900/95 border border-gray-700 rounded-full text-xs text-gray-400 shadow-lg">
            <Eye size={12} className="text-amber-400"/>
            Modo somente visualização — clique em "Controle ativo" para interagir
          </div>
        )}
      </div>

      {connected && (
        <div className="flex items-center gap-4 text-xs text-gray-600 px-1 flex-shrink-0">
          <span className="flex items-center gap-1"><Wifi size={11} className="text-emerald-500"/> {fps} fps</span>
          <span>{frameKB} KB/frame</span>
          {frameW > 0 && <span>Captura: {frameW}×{frameH} ({scale}% escala)</span>}
          <span className="ml-auto opacity-60">
            {inputEnabled ? 'Clique no canvas para interagir' : 'Somente visualização ativa'}
          </span>
        </div>
      )}
    </div>
  );
}
