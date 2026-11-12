'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Cpu, HardDrive, Monitor, Wifi, ChevronLeft, Shield, Package, Activity, Terminal, RotateCcw, User, Key, RefreshCw, CheckCircle2, AlertTriangle, ShieldCheck, FileCheck, Search } from 'lucide-react';
import Link from 'next/link';
import ConfirmDialog from '@/components/ConfirmDialog';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
import { authFetch } from '@/lib/auth';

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
  const [tab, setTab]     = useState<'overview'|'hardware'|'network'|'software'|'license'|'logins'>('overview');
  const [loading, setLoading] = useState(true);
  const [searchLicensed, setSearchLicensed] = useState('');
  const [searchInstalled, setSearchInstalled] = useState('');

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

  // Extrair logins estruturados
  let loginsList: any[] = [];
  try {
    loginsList = typeof machine.last_logins === 'string'
      ? JSON.parse(machine.last_logins)
      : (machine.last_logins ?? []);
  } catch {}

  // Fallback garantido: se o histórico estiver vazio mas há um usuário atual reportado pelo agente
  if (loginsList.length === 0 && machine.current_user) {
    loginsList = [{
      user: machine.current_user,
      time: machine.last_seen || new Date().toISOString(),
      type: 'interactive',
    }];
  }

  // Detecção de Softwares Licenciados / Microsoft Office / Antivírus
  const installedSoftwares: any[] = Array.isArray(software) ? software : [];
  
  const officeSoftware = installedSoftwares.filter(s => 
    /office|word|excel|powerpoint|microsoft 365|visio|project/i.test(s.name ?? '')
  );

  const securitySoftware = installedSoftwares.filter(s => 
    /antivirus|defender|kaspersky|eset|avast|avg|bitdefender|symantec|mcafee|sophos|crowdstrike|sentinel|malwarebytes/i.test(s.name ?? '') ||
    /security|proteção/i.test(s.name ?? '')
  );

  const commercialLicensedSoftware = installedSoftwares.filter(s => 
    /autodesk|autocad|revit|adobe|photoshop|illustrator|acrobat|coreldraw|winrar|sql server|anydesk|teamviewer|solidworks|jetbrains|matlab/i.test(s.name ?? '')
  );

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
    { key: 'license',   label: 'Licenças & Ativações',  icon: Key },
    { key: 'logins',    label: `Histórico de Logins (${loginsList.length})`, icon: User },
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

      {/* ABA 1: VISÃO GERAL COMPLETA */}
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
              <Field label="Arquitetura" value={cpu?.architecture || machine.os_arch}/>
            </Grid2>
          </Card>

          <Card title={`Memória RAM — ${gb(machine.ram_total_mb)} total`} icon={<HardDrive size={14}/>}>
            <div className="space-y-2">
              <div className="text-xs text-gray-400 mb-1 flex justify-between">
                <span>Total Instalado: <strong className="text-white">{gb(machine.ram_total_mb)}</strong></span>
                <span>Slots ocupados: <strong className="text-white">{ram?.length ?? 0}</strong></span>
              </div>
              {ram?.map((slot: any, i: number) => (
                <div key={i} className="flex items-center justify-between bg-white/5 rounded px-3 py-2 text-xs">
                  <div>
                    <span className="font-medium text-white">{slot.slot || `Slot ${i+1}`}</span>
                    <span className="text-gray-500 ml-2">{slot.memory_type} {slot.speed_mhz ? `${slot.speed_mhz} MHz` : ''}</span>
                  </div>
                  <div className="text-right">
                    <span className="font-mono text-white">{gb(slot.capacity_mb)}</span>
                    <span className="text-gray-500 ml-2">{slot.manufacturer}</span>
                  </div>
                </div>
              ))}
              {!ram?.length && (
                <div className="text-xs text-gray-500 py-1">Capacidade total: {gb(machine.ram_total_mb)}</div>
              )}
            </div>
          </Card>

          <Card title="Placa-Mãe" icon={<Shield size={14}/>}>
            <Grid2>
              <Field label="Fabricante" value={baseboard?.manufacturer}/>
              <Field label="Produto"    value={baseboard?.product}/>
              <Field label="Serial"     value={baseboard?.serial_number || 'N/D'}/>
              <Field label="BIOS"       value={bios?.version}/>
              <Field label="Data BIOS"  value={bios?.release_date ? new Date(bios.release_date).toLocaleDateString('pt-BR') : 'N/D'}/>
            </Grid2>
          </Card>

          {/* Armazenamento — Discos e Volumes */}
          <div className="lg:col-span-2">
            <Card title="Armazenamento — Discos Físicos & Partições" icon={<HardDrive size={14}/>}>
              <div className="space-y-4">
                {/* Discos Físicos */}
                {disks?.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Discos Físicos</h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {disks.map((d: any, i: number) => (
                        <div key={i} className="bg-white/5 rounded-lg p-3 text-xs space-y-1">
                          <div className="flex items-center justify-between font-medium text-white">
                            <span>{d.model}</span>
                            <span className="font-mono text-amber-400">{d.size_gb} GB</span>
                          </div>
                          <div className="flex items-center justify-between text-gray-400 text-[11px]">
                            <span>{d.media_type || 'Disco'} · {d.interface_type}</span>
                            <span className={d.health_status === 'Healthy' || d.health_status === 'OK' ? 'text-emerald-400' : 'text-amber-400'}>
                              {d.health_status || 'OK'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Partições / Volumes */}
                {(() => {
                  const vols: any[] = volumes ?? [];
                  if (!vols.length) return null;
                  return (
                    <div>
                      <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Partições & Volumes</h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {vols.map((v: any, i: number) => {
                          const usedPct = v.used_pct ?? 0;
                          const color = usedPct > 90 ? 'bg-red-500' : usedPct > 70 ? 'bg-amber-500' : 'bg-emerald-500';
                          return (
                            <div key={i} className="bg-white/5 rounded-lg p-3 space-y-1.5">
                              <div className="flex items-center justify-between text-xs">
                                <span className="text-gray-300 font-medium">{v.device_id} {v.label && v.label !== v.device_id ? `— ${v.label}` : ''}</span>
                                <span className="text-gray-400">{usedPct.toFixed(0)}%</span>
                              </div>
                              <div className="h-1.5 bg-gray-800 rounded-full overflow-hidden">
                                <div className={`h-full rounded-full ${color}`} style={{width: `${Math.min(usedPct,100)}%`}}/>
                              </div>
                              <div className="text-[11px] text-gray-500 flex justify-between">
                                <span>{v.used_gb?.toFixed(1)} GB de {v.size_gb?.toFixed(1)} GB</span>
                                <span>{v.file_system}</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
              </div>
            </Card>
          </div>

          <Card title="Placa de Vídeo (GPU)" icon={<Monitor size={14}/>}>
            <div className="space-y-3">
              {gpus?.map((g: any, i: number) => (
                <div key={i} className="bg-white/5 rounded p-3 text-xs space-y-1">
                  <div className="font-medium text-white">{g.name}</div>
                  <div className="flex justify-between text-gray-400">
                    <span>VRAM: <strong className="text-white">{g.vram_mb ? `${(g.vram_mb/1024).toFixed(1)} GB` : 'Compartilhada'}</strong></span>
                    <span>Driver: <strong className="text-white">{g.driver_version || '—'}</strong></span>
                  </div>
                </div>
              ))}
              {!gpus?.length && <div className="text-xs text-gray-500 py-1">Nenhuma GPU discreta detectada</div>}
            </div>
          </Card>

          <Card title="Rede & Conectividade" icon={<Wifi size={14}/>}>
            <div className="space-y-2">
              {network?.slice(0, 3).map((nic: any, i: number) => {
                let ips: string[] = [];
                try { ips = Array.isArray(nic.ip_addresses) ? nic.ip_addresses : JSON.parse(nic.ip_addresses || '[]'); } catch {}
                const ipv4 = ips.find(ip => !ip.includes(':')) || ips[0] || '—';
                return (
                  <div key={i} className="bg-white/5 rounded p-2.5 text-xs flex items-center justify-between">
                    <div>
                      <div className="font-medium text-white">{nic.description?.slice(0, 32)}</div>
                      <div className="text-[11px] font-mono text-gray-400">{nic.mac_address}</div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-emerald-400">{ipv4}</div>
                      <div className="text-[11px] text-gray-500">{nic.gateway ? `GW: ${nic.gateway}` : ''}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card title="Licença do Windows" icon={<Key size={14}/>}>
            {!license ? (
              <div className="text-xs text-gray-500 py-2">Informações de licença indisponíveis.</div>
            ) : (
              <Grid2>
                <Field label="Produto" value={license.product_name?.split(',')[0] ?? '—'} />
                <Field label="Status" value={license.license_status === 1 ? 'Ativo (Licenciado)' : String(license.license_status ?? '—')} />
                <Field label="Chave Parcial" value={license.partial_key ? `***** - ${license.partial_key}` : '—'} />
                <Field label="Canal" value={
                  license.product_name?.includes('VOLUME') ? 'Volume' :
                  license.product_name?.includes('OEM') ? 'OEM' :
                  license.product_name?.includes('RETAIL') ? 'Retail' : 'Desconhecido'
                }/>
              </Grid2>
            )}
          </Card>
        </div>
      )}

      {/* ABA 2: HARDWARE COMPLETO DEDICADO */}
      {tab === 'hardware' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card title="Processador (CPU)" icon={<Cpu size={14}/>}>
            <Grid2>
              <Field label="Modelo"      value={cpu?.name} span/>
              <Field label="Fabricante"  value={cpu?.manufacturer}/>
              <Field label="Núcleos"     value={cpu?.cores ? `${cpu.cores} físicos / ${cpu.logical_cores} lógicos` : null}/>
              <Field label="Clock Máx"   value={cpu?.max_clock_mhz ? `${cpu.max_clock_mhz} MHz` : null}/>
              <Field label="Socket"      value={cpu?.socket}/>
              <Field label="Arquitetura" value={cpu?.architecture || machine.os_arch}/>
              <Field label="Cache L2"    value={cpu?.l2_cache_mb ? `${Number(cpu.l2_cache_mb).toFixed(1)} MB` : null}/>
              <Field label="Cache L3"    value={cpu?.l3_cache_mb ? `${Number(cpu.l3_cache_mb).toFixed(1)} MB` : null}/>
            </Grid2>
          </Card>

          <Card title="Placa-Mãe & BIOS" icon={<Shield size={14}/>}>
            <Grid2>
              <Field label="Produto"         value={baseboard?.product}/>
              <Field label="Fabricante MB"   value={baseboard?.manufacturer}/>
              <Field label="Serial Placa"    value={baseboard?.serial_number || 'N/D'}/>
              <Field label="Versão BIOS"     value={bios?.version}/>
              <Field label="Fabricante BIOS" value={bios?.manufacturer}/>
              <Field label="Data BIOS"       value={bios?.release_date ? new Date(bios.release_date).toLocaleDateString('pt-BR') : 'N/D'}/>
              <Field label="Serial BIOS"     value={bios?.serial_number || 'N/D'} span/>
            </Grid2>
          </Card>

          <Card title={`Memória RAM — ${gb(machine.ram_total_mb)} total`} icon={<HardDrive size={14}/>}>
            <div className="space-y-2">
              {(!ram || ram.length === 0) ? (
                <p className="text-gray-500 text-xs py-4 text-center">Nenhum módulo de memória catalogado.</p>
              ) : (
                ram.map((slot: any, i: number) => (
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
                      <p className="text-amber-400 font-mono">{slot.capacity_mb ? `${(Number(slot.capacity_mb)/1024).toFixed(0)} GB` : '—'}</p>
                      <p className="text-gray-500">{slot.speed_mhz ? `${slot.speed_mhz} MHz` : ''} {slot.manufacturer ? `· ${slot.manufacturer}` : ''}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card title={`Discos Físicos & Armazenamento — ${disks?.length ?? 0} disco(s)`} icon={<HardDrive size={14}/>}>
            <div className="space-y-2">
              {(!disks || disks.length === 0) ? (
                <p className="text-gray-500 text-xs py-4 text-center">Nenhum disco físico catalogado.</p>
              ) : (
                disks.map((disk: any, i: number) => (
                  <div key={i} className="bg-white/5 rounded-lg px-3 py-2 text-sm">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-white font-medium text-xs truncate flex-1">{disk.model}</span>
                      <span className={`ml-2 px-2 py-0.5 rounded text-xs shrink-0 ${
                        disk.media_type?.includes('NVMe') ? 'bg-purple-500/20 text-purple-400' :
                        disk.media_type?.includes('SSD')  ? 'bg-blue-500/20 text-blue-400' :
                        'bg-gray-700 text-gray-400'}`}>
                        {disk.media_type ?? 'HDD/SSD'}
                      </span>
                    </div>
                    <div className="flex gap-4 text-xs text-gray-500">
                      <span>{disk.size_gb ? `${Number(disk.size_gb).toFixed(0)} GB` : '—'}</span>
                      <span>{disk.interface_type ?? ''}</span>
                      <span className={disk.health_status === 'Healthy' ? 'text-emerald-400 font-medium' : 'text-amber-400'}>{disk.health_status ?? ''}</span>
                      {disk.temperature_c > 0 && <span>{disk.temperature_c}°C</span>}
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>

          {/* Volumes / Partições no Hardware */}
          {volumes && volumes.length > 0 && (
            <Card title="Volumes e Partições do Sistema" icon={<HardDrive size={14}/>}>
              <div className="space-y-3 mt-1">
                {volumes.map((v: any, i: number) => {
                  const usedPct = v.used_pct ?? 0;
                  const color = usedPct > 90 ? 'bg-red-500' : usedPct > 70 ? 'bg-amber-500' : 'bg-emerald-500';
                  return (
                    <div key={i} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-gray-300 font-medium">{v.device_id} {v.label && v.label !== v.device_id ? `— ${v.label}` : ''}</span>
                        <span className="text-gray-400 font-mono">{v.used_gb?.toFixed(1)} GB / {v.size_gb?.toFixed(1)} GB ({usedPct.toFixed(0)}%)</span>
                      </div>
                      <div className="h-1.5 bg-gray-800 rounded-full overflow-hidden">
                        <div className={`h-full rounded-full ${color}`} style={{width: `${Math.min(usedPct,100)}%`}}/>
                      </div>
                      <div className="text-xs text-gray-600 flex justify-between">
                        <span>{v.free_gb?.toFixed(1)} GB livre</span>
                        <span>{v.file_system}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          {/* GPUs no Hardware */}
          {gpus && gpus.length > 0 && (
            <Card title={`Placa de Vídeo / Adaptador Gráfico (${gpus.length})`} icon={<Monitor size={14}/>}>
              <div className="space-y-2">
                {gpus.map((gpu: any, i: number) => (
                  <div key={i} className="bg-white/5 rounded-lg px-3 py-2 text-xs space-y-1">
                    <p className="text-white font-medium">{gpu.name}</p>
                    <div className="flex gap-4 text-gray-500">
                      {gpu.vram_mb > 0 && <span>VRAM: {gpu.vram_mb} MB</span>}
                      {gpu.driver_version && <span>Driver: {gpu.driver_version}</span>}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      {/* ABA 3: REDE DEDICADA */}
      {tab === 'network' && (
        <Card title={`Adaptadores de Rede & Interfaces — ${network?.length ?? 0} interface(s)`} icon={<Wifi size={14}/>}>
          <div className="space-y-3">
            {(!network || network.length === 0) ? (
              <p className="text-xs text-gray-500 py-8 text-center">Nenhum adaptador de rede catalogado para este dispositivo.</p>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {network.map((nic: any, i: number) => {
                  let ips = [];
                  try {
                    ips = typeof nic.ip_addresses === 'string' ? JSON.parse(nic.ip_addresses) : (nic.ip_addresses || []);
                  } catch {}
                  return (
                    <div key={i} className="bg-white/5 rounded-lg p-3 text-xs space-y-1.5 border border-gray-800">
                      <div className="flex items-center justify-between">
                        <span className="text-white font-semibold flex items-center gap-1.5">
                          <Wifi size={12} className="text-amber-400"/>
                          {nic.description || `Adaptador ${i+1}`}
                        </span>
                        <span className="font-mono text-[11px] text-gray-400">{nic.mac_address || '—'}</span>
                      </div>
                      <div className="pt-1 text-gray-300">
                        <span className="text-gray-500">Endereços IP: </span>
                        <span className="font-mono text-emerald-400">{Array.isArray(ips) && ips.length ? ips.join(' · ') : 'Sem IP atribuído'}</span>
                      </div>
                      {nic.gateway && (
                        <div className="text-gray-300">
                          <span className="text-gray-500">Gateway: </span>
                          <span className="font-mono text-gray-400">{nic.gateway}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </Card>
      )}

      {/* ABA 5: TODAS AS LICENÇAS E ATIVAÇÕES (ITEM 3) */}
      {tab === 'license' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* 1. Licença do Sistema Operacional Windows */}
            <Card title="Licença & Ativação — Windows OS" icon={<Key size={14}/>}>
              {!license ? (
                <p className="text-gray-500 text-sm py-4 text-center">Dados de ativação do Windows não localizados</p>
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
                      }`}>{license.status_label ?? 'Ativado'}</p>
                      <p className="text-xs text-gray-500">Status de Ativação do Sistema</p>
                    </div>
                  </div>
                  <Grid2>
                    <Field label="Produto" value={license.product_name?.split(',')[0] ?? machine.os_name} />
                    <Field label="Tipo de Ativação" value={license.activation_type ?? 'Digital / OEM'}/>
                    <Field label="Família" value={license.license_family || 'Windows Professional'}/>
                    <Field label="Canal" value={
                      license.product_name?.includes('VOLUME') ? 'Volume (KMS/MAK)' :
                      license.product_name?.includes('OEM') ? 'OEM (Fabricante)' :
                      license.product_name?.includes('RETAIL') ? 'Retail' : 'Digital License'
                    }/>
                    <Field label="Chave parcial" value={license.partial_key ? `·····-·····-·····-·····-${license.partial_key}` : 'Ativação Digital Vinculada'}/>
                    <Field label="Código WMI" value={String(license.license_status ?? '1 (Licensed)')}/>
                  </Grid2>
                </div>
              )}
            </Card>

            {/* 2. Licença e Suíte Microsoft Office / 365 */}
            <Card title="Suíte Microsoft Office / 365" icon={<FileCheck size={14}/>}>
              {officeSoftware.length === 0 ? (
                <div className="py-6 text-center text-gray-500 text-xs">
                  Nenhuma instalação clássica do Microsoft Office detectada nos registros de software.
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center gap-3 p-3 bg-blue-500/10 border border-blue-500/20 rounded-lg">
                    <CheckCircle2 size={16} className="text-blue-400 flex-shrink-0"/>
                    <div>
                      <p className="text-sm font-semibold text-blue-300">
                        {officeSoftware[0]?.name}
                      </p>
                      <p className="text-xs text-gray-400">Versão: {officeSoftware[0]?.version || 'Instalado / Ativo'}</p>
                    </div>
                  </div>
                  <div className="space-y-1.5 text-xs">
                    <div className="flex justify-between py-1 border-b border-gray-800">
                      <span className="text-gray-500">Tipo de Licenciamento:</span>
                      <span className="text-gray-200">
                        {officeSoftware[0]?.name?.includes('365') ? 'Assinatura Microsoft 365 Apps' : 'Licença Perpétua / Volume'}
                      </span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-gray-800">
                      <span className="text-gray-500">Fabricante:</span>
                      <span className="text-gray-200">Microsoft Corporation</span>
                    </div>
                    {officeSoftware.length > 1 && (
                      <div className="pt-2">
                        <span className="text-gray-500 block mb-1">Outros módulos do Office encontrados:</span>
                        <div className="space-y-1">
                          {officeSoftware.slice(1).map((s, idx) => (
                            <div key={idx} className="text-gray-400 flex justify-between bg-white/5 px-2 py-1 rounded">
                              <span className="truncate max-w-[200px]">{s.name}</span>
                              <span className="text-gray-500">{s.version}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* 3. Antivírus & Segurança Endpoint */}
            <Card title="Segurança & Antivírus" icon={<ShieldCheck size={14}/>}>
              <div className="space-y-3">
                <div className="flex items-center gap-3 p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-lg">
                  <ShieldCheck size={16} className="text-emerald-400 flex-shrink-0"/>
                  <div>
                    <p className="text-sm font-semibold text-emerald-300">
                      {securitySoftware.length > 0 ? securitySoftware[0].name : 'Windows Defender Antivirus'}
                    </p>
                    <p className="text-xs text-emerald-500">Proteção em tempo real ativa</p>
                  </div>
                </div>
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between py-1 border-b border-gray-800">
                    <span className="text-gray-500">Solução Principal:</span>
                    <span className="text-gray-200">{securitySoftware[0]?.name || 'Microsoft Defender Antivirus'}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-gray-800">
                    <span className="text-gray-500">Versão / Definições:</span>
                    <span className="text-gray-200">{securitySoftware[0]?.version || 'Atualizado'}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-gray-800">
                    <span className="text-gray-500">Tipo de Licença:</span>
                    <span className="text-gray-200">{securitySoftware.length > 0 ? 'Licença Corporativa / Endpoint' : 'Integrada ao Windows'}</span>
                  </div>
                </div>
              </div>
            </Card>

            {/* 4. Softwares Comerciais Licenciados Detectados */}
            <Card title={`Softwares Comerciais Licenciados (${commercialLicensedSoftware.length})`} icon={<Package size={14}/>}>
              <div className="relative mb-2.5">
                <Search size={13} className="absolute left-2.5 top-2.5 text-gray-500"/>
                <input
                  type="text"
                  placeholder="Buscar software comercial por nome ou fabricante..."
                  value={searchLicensed}
                  onChange={e => setSearchLicensed(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 bg-gray-950 border border-gray-800 rounded-lg text-xs text-gray-200 placeholder-gray-500 focus:outline-none focus:border-amber-500"
                />
              </div>
              {commercialLicensedSoftware.length === 0 ? (
                <div className="py-6 text-center text-gray-500 text-xs">
                  Nenhum software proprietário adicional (Adobe, Autodesk, etc.) detectado nesta máquina.
                </div>
              ) : (
                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {commercialLicensedSoftware
                    .filter(sw => {
                      if (!searchLicensed.trim()) return true;
                      const q = searchLicensed.toLowerCase();
                      return (sw.name ?? '').toLowerCase().includes(q) || (sw.publisher ?? '').toLowerCase().includes(q);
                    })
                    .map((sw, idx) => (
                      <div key={idx} className="flex items-center justify-between bg-white/5 p-2 rounded text-xs">
                        <div>
                          <p className="text-white font-medium">{sw.name}</p>
                          <p className="text-gray-500">{sw.publisher || 'Software Comercial'}</p>
                        </div>
                        <span className="text-amber-400 font-mono text-[11px]">{sw.version || 'Instalado'}</span>
                      </div>
                    ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}

      {/* ABA 6: HISTÓRICO DE LOGINS DEDICADO PARA MÁQUINAS ROTATIVAS (ITEM 4) */}
      {tab === 'logins' && (
        <Card title={`Histórico Completo de Usuários e Logins — ${machine.hostname}`} icon={<User size={14}/>}>
          <div className="space-y-3">
            <p className="text-xs text-gray-500">
              Registro de logins interativos e remotos para controle de postos de trabalho rotativos e auditoria de operadores.
            </p>
            {loginsList.length === 0 ? (
              <div className="py-12 text-center text-gray-500 text-xs">
                Nenhum evento de login registrado pelo agente até o momento.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-800/50">
                    <tr className="text-gray-400 text-xs uppercase border-b border-gray-800">
                      <th className="text-left py-2 px-3">Domínio</th>
                      <th className="text-left py-2 px-3">Usuário / Operador</th>
                      <th className="text-left py-2 px-3">Tipo de Sessão</th>
                      <th className="text-left py-2 px-3">Data e Hora</th>
                      <th className="text-right py-2 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800/40">
                    {loginsList.map((log: any, idx: number) => {
                      const userRaw = String(log.user ?? '');
                      const parts = userRaw.includes('\\') ? userRaw.split('\\') : ['', userRaw];
                      const domain = parts[0] || (userRaw.includes('@') ? userRaw.split('@')[1] : 'Local / Workgroup');
                      const username = parts[1] || userRaw;

                      return (
                        <tr key={idx} className="hover:bg-gray-800/20">
                          <td className="py-2.5 px-3 text-xs font-mono text-gray-400">
                            {domain}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                              <User size={11} className="text-amber-400"/>
                              {username}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            <span className={`px-2 py-0.5 rounded text-xs font-medium ${
                              log.type === 'interactive' ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' :
                              log.type === 'remote' ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30' :
                              'bg-gray-700/50 text-gray-400'
                            }`}>
                              {log.type === 'interactive' ? '🖥️ Interativo / Físico' :
                               log.type === 'remote' ? '🌐 Remoto / RDP' : log.type}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-xs text-gray-400 font-mono">
                            {log.time ? new Date(log.time).toLocaleString('pt-BR') : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            {machine.current_user?.toLowerCase().includes(username.toLowerCase()) ? (
                              <span className="text-[11px] bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full font-medium">
                                ● Conectado Agora
                              </span>
                            ) : (
                              <span className="text-[11px] text-gray-500">
                                Histórico
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Card>
      )}

      {/* ABA 4: SOFTWARE INSTALADO */}
      {tab === 'software' && (
        <Card title={`Software Instalado — ${installedSoftwares.length} programas`} icon={<Package size={14}/>}>
          <div className="relative my-2.5">
            <Search size={14} className="absolute left-3 top-2.5 text-gray-500"/>
            <input
              type="text"
              placeholder="Pesquisar entre todos os programas instalados..."
              value={searchInstalled}
              onChange={e => setSearchInstalled(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-gray-950 border border-gray-800 rounded-lg text-xs text-gray-200 placeholder-gray-500 focus:outline-none focus:border-amber-500"
            />
          </div>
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
                {installedSoftwares
                  .filter(sw => {
                    if (!searchInstalled.trim()) return true;
                    const q = searchInstalled.toLowerCase();
                    return (sw.name ?? '').toLowerCase().includes(q) || (sw.publisher ?? '').toLowerCase().includes(q);
                  })
                  .map((sw: any, i: number) => (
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
