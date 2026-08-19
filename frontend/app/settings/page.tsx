'use client';
import { useState } from 'react';
import { Settings, Server, Key, Bell, Shield, Database, Save, Eye, EyeOff, CheckCircle } from 'lucide-react';

export default function SettingsPage() {
  const [saved, setSaved]       = useState<string>('');
  const [showKey, setShowKey]   = useState(false);

  const [general, setGeneral] = useState({
    companyName:    'Spektr RMM',
    adminEmail:     'admin@spektr.io',
    timezone:       'America/Sao_Paulo',
    language:       'pt-BR',
  });

  const [server, setServer] = useState({
    apiUrl:         'http://192.168.2.16:3001',
    wsUrl:          'ws://localhost:3001/ws',
    agentApiKey:    'dev-key-123',
    telemetryEvery: '60',
    inventoryEvery: '360',
  });

  const [alerts, setAlerts] = useState({
    cpuThreshold:   '90',
    ramThreshold:   '90',
    diskThreshold:  '10',
    emailAlerts:    false,
    emailRecipient: '',
  });

  const [ai, setAi] = useState({
    provider:    'gemini',
    model:       'gemini-1.5-flash',
    cronSchedule:'0 */6 * * *',
    enabled:     true,
  });

  const saveSection = (section: string) => {
    setSaved(section);
    setTimeout(() => setSaved(''), 2500);
  };

  return (
    <div className="w-full space-y-5">

      <div>
        <h1 className="text-2xl font-bold text-white flex items-center gap-2">
          <Settings size={22} className="text-amber-400"/> Configurações
        </h1>
        <p className="text-gray-400 text-sm mt-1">Parâmetros gerais da plataforma Spektr RMM</p>
      </div>

      {/* Geral */}
      <Section title="Geral" icon={<Settings size={14}/>} saved={saved === 'geral'}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Nome da empresa">
            <input value={general.companyName}
              onChange={e => setGeneral(g => ({...g, companyName: e.target.value}))}
              className={inputCls}/>
          </Field>
          <Field label="E-mail do administrador">
            <input value={general.adminEmail} type="email"
              onChange={e => setGeneral(g => ({...g, adminEmail: e.target.value}))}
              className={inputCls}/>
          </Field>
          <Field label="Fuso horário">
            <select value={general.timezone}
              onChange={e => setGeneral(g => ({...g, timezone: e.target.value}))}
              className={inputCls}>
              <option value="America/Sao_Paulo">America/Sao_Paulo (BRT)</option>
              <option value="America/New_York">America/New_York (EST)</option>
              <option value="Europe/London">Europe/London (GMT)</option>
              <option value="UTC">UTC</option>
            </select>
          </Field>
          <Field label="Idioma">
            <select value={general.language}
              onChange={e => setGeneral(g => ({...g, language: e.target.value}))}
              className={inputCls}>
              <option value="pt-BR">Português (Brasil)</option>
              <option value="en-US">English (US)</option>
              <option value="es-ES">Español</option>
            </select>
          </Field>
        </div>
        <SaveBtn onClick={() => saveSection('geral')}/>
      </Section>

      {/* Servidor */}
      <Section title="Servidor & Agente" icon={<Server size={14}/>} saved={saved === 'server'}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="URL da API">
            <input value={server.apiUrl}
              onChange={e => setServer(s => ({...s, apiUrl: e.target.value}))}
              className={inputCls}/>
          </Field>
          <Field label="URL WebSocket">
            <input value={server.wsUrl}
              onChange={e => setServer(s => ({...s, wsUrl: e.target.value}))}
              className={inputCls}/>
          </Field>
          <Field label="API Key dos agentes">
            <div className="relative">
              <input value={server.agentApiKey} type={showKey ? 'text' : 'password'}
                onChange={e => setServer(s => ({...s, agentApiKey: e.target.value}))}
                className={inputCls + ' pr-10'}/>
              <button onClick={() => setShowKey(v => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300">
                {showKey ? <EyeOff size={14}/> : <Eye size={14}/>}
              </button>
            </div>
          </Field>
          <Field label="Telemetria (segundos)">
            <input value={server.telemetryEvery} type="number"
              onChange={e => setServer(s => ({...s, telemetryEvery: e.target.value}))}
              className={inputCls}/>
          </Field>
          <Field label="Inventário (minutos)">
            <input value={server.inventoryEvery} type="number"
              onChange={e => setServer(s => ({...s, inventoryEvery: e.target.value}))}
              className={inputCls}/>
          </Field>
        </div>
        <SaveBtn onClick={() => saveSection('server')}/>
      </Section>

      {/* Alertas */}
      <Section title="Limites de Alerta" icon={<Bell size={14}/>} saved={saved === 'alerts'}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="CPU crítica (%)">
            <input value={alerts.cpuThreshold} type="number" min="1" max="100"
              onChange={e => setAlerts(a => ({...a, cpuThreshold: e.target.value}))}
              className={inputCls}/>
          </Field>
          <Field label="RAM crítica (%)">
            <input value={alerts.ramThreshold} type="number" min="1" max="100"
              onChange={e => setAlerts(a => ({...a, ramThreshold: e.target.value}))}
              className={inputCls}/>
          </Field>
          <Field label="Disco livre mín. (%)">
            <input value={alerts.diskThreshold} type="number" min="1" max="100"
              onChange={e => setAlerts(a => ({...a, diskThreshold: e.target.value}))}
              className={inputCls}/>
          </Field>
        </div>
        <div className="mt-3 flex items-center gap-3">
          <Toggle value={alerts.emailAlerts} onChange={v => setAlerts(a => ({...a, emailAlerts: v}))}/>
          <span className="text-sm text-gray-400">Alertas por e-mail</span>
          {alerts.emailAlerts && (
            <input value={alerts.emailRecipient} type="email" placeholder="destinatario@empresa.com"
              onChange={e => setAlerts(a => ({...a, emailRecipient: e.target.value}))}
              className={inputCls + ' flex-1 ml-2'}/>
          )}
        </div>
        <SaveBtn onClick={() => saveSection('alerts')}/>
      </Section>

      {/* IA */}
      <Section title="IA Preditiva" icon={<Shield size={14}/>} saved={saved === 'ai'}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Provedor">
            <select value={ai.provider}
              onChange={e => setAi(a => ({...a, provider: e.target.value}))}
              className={inputCls}>
              <option value="gemini">Google Gemini</option>
              <option value="anthropic">Anthropic Claude</option>
            </select>
          </Field>
          <Field label="Modelo">
            <select value={ai.model}
              onChange={e => setAi(a => ({...a, model: e.target.value}))}
              className={inputCls}>
              {ai.provider === 'gemini' ? <>
                <option value="gemini-1.5-flash">gemini-1.5-flash (recomendado)</option>
                <option value="gemini-2.0-flash">gemini-2.0-flash</option>
                <option value="gemini-1.5-pro">gemini-1.5-pro</option>
              </> : <>
                <option value="claude-haiku-4-5-20251001">claude-haiku-4-5 (recomendado)</option>
                <option value="claude-sonnet-4-6">claude-sonnet-4-6</option>
              </>}
            </select>
          </Field>
          <Field label="Frequência (cron)">
            <input value={ai.cronSchedule}
              onChange={e => setAi(a => ({...a, cronSchedule: e.target.value}))}
              className={inputCls} placeholder="0 */6 * * *"/>
          </Field>
          <Field label="Status">
            <div className="flex items-center gap-3 h-9">
              <Toggle value={ai.enabled} onChange={v => setAi(a => ({...a, enabled: v}))}/>
              <span className="text-sm text-gray-400">{ai.enabled ? 'Worker ativo' : 'Worker inativo'}</span>
            </div>
          </Field>
        </div>
        <div className="mt-3 p-3 bg-blue-500/5 border border-blue-500/20 rounded-lg text-xs text-gray-500">
          <span className="text-blue-400 font-medium">Configuração atual: </span>
          {ai.provider === 'gemini' ? 'Configure GEMINI_API_KEY no arquivo .env do backend.' : 'Configure ANTHROPIC_API_KEY no arquivo .env do backend.'}
        </div>
        <SaveBtn onClick={() => saveSection('ai')}/>
      </Section>

      {/* Banco de dados */}
      <Section title="Banco de Dados" icon={<Database size={14}/>} saved={saved === 'db'}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Host">
            <input defaultValue="kodama.proxy.rlwy.net" readOnly className={inputCls + ' opacity-50 cursor-not-allowed'}/>
          </Field>
          <Field label="Porta">
            <input defaultValue="34016" readOnly className={inputCls + ' opacity-50 cursor-not-allowed'}/>
          </Field>
          <Field label="Banco">
            <input defaultValue="railway" readOnly className={inputCls + ' opacity-50 cursor-not-allowed'}/>
          </Field>
          <Field label="Status">
            <div className="flex items-center gap-2 h-9 text-sm text-emerald-400">
              <CheckCircle size={14}/> Conectado — Railway MySQL
            </div>
          </Field>
        </div>
        <p className="text-xs text-gray-600 mt-2">Configurações de banco são gerenciadas via variáveis de ambiente no backend.</p>
      </Section>

    </div>
  );
}

// -- Componentes auxiliares -------------------------------------

const inputCls = 'w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-amber-500 transition-colors';

function Section({ title, icon, children, saved }: {
  title: string; icon: React.ReactNode; children: React.ReactNode; saved: boolean;
}) {
  return (
    <div className={`bg-gray-900 border rounded-xl p-4 transition-colors ${saved ? 'border-emerald-500/50' : 'border-gray-800'}`}>
      <div className="flex items-center gap-2 mb-4">
        <span className="text-amber-400">{icon}</span>
        <span className="text-sm font-medium text-gray-300">{title}</span>
        {saved && (
          <span className="ml-auto flex items-center gap-1 text-xs text-emerald-400">
            <CheckCircle size={12}/> Salvo
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-xs text-gray-500 mb-1 block">{label}</label>
      {children}
    </div>
  );
}

function SaveBtn({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={onClick}
      className="mt-4 flex items-center gap-2 px-4 py-2 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 rounded-lg text-sm text-amber-400 transition-colors">
      <Save size={13}/> Salvar
    </button>
  );
}

function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button onClick={() => onChange(!value)}
      className={`relative w-10 h-5 rounded-full transition-colors ${value ? 'bg-amber-500' : 'bg-gray-700'}`}>
      <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${value ? 'translate-x-5' : 'translate-x-0.5'}`}/>
    </button>
  );
}
