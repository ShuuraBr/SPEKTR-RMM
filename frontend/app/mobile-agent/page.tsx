'use client';
import { useEffect, useState, useCallback } from 'react';
import {
  Smartphone, BatteryCharging, Battery, Wifi, MapPin, RefreshCw,
  LifeBuoy, CheckCircle2, ShieldCheck, HardDrive, Download, LogOut, Send,
} from 'lucide-react';
import { SpektrLogo } from '@/components/SpektrLogo';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const STORAGE_KEY = 'spektr_mobile_agent_session';

interface MobileSession {
  device_id: string;
  device_token: string;
  device_name: string;
  owner_name: string;
  client_name: string;
  platform: 'android' | 'ios' | 'other';
}

function detectPlatform(): { platform: 'android' | 'ios' | 'other'; osVersion: string; model: string } {
  if (typeof navigator === 'undefined') return { platform: 'other', osVersion: '', model: '' };
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) {
    const mVer = ua.match(/Android\s+([\d.]+)/i);
    const mModel = ua.match(/;\s*([^;)]+)\s+Build\//i);
    return {
      platform: 'android',
      osVersion: mVer ? `Android ${mVer[1]}` : 'Android',
      model: mModel ? mModel[1].trim() : 'Android Smartphone',
    };
  }
  if (/iPhone|iPad|iPod/i.test(ua)) {
    const mVer = ua.match(/OS\s+([\d_]+)/i);
    return {
      platform: 'ios',
      osVersion: mVer ? `iOS ${mVer[1].replace(/_/g, '.')}` : 'iOS',
      model: /iPad/i.test(ua) ? 'Apple iPad' : 'Apple iPhone',
    };
  }
  return { platform: 'other', osVersion: navigator.platform || 'Web', model: 'Dispositivo Móvel' };
}

