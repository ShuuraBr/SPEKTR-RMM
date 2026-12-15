'use client';
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft, Home, Square, Bell, Lock, Send, Smartphone, Wifi, WifiOff,
} from 'lucide-react';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

export default function MobileRemoteViewerPage() {
  const params = useParams();
  const deviceId = String(params?.id ?? '');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const pointerDownRef = useRef<{ x: number; y: number; ts: number } | null>(null);
  const decodingRef = useRef(false);
  const pendingBlobRef = useRef<Blob | null>(null);

  const [connected, setConnected] = useState(false);
  const [controlReady, setControlReady] = useState(false);
  const [deviceName, setDeviceName] = useState('Android');
  const [ownerName, setOwnerName] = useState('');
  const [fps, setFps] = useState(0);
  const [textInput, setTextInput] = useState('');
  const fpsCounterRef = useRef(0);

  const sendCmd = (payload: Record<string, any>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  };

  useEffect(() => {
    if (!deviceId) return;
    const token = localStorage.getItem('spektr_token') ?? '';
    const wsBase = API.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:').replace(/\/$/, '');
    const ws = new WebSocket(`${wsBase}/ws/mobile-viewer/${encodeURIComponent(deviceId)}?token=${encodeURIComponent(token)}`);
    ws.binaryType = 'blob';
    wsRef.current = ws;

    const decodeNext = async () => {
      if (decodingRef.current) return;
      const blob = pendingBlobRef.current;
      if (!blob) return;
      pendingBlobRef.current = null;
      decodingRef.current = true;
      try {
        const bmp = await createImageBitmap(blob);
        const cv = canvasRef.current;
        if (cv) {
          if (cv.width !== bmp.width || cv.height !== bmp.height) {
            cv.width = bmp.width;
            cv.height = bmp.height;
          }
          const ctx = cv.getContext('2d');
          ctx?.drawImage(bmp, 0, 0);
          fpsCounterRef.current++;
        }
        bmp.close();
      } catch {}
      decodingRef.current = false;
      if (pendingBlobRef.current) decodeNext();
    };

    ws.onmessage = (ev) => {
      if (ev.data instanceof Blob) {
        pendingBlobRef.current = ev.data;
        decodeNext();
        return;
      }
      try {
        const msg = JSON.parse(String(ev.data));
        if (msg?.type === 'status') {
          setConnected(Boolean(msg.connected));
          if (msg.device_name) setDeviceName(msg.device_name);
          if (msg.owner_name) setOwnerName(msg.owner_name);
          if (typeof msg.control_ready === 'boolean') setControlReady(msg.control_ready);
        }
      } catch {}
    };

    ws.onclose = () => setConnected(false);

    const fpsTimer = setInterval(() => {
      setFps(fpsCounterRef.current);
      fpsCounterRef.current = 0;
    }, 1000);

    return () => {
      clearInterval(fpsTimer);
      ws.close();
    };
  }, [deviceId]);

  const normCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    return { x, y };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const { x, y } = normCoords(e);
    pointerDownRef.current = { x, y, ts: Date.now() };
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const start = pointerDownRef.current;
    pointerDownRef.current = null;
    if (!start) return;
    const end = normCoords(e);
    const dist = Math.hypot(end.x - start.x, end.y - start.y);
    const elapsed = Date.now() - start.ts;

    if (dist > 0.03) {
      sendCmd({
        type: 'swipe',
        x1: start.x,
        y1: start.y,
        x2: end.x,
        y2: end.y,
        duration_ms: Math.min(800, Math.max(120, elapsed)),
      });
    } else if (elapsed >= 500) {
      sendCmd({ type: 'long_press', x: end.x, y: end.y });
    } else {
      sendCmd({ type: 'tap', x: end.x, y: end.y });
    }
  };

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const dir = e.deltaY > 0 ? -0.25 : 0.25;
    sendCmd({ type: 'swipe', x1: 0.5, y1: 0.5, x2: 0.5, y2: 0.5 + dir, duration_ms: 180 });
  };

  const sendTextToPhone = (e: React.FormEvent) => {
    e.preventDefault();
    if (!textInput.trim()) return;
    sendCmd({ type: 'text', value: textInput });
    setTextInput('');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/mobile" className="p-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200">
            <ArrowLeft size={16} />
          </Link>
          <div>
            <h1 className="text-lg font-bold text-white flex items-center gap-2">
              <Smartphone size={18} className="text-[#00965E]" />
              Controle Remoto Android · {deviceName}
            </h1>
            <p className="text-xs text-gray-400">
              {ownerName ? `${ownerName} · ` : ''}
              {connected ? `${fps} FPS` : 'Aguardando o colaborador liberar a tela no APK Spektr Mobile...'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className={`px-2.5 py-1 rounded-full font-semibold flex items-center gap-1.5 ${connected ? 'bg-[#00965E]/20 text-emerald-300' : 'bg-gray-800 text-gray-400'}`}>
            {connected ? <Wifi size={12} /> : <WifiOff size={12} />}
            {connected ? 'Tela Conectada' : 'Aguardando APK'}
          </span>
          {connected && (
            <span className={`px-2.5 py-1 rounded-full font-semibold ${controlReady ? 'bg-blue-500/20 text-blue-300' : 'bg-amber-500/20 text-amber-300'}`}>
              {controlReady ? 'Toque Remoto: ATIVO' : 'Acessibilidade pendente no celular'}
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-col lg:flex-row items-center lg:items-start justify-center gap-6">
        {/* Moldura do Smartphone */}
        <div className="bg-[#000928] border-4 border-gray-800 rounded-[2.2rem] p-3 shadow-2xl flex flex-col items-center">
          <div className="w-20 h-1.5 rounded-full bg-gray-700 mb-2.5" />
          <div className="relative bg-black rounded-2xl overflow-hidden flex items-center justify-center min-w-[300px] min-h-[540px] max-h-[75vh]">
            {!connected && (
              <div className="p-6 text-center space-y-2 max-w-[260px]">
                <Smartphone size={36} className="mx-auto text-gray-600" />
                <p className="text-xs text-gray-300 font-semibold">Sessão aguardando celular</p>
                <p className="text-[11px] text-gray-500">
                  Peça ao colaborador para abrir o app <strong>Spektr Mobile</strong> no Android e tocar em <strong>2. Liberar Acesso Remoto para TI</strong>.
                </p>
              </div>
            )}
            <canvas
              ref={canvasRef}
              onPointerDown={onPointerDown}
              onPointerUp={onPointerUp}
              onWheel={onWheel}
              className="max-h-[74vh] max-w-[360px] w-auto h-auto cursor-pointer select-none touch-none"
              style={{ display: connected ? 'block' : 'none' }}
            />
          </div>

          {/* Barra de Navegação Android */}
          <div className="mt-3 flex items-center justify-center gap-3 w-full">
            <button onClick={() => sendCmd({ type: 'action', name: 'back' })} title="Voltar"
              className="px-4 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 border border-gray-700 text-gray-200 text-xs flex items-center gap-1">
              <ArrowLeft size={14} /> Voltar
            </button>
            <button onClick={() => sendCmd({ type: 'action', name: 'home' })} title="Home"
              className="px-4 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 border border-gray-700 text-gray-200 text-xs flex items-center gap-1">
              <Home size={14} /> Home
            </button>
            <button onClick={() => sendCmd({ type: 'action', name: 'recents' })} title="Apps Recentes"
              className="px-4 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 border border-gray-700 text-gray-200 text-xs flex items-center gap-1">
              <Square size={13} /> Recentes
            </button>
          </div>
        </div>

        {/* Painel Lateral de Ações Rápidas & Digitação */}
        <div className="w-full max-w-sm bg-[#000928]/90 border border-gray-800 rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-bold text-white">Comandos Rápidos Android</h2>
          <p className="text-xs text-gray-400">
            Clique na tela para tocar, arraste para deslizar/rolar, ou segure 0.5s para toque longo.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => sendCmd({ type: 'action', name: 'notifications' })}
              className="py-2 px-3 rounded-lg bg-gray-900 hover:bg-gray-800 border border-gray-700 text-xs text-gray-200 flex items-center justify-center gap-1.5">
              <Bell size={13} className="text-amber-400" /> Notificações
            </button>
            <button onClick={() => sendCmd({ type: 'action', name: 'lock' })}
              className="py-2 px-3 rounded-lg bg-gray-900 hover:bg-gray-800 border border-gray-700 text-xs text-gray-200 flex items-center justify-center gap-1.5">
              <Lock size={13} className="text-red-400" /> Bloquear Tela
            </button>
          </div>

          <form onSubmit={sendTextToPhone} className="space-y-2 pt-2 border-t border-gray-800">
            <label className="text-xs text-gray-400 block">Enviar texto para o campo ativo no Android</label>
            <div className="flex gap-2">
              <input
                value={textInput}
                onChange={e => setTextInput(e.target.value)}
                placeholder="Digite e aperte Enter..."
                className="flex-1 bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#0E2E9B]"
              />
              <button type="submit" className="px-3 py-2 rounded-lg bg-[#00965E] hover:bg-emerald-600 text-white">
                <Send size={14} />
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
