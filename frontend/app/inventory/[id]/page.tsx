'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Cpu, HardDrive, Monitor, Wifi, ChevronLeft, Shield, Package, Activity, Terminal, RotateCcw, User, Key, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import ConfirmDialog from '@/components/ConfirmDialog';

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

export default function InventoryPage() {
  const { id } = useParams();
  const [data, setData]   = useState<any>(null);
  const [restarting, setRestarting] = useState(false);
  const [showRestartConfirm, setShowRestartConfirm] = useState(false);

  const restartAgent = async () => {
    setShowRestartConfirm(false);
    setRestarting(true);
    try {
      await authFetch(`${API}/api/machines/${id}/restart`, { method: 'POST', body: '{}' });
    } finally {
      setTimeout(() => setRestarting(false), 5000);
    }
  };
  const [tab, setTab]     = useState<'overview'|'hardware'|'network'|'software'|'license'>('overview');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    authFetch(`${API}/api/machines/${id}`)
      .then(r => r.json())
      .then(d => { setData(d); setLoading(false); })
      .catch(() => setLoading(false));
  }, [id]);

  if (loading) return (
    <div className="flex items-center justify-center h-64 text-gray-500">
      <div className="text-center space-y-2">
        <div className="w-8 h-8 border-2 border-amber-400 border-t-transparent rounded-full animate-spin mx-auto"/>
        <p className="text-sm">Carregando inventário...</p>
      </div>
    </div>
  );
  if (!data) return <div className="text-red-400 p-8">Máquina não encontrada.</div>;

  const { machine, cpu, bios, baseboard, ram, disks, gpus, network, software, volumes = [] } = data;
  const license = (data as any)?.license as any;

  const parseIPs = (raw: any): string => {
    try {
      const arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return Array.isArray(arr) ? arr.filter(Boolean).join(' · ') : '';
    } catch { return ''; }
  };

  const gb = (mb: any) => mb ? `${(Number(mb) / 1024).toFixed(0)} GB` : '—';

  const TABS = [
    { key: 'overview',  label: 'Visão Geral',  icon: Activity },
    { key: 'hardware',  label: 'Hardware',      icon: Cpu },
    { key: 'network',   label: 'Rede',          icon: Wifi },
    { key: 'software',  label: `Software (${software?.length ?? 0})`, icon: Package },
    { key: 'license',   label: 'Licença Windows',  icon: Key },
  ] as const;

  return (
    <div className="w-full space-y-5">
      <div className="flex items-start gap-3">
        <Link href="/" className="mt-1 text-gray-600 hover:text-gray-300 transition-colors shrink-0">
          <ChevronLeft size={20}/>
        </Link>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-xl font-bold text-white truncate">{machine.hostname}</h1>
            <Link href={`/terminal/${id}`}
              className="flex items-center gap-1.5 px-3 py-1 bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-400 rounded-lg text-xs transition-colors">
              <Terminal size={12}/> Terminal
            </Link>
            <button onClick={() => setShowRestartConfirm(true)} disabled={restarting}
              className="flex items-center gap-1.5 px-3 py-1 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-400 rounded-lg text-xs transition-colors disabled:opacity-50">
              <RotateCcw size={12} className={restarting ? 'animate-spin' : ''}/> 
              {restarting ? 'Reiniciando...' : 'Reiniciar agente'}
            </button>
            <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium shrink-0 ${
              machine.status === 'online'
                ? 'bg-emerald-500/20 text-emerald-400'
                : 'bg-gray-700/50 text-gray-500'
            }`}>
              {machine.status === 'online' ? '● Online' : '○ Offline'}
            </span>
          </div>
          <p className="text-gray-500 text-sm mt-0.5">
            {machine.os_name} · {machine.os_version} ·{' '}
            {machine.last_seen ? new Date(machine.last_seen).toLocaleString('pt-BR') : ''}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label="CPU"       value={cpu?.name?.replace(/\(R\)|\(TM\)/gi,'').trim().split(' ').slice(0,3).join(' ')} sub={cpu?.cores ? `${cpu.cores}C / ${cpu.logical_cores}T` : ''} />
        <Stat label="Memória"   value={gb(machine.ram_total_mb)} sub={ram?.[0]?.memory_type ?? ''} />
        <Stat label="Armazen."  value={disks?.length ? `${disks.length} disco(s)` : '—'} sub={disks?.[0]?.media_type ?? ''} />
        <Stat label="Placa-mãe" value={baseboard?.product?.split(' ').slice(0,3).join(' ')} sub={baseboard?.manufacturer?.split(' ')?.[0] ?? ''} />
      </div>

      <div className="flex gap-1 border-b border-gray-800 overflow-x-auto">
        {TABS.map(({ key, label, icon: Icon }) => (
          <button key={key} onClick={() => setTab(key as any)}
            className={`flex items-center gap-1.5 px-4 py-2.5 text-sm whitespace-nowrap transition-colors border-b-2 -mb-px
              ${tab === key ? 'border-amber-400 text-amber-400 font-medium' : 'border-transparent text-gray-500 hover:text-gray-300'}`}>
            <Icon size={13}/>{label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card title="Sistema" icon={<Shield size={14}/>}>
            <Grid2>
              <Field label="Hostname"      value={machine.hostname}/>
              <Field label="Sistema Op."   value={machine.os_name?.replace('Microsoft ','')}/>
              <Field label="Versão"        value={machine.os_version}/>
              <Field label="Arquitetura"   value={machine.os_arch}/>
              <Field label="Placa-mãe"     value={baseboard?.product}/>
              <Field label="Fabricante MB" value={baseboard?.manufacturer}/>
              <Field label="BIOS"          value={bios?.version}/>
              <Field label="Serial BIOS"   value={bios?.serial_number || baseboard?.serial_number || 'N/D'}/>
              <Field label="Agente"        value={machine.agent_version}/>
              {machine.agent_update_target && (
                <div className="text-xs py-0.5 col-span-2 text-amber-400 flex items-center gap-1.5">
                  <RefreshCw size={11} className="animate-spin"/>
                  Atualizando para {machine.agent_update_target}…
                </div>
              )}
              <Field label="Usuário atual" value={machine.current_user || '— ninguém logado'} span/>
            </Grid2>
          </Card>
          <Card title="Processador" icon={<Cpu size={14}/>}>
            <Grid2>
              <Field label="Modelo"      value={cpu?.name} span/>
              <Field label="Fabricante"  value={cpu?.manufacturer}/>
              <Field label="Núcleos"     value={cpu?.cores ? `${cpu.cores} físicos / ${cpu.logical_cores} lógicos` : null}/>
              <Field label="Clock Máx"   value={cpu?.max_clock_mhz ? `${cpu.max_clock_mhz} MHz` : null}/>
              <Field label="Socket"      value={cpu?.socket}/>
              <Field label="Cache L2"    value={cpu?.l2_cache_mb ? `${Number(cpu.l2_cache_mb).toFixed(1)} MB` : null}/>
              <Field label="Cache L3"    value={cpu?.l3_cache_mb ? `${Number(cpu.l3_cache_mb).toFixed(1)} MB` : null}/>
            </Grid2>
          </Card>
          <Card title={`Memória RAM — ${gb(machine.ram_total_mb)} total`} icon={<HardDrive size={14}/>}>
            <div className="space-y-2">
              {ram?.map((slot: any, i: number) => (
                <div key={i} className="flex items-center justify-between bg-white/5 rounded-lg px-3 py-2 text-sm">
                  <div>
                    <span className="text-white font-medium text-xs">{(() => {
                          const m = slot.slot.match(/Controller(\d+)-Channel([^-]+)-DIMM(\d+)/i);
                          if (m) return `Slot ${parseInt(m[1])*2 + parseInt(m[3]) + 1}`;
                          return slot.slot.replace(/Controller\d+-Channel\w+-/i,'').replace(/^DIMM/,'Slot ');
                        })()}</span>
                    <span className="text-gray-500 text-xs ml-2">{slot.memory_type}</span>
                  </div>
                  <div className="text-right text-xs space-y-0.5">
                    <p className="text-amber-400">{slot.capacity_mb ? `${(Number(slot.capacity_mb)/1024).toFixed(0)} GB` : '—'}</p>
                    <p className="text-gray-500">{slot.speed_mhz ? `${slot.speed_mhz} MHz` : ''} {slot.manufacturer ? `· ${slot.manufacturer}` : ''}</p>
                  </div>
                </div>
              ))}
            </div>
          </Card>
          {/* Usuários — logins recentes */}
          {(() => {
            let logins: any[] = [];
            try { logins = typeof machine.last_logins === 'string' ? JSON.parse(machine.last_logins) : (machine.last_logins ?? []); } catch {}
            if (!logins.length) return null;
            return (
              <Card title="Logins recentes" icon={<User size={14}/>}>
                <div className="space-y-1.5 mt-1">
                  {logins.slice(0,5).map((l: any, i: number) => (
                    <div key={i} className="flex items-center justify-between bg-white/5 rounded-lg px-3 py-2 text-xs">
                      <div className="flex items-center gap-2">
                        <User size={11} className="text-gray-500"/>
                        <span className="text-gray-200 font-medium">{l.user}</span>
                        <span className={`px-1.5 py-0.5 rounded text-xs ${
                          l.type === 'interactive' ? 'bg-emerald-500/20 text-emerald-400' :
                          l.type === 'remote' ? 'bg-blue-500/20 text-blue-400' :
                          'bg-gray-700 text-gray-400'
                        }`}>{l.type}</span>
                      </div>
                      <span className="text-gray-500">{l.time ? new Date(l.time).toLocaleString('pt-BR') : ''}</span>
                    </div>
                  ))}
                </div>
              </Card>
            );
          })()}

                    <Card title={`Armazenamento — ${disks?.length ?? 0} disco(s)`} icon={<HardDrive size={14}/>}>
            <div className="space-y-2">
              {disks?.map((disk: any, i: number) => (
                <div key={i} className="bg-white/5 rounded-lg px-3 py-2 text-sm">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-white font-medium text-xs truncate flex-1">{disk.model}</span>
                    <span className={`ml-2 px-2 py-0.5 rounded text-xs shrink-0 ${
                      disk.media_type?.includes('NVMe') ? 'bg-purple-500/20 text-purple-400' :
                      disk.media_type?.includes('SSD')  ? 'bg-blue-500/20 text-blue-400' :
                      'bg-gray-700 text-gray-400'}`}>
                      {disk.media_type ?? '?'}
                    </span>
                  </div>
                  <div className="flex gap-4 text-xs text-gray-500">
                    <span>{disk.size_gb ? `${Number(disk.size_gb).toFixed(0)} GB` : '—'}</span>
                    <span>{disk.interface_type ?? ''}</span>
                    <span className={disk.health_status === 'Healthy' ? 'text-emerald-400' : 'text-amber-400'}>{disk.health_status ?? ''}</span>
                    {disk.temperature_c > 0 && <span>{disk.temperature_c}°C</span>}
                  </div>
                </div>
              ))}
            </div>
          </Card>

              {/* Volumes / Partições */}
          {(() => {
            const vols: any[] = volumes ?? [];
            if (!vols.length) return null;
            return (
              <Card title="Armazenamento — Partições" icon={<HardDrive size={14}/>}>
                <div className="space-y-2 mt-1">
                  {vols.map((v: any, i: number) => {
                    const usedPct = v.used_pct ?? 0;
                    const color = usedPct > 90 ? 'bg-red-500' : usedPct > 70 ? 'bg-amber-500' : 'bg-emerald-500';
                    return (
                      <div key={i} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-gray-300 font-medium">{v.device_id} {v.label && v.label !== v.device_id ? `— ${v.label}` : ''}</span>
                          <span className="text-gray-400">{v.used_gb?.toFixed(1)} GB / {v.size_gb?.toFixed(1)} GB ({usedPct.toFixed(0)}%)</span>
                        </div>
                        <div className="h-1.5 bg-gray-800 rounded-full overflow-hidden">
                          <div className={`h-full rounded-full ${color}`} style={{width: `${Math.min(usedPct,100)}%`}}/>
                        </div>
                        <div className="text-xs text-gray-600">{v.free_gb?.toFixed(1)} GB livre · {v.file_system}</div>
                      </div>
                    );
                  })}
                </div>
              </Card>
            );
          })()}
        </div>
      )}

          {tab === 'hardware' && (
        <div className="space-y-4">
          <Card title={`Placa de Vídeo — ${gpus?.length ?? 0}`} icon={<Monitor size={14}/>}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-1">
              {gpus?.map((gpu: any, i: number) => (
                <div key={i} className="bg-white/5 rounded-lg p-3 text-sm space-y-1">
                  <p className="text-white font-medium text-xs truncate">{gpu.name}</p>
                  <Grid2>
                    <Field label="VRAM"   value={gpu.vram_mb ? `${(Number(gpu.vram_mb)/1024).toFixed(1)} GB` : null}/>
                    <Field label="Driver" value={gpu.driver_version}/>
                  </Grid2>
                </div>
              ))}
            </div>
          </Card>
          <Card title="BIOS" icon={<Shield size={14}/>}>
            <Grid2>
              <Field label="Fabricante" value={bios?.manufacturer}/>
              <Field label="Versão"     value={bios?.version}/>
              <Field label="Serial BIOS"   value={bios?.serial_number || baseboard?.serial_number || 'N/D'}/>
              <Field label="Data"       value={bios?.release_date?.slice(0,8)}/>
            </Grid2>
          </Card>
          <Card title="Placa-mãe" icon={<Shield size={14}/>}>
            <Grid2>
              <Field label="Fabricante" value={baseboard?.manufacturer}/>
              <Field label="Produto"    value={baseboard?.product}/>
              <Field label="Versão"     value={baseboard?.version}/>
              <Field label="Serial"     value={baseboard?.serial_number}/>
            </Grid2>
          </Card>
          <Card title="RAM — Detalhes por Slot" icon={<HardDrive size={14}/>}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-1">
              {ram?.map((slot: any, i: number) => (
                <div key={i} className="bg-white/5 rounded-lg p-3 text-sm">
                  <p className="text-amber-400 font-medium text-xs mb-2">{(() => {
                          const m = slot.slot.match(/Controller(\d+)-Channel([^-]+)-DIMM(\d+)/i);
                          if (m) return `Slot ${parseInt(m[1])*2 + parseInt(m[3]) + 1}`;
                          return slot.slot.replace(/Controller\d+-Channel\w+-/i,'').replace(/^DIMM/,'Slot ');
                        })()} — {slot.memory_type}</p>
                  <Grid2>
                    <Field label="Capacidade"   value={slot.capacity_mb ? `${(Number(slot.capacity_mb)/1024).toFixed(0)} GB` : null}/>
                    <Field label="Vel. nominal" value={slot.speed_mhz ? `${slot.speed_mhz} MHz` : null}/>
                    <Field label="Vel. real"    value={slot.configured_mhz ? `${slot.configured_mhz} MHz` : null}/>
                    <Field label="Fabricante"   value={slot.manufacturer}/>
                    <Field label="Part Number"  value={slot.part_number}/>
                    <Field label="Voltagem"     value={slot.voltage_v ? `${Number(slot.voltage_v).toFixed(2)}V` : null}/>
                  </Grid2>
                </div>
              ))}
            </div>
          </Card>
          <Card title="Discos — Detalhes" icon={<HardDrive size={14}/>}>
            <div className="space-y-3 mt-1">
              {disks?.map((disk: any, i: number) => (
                <div key={i} className="bg-white/5 rounded-lg p-3 text-sm">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-white font-medium truncate flex-1">{disk.model}</span>
                    <span className={`px-2 py-0.5 rounded text-xs shrink-0 ${
                      disk.media_type?.includes('NVMe') ? 'bg-purple-500/20 text-purple-400' :
                      disk.media_type?.includes('SSD')  ? 'bg-blue-500/20 text-blue-400' :
                      'bg-gray-700 text-gray-400'}`}>
                      {disk.media_type ?? '?'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <Field label="Tamanho"       value={disk.size_gb ? `${Number(disk.size_gb).toFixed(0)} GB` : null}/>
                    <Field label="Interface"     value={disk.interface_type}/>
                    <Field label="Fabricante"    value={disk.manufacturer}/>
                    <Field label="Serial"        value={disk.serial_number}/>
                    <Field label="Saúde"         value={disk.health_status}/>
                    <Field label="Temperatura"   value={disk.temperature_c ? `${disk.temperature_c}°C` : null}/>
                    <Field label="Horas ligado"  value={disk.power_on_hours ? `${disk.power_on_hours}h` : null}/>
                    <Field label="Desgaste"      value={disk.wear_pct > 0 ? `${disk.wear_pct}%` : null}/>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {tab === 'network' && (
        <div className="space-y-3">
          {network?.map((nic: any, i: number) => (
            <Card key={i} title={nic.description ?? `Adaptador ${i+1}`} icon={<Wifi size={14}/>}>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-1">
                <Field label="MAC"          value={nic.mac_address}/>
                <Field label="Endereços IP" value={parseIPs(nic.ip_addresses)}/>
                <Field label="Gateway"      value={nic.gateway}/>
              </div>
            </Card>
          ))}
          {(!network || network.length === 0) && <p className="text-gray-500 text-sm">Nenhum adaptador encontrado.</p>}
        </div>
      )}


      {tab === 'license' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card title="Ativação Windows" icon={<Key size={14}/>}>
            {!license ? (
              <p className="text-gray-500 text-sm py-4 text-center">Instale o agente v2.45+ para ver dados de licença</p>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center gap-3 p-3 bg-gray-800/50 rounded-lg">
                  <div className={`w-3 h-3 rounded-full flex-shrink-0 ${
                    license.status_color === 'green' ? 'bg-emerald-400' :
                    license.status_color === 'yellow' ? 'bg-yellow-400' :
                    license.status_color === 'orange' ? 'bg-amber-400' : 'bg-red-400'
                  }`}/>
                  <div>
                    <p className={`text-sm font-semibold ${
                      license.status_color === 'green' ? 'text-emerald-400' :
                      license.status_color === 'yellow' ? 'text-yellow-400' :
                      license.status_color === 'orange' ? 'text-amber-400' : 'text-red-400'
                    }`}>{license.status_label ?? '—'}</p>
                    <p className="text-xs text-gray-500">Status atual de ativação</p>
                  </div>
                </div>
                <Grid2>
                  <Field label="Tipo de Ativação" value={license.activation_type ?? '—'}/>
                  <Field label="Família" value={license.license_family || '—'}/>
                  <Field label="Chave parcial" value={license.partial_key ? `·····-·····-·····-·····-${license.partial_key}` : '—'}/>
                  {license.grace_remaining_minutes > 0 && (
                    <Field label="Grace period" value={`${license.grace_remaining_days} dias restantes`}/>
                  )}
                </Grid2>
              </div>
            )}
          </Card>
          <Card title="Detalhes do Produto" icon={<Key size={14}/>}>
            {!license ? (
              <p className="text-gray-500 text-sm py-4 text-center">Sem dados</p>
            ) : (
              <Grid2>
                <Field label="Produto" value={license.product_name?.split(',')[0] ?? '—'} />
                <Field label="Canal" value={
                  license.product_name?.includes('VOLUME') ? 'Volume' :
                  license.product_name?.includes('OEM') ? 'OEM' :
                  license.product_name?.includes('RETAIL') ? 'Retail' : 'Desconhecido'
                }/>
                <Field label="Cód. Status WMI" value={String(license.license_status ?? '—')}/>
              </Grid2>
            )}
          </Card>
        </div>
      )}

      {tab === 'software' && (
        <Card title={`Software Instalado — ${software?.length ?? 0} programas`} icon={<Package size={14}/>}>
          <div className="mt-2 max-h-[600px] overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-gray-900">
                <tr className="text-gray-500 text-xs uppercase border-b border-gray-800">
                  <th className="text-left py-2 pr-4">Nome</th>
                  <th className="text-left py-2 pr-4">Versão</th>
                  <th className="text-left py-2">Fabricante</th>
                  <th className="text-right py-2">Tamanho</th>
                </tr>
              </thead>
              <tbody>
                {software?.map((sw: any, i: number) => (
                  <tr key={i} className="border-b border-gray-800/30 hover:bg-gray-800/30">
                    <td className="py-1.5 pr-4 text-gray-200 truncate max-w-[280px]">{sw.name}</td>
                    <td className="py-1.5 pr-4 text-gray-500 text-xs">{sw.version ?? '—'}</td>
                    <td className="py-1.5 text-gray-600 text-xs truncate max-w-[200px]">{sw.publisher ?? '—'}</td>
                    <td className="py-1.5 text-right text-gray-500 text-xs">{sw.size_kb > 0 ? sw.size_kb > 1024 ? `${(sw.size_kb/1024).toFixed(0)} MB` : `${sw.size_kb} KB` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <ConfirmDialog
        open={showRestartConfirm}
        title="Reiniciar agente"
        message="Reiniciar o serviço SpektrAgent nesta máquina?"
        danger={false}
        confirmLabel="Reiniciar"
        onConfirm={restartAgent}
        onCancel={() => setShowRestartConfirm(false)}
      />
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value?: string | null; sub?: string }) {
  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-3">
      <p className="text-gray-500 text-xs mb-1">{label}</p>
      <p className="text-white font-medium text-sm truncate">{value ?? '—'}</p>
      {sub && <p className="text-gray-600 text-xs mt-0.5">{sub}</p>}
    </div>
  );
}
function Card({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
      <div className="flex items-center gap-2 mb-3 text-sm font-medium text-gray-300">
        <span className="text-amber-400">{icon}</span>{title}
      </div>
      {children}
    </div>
  );
}
function Grid2({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-x-4 gap-y-1">{children}</div>;
}
function Field({ label, value, span }: { label: string; value?: string | number | null; span?: boolean }) {
  if (value === null || value === undefined || value === '') return null;
  return (
    <div className={`text-xs py-0.5 ${span ? 'col-span-2' : ''}`}>
      <span className="text-gray-600">{label}: </span>
      <span className="text-gray-200">{String(value)}</span>
    </div>
  );
}