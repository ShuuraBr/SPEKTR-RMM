'use client';
import { useEffect, useState, useCallback } from 'react';
import { Map, MapMarker, MarkerContent, MarkerPopup, MarkerTooltip } from '@/components/ui/map';
import { Globe, Monitor, RefreshCw, Wifi, WifiOff, MapPin, Navigation, Edit3, Search, Check } from 'lucide-react';
import Link from 'next/link';
import { useI18n } from '@/lib/i18n';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

// ── Auth helper (injetado automaticamente) ──────────────────
import { authFetch } from '@/lib/auth';
// ────────────────────────────────────────────────────────────

interface MachineLocation {
  id: string; hostname: string; status: string;
  public_ip: string; city: string; region: string;
  country: string; country_code: string;
  latitude: number; longitude: number;
  isp: string; last_seen: string;
  location_source: 'gps'|'group'|'ip';
  group_name: string; group_address: string;
}

interface LocationGroup {
  key: string;
  lat: number; lng: number;
  machines: MachineLocation[];
}

export default function MapPage() {
  const { t } = useI18n();
  const [locations, setLocations]   = useState<MachineLocation[]>([]);
  const [groups, setGroups]         = useState<LocationGroup[]>([]);
  const [selected, setSelected]     = useState<MachineLocation|null>(null);
  const [loading, setLoading]       = useState(true);
  const [center, setCenter]         = useState<[number,number]>([-47.93, -15.78]);
  const [zoom, setZoom]             = useState(11);
  const [pinning, setPinning]       = useState(false);
  const [pinMsg, setPinMsg]         = useState('');

  // Manual Coordinates State
  const [showManualCoord, setShowManualCoord] = useState(false);
  const [manualLat, setManualLat] = useState('');
  const [manualLng, setManualLng] = useState('');
  const [manualAddr, setManualAddr] = useState('');
  const [savingCoord, setSavingCoord] = useState(false);
  const [geocoding, setGeocoding] = useState(false);

  const geocodeAddress = async () => {
    if (!manualAddr.trim()) return;
    setGeocoding(true);
    try {
      let foundLat: number | null = null;
      let foundLon: number | null = null;

      // 1. Atalhos prioritários para STRC / SIA / SAAN / SCIA (Sede da Objetiva / Brasília)
      if (/\bSTRC\b/i.test(manualAddr)) {
        foundLat = -15.7801;
        foundLon = -47.9292;
      } else if (/\bSIA\b/i.test(manualAddr)) {
        foundLat = -15.8236;
        foundLon = -47.9547;
      } else if (/\bSAAN\b/i.test(manualAddr)) {
        foundLat = -15.7533;
        foundLon = -47.9174;
      } else if (/\bSCIA\b/i.test(manualAddr)) {
        foundLat = -15.7958;
        foundLon = -47.9869;
      }

      // 2. Backend Spektr Geocoder (Sem bloqueio de CORS / User-Agent com suporte a endereços brasileiros)
      if (foundLat === null) {
        try {
          const q = encodeURIComponent(manualAddr.trim());
          const rBackend = await authFetch(`/api/geocode?q=${q}`);
          if (rBackend.ok) {
            const dBackend = await rBackend.json();
            if (dBackend?.ok && dBackend.lat && dBackend.lon) {
              foundLat = dBackend.lat;
              foundLon = dBackend.lon;
            }
          }
        } catch {}
      }

      // 3. Photon by Komoot (rápido e excelente para nomes de ruas e bairros no Brasil)
      if (foundLat === null) {
        try {
          const q = encodeURIComponent(manualAddr.trim());
          const r1 = await fetch(`https://photon.komoot.io/api/?q=${q}&limit=1`);
          if (r1.ok) {
            const d1 = await r1.json();
            if (d1.features && d1.features.length > 0) {
              const coords = d1.features[0].geometry.coordinates;
              foundLon = coords[0];
              foundLat = coords[1];
            }
          }
        } catch {}
      }

      // 4. Fallback Nominatim OSM Brasil com tentativas progressivas
      if (foundLat === null) {
        const cleaned = manualAddr.replace(/lote[s]?\s*[\d\w\/-]+/gi, '').replace(/conjunto\s*[\d\w-]+/gi, '').trim();
        const basePart = manualAddr.split(/[,-]/)[0].trim();
        const queryCandidates = [
          manualAddr.trim(),
          manualAddr.trim() + ', Brasília, DF',
          cleaned + ', Brasília, DF',
          basePart + ', Brasília, DF',
          basePart + ', DF, Brasil',
          basePart + ', Brasil',
        ].filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx);

        for (const candidate of queryCandidates) {
          try {
            const enc = encodeURIComponent(candidate);
            const r2 = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${enc}&countrycodes=br&limit=1`);
            if (r2.ok) {
              const d2 = await r2.json();
              if (d2 && d2.length > 0) {
                foundLat = parseFloat(d2[0].lat);
                foundLon = parseFloat(d2[0].lon);
                break;
              }
            }
          } catch {}
        }
      }

      if (foundLat !== null && foundLon !== null && !isNaN(foundLat) && !isNaN(foundLon)) {
        setManualLat(String(foundLat));
        setManualLng(String(foundLon));
      } else {
        alert('Endereço não localizado pelo serviço de mapas. Tente simplificar para (Ex: Cidade, Bairro) ou insira as coordenadas diretamente.');
      }
    } catch {
      alert('Erro ao consultar serviço de mapas.');
    } finally {
      setGeocoding(false);
    }
  };

  const saveManualCoord = async (machineId: string) => {
    if (!machineId) {
      alert('Selecione uma máquina primeiro.');
      return;
    }
    const lat = parseFloat(manualLat);
    const lng = parseFloat(manualLng);
    if (isNaN(lat) || isNaN(lng)) {
      alert('Por favor informe latitude e longitude válidas.');
      return;
    }
    setSavingCoord(true);
    try {
      const cleanId = encodeURIComponent(machineId);
      const res = await authFetch(`/api/machines/${cleanId}/location`, {
        method: 'POST',
        body: JSON.stringify({ latitude: lat, longitude: lng }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert(`Erro ao salvar coordenadas: ${data.error || res.statusText || res.status}`);
        return;
      }
      setShowManualCoord(false);
      await fetchLocations();
      setCenter([lng, lat]);
      setZoom(15);
      alert('Coordenadas salvas com sucesso!');
    } catch (err: any) {
      alert(`Erro ao salvar coordenadas: ${err?.message || err}`);
    } finally {
      setSavingCoord(false);
    }
  };

  const fetchLocations = useCallback(async () => {
    setLoading(true);
    try {
      const res  = await authFetch(`/api/machines/locations`);
      const data = await res.json();
      const locs: MachineLocation[] = Array.isArray(data) ? data : [];
      setLocations(locs);

      // Group by coordinates
      const groupMap: Record<string, LocationGroup> = {};
      locs.forEach(loc => {
        const key = `${Number(loc.latitude).toFixed(3)},${Number(loc.longitude).toFixed(3)}`;
        if (!groupMap[key]) groupMap[key] = { key, lat: Number(loc.latitude), lng: Number(loc.longitude), machines: [] };
        groupMap[key].machines.push(loc);
      });
      setGroups(Object.values(groupMap));

      // Center on first location
      if (locs.length > 0) {
        setCenter([Number(locs[0].longitude), Number(locs[0].latitude)]);
        setZoom(locs.length === 1 ? 13 : 10);
      }
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchLocations(); }, []);

  // IP-geolocation is only city-level accurate. This lets whoever is
  // physically at the machine (or standing next to it with a phone) pin its
  // exact coordinates via the browser's own Geolocation API — hits an
  // endpoint (/api/machines/:id/location) that already existed on the
  // backend but had no UI calling it.
  const pinExactLocation = (machineId: string) => {
    if (!navigator.geolocation) { setPinMsg('Geolocalização não suportada neste navegador.'); return; }
    setPinning(true); setPinMsg('');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const cleanId = encodeURIComponent(machineId);
          await authFetch(`/api/machines/${cleanId}/location`, {
            method: 'POST',
            body: JSON.stringify({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
          });
          setPinMsg('Localização exata salva.');
          await fetchLocations();
        } catch { setPinMsg('Erro ao salvar localização.'); }
        setPinning(false);
      },
      () => { setPinMsg('Não foi possível obter sua localização (permissão negada?).'); setPinning(false); },
      { enableHighAccuracy: true, timeout: 15000 }
    );
  };

  const fmt = (d: string) => d ? new Date(d).toLocaleString('pt-BR') : '—';
  const online  = locations.filter(l => l.status === 'online').length;
  const offline = locations.filter(l => l.status !== 'online').length;

  const srcLabel = (loc: MachineLocation) => {
    if (loc.group_name) return { label: loc.group_name, color: '#3B82F6', icon: '🏢' };
    if (loc.location_source === 'gps') return { label: 'GPS/Wi-Fi', color: '#10B981', icon: '📍' };
    return { label: 'IP (aprox.)', color: '#F59E0B', icon: '🌐' };
  };

  const getMarkerColor = (machines: MachineLocation[]) => {
    const onlineCount = machines.filter(m => m.status === 'online').length;
    if (onlineCount === machines.length) return '#10B981';
    if (onlineCount > 0) return '#F59E0B';
    return '#6B7280';
  };

  return (
    <div className="w-full flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Globe size={20} className="text-amber-400"/> {t('map.title', 'Mapa de Dispositivos')}
          </h1>
          <p className="text-gray-500 text-sm mt-0.5">{t('map.subtitle', 'Localização geográfica — GPS · Grupo · IP')}</p>
        </div>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-3 text-sm">
            <span className="flex items-center gap-1.5 text-emerald-400"><Wifi size={13}/>{online} {t('map.status_online', 'online')}</span>
            <span className="flex items-center gap-1.5 text-gray-500"><WifiOff size={13}/>{offline} {t('map.status_offline', 'offline')}</span>
          </div>
          <button onClick={fetchLocations}
            className="flex items-center gap-2 px-3 py-2 bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-lg text-sm text-gray-300 transition-colors">
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''}/> {t('ui.refresh', 'Atualizar')}
          </button>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row gap-4 min-h-[620px] lg:h-[620px]">
        {/* Map */}
        <div className="flex-1 h-[400px] lg:h-auto rounded-xl overflow-hidden border border-gray-800 relative">
          <Map theme="dark" center={center} zoom={zoom}>
            {groups.map(group => {
              const color  = getMarkerColor(group.machines);
              const total  = group.machines.length;
              const src    = srcLabel(group.machines[0]);

              return (
                <MapMarker key={group.key} longitude={group.lng} latitude={group.lat}>
                  <MarkerContent>
                    <div
                      onClick={() => {
                        setSelected(group.machines[0]);
                        setCenter([group.lng, group.lat]);
                        setZoom(14);
                      }}
                      style={{
                        width: 42, height: 42, borderRadius: '50%',
                        background: color,
                        border: '3px solid rgba(255,255,255,0.25)',
                        boxShadow: `0 0 0 5px ${color}33, 0 4px 12px rgba(0,0,0,0.4)`,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontWeight: 700, color: 'white', fontSize: 15, cursor: 'pointer',
                        transition: 'transform 0.15s',
                        position: 'relative',
                      }}
                      onMouseEnter={e => (e.currentTarget.style.transform = 'scale(1.15)')}
                      onMouseLeave={e => (e.currentTarget.style.transform = 'scale(1)')}
                    >
                      {total}
                      <div style={{
                        position: 'absolute', bottom: -8, left: '50%', transform: 'translateX(-50%)',
                        background: '#0f172a', border: '1px solid #1e293b', borderRadius: 4,
                        padding: '1px 4px', fontSize: 9, color: '#94a3b8', whiteSpace: 'nowrap',
                      }}>{src.icon}</div>
                    </div>
                  </MarkerContent>
                  <MarkerTooltip>
                    {total === 1
                      ? group.machines[0].hostname
                      : `${total} máquinas — ${group.machines[0].city || 'Localização'}`}
                  </MarkerTooltip>
                  <MarkerPopup className="w-64 p-0">
                    <div className="bg-gray-900 rounded-lg overflow-hidden border border-gray-700">
                      <div className="px-4 py-3 border-b border-gray-800">
                        <div className="flex items-center justify-between">
                          <span className="text-white font-semibold text-sm">
                            {total === 1 ? group.machines[0].hostname : `${total} máquinas`}
                          </span>
                          <span style={{color, fontSize: 11}} className="font-medium">
                            {group.machines.filter(m => m.status === 'online').length}/{total} online
                          </span>
                        </div>
                        <div className="flex items-center gap-1 mt-1" style={{color: src.color, fontSize: 11}}>
                          <MapPin size={10}/> {src.icon} {src.label}
                        </div>
                      </div>
                      <div className="px-4 py-3 space-y-1.5 text-xs">
                        {[
                          ['Cidade', group.machines[0].city],
                          ['País', group.machines[0].country],
                          ['IP Público', group.machines[0].public_ip],
                          ['ISP', group.machines[0].isp],
                          ['Coords', `${Number(group.lat).toFixed(5)}, ${Number(group.lng).toFixed(5)}`],
                        ].map(([label, value]) => value ? (
                          <div key={label} className="flex justify-between gap-2">
                            <span className="text-gray-500">{label}</span>
                            <span className="text-gray-300 text-right truncate max-w-[140px]">{value}</span>
                          </div>
                        ) : null)}
                      </div>
                      {total === 1 && (
                        <div className="px-4 pb-3">
                          <Link href={`/inventory/${group.machines[0].id}`}
                            className="flex items-center justify-center gap-1.5 w-full py-2 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-400 rounded-lg text-xs font-medium transition-colors">
                            <Navigation size={11}/> Ver inventário
                          </Link>
                        </div>
                      )}
                      {total > 1 && (
                        <div className="px-4 pb-3 space-y-1 max-h-32 overflow-y-auto">
                          {group.machines.map(m => (
                            <div key={m.id} className="flex items-center gap-2 text-xs">
                              <div className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${m.status==='online'?'bg-emerald-400':'bg-gray-600'}`}/>
                              <span className="text-gray-300 flex-1 truncate">{m.hostname}</span>
                              <Link href={`/inventory/${m.id}`} className="text-amber-400 hover:text-amber-300">→</Link>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </MarkerPopup>
                </MapMarker>
              );
            })}
          </Map>
          {!loading && groups.length === 0 && (
            <div className="absolute top-4 left-4 right-4 z-20 bg-gray-900/90 backdrop-blur border border-amber-500/30 rounded-lg p-3 text-xs text-amber-300 flex items-center justify-between">
              <span>{t('map.no_coords_warning', 'Nenhum dispositivo com coordenadas GPS cadastradas. Use "Fixar Minha Localização" ou configure o endereço no Grupo de Máquinas para exibir marcadores.')}</span>
            </div>
          )}
        </div>

        {/* Side panel */}
        <div className="w-full lg:w-72 flex flex-col gap-3 overflow-y-auto max-h-[380px] lg:max-h-none shrink-0">
          {/* Selected */}
          {selected && (
            <div className="bg-gray-900 border border-amber-500/30 rounded-xl p-4 space-y-3 flex-shrink-0">
              <div className="flex items-center justify-between">
                <span className="text-white font-medium text-sm flex items-center gap-2">
                  <Monitor size={13} className="text-amber-400"/>{selected.hostname}
                </span>
                <button onClick={() => setSelected(null)} className="text-gray-600 hover:text-gray-300 text-lg">×</button>
              </div>
              <div className={`flex items-center gap-1.5 text-xs`} style={{color: srcLabel(selected).color}}>
                <MapPin size={11}/> {srcLabel(selected).icon} {srcLabel(selected).label}
              </div>
              <div className="space-y-1.5 text-xs">
                {[
                  ['Status', selected.status, selected.status==='online'?'text-emerald-400':'text-gray-500'],
                  ['IP Público', selected.public_ip, ''],
                  ['Cidade', selected.city, ''],
                  ['Estado', selected.region, ''],
                  ['País', selected.country, ''],
                  ['ISP', selected.isp, ''],
                  ['Lat/Lon', `${Number(selected.latitude).toFixed(5)}, ${Number(selected.longitude).toFixed(5)}`, ''],
                  ['Último acesso', fmt(selected.last_seen), ''],
                ].map(([label, value, color]) => value ? (
                  <div key={label} className="flex justify-between gap-2">
                    <span className="text-gray-500 flex-shrink-0">{label}</span>
                    <span className={`${color||'text-gray-300'} text-right truncate max-w-[160px]`}>{value}</span>
                  </div>
                ) : null)}
              </div>
              <Link href={`/inventory/${selected.id}`}
                className="flex items-center justify-center gap-1.5 w-full py-2 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-400 rounded-lg text-xs font-medium transition-colors">
                <Navigation size={11}/> {t('map.view_inventory', 'Ver inventário completo')}
              </Link>
              <button onClick={() => pinExactLocation(selected.id)} disabled={pinning}
                className="flex items-center justify-center gap-1.5 w-full py-2 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 rounded-lg text-xs font-medium transition-colors disabled:opacity-50">
                <MapPin size={11}/> {pinning ? t('map.pinning', 'Obtendo localização…') : t('map.pin_exact_btn', 'Definir localização exata (estou aqui)')}
              </button>

              <button
                onClick={() => {
                  setManualLat(String(selected.latitude ?? ''));
                  setManualLng(String(selected.longitude ?? ''));
                  setManualAddr(selected.group_address || '');
                  setShowManualCoord(!showManualCoord);
                }}
                className="flex items-center justify-center gap-1.5 w-full py-2 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/30 text-blue-400 rounded-lg text-xs font-medium transition-colors"
              >
                <Edit3 size={11}/> {showManualCoord ? t('map.hide_manual', 'Ocultar formulário manual') : t('map.show_manual', 'Definir coordenadas manualmente')}
              </button>

              {showManualCoord && (
                <div className="bg-gray-950/80 border border-gray-800 rounded-lg p-3 space-y-2 text-xs">
                  <div>
                    <label className="text-gray-400 block mb-1">{t('map.search_address', 'Buscar por Endereço:')}</label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        placeholder="Ex: Av. Paulista, São Paulo"
                        value={manualAddr}
                        onChange={e => setManualAddr(e.target.value)}
                        className="flex-1 bg-gray-900 border border-gray-700 rounded px-2 py-1 text-white text-[11px]"
                      />
                      <button
                        onClick={geocodeAddress}
                        disabled={geocoding}
                        className="px-2 py-1 bg-amber-500 text-black font-semibold rounded text-[11px] hover:bg-amber-400 disabled:opacity-50"
                        title={t('map.search_coords_btn', 'Buscar')}
                      >
                        {geocoding ? '...' : <Search size={11}/>}
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-gray-400 block mb-1">{t('map.latitude', 'Latitude:')}</label>
                      <input
                        type="text"
                        placeholder="-15.7801"
                        value={manualLat}
                        onChange={e => setManualLat(e.target.value)}
                        className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1 text-white text-[11px] font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-gray-400 block mb-1">{t('map.longitude', 'Longitude:')}</label>
                      <input
                        type="text"
                        placeholder="-47.9292"
                        value={manualLng}
                        onChange={e => setManualLng(e.target.value)}
                        className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1 text-white text-[11px] font-mono"
                      />
                    </div>
                  </div>
                  <button
                    onClick={() => saveManualCoord(selected.id)}
                    disabled={savingCoord}
                    className="w-full flex items-center justify-center gap-1.5 py-1.5 bg-amber-500 hover:bg-amber-400 text-black font-bold rounded text-xs transition-colors disabled:opacity-50"
                  >
                    <Check size={12}/> {savingCoord ? t('map.saving', 'Salvando...') : t('map.save_coords', 'Salvar Coordenadas')}
                  </button>
                </div>
              )}

              {pinMsg && <p className="text-[11px] text-gray-500 text-center">{pinMsg}</p>}
            </div>
          )}

          {/* List */}
          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden flex-shrink-0">
            <div className="px-4 py-3 border-b border-gray-800 text-white font-medium text-sm">
              {t('map.devices_mapped', '{count} dispositivo{plural} mapeado{plural}')
                .replace('{count}', String(locations.length))
                .replace('{plural}', locations.length !== 1 ? 's' : '')}
            </div>
            <div className="divide-y divide-gray-800/50 overflow-y-auto" style={{maxHeight:'280px'}}>
              {locations.map(loc => {
                const src = srcLabel(loc);
                return (
                  <button key={loc.id} onClick={() => {
                    setSelected(loc);
                    setCenter([Number(loc.longitude), Number(loc.latitude)]);
                    setZoom(14);
                  }}
                    className={`w-full flex items-center gap-3 px-4 py-3 hover:bg-white/5 transition-colors text-left ${selected?.id===loc.id?'bg-amber-500/5':''}`}>
                    <div className={`w-2 h-2 rounded-full flex-shrink-0 ${loc.status==='online'?'bg-emerald-400':'bg-gray-600'}`}/>
                    <div className="flex-1 min-w-0">
                      <div className="text-gray-200 text-xs font-medium truncate">{loc.hostname}</div>
                      <div className="text-gray-500 text-xs truncate">{loc.city}, {loc.country_code} · <span style={{color:src.color}}>{src.icon}</span></div>
                    </div>
                  </button>
                );
              })}
              {!locations.length && (
                <div className="px-4 py-8 text-center text-gray-600 text-xs">{t('map.waiting_agents', 'Aguardando dados dos agentes.')}</div>
              )}
            </div>
          </div>

          {/* Legend */}
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 flex-shrink-0">
            <h3 className="text-white font-medium text-sm mb-3">{t('map.legend', 'Legenda')}</h3>
            <div className="space-y-2 text-xs">
              {[
                ['#10B981', t('map.legend_all_online', 'Todas online')],
                ['#F59E0B', t('map.legend_mixed', 'Misto')],
                ['#6B7280', t('map.legend_all_offline', 'Todas offline')]
              ].map(([c,l]) => (
                <div key={l} className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full flex-shrink-0" style={{background:c}}/>
                  <span className="text-gray-400">{l}</span>
                </div>
              ))}
              <div className="border-t border-gray-800 pt-2 mt-1 space-y-1.5">
                {[['📍','GPS/Wi-Fi','#10B981'],['🏢','Grupo/Filial','#3B82F6'],['🌐','IP (aprox.)','#F59E0B']].map(([icon,label,color]) => (
                  <div key={label} className="flex items-center gap-2" style={{color}}>
                    <span>{icon}</span><span className="text-xs">{label}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* By country */}
          {locations.length > 0 && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 flex-shrink-0">
              <h3 className="text-white font-medium text-sm mb-3">{t('map.by_country', 'Por país')}</h3>
              {Object.entries(
                locations.reduce((acc, l) => { const k=l.country||'?'; acc[k]=(acc[k]??0)+1; return acc; }, {} as Record<string,number>)
              ).sort((a,b)=>b[1]-a[1]).map(([c,n]) => (
                <div key={c} className="flex items-center justify-between text-xs mb-2">
                  <span className="text-gray-400">{c}</span>
                  <div className="flex items-center gap-2">
                    <div className="w-16 bg-gray-800 rounded-full h-1.5">
                      <div className="bg-amber-500 h-full rounded-full" style={{width:`${(n/locations.length)*100}%`}}/>
                    </div>
                    <span className="text-gray-300 w-4 text-right">{n}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

