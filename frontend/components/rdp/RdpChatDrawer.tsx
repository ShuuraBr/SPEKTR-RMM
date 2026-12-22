'use client';
import type { FormEvent, RefObject } from 'react';
import { ChevronDown, ChevronUp, MessageSquare, Send, X } from 'lucide-react';

export interface RdpChatMessage {
  id: string;
  from: 'operator' | 'remote';
  sender: string;
  text: string;
  ts: number;
}

interface RdpChatDrawerProps {
  chatMessages: RdpChatMessage[];
  chatMinimized: boolean;
  setChatMinimized: (fn: (v: boolean) => boolean) => void;
  setChatOpen: (v: boolean) => void;
  chatEndRef: RefObject<HTMLDivElement | null>;
  chatInput: string;
  setChatInput: (v: string) => void;
  chatSending: boolean;
  sendChatMessage: (e: FormEvent) => void;
}

export function RdpChatDrawer({
  chatMessages,
  chatMinimized,
  setChatMinimized,
  setChatOpen,
  chatEndRef,
  chatInput,
  setChatInput,
  chatSending,
  sendChatMessage,
}: RdpChatDrawerProps) {
  return (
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
            onClick={() => setChatMinimized((v) => !v)}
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
  );
}