export default function MobileAgentPage() {
  const [session, setSession] = useState<MobileSession | null>(null);
  const [enrollToken, setEnrollToken] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [deviceName, setDeviceName] = useState('');
  const [enrolling, setEnrolling] = useState(false);
  const [error, setError] = useState('');

  // Telemetria local
  const [batteryPct, setBatteryPct] = useState<number | null>(null);
  const [batteryCharging, setBatteryCharging] = useState<boolean | null>(null);
  const [storageInfo, setStorageInfo] = useState<{ used: number; total: number } | null>(null);
  const [netType, setNetType] = useState<string>('');
  const [gpsEnabled, setGpsEnabled] = useState(false);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [lastSync, setLastSync] = useState<string>('');
  const [syncing, setSyncing] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<any>(null);

  // Formulário rápido de chamado TI
  const [showTicket, setShowTicket] = useState(false);
  const [tktSubject, setTktSubject] = useState('');
  const [tktDesc, setTktDesc] = useState('');
  const [tktPriority, setTktPriority] = useState<'normal' | 'high' | 'critical'>('normal');
  const [tktSending, setTktSending] = useState(false);
  const [tktNotice, setTktNotice] = useState('');

  useEffect(() => {
    const info = detectPlatform();
    setDeviceName(info.model);
    try {
      const qs = new URLSearchParams(window.location.search).get('enroll');
      if (qs) setEnrollToken(qs.toUpperCase());
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) setSession(JSON.parse(saved));
    } catch {}

    const onBeforeInstall = (e: any) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  const collectAndSendHeartbeat = useCallback(async (sess: MobileSession, withGps: boolean) => {
    setSyncing(true);
    try {
      let bPct: number | null = null;
      let bChg: boolean | null = null;
      try {
        if ((navigator as any).getBattery) {
          const bat = await (navigator as any).getBattery();
          bPct = Math.round((bat.level ?? 0) * 100);
          bChg = Boolean(bat.charging);
          setBatteryPct(bPct);
          setBatteryCharging(bChg);
        }
      } catch {}

      let sUsed: number | null = null;
      let sTotal: number | null = null;
      try {
        if (navigator.storage?.estimate) {
          const est = await navigator.storage.estimate();
          if (est.quota) {
            sUsed = Math.round(((est.usage ?? 0) / (1024 ** 3)) * 100) / 100;
            sTotal = Math.round((est.quota / (1024 ** 3)) * 100) / 100;
            setStorageInfo({ used: sUsed, total: sTotal });
          }
        }
      } catch {}

      let nType = '';
      try {
        const c = (navigator as any).connection;
        if (c) {
          nType = [c.type, c.effectiveType, c.downlink ? `${c.downlink}Mbps` : ''].filter(Boolean).join(' · ');
          setNetType(nType);
        }
      } catch {}

      let lat: number | null = coords?.lat ?? null;
      let lng: number | null = coords?.lng ?? null;
      if (withGps && navigator.geolocation) {
        await new Promise<void>((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              lat = Number(pos.coords.latitude.toFixed(6));
              lng = Number(pos.coords.longitude.toFixed(6));
              setCoords({ lat, lng });
              resolve();
            },
            () => resolve(),
            { enableHighAccuracy: true, timeout: 6000 }
          );
        });
      }

      const info = detectPlatform();
      const r = await fetch(`${API}/api/mobile/heartbeat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Mobile-Token': sess.device_token,
        },
        body: JSON.stringify({
          battery_pct: bPct,
          battery_charging: bChg,
          storage_used_gb: sUsed,
          storage_total_gb: sTotal,
          network_type: nType || undefined,
          latitude: lat,
          longitude: lng,
          os_version: info.osVersion,
          app_version: '1.0.0-pwa',
        }),
      });
      if (r.status === 401) {
        localStorage.removeItem(STORAGE_KEY);
        setSession(null);
        setError('Este aparelho foi desvinculado pelo administrador.');
        return;
      }
      if (r.ok) {
        setLastSync(new Date().toLocaleTimeString('pt-BR'));
      }
    } finally {
      setSyncing(false);
    }
  }, [coords]);

  useEffect(() => {
    if (!session) return;
    collectAndSendHeartbeat(session, gpsEnabled);
    const id = setInterval(() => collectAndSendHeartbeat(session, gpsEnabled), 60000);
    return () => clearInterval(id);
  }, [session, gpsEnabled, collectAndSendHeartbeat]);

  const handleEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!enrollToken.trim() || !ownerName.trim() || !deviceName.trim()) return;
    setEnrolling(true);
    try {
      const info = detectPlatform();
      const r = await fetch(`${API}/api/mobile/enroll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enroll_token: enrollToken.trim().toUpperCase(),
          device_name: deviceName.trim(),
          owner_name: ownerName.trim(),
          platform: info.platform,
          os_version: info.osVersion,
          device_model: info.model,
          app_version: '1.0.0-pwa',
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.device_token) {
        setError(d.error || 'Falha no pareamento.');
        setEnrolling(false);
        return;
      }
      const nextSess: MobileSession = {
        device_id: d.device_id,
        device_token: d.device_token,
        device_name: deviceName.trim(),
        owner_name: ownerName.trim(),
        client_name: d.client_name || 'Spektr RMM',
        platform: info.platform,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(nextSess));
      setSession(nextSess);
    } catch {
      setError('Sem conexão com a API Spektr.');
    } finally {
      setEnrolling(false);
    }
  };

  const sendMobileTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || !tktSubject.trim()) return;
    setTktSending(true);
    setTktNotice('');
    try {
      const r = await fetch(`${API}/api/mobile/ticket`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Mobile-Token': session.device_token,
        },
        body: JSON.stringify({ subject: tktSubject.trim(), description: tktDesc.trim(), priority: tktPriority }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok) {
        setTktNotice(`Chamado ${d.ticket_number} aberto com sucesso! A equipe de TI já foi notificada.`);
        setTktSubject('');
        setTktDesc('');
        setShowTicket(false);
      } else {
        setTktNotice(d.error || 'Erro ao abrir chamado.');
      }
    } finally {
      setTktSending(false);
    }
  };

  const unlinkDevice = () => {
    if (!confirm('Desconectar este aparelho do Spektr RMM?')) return;
    localStorage.removeItem(STORAGE_KEY);
    setSession(null);
  };

  return (
    <div className="min-h-screen bg-[#050810] text-white flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center">
          <SpektrLogo variant="hero" subtitle="Mobile Agent · Android & iOS" />
        </div>

        {!session ? (
          <form onSubmit={handleEnroll} className="bg-[#000928] border border-blue-500/30 rounded-2xl p-5 space-y-3.5 shadow-2xl">
            <h1 className="text-base font-bold flex items-center gap-2">
              <Smartphone size={18} className="text-[#00965E]" /> Parear Celular Corporativo
            </h1>
            <p className="text-xs text-gray-400">
              Preencha seu nome e confirme o código do QR Code gerado pelo TI para ativar o monitoramento.
            </p>
            <div>
              <label className="text-[11px] text-gray-400 block mb-1">Código de Pareamento (QR Code) *</label>
              <input
                required
                value={enrollToken}
                onChange={e => setEnrollToken(e.target.value.toUpperCase())}
                placeholder="Ex: A1B2C3D4E5F6"
                className="w-full bg-gray-950 border border-gray-700 rounded-xl px-3 py-2.5 text-sm font-mono uppercase tracking-wider text-amber-300"
              />
            </div>
            <div>
              <label className="text-[11px] text-gray-400 block mb-1">Seu Nome (Colaborador) *</label>
              <input
                required
                value={ownerName}
                onChange={e => setOwnerName(e.target.value)}
                placeholder="Ex: João Silva - Vendas"
                className="w-full bg-gray-950 border border-gray-700 rounded-xl px-3 py-2.5 text-sm text-white"
              />
            </div>
            <div>
              <label className="text-[11px] text-gray-400 block mb-1">Identificação do Aparelho *</label>
              <input
                required
                value={deviceName}
                onChange={e => setDeviceName(e.target.value)}
                placeholder="Ex: Galaxy A55 - Equipe Campo"
                className="w-full bg-gray-950 border border-gray-700 rounded-xl px-3 py-2.5 text-sm text-white"
              />
            </div>
            {error && <div className="bg-red-500/15 border border-red-500/30 rounded-xl px-3 py-2 text-xs text-red-300">{error}</div>}
            <button
              type="submit"
              disabled={enrolling}
              className="w-full py-3 rounded-xl bg-[#00965E] hover:bg-emerald-600 text-white font-bold text-sm disabled:opacity-50"
            >
              {enrolling ? 'Pareando...' : 'Ativar Spektr Mobile Agent'}
            </button>
          </form>
        ) : (
          <div className="bg-[#000928] border border-[#00965E]/40 rounded-2xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="inline-flex items-center gap-1.5 text-[11px] text-emerald-400 font-semibold">
                  <CheckCircle2 size={13} /> Conectado · {session.client_name}
                </div>
                <h2 className="text-lg font-bold text-white mt-0.5">{session.device_name}</h2>
                <p className="text-xs text-gray-400">{session.owner_name}</p>
              </div>
              <button onClick={unlinkDevice} title="Desvincular" className="p-2 text-gray-500 hover:text-red-400">
                <LogOut size={16} />
              </button>
            </div>

            {/* Cards de telemetria */}
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="bg-gray-950/80 border border-gray-800 rounded-xl p-3">
                <div className="flex items-center gap-1.5 text-gray-400 text-[11px]">
                  {batteryCharging ? <BatteryCharging size={14} className="text-emerald-400" /> : <Battery size={14} className="text-amber-400" />}
                  Bateria
                </div>
                <div className="text-lg font-bold mt-1">{batteryPct !== null ? `${batteryPct}%` : 'iOS/N/D'}</div>
              </div>
              <div className="bg-gray-950/80 border border-gray-800 rounded-xl p-3">
                <div className="flex items-center gap-1.5 text-gray-400 text-[11px]"><Wifi size={14} className="text-blue-400" /> Rede</div>
                <div className="text-xs font-semibold mt-1.5 truncate">{netType || 'Conectado'}</div>
              </div>
              <div className="bg-gray-950/80 border border-gray-800 rounded-xl p-3">
                <div className="flex items-center gap-1.5 text-gray-400 text-[11px]"><HardDrive size={14} className="text-purple-400" /> Storage Web</div>
                <div className="text-xs font-semibold mt-1.5">
                  {storageInfo ? `${storageInfo.used} / ${storageInfo.total} GB` : 'OK'}
                </div>
              </div>
              <div className="bg-gray-950/80 border border-gray-800 rounded-xl p-3">
                <div className="flex items-center gap-1.5 text-gray-400 text-[11px]"><MapPin size={14} className="text-emerald-400" /> GPS</div>
                <button
                  type="button"
                  onClick={() => setGpsEnabled(v => !v)}
                  className={`mt-1 text-[11px] font-semibold px-2 py-0.5 rounded-full ${gpsEnabled ? 'bg-[#00965E]/25 text-emerald-300' : 'bg-gray-800 text-gray-400'}`}
                >
                  {gpsEnabled ? (coords ? 'Ativo ✓' : 'Obtendo...') : 'Ativar GPS'}
                </button>
              </div>
            </div>

            {tktNotice && (
              <div className="bg-emerald-500/15 border border-emerald-500/30 rounded-xl px-3 py-2 text-xs text-emerald-300">
                {tktNotice}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <button
                onClick={() => collectAndSendHeartbeat(session, gpsEnabled)}
                disabled={syncing}
                className="py-2.5 rounded-xl bg-[#0E2E9B] hover:bg-blue-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <RefreshCw size={13} className={syncing ? 'animate-spin' : ''} />
                {syncing ? 'Enviando...' : 'Sincronizar'}
              </button>
              <button
                onClick={() => setShowTicket(v => !v)}
                className="py-2.5 rounded-xl bg-[#00965E] hover:bg-emerald-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <LifeBuoy size={13} /> Pedir Suporte TI
              </button>
            </div>

            {showTicket && (
              <form onSubmit={sendMobileTicket} className="bg-gray-950 border border-gray-800 rounded-xl p-3.5 space-y-2.5 text-xs">
                <input
                  required
                  value={tktSubject}
                  onChange={e => setTktSubject(e.target.value)}
                  placeholder="Assunto do chamado *"
                  className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white"
                />
                <select
                  value={tktPriority}
                  onChange={e => setTktPriority(e.target.value as any)}
                  className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white"
                >
                  <option value="normal">Urgência: Normal</option>
                  <option value="high">Urgência: Alta</option>
                  <option value="critical">Urgência: Crítica</option>
                </select>
                <textarea
                  rows={2}
                  value={tktDesc}
                  onChange={e => setTktDesc(e.target.value)}
                  placeholder="Descreva o problema..."
                  className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white"
                />
                <button
                  type="submit"
                  disabled={tktSending}
                  className="w-full py-2 rounded-lg bg-[#00965E] text-white font-bold flex items-center justify-center gap-1.5"
                >
                  <Send size={12} /> {tktSending ? 'Enviando...' : 'Enviar Chamado'}
                </button>
              </form>
            )}

            {installPrompt && (
              <button
                onClick={() => { installPrompt.prompt(); setInstallPrompt(null); }}
                className="w-full py-2 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-300 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Download size={13} /> Instalar App na Tela Inicial
              </button>
            )}

            <div className="text-[11px] text-gray-500 flex items-center justify-between pt-2 border-t border-gray-800">
              <span className="flex items-center gap-1"><ShieldCheck size={12} className="text-[#00965E]" /> LGPD Seguro</span>
              <span>{lastSync ? `Último sync: ${lastSync}` : 'Aguardando...'}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
