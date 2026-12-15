'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Smartphone, QrCode, RefreshCw, Battery, BatteryCharging, MapPin,
  Wifi, Trash2, Pencil, Check, X, Copy, ExternalLink, HardDrive, MonitorPlay, Download,
} from 'lucide-react';
import { authFetch } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

interface MobileDevice {
  id: string;
  device_name: string;
  owner_name: string;
  platform: 'android' | 'ios' | 'other';
  os_version: string | null;
  device_model: string | null;
  status: 'online' | 'offline';
  remote_ready?: boolean;
  control_ready?: boolean;
  battery_pct: number | null;
  battery_charging: boolean | null;
  storage_used_gb: number | null;
  storage_total_gb: number | null;
  network_type: string | null;
  ip_address: string | null;
  latitude: number | null;
  longitude: number | null;
  app_version: string | null;
  last_seen: string | null;
}

interface EnrollModalData {
  token: string;
  enroll_url: string;
  qr_data_url: string;
  expires_at: string;
  max_uses: number;
}

export default function MobileFleetPage() {
  const { t } = useI18n();
  const [devices, setDevices] = useState<MobileDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [qrModal, setQrModal] = useState<EnrollModalData | null>(null);
  const [generatingQr, setGeneratingQr] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editOwner, setEditOwner] = useState('');

  const flash = (ok: boolean, text: string) => {
    setNotice({ ok, text });
    setTimeout(() => setNotice(prev => (prev?.text === text ? null : prev)), 5000);
  };

  const loadDevices = async () => {
    setLoading(true);
    try {
      const r = await authFetch(`${API}/api/mobile/devices`);
      const d = await r.json().catch(() => []);
      setDevices(Array.isArray(d) ? d : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDevices();
    const timer = setInterval(loadDevices, 20000);
    return () => clearInterval(timer);
  }, []);

  const openQrEnrollment = async () => {
    setGeneratingQr(true);
    try {
      const r = await authFetch(`${API}/api/mobile/enroll-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: 'Pareamento Painel', max_uses: 10 }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.qr_data_url) {
        setQrModal(d);
      } else {
        flash(false, d.error || 'Erro ao gerar QR Code.');
      }
    } finally {
      setGeneratingQr(false);
    }
  };

  const copyText = (txt: string, label: string) => {
    navigator.clipboard?.writeText(txt).then(() => flash(true, `${label} copiado!`));
  };

  const saveEdit = async (dev: MobileDevice) => {
    const r = await authFetch(`${API}/api/mobile/devices/${dev.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ device_name: editName.trim(), owner_name: editOwner.trim() }),
    });
    if (r.ok) {
      setDevices(prev => prev.map(x => (x.id === dev.id ? { ...x, device_name: editName.trim() || x.device_name, owner_name: editOwner.trim() || x.owner_name } : x)));
      setEditingId(null);
      flash(true, 'Aparelho atualizado.');
    }
  };

  const removeDevice = async (dev: MobileDevice) => {
    if (!confirm(`Desvincular o celular "${dev.device_name}" (${dev.owner_name})?`)) return;
    const r = await authFetch(`${API}/api/mobile/devices/${dev.id}`, { method: 'DELETE' });
    if (r.ok) {
      setDevices(prev => prev.filter(x => x.id !== dev.id));
      flash(true, `"${dev.device_name}" desvinculado.`);
    }
  };

  const onlineCount = devices.filter(d => d.status === 'online').length;
  const androidCount = devices.filter(d => d.platform === 'android').length;
  const iosCount = devices.filter(d => d.platform === 'ios').length;
  const lowBatCount = devices.filter(d => typeof d.battery_pct === 'number' && d.battery_pct <= 20).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2.5">
            <Smartphone size={22} className="text-[#00965E]" />
            {t('mobile.title', 'Celulares & Dispositivos Móveis (Android / iOS)')}
          </h1>
          <p className="text-xs text-gray-400 mt-1">
            Pareie smartphones corporativos via QR Code em 5 segundos — bateria, rede, GPS, armazenamento e abertura de chamados TI.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <a
            href={`${API}/api/mobile/apk`}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0E2E9B] hover:bg-blue-700 text-white text-xs font-semibold"
          >
            <Download size={13} /> Baixar APK Android
          </a>
          <button
            onClick={openQrEnrollment}
            disabled={generatingQr}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#00965E] hover:bg-emerald-600 text-white text-xs font-semibold disabled:opacity-50"
          >
            <QrCode size={14} /> {generatingQr ? 'Gerando...' : 'Parear Celular (QR Code)'}
          </button>
          <button
            onClick={loadDevices}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-200 text-xs"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Atualizar
          </button>
        </div>
      </div>

      {notice && (
        <div className={`flex items-center justify-between px-4 py-2.5 rounded-xl border text-xs ${notice.ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-red-500/10 border-red-500/30 text-red-300'}`}>
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)}><X size={14} /></button>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#000928]/80 border border-gray-800 rounded-xl p-4">
          <p className="text-[11px] text-gray-500 uppercase">Total Pareados</p>
          <p className="text-3xl font-bold text-white mt-1">{devices.length}</p>
        </div>
        <div className="bg-[#000928]/80 border border-gray-800 rounded-xl p-4">
          <p className="text-[11px] text-gray-500 uppercase">Online (≤5 min)</p>
          <p className="text-3xl font-bold text-[#00965E] mt-1">{onlineCount}</p>
        </div>
        <div className="bg-[#000928]/80 border border-gray-800 rounded-xl p-4">
          <p className="text-[11px] text-gray-500 uppercase">Android / iOS</p>
          <p className="text-3xl font-bold text-blue-400 mt-1">{androidCount} / {iosCount}</p>
        </div>
        <div className="bg-[#000928]/80 border border-gray-800 rounded-xl p-4">
          <p className="text-[11px] text-gray-500 uppercase">Bateria Baixa (≤20%)</p>
          <p className="text-3xl font-bold text-amber-400 mt-1">{lowBatCount}</p>
        </div>
      </div>

      {loading && devices.length === 0 ? (
        <div className="bg-[#000928]/80 border border-gray-800 rounded-2xl p-10 text-center text-gray-500 text-sm">
          Carregando dispositivos móveis...
        </div>
      ) : devices.length === 0 ? (
        <div className="bg-[#000928]/80 border border-gray-800 rounded-2xl p-12 text-center space-y-3">
          <Smartphone size={36} className="mx-auto text-[#0E2E9B]" />
          <p className="text-white font-semibold">Nenhum celular corporativo pareado ainda</p>
          <p className="text-gray-400 text-xs max-w-md mx-auto">
            Clique em <strong>Parear Celular (QR Code)</strong> e aponte a câmera de qualquer Android ou iPhone para ativar o Spektr Mobile Agent na hora.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {devices.map(dev => (
            <div key={dev.id} className="bg-[#000928]/90 border border-gray-800 hover:border-blue-500/40 rounded-2xl p-4 space-y-3 transition-colors">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  {editingId === dev.id ? (
                    <div className="space-y-1.5">
                      <input
                        value={editName}
                        onChange={e => setEditName(e.target.value)}
                        placeholder="Nome do aparelho"
                        className="w-full bg-gray-950 border border-blue-500/60 rounded px-2 py-1 text-xs text-white"
                      />
                      <div className="flex items-center gap-1">
                        <input
                          value={editOwner}
                          onChange={e => setEditOwner(e.target.value)}
                          placeholder="Colaborador"
                          className="flex-1 bg-gray-950 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200"
                        />
                        <button onClick={() => saveEdit(dev)} className="p-1 text-emerald-400"><Check size={14} /></button>
                        <button onClick={() => setEditingId(null)} className="p-1 text-gray-400"><X size={14} /></button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-1.5">
                        <h3 className="text-sm font-bold text-white truncate">{dev.device_name}</h3>
                        <button
                          onClick={() => { setEditingId(dev.id); setEditName(dev.device_name); setEditOwner(dev.owner_name); }}
                          className="p-0.5 text-gray-500 hover:text-amber-400"
                          title="Renomear aparelho"
                        >
                          <Pencil size={12} />
                        </button>
                      </div>
                      <p className="text-xs text-gray-400 truncate">{dev.owner_name} · {dev.os_version || dev.platform.toUpperCase()}</p>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${dev.status === 'online' ? 'bg-[#00965E]/20 text-emerald-300' : 'bg-gray-800 text-gray-400'}`}>
                    {dev.status === 'online' ? 'Online' : 'Offline'}
                  </span>
                  <button onClick={() => removeDevice(dev)} className="p-1 text-gray-500 hover:text-red-400" title="Desvincular">
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>

              {/* Bateria */}
              {typeof dev.battery_pct === 'number' && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-gray-400 flex items-center gap-1">
                      {dev.battery_charging ? <BatteryCharging size={12} className="text-emerald-400" /> : <Battery size={12} className="text-amber-400" />}
                      Bateria {dev.battery_charging ? '(Carregando)' : ''}
                    </span>
                    <span className={`font-mono font-bold ${dev.battery_pct <= 20 ? 'text-red-400' : 'text-white'}`}>{dev.battery_pct}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-gray-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${dev.battery_pct <= 20 ? 'bg-red-500' : dev.battery_pct <= 50 ? 'bg-amber-400' : 'bg-[#00965E]'}`}
                      style={{ width: `${Math.max(4, dev.battery_pct)}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 text-[11px] text-gray-300">
                <div className="bg-gray-950/70 border border-gray-800 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5 truncate">
                  <Wifi size={11} className="text-blue-400 shrink-0" />
                  <span className="truncate">{dev.network_type || dev.ip_address || '—'}</span>
                </div>
                <div className="bg-gray-950/70 border border-gray-800 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5 truncate">
                  <HardDrive size={11} className="text-purple-400 shrink-0" />
                  <span className="truncate">
                    {dev.storage_total_gb ? `${dev.storage_used_gb ?? 0}/${dev.storage_total_gb} GB` : dev.platform.toUpperCase()}
                  </span>
                </div>
              </div>

              {dev.latitude !== null && dev.longitude !== null && (
                <a
                  href={`https://www.google.com/maps?q=${dev.latitude},${dev.longitude}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#0E2E9B]/20 border border-blue-500/30 text-blue-300 hover:text-white text-[11px]"
                >
                  <span className="flex items-center gap-1.5 font-mono">
                    <MapPin size={12} className="text-[#00965E]" />
                    {dev.latitude.toFixed(4)}, {dev.longitude.toFixed(4)}
                  </span>
                  <ExternalLink size={11} />
                </a>
              )}

              {dev.platform === 'android' && (
                <Link
                  href={`/mobile/remote/${encodeURIComponent(dev.id)}`}
                  className={`flex items-center justify-center gap-1.5 w-full py-2 rounded-lg text-xs font-semibold transition-colors ${
                    dev.remote_ready
                      ? 'bg-[#00965E] hover:bg-emerald-600 text-white'
                      : 'bg-[#0E2E9B]/30 hover:bg-[#0E2E9B]/50 border border-blue-500/40 text-blue-200'
                  }`}
                >
                  <MonitorPlay size={13} />
                  {dev.remote_ready ? 'Controlar Tela Agora (Online)' : 'Abrir Controle Remoto Android'}
                </Link>
              )}

              <div className="pt-1 border-t border-gray-800/70 flex items-center justify-between text-[10px] text-gray-500">
                <span>{dev.platform === 'ios' ? '🍎 iOS' : dev.platform === 'android' ? '🤖 Android' : '📱 Mobile'} · {dev.device_model || 'PWA'}</span>
                <span>{dev.last_seen ? new Date(dev.last_seen).toLocaleTimeString('pt-BR') : '—'}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal QR Code de Pareamento */}
      {qrModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4" onClick={() => setQrModal(null)}>
          <div className="bg-[#000928] border border-blue-500/40 rounded-2xl p-6 w-full max-w-sm space-y-4 text-center" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-white font-bold text-base flex items-center gap-2">
                <QrCode size={18} className="text-[#00965E]" /> Parear Celular Android / iOS
              </h2>
              <button onClick={() => setQrModal(null)} className="text-gray-400 hover:text-white"><X size={16} /></button>
            </div>
            <p className="text-xs text-gray-400">
              Aponte a câmera do celular para o QR Code abaixo ou envie o link via WhatsApp. Expira em 15 minutos (até {qrModal.max_uses} aparelhos).
            </p>
            <div className="bg-white p-3 rounded-2xl inline-block mx-auto shadow-lg">
              <img src={qrModal.qr_data_url} alt="QR Code Spektr Mobile" className="w-56 h-56" />
            </div>
            <div className="bg-gray-950 border border-gray-800 rounded-xl p-2.5 flex items-center justify-between gap-2 text-xs">
              <span className="font-mono text-amber-300 font-bold tracking-widest">{qrModal.token}</span>
              <button onClick={() => copyText(qrModal.token, 'Código')} className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-200 flex items-center gap-1">
                <Copy size={11} /> Código
              </button>
            </div>
            <button
              onClick={() => copyText(qrModal.enroll_url, 'Link de pareamento')}
              className="w-full py-2.5 rounded-xl bg-[#0E2E9B] hover:bg-blue-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Copy size={13} /> Copiar Link Direto (PWA / iOS / Android)
            </button>
            <a
              href={`${API}/api/mobile/apk`}
              className="w-full py-2.5 rounded-xl bg-[#00965E] hover:bg-emerald-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Download size={13} /> Baixar APK Android (Controle Remoto)
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
