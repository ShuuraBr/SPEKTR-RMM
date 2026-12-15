'use client';
import { useEffect, useRef, useState, useCallback } from 'react';
import {
  Monitor, MonitorPlay, Square, RefreshCw, Maximize2, Minimize2,
  Wifi, Lock, Unlock, Eye, ClipboardCopy, ClipboardPaste,
  GripHorizontal, ChevronUp, ChevronDown, Command, X,
  Upload, Video, ShieldAlert, MessageSquare, Send, Crosshair,
} from 'lucide-react';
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
  const [scale, setScale]           = useState(100);
  const [qualityPreset, setQualityPreset] = useState<'hd' | 'balanced' | 'fast'>('hd');
  const mode = 'authorized';
  const [fullscreen, setFullscreen] = useState(false);
  const [fps, setFps]               = useState(0);
  const [frameKB, setFrameKB]       = useState(0);
  const [inputEnabled, setInputEnabled] = useState(true);
  const [statusMsg, setStatusMsg]   = useState('');
  const [frameW, setFrameW]         = useState(0);
  const [frameH, setFrameH]         = useState(0);
  const cursorElRef                 = useRef<HTMLDivElement | null>(null);
  const frameWRef                   = useRef(0);
  const frameHRef                   = useRef(0);
  const frameKBRef                  = useRef(0);
  const captureEngineRef            = useRef<'dxgi' | 'gdi' | 'sse'>('sse');
  const binQueueRef                 = useRef<ArrayBuffer[]>([]);
  const binDecodingRef              = useRef(false);
  const [clipboardMsg, setClipboardMsg] = useState('');
  const [operatorLabel, setOperatorLabel] = useState('Você');
  const [curtainEnabled, setCurtainEnabled] = useState(false);
  const [laserMode, setLaserMode] = useState(false);
  const laserModeRef = useRef(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [captureEngine, setCaptureEngine] = useState<'dxgi' | 'gdi' | 'sse'>('sse');
  const [bandwidthKBs, setBandwidthKBs] = useState(0);
  const bytesSecRef = useRef(0);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMinimized, setChatMinimized] = useState(false);
  const [chatUnread, setChatUnread] = useState(0);
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatMessages, setChatMessages] = useState<Array<{ id: string; from: 'operator' | 'remote'; sender: string; text: string; ts: number }>>([]);
  const chatOpenRef = useRef(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const showNotice = (text: string) => {
    setClipboardMsg(text);
    setTimeout(() => setClipboardMsg(prev => (prev === text ? '' : prev)), 5000);
  };

  const toggleCurtain = async () => {
    const mid = machineRef.current || selectedId;
    if (!mid) return;
    const next = !curtainEnabled;
    try {
      const r = await authFetch(`${API}/api/machines/${mid}/rdp/input-lock`, {
        method: 'POST',
        body: JSON.stringify({ session_id: sessionRef.current, locked: next }),
      });
      if (r.ok) {
        setCurtainEnabled(next);
        showNotice(next ? '🔒 Teclado/mouse físico do usuário bloqueado (Ctrl+Alt+Del libera)' : '🔓 Entrada física local liberada');
      }
    } catch {}
  };

  const sendChatMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const text = chatInput.trim();
    const mid = machineRef.current || selectedId;
    if (!text || !mid || !sessionRef.current || chatSending) return;
    setChatSending(true);
    try {
      const r = await authFetch(`${API}/api/machines/${mid}/rdp/chat`, {
        method: 'POST',
        body: JSON.stringify({ session_id: sessionRef.current, text }),
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok && data.ok) {
        setChatMessages(prev => [...prev, {
          id: `${Date.now()}-${Math.random()}`,
          from: 'operator',
          sender: data.sender || operatorLabel,
          text,
          ts: data.ts || Date.now(),
        }]);
        setChatInput('');
      } else {
        showNotice(`⚠ Chat: ${data.error || 'falha ao enviar'}`);
      }
    } catch {
      showNotice('⚠ Falha ao enviar mensagem de chat.');
    } finally {
      setChatSending(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      showNotice('⚠ Arquivo excede o limite de 10 MB.');
      return;
    }
    const mid = machineRef.current || selectedId;
    if (!mid) return;
    setUploadingFile(true);
    try {
      const base64: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const res = String(reader.result || '');
          const idx = res.indexOf(',');
          resolve(idx >= 0 ? res.slice(idx + 1) : res);
        };
        reader.onerror = () => reject(new Error('Falha ao ler arquivo'));
        reader.readAsDataURL(file);
      });
      const r = await authFetch(`${API}/api/machines/${mid}/rdp/file-upload`, {
        method: 'POST',
        body: JSON.stringify({
          session_id: sessionRef.current,
          filename: file.name,
          content_base64: base64,
        }),
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok && data.ok) {
        showNotice(`📁 Enviado para: ${data.path}`);
      } else {
        showNotice(`⚠ Erro no envio: ${data.error || 'falha no agente'}`);
      }
    } catch {
      showNotice('⚠ Falha ao enviar arquivo.');
    } finally {
      setUploadingFile(false);
    }
  };

  const stopRecording = useCallback(() => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
    setRecordSeconds(0);
  }, []);

  const toggleRecording = () => {
    if (recording) {
      stopRecording();
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas || typeof MediaRecorder === 'undefined') {
      showNotice('⚠ Navegador não suporta gravação de canvas.');
      return;
    }
    try {
      const stream = canvas.captureStream(15);
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      const rec = new MediaRecorder(stream, { mimeType: mime });
      recordChunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        const blob = new Blob(recordChunksRef.current, { type: 'video/webm' });
        const url = URL.createObjectURL(blob);
        const mName = machines.find(m => m.id === (machineRef.current || selectedId))?.hostname || 'sessao';
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const a = document.createElement('a');
        a.href = url;
        a.download = `spektr-rdp-${mName}-${stamp}.webm`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 3000);
        showNotice('🎬 Gravação da sessão salva (.webm)');
      };
      rec.start(1000);
      recorderRef.current = rec;
      setRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = setInterval(() => setRecordSeconds(s => s + 1), 1000);
    } catch {
      showNotice('⚠ Não foi possível iniciar gravação.');
    }
  };

  useEffect(() => {
    try {
      const u = JSON.parse(localStorage.getItem('spektr_user') || '{}');
      if (u.name) setOperatorLabel(u.name);
      else if (u.email) setOperatorLabel(u.email.split('@')[0]);
    } catch {}
  }, []);

  // Floating Draggable Remote Toolbar state (AnyDesk & TeamViewer style)
  const [toolbarPos, setToolbarPos] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [toolbarMinimized, setToolbarMinimized] = useState(false);
  const dragStartRef = useRef<{ startX: number; startY: number; initX: number; initY: number } | null>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);

  const handlePointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    setIsDragging(true);
    const wrapRect = wrapRef.current?.getBoundingClientRect();
    const rect = toolbarRef.current?.getBoundingClientRect();
    const currentX = toolbarPos ? toolbarPos.x : (rect && wrapRect ? rect.left - wrapRect.left : (wrapRect ? wrapRect.width / 2 - 250 : 20));
    const currentY = toolbarPos ? toolbarPos.y : (rect && wrapRect ? rect.top - wrapRect.top : 12);
    dragStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initX: currentX,
      initY: currentY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || !dragStartRef.current) return;
    const deltaX = e.clientX - dragStartRef.current.startX;
    const deltaY = e.clientY - dragStartRef.current.startY;
    const wrapRect = wrapRef.current?.getBoundingClientRect();
    const maxW = wrapRect ? wrapRect.width : window.innerWidth;
    const maxH = wrapRect ? wrapRect.height : window.innerHeight;
    const barWidth = toolbarRef.current?.offsetWidth || 300;
    const barHeight = toolbarRef.current?.offsetHeight || 44;
    const newX = Math.max(8, Math.min(maxW - barWidth - 8, dragStartRef.current.initX + deltaX));
    const newY = Math.max(8, Math.min(maxH - barHeight - 8, dragStartRef.current.initY + deltaY));
    setToolbarPos({ x: newX, y: newY });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (isDragging) {
      try { (e.target as HTMLElement).releasePointerCapture(e.pointerId); } catch {}
      setIsDragging(false);
      dragStartRef.current = null;
    }
  };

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
      .then(data => {
        const list: Machine[] = Array.isArray(data) ? data.filter((m: Machine) => m.status === 'online') : [];
        setMachines(list);
        try {
          const qsId = new URLSearchParams(window.location.search).get('machine_id');
          if (qsId && list.some(m => m.id === qsId)) {
            setSelectedId(qsId);
          }
        } catch {}
      });
    const t = setInterval(() => {
      setFps(fpsRef.current);
      fpsRef.current = 0;
      setBandwidthKBs(Math.round(bytesSecRef.current / 1024));
      bytesSecRef.current = 0;
      // Sincroniza metadados de vídeo 1x/s em vez de 30-60x/s (elimina re-renders React por frame)
      setFrameW(prev => (prev !== frameWRef.current ? frameWRef.current : prev));
      setFrameH(prev => (prev !== frameHRef.current ? frameHRef.current : prev));
      setFrameKB(prev => (prev !== frameKBRef.current ? frameKBRef.current : prev));
      setCaptureEngine(prev => (prev !== captureEngineRef.current ? captureEngineRef.current : prev));
    }, 1000);
    return () => { clearInterval(t); cancelAnimationFrame(rafRef.current); };
  }, []);

  useEffect(() => {
    chatOpenRef.current = chatOpen;
    if (chatOpen) setChatUnread(0);
  }, [chatOpen]);

  useEffect(() => {
    if (chatOpen && !chatMinimized) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages, chatOpen, chatMinimized]);

  const decodeBlobToBitmap = useCallback(async (blob: Blob): Promise<ImageBitmap | HTMLImageElement> => {
    if (typeof createImageBitmap === 'function') {
      return createImageBitmap(blob);
    }
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(blob);
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
      img.src = url;
    });
  }, []);

  const decodeBase64ToBitmap = useCallback(async (b64: string): Promise<ImageBitmap | HTMLImageElement> => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return decodeBlobToBitmap(new Blob([bytes], { type: 'image/jpeg' }));
  }, [decodeBlobToBitmap]);

  const drainBinaryQueue = useCallback(async () => {
    if (binDecodingRef.current) return;
    binDecodingRef.current = true;
    try {
      while (binQueueRef.current.length > 0) {
        const buf = binQueueRef.current.shift()!;
        if (buf.byteLength < 7) continue;
        const dv = new DataView(buf);
        if (dv.getUint8(0) !== 0x53) continue; // Magic 'S'
        const frameType = dv.getUint8(1); // 0x01=keyframe, 0x02=delta tiles
        const flags = dv.getUint8(2);
        const fw = dv.getUint16(3, false);
        const fh = dv.getUint16(5, false);
        if (!fw || !fh) continue;

        if (statusRef.current !== 'connected') setS('connected', '');
        captureEngineRef.current = (flags & 0x01) !== 0 ? 'dxgi' : 'gdi';
        frameWRef.current = fw;
        frameHRef.current = fh;
        frameKBRef.current = Math.max(1, Math.round(buf.byteLength / 1024));
        bytesSecRef.current += buf.byteLength;

        const canvas = canvasRef.current;
        if (!canvas) continue;
        const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
        if (!ctx) continue;

        if (frameType === 0x01) {
          try {
            const bmp = await decodeBlobToBitmap(new Blob([new Uint8Array(buf, 7)], { type: 'image/jpeg' }));
            if (canvas.width !== fw || canvas.height !== fh) {
              canvas.width = fw;
              canvas.height = fh;
            }
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(bmp, 0, 0, fw, fh);
            if ('close' in bmp) bmp.close();
            fpsRef.current++;
          } catch {}
        } else if (frameType === 0x02 && buf.byteLength >= 8) {
          const count = dv.getUint8(7);
          const parsed: Array<{ x: number; y: number; w: number; h: number; blob: Blob }> = [];
          let off = 8;
          for (let i = 0; i < count && off + 12 <= buf.byteLength; i++) {
            const x = dv.getUint16(off, false);
            const y = dv.getUint16(off + 2, false);
            const w = dv.getUint16(off + 4, false);
            const h = dv.getUint16(off + 6, false);
            const len = dv.getUint32(off + 8, false);
            off += 12;
            if (len === 0 || off + len > buf.byteLength) break;
            parsed.push({
              x, y, w, h,
              blob: new Blob([new Uint8Array(buf, off, len)], { type: 'image/jpeg' }),
            });
            off += len;
          }
          if (parsed.length > 0) {
            try {
              const decoded = await Promise.all(parsed.map(async (t) => ({ t, bmp: await decodeBlobToBitmap(t.blob) })));
              if (canvas.width !== fw || canvas.height !== fh) {
                canvas.width = fw;
                canvas.height = fh;
              }
              ctx.imageSmoothingEnabled = true;
              ctx.imageSmoothingQuality = 'high';
              for (const { t, bmp } of decoded) {
                ctx.drawImage(bmp, t.x, t.y, t.w, t.h);
                if ('close' in bmp) bmp.close();
              }
              fpsRef.current++;
            } catch {}
          }
        }

        // Envia ACK leve de controle de fluxo ao agente após pintar no canvas
        const ws = inputWsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) {
          try { ws.send('{"type":"ack"}'); } catch {}
        }
      }
    } finally {
      binDecodingRef.current = false;
    }
  }, [decodeBlobToBitmap]);

  const renderBinaryFrame = useCallback((buf: ArrayBuffer) => {
    if (buf.byteLength < 7) return;
    const view = new Uint8Array(buf);
    if (view[0] !== 0x53) return;
    // Keyframe novo invalida qualquer fila antiga imediatamente (zero backlog / zero frames fora de ordem)
    if (view[1] === 0x01) {
      binQueueRef.current = [buf];
    } else {
      // Limita fila de deltas pendentes a 4 (acima disso descarta os mais antigos)
      if (binQueueRef.current.length >= 4) {
        binQueueRef.current.shift();
      }
      binQueueRef.current.push(buf);
    }
    drainBinaryQueue();
  }, [drainBinaryQueue]);

  const scheduleFrame = useCallback((b64: string, w: number, h: number) => {
    decodeBase64ToBitmap(b64).then((bmp) => {
      const canvas = canvasRef.current;
      if (!canvas) { if ('close' in bmp) bmp.close(); return; }
      const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
      if (!ctx) { if ('close' in bmp) bmp.close(); return; }
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, 0, 0, w, h);
      if ('close' in bmp) bmp.close();
    }).catch(() => {});
  }, [decodeBase64ToBitmap]);

  const scheduleDeltaTiles = useCallback((tiles: Array<{ x: number; y: number; w: number; h: number; d: string }>, fw: number, fh: number) => {
    Promise.all(
      tiles.map(async (tile) => ({ tile, bmp: await decodeBase64ToBitmap(tile.d) }))
    ).then((decoded) => {
      const canvas = canvasRef.current;
      if (!canvas) {
        decoded.forEach(({ bmp }) => { if ('close' in bmp) bmp.close(); });
        return;
      }
      const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
      if (!ctx) {
        decoded.forEach(({ bmp }) => { if ('close' in bmp) bmp.close(); });
        return;
      }
      if (canvas.width !== fw || canvas.height !== fh) {
        canvas.width = fw;
        canvas.height = fh;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      for (const { tile, bmp } of decoded) {
        ctx.drawImage(bmp, tile.x, tile.y, tile.w, tile.h);
        if ('close' in bmp) bmp.close();
      }
    }).catch(() => {});
  }, [decodeBase64ToBitmap]);

  const applyQualityPreset = async (preset: 'hd' | 'balanced' | 'fast') => {
    setQualityPreset(preset);
    const map = {
      hd:       { scale: 100, quality: 88 },
      balanced: { scale: 85,  quality: 80 },
      fast:     { scale: 70,  quality: 68 },
    }[preset];
    setScale(map.scale);
    if (statusRef.current !== 'connected' || !machineRef.current) return;
    authFetch(`${API}/api/machines/${machineRef.current}/rdp/quality`, {
      method: 'POST',
      body: JSON.stringify({ session_id: sessionRef.current, scale: map.scale, quality: map.quality }),
    }).catch(() => {});
  };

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
      inputWs.binaryType = 'arraybuffer';
      inputWs.onmessage = (ev) => {
        if (ev.data instanceof ArrayBuffer) {
          renderBinaryFrame(ev.data);
        }
      };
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
          if (msg.type === 'rdp_chat') {
            const text = msg.payload?.text ?? '';
            if (text) {
              setChatMessages(prev => [...prev, {
                id: `${Date.now()}-${Math.random()}`,
                from: 'remote',
                sender: msg.payload?.sender || 'Colaborador',
                text,
                ts: msg.payload?.ts || Date.now(),
              }]);
              // Mantém o chat aparente automaticamente sempre que o colaborador responder
              setChatOpen(true);
              setChatMinimized(false);
              if (!chatOpenRef.current) {
                setChatUnread(0);
              }
            }
            return;
          }
          if (msg.type === 'rdp_stopped' || msg.type === 'rdp_closed') {
            const reason = msg.payload?.reason || msg.reason;
            let reasonMsg = 'Sessão remota encerrada.';
            if (reason === 'remote_disconnected') {
              reasonMsg = 'O usuário ou serviço remoto desconectou a sessão.';
            } else if (reason === 'agent_disconnected') {
              reasonMsg = 'O agente da máquina remota foi desconectado.';
            } else if (reason === 'operator_ended') {
              reasonMsg = 'Sessão encerrada pelo operador.';
            }
            stopRDP(reasonMsg);
            return;
          }

          const frameData = msg.frame ?? msg.payload?.frame;
          const tilesData = msg.tiles ?? msg.payload?.tiles;
          const fw = msg.width  ?? msg.payload?.width;
          const fh = msg.height ?? msg.payload?.height;
          if (Array.isArray(tilesData) && tilesData.length > 0 && fw && fh) {
            if (statusRef.current !== 'connected') setS('connected', '');
            setFrameW(fw); setFrameH(fh);
            const totalB64 = tilesData.reduce((acc: number, item: any) => acc + (item?.d?.length ?? 0), 0);
            setFrameKB(Math.max(1, Math.round(totalB64 * 0.75 / 1024)));
            fpsRef.current++;
            scheduleDeltaTiles(tilesData, fw, fh);
          } else if (frameData && fw && fh) {
            if (statusRef.current !== 'connected') setS('connected', '');
            setFrameW(fw); setFrameH(fh);
            setFrameKB(Math.round(frameData.length * 0.75 / 1024));
            fpsRef.current++;
            scheduleFrame(frameData, fw, fh);
          }
        } catch {}
      };
      es.onerror = () => {
        if (statusRef.current !== 'connected') setS('error', 'Falha na conexão SSE.');
      };
    } catch (err: any) { setS('error', err.message ?? 'Erro desconhecido'); }
  };

  const stopRDP = async (customMsg?: string) => {
    stopRecording();
    setCurtainEnabled(false);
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
    binQueueRef.current = [];
    frameWRef.current = 0; frameHRef.current = 0; frameKBRef.current = 0; captureEngineRef.current = 'sse';
    setS('idle', customMsg || '');
    setMonitors([]); setFps(0); setFrameKB(0); setBandwidthKBs(0); setFrameW(0); setFrameH(0);
    setCaptureEngine('sse');
    setChatOpen(false); setChatUnread(0); setChatMessages([]);
    setToolbarPos(null);
    setToolbarMinimized(false);
    const canvas = canvasRef.current;
    if (canvas) canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
  };

  const sendCtrlAltDel = () => {
    if (statusRef.current !== 'connected' || !sessionRef.current) return;
    sendInput('keydown', { keyCode: 17, key: 'Control' });
    sendInput('keydown', { keyCode: 18, key: 'Alt' });
    sendInput('keydown', { keyCode: 46, key: 'Delete' });
    setTimeout(() => {
      sendInput('keyup', { keyCode: 46, key: 'Delete' });
      sendInput('keyup', { keyCode: 18, key: 'Alt' });
      sendInput('keyup', { keyCode: 17, key: 'Control' });
    }, 60);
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
    const cur = cursorElRef.current;
    if (x < 0) {
      if (cur) cur.style.opacity = '0';
      return;
    }
    // Move o cursor diretamente via GPU transform (0 re-renders React por pixel movido!)
    if (cur) {
      cur.style.opacity = '1';
      cur.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
    }
    const now = performance.now();
    if (now - lastMoveSentRef.current < MOUSEMOVE_MIN_INTERVAL_MS) return;
    lastMoveSentRef.current = now;
    sendInput(laserModeRef.current ? 'laser' : 'mousemove', { x, y });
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
    if (cursorElRef.current) cursorElRef.current.style.opacity = '0';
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
    if (laserModeRef.current) return;
    // preventDefault() above also suppresses the browser's default
    // focus-on-click behavior, so without this the canvas can never
    // receive keyboard focus and onKeyDown/onKeyUp never fire.
    canvasRef.current?.focus();
    const { x, y } = getCanvasCoords(e);
    if (x < 0) return;
    sendInput('mousedown', { button: e.button === 2 ? 'right' : 'left', x, y });
  }, [sendInput, getCanvasCoords]);

  const onMouseUp    = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    if (laserModeRef.current) return;
    const { x, y } = getCanvasCoords(e);
    if (x < 0) return;
    sendInput('mouseup', { button: e.button === 2 ? 'right' : 'left', x, y });
  }, [sendInput, getCanvasCoords]);

  const toggleLaser = () => {
    const next = !laserMode;
    setLaserMode(next);
    laserModeRef.current = next;
    if (!next) {
      sendInput('laser_off', {});
      showNotice('🖱️ Ponteiro normal restaurado');
    } else {
      showNotice('🎯 Modo Laser ativo — aponte na tela do colaborador sem clicar');
    }
  };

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
              <button onClick={() => stopRDP()} className="px-3 py-1.5 bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-400 rounded-lg text-xs transition-colors">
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
              <button onClick={() => stopRDP()}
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

        {/* Floating Remote Toolbar (AnyDesk & TeamViewer Style - Draggable, Collapsible & Synchronized) */}
        {connected && (
          <div
            ref={toolbarRef}
            className={`absolute z-50 transition-all select-none ${
              isDragging ? 'cursor-grabbing opacity-95 scale-[1.01]' : 'opacity-90 hover:opacity-100'
            }`}
            style={
              toolbarPos
                ? { left: `${toolbarPos.x}px`, top: `${toolbarPos.y}px` }
                : { left: '50%', transform: 'translateX(-50%)', top: '12px' }
            }
          >
            {toolbarMinimized ? (
              /* Minimized Notch / Pill (TeamViewer & RustDesk Style) */
              <div className="flex items-center gap-2 px-3 py-1.5 bg-gray-950/90 backdrop-blur-md border border-gray-700/80 rounded-full shadow-2xl">
                <div
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  className="cursor-grab text-gray-400 hover:text-gray-200 p-0.5 active:cursor-grabbing"
                  title="Arrastar barra"
                >
                  <GripHorizontal size={14} />
                </div>
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span className="text-emerald-400 text-xs font-medium">{fps} fps</span>
                <span className="text-gray-700">|</span>
                <button
                  onClick={() => setToolbarMinimized(false)}
                  className="text-xs text-gray-300 hover:text-white flex items-center gap-1 p-1 hover:bg-gray-800 rounded-md transition-colors"
                  title="Expandir barra de ferramentas"
                >
                  <ChevronDown size={14} />
                </button>
                <button
                  onClick={() => stopRDP()}
                  className="text-xs text-red-400 hover:text-red-300 p-1 hover:bg-red-500/20 rounded-md transition-colors ml-0.5"
                  title="Encerrar conexão remota"
                >
                  <X size={14} />
                </button>
              </div>
            ) : (
              /* Expanded Floating Toolbar (AnyDesk Style) */
              <div className="flex items-center gap-2 px-3 py-1.5 bg-gray-950/95 backdrop-blur-md border border-gray-700/90 rounded-2xl shadow-2xl flex-wrap">
                {/* Drag Handle */}
                <div
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  className="cursor-grab text-gray-400 hover:text-gray-200 px-1 py-1 flex items-center active:cursor-grabbing border-r border-gray-800 pr-2 mr-0.5"
                  title="Clique e arraste para posicionar a barra"
                >
                  <GripHorizontal size={16} />
                </div>

                {/* Session telemetry pill */}
                <span className="text-emerald-400 text-xs font-semibold flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20" title="Taxa de quadros, resolução, banda real e motor de captura">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  {fps} fps · {frameW}x{frameH} · {bandwidthKBs} KB/s
                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-200 uppercase">
                    {captureEngine === 'dxgi' ? 'WS·DXGI' : captureEngine === 'gdi' ? 'WS·GDI' : 'SSE'}
                  </span>
                </span>

                {/* AnyDesk Arbitrated Control Badge */}
                <span className="text-blue-400 text-xs font-medium flex items-center gap-1 px-2 py-0.5 rounded bg-blue-500/10 border border-blue-500/20" title="Modo AnyDesk: quando o usuário local solta o mouse, você assume o controle absoluto">
                  <span>👑 Modo Absoluto</span>
                </span>

                <span className="text-gray-700">|</span>

                {/* Send Ctrl+Alt+Del */}
                <button
                  onClick={sendCtrlAltDel}
                  className="text-xs text-gray-300 hover:text-white flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gray-900 hover:bg-gray-800 border border-gray-700 transition-colors"
                  title="Enviar combinação Ctrl + Alt + Del para a máquina remota"
                >
                  <Command size={12} className="text-indigo-400" />
                  <span>Ctrl+Alt+Del</span>
                </button>

                {/* Control / View-only Toggle */}
                <button
                  onClick={() => setInputEnabled(v => !v)}
                  className={`text-xs flex items-center gap-1 px-2.5 py-1 rounded-lg border transition-colors ${
                    inputEnabled
                      ? 'bg-blue-500/20 border-blue-500/30 text-blue-300 hover:bg-blue-500/30'
                      : 'bg-gray-900 border-gray-700 text-gray-400 hover:text-gray-200'
                  }`}
                  title={inputEnabled ? 'Controle ativo (mouse e teclado)' : 'Somente visualização'}
                >
                  {inputEnabled ? <Unlock size={12} className="text-blue-400" /> : <Lock size={12} className="text-amber-400" />}
                  <span>{inputEnabled ? 'Controle' : 'Visualização'}</span>
                </button>

                {/* Live Quality Preset Switcher (HD / Balanced / Fast) */}
                <span className="text-gray-700">|</span>
                <div className="flex items-center gap-1" title="Qualidade e nitidez ao vivo (Tile Delta DeskRT)">
                  {([
                    ['hd', 'HD'],
                    ['balanced', '85%'],
                    ['fast', 'Rápido'],
                  ] as const).map(([key, label]) => (
                    <button
                      key={key}
                      onClick={() => applyQualityPreset(key)}
                      className={`text-[11px] px-2 py-0.5 rounded border transition-colors ${
                        qualityPreset === key
                          ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300 font-semibold'
                          : 'bg-gray-900 border-gray-700 text-gray-400 hover:text-gray-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Monitors Switcher (if multi-monitor) */}
                {monitors.length > 1 && (
                  <>
                    <span className="text-gray-700">|</span>
                    <div className="flex items-center gap-1">
                      {monitors.map(m => (
                        <button
                          key={m.index}
                          onClick={() => switchMonitor(m.index)}
                          className={`text-xs px-2 py-0.5 rounded border transition-colors ${
                            activeMonitor === m.index
                              ? 'bg-amber-500/20 border-amber-500/30 text-amber-300'
                              : 'bg-gray-900 border-gray-700 text-gray-400 hover:text-gray-200'
                          }`}
                          title={`Alternar para ${m.name} (${m.width}x${m.height})`}
                        >
                          <Monitor size={11} className="inline mr-1" />
                          M{m.index + 1}
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {/* Clipboard Sync */}
                <span className="text-gray-700">|</span>
                <button
                  onClick={copyFromRemote}
                  className="text-xs text-gray-300 hover:text-white flex items-center gap-1 px-2 py-1 rounded-lg bg-gray-900 hover:bg-gray-800 border border-gray-700 transition-colors"
                  title="Copiar área de transferência do remoto para o seu computador"
                >
                  <ClipboardCopy size={12} className="text-sky-400" />
                  <span>Copiar</span>
                </button>
                <button
                  onClick={pasteToRemote}
                  className="text-xs text-gray-300 hover:text-white flex items-center gap-1 px-2 py-1 rounded-lg bg-gray-900 hover:bg-gray-800 border border-gray-700 transition-colors"
                  title="Colar área de transferência do seu computador no remoto"
                >
                  <ClipboardPaste size={12} className="text-sky-400" />
                  <span>Colar</span>
                </button>

                {/* File Transfer, Privacy Curtain & Session Recording */}
                <span className="text-gray-700">|</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  onChange={handleFileSelected}
                />
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingFile}
                  className="text-xs text-gray-300 hover:text-white flex items-center gap-1 px-2 py-1 rounded-lg bg-gray-900 hover:bg-gray-800 border border-gray-700 transition-colors disabled:opacity-50"
                  title="Enviar arquivo (até 10 MB) para C:\\Users\\Public\\Downloads\\Spektr na máquina remota"
                >
                  <Upload size={12} className="text-emerald-400" />
                  <span>{uploadingFile ? 'Enviando...' : 'Arquivo'}</span>
                </button>
                <button
                  onClick={() => setChatOpen(v => !v)}
                  className={`relative text-xs flex items-center gap-1 px-2 py-1 rounded-lg border transition-colors ${
                    chatOpen
                      ? 'bg-sky-500/25 border-sky-500/50 text-sky-200'
                      : 'bg-gray-900 hover:bg-gray-800 border-gray-700 text-gray-300 hover:text-white'
                  }`}
                  title="Chat em tempo real com o usuário na máquina remota"
                >
                  <MessageSquare size={12} className="text-sky-400" />
                  <span>Chat</span>
                  {chatUnread > 0 && (
                    <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-sky-500 text-[10px] font-bold text-white">
                      {chatUnread}
                    </span>
                  )}
                </button>
                <button
                  onClick={toggleLaser}
                  className={`text-xs flex items-center gap-1 px-2 py-1 rounded-lg border transition-colors ${
                    laserMode
                      ? 'bg-red-500/25 border-red-500/50 text-red-200'
                      : 'bg-gray-900 hover:bg-gray-800 border-gray-700 text-gray-300 hover:text-white'
                  }`}
                  title="Ponteiro Laser: destaque áreas na tela do colaborador sem clicar"
                >
                  <Crosshair size={12} className={laserMode ? 'text-red-400 animate-pulse' : 'text-rose-400'} />
                  <span>{laserMode ? 'Laser ON' : 'Laser'}</span>
                </button>
                <button
                  onClick={toggleCurtain}
                  className={`text-xs flex items-center gap-1 px-2 py-1 rounded-lg border transition-colors ${
                    curtainEnabled
                      ? 'bg-purple-500/25 border-purple-500/50 text-purple-200'
                      : 'bg-gray-900 hover:bg-gray-800 border-gray-700 text-gray-300 hover:text-white'
                  }`}
                  title="Travar teclado e mouse físico local do usuário durante a manutenção (Ctrl+Alt+Del libera)"
                >
                  <ShieldAlert size={12} className={curtainEnabled ? 'text-purple-300' : 'text-purple-400'} />
                  <span>{curtainEnabled ? 'Input Travado' : 'Travar Local'}</span>
                </button>
                <button
                  onClick={toggleRecording}
                  className={`text-xs flex items-center gap-1 px-2 py-1 rounded-lg border transition-colors ${
                    recording
                      ? 'bg-red-500/25 border-red-500/50 text-red-200 animate-pulse'
                      : 'bg-gray-900 hover:bg-gray-800 border-gray-700 text-gray-300 hover:text-white'
                  }`}
                  title="Gravar sessão remota em vídeo (.webm) para auditoria LGPD"
                >
                  <Video size={12} className={recording ? 'text-red-400' : 'text-rose-400'} />
                  <span>
                    {recording
                      ? `REC ${String(Math.floor(recordSeconds / 60)).padStart(2, '0')}:${String(recordSeconds % 60).padStart(2, '0')}`
                      : 'Gravar'}
                  </span>
                </button>

                {/* Fullscreen Toggle */}
                <span className="text-gray-700">|</span>
                <button
                  onClick={toggleFullscreen}
                  className="text-xs text-amber-300 hover:text-white flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 transition-colors"
                  title={fullscreen ? 'Sair da tela cheia (ESC)' : 'Expandir para tela cheia'}
                >
                  {fullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
                  <span>{fullscreen ? 'Sair tela cheia' : 'Tela cheia'}</span>
                </button>

                {/* Minimize / Collapse */}
                <span className="text-gray-700">|</span>
                <button
                  onClick={() => setToolbarMinimized(true)}
                  className="text-xs text-gray-400 hover:text-gray-200 p-1 hover:bg-gray-800 rounded-lg transition-colors"
                  title="Recolher barra para modo compacto"
                >
                  <ChevronUp size={15} />
                </button>

                {/* Stop / End Session */}
                <button
                  onClick={() => stopRDP()}
                  className="text-xs text-red-200 hover:text-white font-medium flex items-center gap-1.5 px-3 py-1 rounded-lg bg-red-600/80 hover:bg-red-600 border border-red-500 shadow-md transition-colors ml-1"
                  title="Encerrar conexão remota imediatamente"
                >
                  <Square size={12} className="fill-current" />
                  <span>Encerrar</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Floating Real-Time Chat Drawer (Operador <-> Colaborador, persistente com histórico) */}
        {connected && chatOpen && (
          <div
            className="fixed bottom-4 right-4 z-[9995] w-80 max-w-[92vw] bg-[#0A1024]/95 backdrop-blur-md border border-blue-500/40 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
            onMouseDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-3.5 py-2.5 bg-[#0E2E9B]/40 border-b border-blue-500/25">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <MessageSquare size={14} className="text-sky-400" />
                <span>Chat com Colaborador</span>
                {chatMessages.length > 0 && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white/10 text-gray-200">{chatMessages.length}</span>
                )}
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setChatMinimized(v => !v)}
                  className="text-gray-300 hover:text-white p-1 rounded hover:bg-white/10"
                  title={chatMinimized ? 'Expandir chat' : 'Minimizar chat (mantém histórico)'}
                >
                  {chatMinimized ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
                <button
                  onClick={() => setChatOpen(false)}
                  className="text-gray-400 hover:text-white p-1 rounded hover:bg-white/10"
                  title="Ocultar janela (histórico preservado)"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
            {!chatMinimized && (
              <>
            <div className="p-3 space-y-2 max-h-64 overflow-y-auto text-xs">
              {chatMessages.length === 0 ? (
                <p className="text-gray-400 text-center py-6">
                  Envie uma mensagem para iniciar o chat persistente na tela do colaborador.
                </p>
              ) : (
                chatMessages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex flex-col ${m.from === 'operator' ? 'items-end' : 'items-start'}`}
                  >
                    <span className="text-[10px] text-gray-400 mb-0.5 px-1">
                      {m.sender} · {new Date(m.ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <div
                      className={`px-3 py-1.5 rounded-xl max-w-[85%] break-words ${
                        m.from === 'operator'
                          ? 'bg-[#0E2E9B] text-white'
                          : 'bg-gray-800 text-gray-100 border border-gray-700'
                      }`}
                    >
                      {m.text}
                    </div>
                  </div>
                ))
              )}
              <div ref={chatEndRef} />
            </div>
            <form onSubmit={sendChatMessage} className="p-2.5 border-t border-gray-800 flex items-center gap-2 bg-gray-950/70">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Digite uma mensagem..."
                maxLength={1000}
                className="flex-1 bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={chatSending || !chatInput.trim()}
                className="px-2.5 py-1.5 rounded-lg bg-[#00965E] hover:bg-emerald-600 text-white disabled:opacity-40 transition-colors"
                title="Enviar"
              >
                <Send size={13} />
              </button>
            </form>
              </>
            )}
          </div>
        )}

        {/* Custom cursor — AnyDesk style: transform GPU direto (0 re-renders React no mousemove!) */}
        {connected && inputEnabled && (
          <div
            ref={cursorElRef}
            style={{
              position: 'fixed', left: 0, top: 0,
              opacity: 0,
              willChange: 'transform',
              pointerEvents: 'none', zIndex: 9999,
            }}
            className="flex items-start select-none"
          >
            {laserMode ? (
              <svg width="28" height="28" viewBox="0 0 28 28" style={{ marginLeft: -14, marginTop: -14, filter: 'drop-shadow(0 0 6px rgba(239,68,68,0.85))' }}>
                <circle cx="14" cy="14" r="11" fill="none" stroke="#EF4444" strokeWidth="2.5" />
                <circle cx="14" cy="14" r="6" fill="none" stroke="#F59E0B" strokeWidth="1.8" />
                <circle cx="14" cy="14" r="2.5" fill="#FFFFFF" />
              </svg>
            ) : (
              <svg width="22" height="22" viewBox="0 0 22 22" style={{ filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.7))' }}>
                <path d="M2 1 L2 17 L6.5 13.2 L9.2 19.5 L11.8 18.4 L9.1 12.1 L15 12 Z"
                  fill="#0E2E9B" stroke="white" strokeWidth="1.4" strokeLinejoin="round"/>
              </svg>
            )}
            <div className={`ml-1 mt-3 px-2 py-0.5 bg-gray-950/90 backdrop-blur-sm border rounded-full shadow-lg flex items-center gap-1.5 text-[10px] text-white font-medium whitespace-nowrap ${laserMode ? 'border-red-500/70' : 'border-[#00965E]/70'}`}>
              <span className={`w-1.5 h-1.5 rounded-full animate-pulse ${laserMode ? 'bg-red-500' : 'bg-[#00965E]'}`} />
              <span>{operatorLabel}</span>
              <span className="text-gray-500">·</span>
              <span className={`text-[9px] font-semibold ${laserMode ? 'text-red-400' : 'text-emerald-400'}`}>{laserMode ? 'LASER' : 'Absoluto'}</span>
            </div>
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
            imageRendering: 'auto',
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
                <p className="text-gray-300 font-semibold">{statusMsg || 'Nenhuma sessão ativa'}</p>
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
