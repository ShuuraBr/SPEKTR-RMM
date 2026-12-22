'use client';
import type { ChangeEvent, PointerEvent, RefObject } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  ClipboardPaste,
  Command,
  Crosshair,
  GripHorizontal,
  Lock,
  Maximize2,
  MessageSquare,
  Minimize2,
  Monitor,
  ShieldAlert,
  Square,
  Unlock,
  Upload,
  Video,
  X,
} from 'lucide-react';

export interface RdpMonitorInfo {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
  name: string;
}

interface RdpFloatingToolbarProps {
  toolbarRef: RefObject<HTMLDivElement | null>;
  fileInputRef: RefObject<HTMLInputElement | null>;
  toolbarPos: { x: number; y: number } | null;
  isDragging: boolean;
  toolbarMinimized: boolean;
  setToolbarMinimized: (v: boolean) => void;
  handlePointerDown: (e: PointerEvent) => void;
  handlePointerMove: (e: PointerEvent) => void;
  handlePointerUp: (e: PointerEvent) => void;
  fps: number;
  frameW: number;
  frameH: number;
  bandwidthKBs: number;
  captureEngine: 'dxgi' | 'gdi' | 'sse';
  sendCtrlAltDel: () => void;
  inputEnabled: boolean;
  setInputEnabled: (fn: (v: boolean) => boolean) => void;
  qualityPreset: 'hd' | 'balanced' | 'fast';
  applyQualityPreset: (preset: 'hd' | 'balanced' | 'fast') => void;
  monitors: RdpMonitorInfo[];
  activeMonitor: number;
  switchMonitor: (idx: number) => void;
  copyFromRemote: () => void;
  pasteToRemote: () => void;
  handleFileSelected: (e: ChangeEvent<HTMLInputElement>) => void;
  uploadingFile: boolean;
  chatOpen: boolean;
  setChatOpen: (fn: (v: boolean) => boolean) => void;
  chatUnread: number;
  laserMode: boolean;
  toggleLaser: () => void;
  curtainEnabled: boolean;
  toggleCurtain: () => void;
  recording: boolean;
  recordSeconds: number;
  toggleRecording: () => void;
  fullscreen: boolean;
  toggleFullscreen: () => void;
  stopRDP: () => void;
}

export function RdpFloatingToolbar({
  toolbarRef,
  fileInputRef,
  toolbarPos,
  isDragging,
  toolbarMinimized,
  setToolbarMinimized,
  handlePointerDown,
  handlePointerMove,
  handlePointerUp,
  fps,
  frameW,
  frameH,
  bandwidthKBs,
  captureEngine,
  sendCtrlAltDel,
  inputEnabled,
  setInputEnabled,
  qualityPreset,
  applyQualityPreset,
  monitors,
  activeMonitor,
  switchMonitor,
  copyFromRemote,
  pasteToRemote,
  handleFileSelected,
  uploadingFile,
  chatOpen,
  setChatOpen,
  chatUnread,
  laserMode,
  toggleLaser,
  curtainEnabled,
  toggleCurtain,
  recording,
  recordSeconds,
  toggleRecording,
  fullscreen,
  toggleFullscreen,
  stopRDP,
}: RdpFloatingToolbarProps) {
  return (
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
        <div className="flex items-center gap-2 px-3 py-1.5 bg-gray-950/95 backdrop-blur-md border border-gray-700/90 rounded-2xl shadow-2xl flex-wrap">
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className="cursor-grab text-gray-400 hover:text-gray-200 px-1 py-1 flex items-center active:cursor-grabbing border-r border-gray-800 pr-2 mr-0.5"
            title="Clique e arraste para posicionar a barra"
          >
            <GripHorizontal size={16} />
          </div>

          <span className="text-emerald-400 text-xs font-semibold flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20" title="Taxa de quadros, resolução, banda real e motor de captura">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            {fps} fps · {frameW}x{frameH} · {bandwidthKBs} KB/s
            <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-200 uppercase">
              {captureEngine === 'dxgi' ? 'WS·DXGI' : captureEngine === 'gdi' ? 'WS·GDI' : 'SSE'}
            </span>
          </span>

          <span className="text-blue-400 text-xs font-medium flex items-center gap-1 px-2 py-0.5 rounded bg-blue-500/10 border border-blue-500/20" title="Modo AnyDesk: quando o usuário local solta o mouse, você assume o controle absoluto">
            <span>👑 Modo Absoluto</span>
          </span>

          <span className="text-gray-700">|</span>

          <button
            onClick={sendCtrlAltDel}
            className="text-xs text-gray-300 hover:text-white flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gray-900 hover:bg-gray-800 border border-gray-700 transition-colors"
            title="Enviar combinação Ctrl + Alt + Del para a máquina remota"
          >
            <Command size={12} className="text-indigo-400" />
            <span>Ctrl+Alt+Del</span>
          </button>

          <button
            onClick={() => setInputEnabled((v) => !v)}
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

          {monitors.length > 1 && (
            <>
              <span className="text-gray-700">|</span>
              <div className="flex items-center gap-1">
                {monitors.map((m) => (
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

          <span className="text-gray-700">|</span>
          <input ref={fileInputRef} type="file" className="hidden" onChange={handleFileSelected} />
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
            onClick={() => setChatOpen((v) => !v)}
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

          <span className="text-gray-700">|</span>
          <button
            onClick={toggleFullscreen}
            className="text-xs text-amber-300 hover:text-white flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 transition-colors"
            title={fullscreen ? 'Sair da tela cheia (ESC)' : 'Expandir para tela cheia'}
          >
            {fullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
            <span>{fullscreen ? 'Sair tela cheia' : 'Tela cheia'}</span>
          </button>

          <span className="text-gray-700">|</span>
          <button
            onClick={() => setToolbarMinimized(true)}
            className="text-xs text-gray-400 hover:text-gray-200 p-1 hover:bg-gray-800 rounded-lg transition-colors"
            title="Recolher barra para modo compacto"
          >
            <ChevronUp size={15} />
          </button>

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
  );
}
