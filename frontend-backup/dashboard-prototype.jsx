import { useState, useMemo } from "react";
import {
  Home, Monitor, Bell, MapPin, Terminal as TermIcon, Usb, Sparkles,
  FileText, Settings, Sun, Moon, Search, Activity, HardDrive, Cpu,
  AlertTriangle, CheckCircle, Clock, ArrowLeft, User, Users,
  CreditCard, Key, RefreshCw, Filter, Download, Plus, Eye, LogOut,
  Database, Globe, Package, Zap, X, Lock
} from "lucide-react";
import {
  AreaChart, Area, BarChart, Bar,
  XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid
} from "recharts";

const C = {
  BLACK:"#0A0F1E", AMBER:"#EF9F27", BLUE:"#185FA5",
  ELEC:"#378ADD", TEAL:"#1D9E75", TEAL2:"#5DCAA5",
  RED:"#E24B4A", GRAY:"#888780", WHITE:"#F0F6FF", VIOLET:"#534AB7",
};
const DK = { bg:"#080C12",sbg:"#0A0F1E",card:"#111827",border:"#1a2235",text:"#F0F6FF",sub:"#888780",input:"#1a2235",rowHover:"#161f2c",thead:"#0D1117",div:"#1a2235" };
const LT = { bg:"#F0F4F8",sbg:"#0A0F1E",card:"#FFFFFF",border:"#E5E9F0",text:"#0A0F1E",sub:"#888780",input:"#F4F6FA",rowHover:"#F0F4F8",thead:"#F4F6FA",div:"#E5E9F0" };

const MACHINES = [
  {id:1,name:"PC-VENDAS-01",ip:"192.168.1.45",sector:"Vendas",cpu:24,ram:45,disk:62,status:"online",os:"Windows 11",model:"Dell OptiPlex 7090",serial:"SN-2023-001",last:"2 min",mx:28,my:62},
  {id:2,name:"SRV-TI-03",ip:"192.168.1.10",sector:"TI",cpu:78,ram:82,disk:87,status:"warning",os:"Windows Server 2022",model:"HP ProLiant DL380",serial:"SN-2022-003",last:"1 min",mx:62,my:32},
  {id:3,name:"NB-DIR-07",ip:"192.168.1.102",sector:"Diretoria",cpu:0,ram:0,disk:55,status:"offline",os:"Windows 11 Pro",model:"ThinkPad X1 Carbon",serial:"SN-2023-007",last:"2h",mx:75,my:58},
  {id:4,name:"PC-MKT-12",ip:"192.168.1.78",sector:"Marketing",cpu:56,ram:91,disk:44,status:"warning",os:"Windows 10",model:"Lenovo ThinkCentre M70",serial:"SN-2021-012",last:"30s",mx:38,my:42},
  {id:5,name:"PC-FINANC-04",ip:"192.168.1.54",sector:"Financeiro",cpu:15,ram:38,disk:71,status:"online",os:"Windows 11",model:"Dell OptiPlex 3090",serial:"SN-2022-004",last:"5 min",mx:55,my:72},
  {id:6,name:"NB-VENDAS-02",ip:"192.168.1.89",sector:"Vendas",cpu:33,ram:52,disk:48,status:"online",os:"Windows 11",model:"HP EliteBook 840 G8",serial:"SN-2023-002",last:"1 min",mx:22,my:52},
  {id:7,name:"SRV-FILE-01",ip:"192.168.1.5",sector:"TI",cpu:12,ram:28,disk:76,status:"online",os:"Windows Server 2019",model:"Dell PowerEdge R740",serial:"SN-2020-001",last:"45s",mx:65,my:25},
  {id:8,name:"PC-RH-06",ip:"192.168.1.67",sector:"RH",cpu:8,ram:32,disk:41,status:"online",os:"Windows 11",model:"HP ProDesk 400 G7",serial:"SN-2022-006",last:"3 min",mx:46,my:56},
];
const ALERTS = [
  {id:1,machine:"SRV-TI-03",type:"critical",msg:"Disco acima de 85% (atual: 87%)",time:"14:23",status:"active"},
  {id:2,machine:"NB-DIR-07",type:"critical",msg:"Máquina offline há 2 horas",time:"12:10",status:"active"},
  {id:3,machine:"PC-MKT-12",type:"warning",msg:"RAM acima de 90% (atual: 91%)",time:"14:45",status:"active"},
  {id:4,machine:"SRV-FILE-01",type:"info",msg:"Backup automático concluído com sucesso",time:"13:00",status:"resolved"},
  {id:5,machine:"PC-FINANC-04",type:"warning",msg:"Temperatura CPU elevada (78°C)",time:"11:30",status:"resolved"},
  {id:6,machine:"PC-VENDAS-01",type:"info",msg:"Agente Spektr atualizado para v2.3.1",time:"09:15",status:"resolved"},
];
const SOFTWARE = [
  {name:"Microsoft Office 365",version:"16.0.17030",vendor:"Microsoft",date:"2024-01-15"},
  {name:"Google Chrome",version:"120.0.6099.130",vendor:"Google",date:"2024-03-01"},
  {name:"Spektr Agent",version:"2.3.1",vendor:"Spektr",date:"2025-05-10"},
  {name:"Adobe Acrobat Reader",version:"23.006.20380",vendor:"Adobe",date:"2023-11-20"},
  {name:"7-Zip",version:"23.01",vendor:"Igor Pavlov",date:"2023-06-10"},
  {name:"VLC Media Player",version:"3.0.20",vendor:"VideoLAN",date:"2023-04-22"},
];
const AUDIT = [
  {id:1,user:"Breno Mattos",action:"Terminal remoto aberto",machine:"SRV-TI-03",time:"14:30:22",ip:"192.168.1.200",type:"remote"},
  {id:2,user:"Breno Mattos",action:"Porta USB bloqueada",machine:"PC-MKT-12",time:"14:15:08",ip:"192.168.1.200",type:"control"},
  {id:3,user:"Sistema",action:"Alerta gerado: disco crítico",machine:"SRV-TI-03",time:"14:23:00",ip:"—",type:"system"},
  {id:4,user:"Breno Mattos",action:"Deploy: Spektr Agent v2.3.1",machine:"PC-VENDAS-01",time:"09:14:55",ip:"192.168.1.200",type:"deploy"},
  {id:5,user:"Sistema",action:"Backup automático concluído",machine:"SRV-FILE-01",time:"13:00:01",ip:"—",type:"system"},
  {id:6,user:"Breno Mattos",action:"Alerta marcado como resolvido",machine:"PC-FINANC-04",time:"12:45:32",ip:"192.168.1.200",type:"alert"},
];
const genTel = (m) => Array.from({length:24},(_,i)=>({
  t:`${String(i).padStart(2,"0")}:00`,
  cpu:Math.max(5,Math.min(99, m.cpu+12*Math.sin(i*.5+m.id)+4*Math.sin(i*.2))),
  ram:Math.max(10,Math.min(99, m.ram+6*Math.sin(i*.3+m.id*2))),
  disk:Math.max(20,Math.min(99, m.disk+2*Math.sin(i*.1+m.id))),
}));

// ── MICRO COMPONENTS ──────────────────────────────────────────
const Dot = ({s, size=8}) => {
  const col = {online:C.TEAL,warning:C.AMBER,offline:C.RED}[s]||C.GRAY;
  return (
    <span style={{position:"relative",display:"inline-flex",alignItems:"center",justifyContent:"center",width:size+4,height:size+4}}>
      {s==="online" && <span style={{position:"absolute",borderRadius:"50%",backgroundColor:C.TEAL,opacity:.3,width:size,height:size,animation:"ping 1.5s infinite"}}/>}
      <span style={{borderRadius:"50%",display:"block",backgroundColor:col,width:size,height:size}}/>
    </span>
  );
};
const UsageBar = ({v, h=4}) => {
  const col = v>85?C.RED:v>70?C.AMBER:C.TEAL;
  return (
    <div style={{height:h,backgroundColor:"#1a2235",borderRadius:99,overflow:"hidden",width:"100%"}}>
      <div style={{height:"100%",width:`${Math.min(100,v)}%`,backgroundColor:col,borderRadius:99}}/>
    </div>
  );
};
const Badge = ({children, col="gray"}) => {
  const m = {gray:{backgroundColor:"#1a2235",color:C.GRAY},blue:{backgroundColor:"#0d2035",color:C.ELEC},amber:{backgroundColor:"#2d1a00",color:C.AMBER},green:{backgroundColor:"#0a2e1a",color:C.TEAL},red:{backgroundColor:"#2d0a0a",color:C.RED}};
  return <span style={{...m[col]||m.gray,fontSize:10,fontWeight:700,padding:"2px 7px",borderRadius:4,display:"inline-block"}}>{children}</span>;
};
const Btn = ({children,bg=C.BLUE,color=C.WHITE,onClick,style={}}) => (
  <button onClick={onClick} style={{backgroundColor:bg,color,fontWeight:700,fontSize:12,padding:"7px 14px",borderRadius:8,border:"none",cursor:"pointer",...style}}>{children}</button>
);
const Card = ({children,t,style={}}) => (
  <div style={{backgroundColor:t.card,border:`1px solid ${t.border}`,borderRadius:12,padding:16,...style}}>{children}</div>
);

// ── SIDEBAR ────────────────────────────────────────────────────
const NAV = [
  {g:"Principal",items:[
    {id:"dashboard",label:"Dashboard",icon:Home},
    {id:"fleet",label:"Parque de Máquinas",icon:Monitor},
    {id:"alerts",label:"Alertas",icon:Bell,badge:3},
  ]},
  {g:"Controle",items:[
    {id:"map",label:"Mapa",icon:MapPin,plan:"INT"},
    {id:"terminal",label:"Terminal Remoto",icon:TermIcon,plan:"INT"},
    {id:"usb",label:"Bloqueio USB",icon:Usb,plan:"INT"},
  ]},
  {g:"Inteligência",items:[
    {id:"ai",label:"IA Preditiva",icon:Sparkles,plan:"PREM"},
    {id:"reports",label:"Relatórios LGPD",icon:FileText,plan:"PREM"},
  ]},
  {g:"Sistema",items:[
    {id:"settings",label:"Configurações",icon:Settings},
  ]},
];

function Sidebar({page, setPage, dark, setDark}) {
  return (
    <div style={{width:220,backgroundColor:C.BLACK,borderRight:"1px solid #1a2235",display:"flex",flexDirection:"column",height:"100%",flexShrink:0}}>
      <div style={{padding:"16px 16px 12px",borderBottom:"1px solid #1a2235"}}>
        <div style={{display:"flex",alignItems:"center",gap:8}}>
          <svg width="18" height="15" viewBox="0 0 18 15">
            <polygon points="9,1 3,14 15,14" fill="#0D1117"/>
            <polygon points="9,7.5 15,1 15,7" fill={C.BLUE}/>
            <polygon points="9,7.5 15,7 15,10" fill={C.AMBER}/>
            <polygon points="9,7.5 15,10 15,14" fill={C.TEAL}/>
          </svg>
          <span style={{color:C.WHITE,fontWeight:900,letterSpacing:"0.12em",fontSize:14}}>SPEKTR</span>
        </div>
        <div style={{color:C.GRAY,fontSize:8,letterSpacing:"0.2em",marginTop:2}}>FULL SPECTRUM CONTROL</div>
      </div>

      <nav style={{flex:1,overflowY:"auto",padding:"8px 0"}}>
        {NAV.map(g => (
          <div key={g.g}>
            <div style={{padding:"10px 14px 4px",fontSize:9,fontWeight:700,color:"#444441",letterSpacing:"0.1em",textTransform:"uppercase"}}>{g.g}</div>
            {g.items.map(item => {
              const active = page===item.id;
              const Icon = item.icon;
              return (
                <button key={item.id} onClick={()=>setPage(item.id)} style={{
                  width:"100%",display:"flex",alignItems:"center",gap:8,padding:"9px 16px",
                  background:active?"#111827":"transparent",color:active?C.WHITE:C.GRAY,
                  borderLeft:`3px solid ${active?C.AMBER:"transparent"}`,
                  border:"none",borderLeft:`3px solid ${active?C.AMBER:"transparent"}`,
                  cursor:"pointer",fontSize:12,textAlign:"left",transition:"all .15s"
                }}>
                  <Icon size={13} style={{flexShrink:0}}/>
                  <span style={{flex:1,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{item.label}</span>
                  {item.badge && <span style={{background:"#1a2235",color:C.AMBER,fontSize:9,fontWeight:700,padding:"1px 5px",borderRadius:99}}>{item.badge}</span>}
                  {item.plan && <span style={{background:item.plan==="PREM"?"#2d1a00":"#0d2035",color:item.plan==="PREM"?C.AMBER:C.ELEC,fontSize:9,fontWeight:700,padding:"1px 5px",borderRadius:4}}>{item.plan}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div style={{padding:12,borderTop:"1px solid #1a2235"}}>
        <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:12}}>
          <Moon size={11} style={{color:C.GRAY}}/>
          <button onClick={()=>setDark(!dark)} style={{position:"relative",flex:1,height:20,background:dark?"#1a2235":"#E5E9F0",borderRadius:99,border:"none",cursor:"pointer"}}>
            <span style={{position:"absolute",top:2,width:16,height:16,borderRadius:"50%",backgroundColor:C.AMBER,transition:"left .2s",left:dark?"calc(100% - 18px)":"2px",display:"block"}}/>
          </button>
          <Sun size={11} style={{color:C.GRAY}}/>
        </div>
        <div style={{display:"flex",alignItems:"center",gap:8}}>
          <div style={{width:28,height:28,borderRadius:"50%",background:C.BLUE,display:"flex",alignItems:"center",justifyContent:"center",fontSize:10,fontWeight:700,color:C.WHITE,flexShrink:0}}>BM</div>
          <div style={{flex:1,minWidth:0}}>
            <div style={{fontSize:11,fontWeight:600,color:C.WHITE,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>Breno Mattos</div>
            <div style={{fontSize:9,fontWeight:700,color:C.AMBER}}>▲ Premium</div>
          </div>
          <LogOut size={12} style={{color:C.GRAY,cursor:"pointer"}}/>
        </div>
      </div>
    </div>
  );
}

// ── TOP BAR ────────────────────────────────────────────────────
function TopBar({title, sub, dark}) {
  const t = dark?DK:LT;
  return (
    <div style={{height:56,display:"flex",alignItems:"center",padding:"0 24px",gap:16,backgroundColor:t.card,borderBottom:`1px solid ${t.border}`,flexShrink:0}}>
      <div style={{flex:1}}>
        <div style={{fontWeight:700,fontSize:14,color:t.text}}>{title}</div>
        {sub && <div style={{fontSize:11,color:t.sub}}>{sub}</div>}
      </div>
      <div style={{display:"flex",alignItems:"center",gap:8,background:t.input,border:`1px solid ${t.border}`,borderRadius:8,padding:"6px 12px"}}>
        <Search size={12} style={{color:t.sub}}/>
        <input style={{background:"transparent",border:"none",outline:"none",fontSize:12,color:t.text,width:128}} placeholder="Buscar…"/>
      </div>
      <button style={{position:"relative",background:"none",border:"none",cursor:"pointer",color:t.sub,padding:8}}>
        <Bell size={16}/>
        <span style={{position:"absolute",top:6,right:6,width:7,height:7,borderRadius:"50%",backgroundColor:C.RED}}/>
      </button>
    </div>
  );
}

// ── DASHBOARD ─────────────────────────────────────────────────
function Dashboard({dark}) {
  const t = dark?DK:LT;
  const data = useMemo(()=>genTel({id:0,cpu:35,ram:55,disk:68}),[]);
  const online = MACHINES.filter(m=>m.status==="online").length;
  const activeA = ALERTS.filter(a=>a.status==="active").length;
  const critD = MACHINES.filter(m=>m.disk>85).length;
  const avgCpu = Math.round(MACHINES.filter(m=>m.status!=="offline").reduce((a,m)=>a+m.cpu,0)/MACHINES.filter(m=>m.status!=="offline").length);

  return (
    <div style={{padding:24,display:"flex",flexDirection:"column",gap:20}}>
      {/* Metrics */}
      <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:14}}>
        {[
          {l:"Dispositivos Online",v:online,d:`de ${MACHINES.length} totais`,c:C.TEAL,icon:Monitor},
          {l:"Alertas Ativos",v:activeA,d:"2 críticos",c:C.RED,icon:AlertTriangle},
          {l:"Disco Crítico",v:critD,d:"acima de 85%",c:C.AMBER,icon:HardDrive},
          {l:"CPU Média",v:`${avgCpu}%`,d:"saudável",c:C.BLUE,icon:Activity},
        ].map(m=>(
          <Card key={m.l} t={t}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
              <span style={{fontSize:10,fontWeight:700,color:t.sub,textTransform:"uppercase",letterSpacing:"0.05em"}}>{m.l}</span>
              <m.icon size={15} style={{color:m.c}}/>
            </div>
            <div style={{fontSize:28,fontWeight:900,color:m.c,lineHeight:1}}>{m.v}</div>
            <div style={{fontSize:11,color:m.c,marginTop:4}}>{m.d}</div>
          </Card>
        ))}
      </div>

      {/* Chart + alerts */}
      <div style={{display:"grid",gridTemplateColumns:"1fr 280px",gap:14}}>
        <Card t={t}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:14}}>
            <div>
              <div style={{fontWeight:600,fontSize:13,color:t.text}}>Telemetria do Parque</div>
              <div style={{fontSize:11,color:t.sub}}>Últimas 24h · média de todos os dispositivos</div>
            </div>
            <div style={{display:"flex",gap:12,fontSize:11,color:t.sub}}>
              <span style={{display:"flex",alignItems:"center",gap:4}}><span style={{width:8,height:8,borderRadius:"50%",backgroundColor:C.BLUE,display:"inline-block"}}/> CPU</span>
              <span style={{display:"flex",alignItems:"center",gap:4}}><span style={{width:8,height:8,borderRadius:"50%",backgroundColor:C.TEAL,display:"inline-block"}}/> RAM</span>
            </div>
          </div>
          <ResponsiveContainer width="100%" height={155}>
            <AreaChart data={data} margin={{top:0,right:0,bottom:0,left:-20}}>
              <CartesianGrid strokeDasharray="3 3" stroke={dark?"#1a2235":"#E5E9F0"}/>
              <XAxis dataKey="t" tick={{fontSize:9,fill:t.sub}} tickLine={false} interval={3}/>
              <YAxis tick={{fontSize:9,fill:t.sub}} tickLine={false} domain={[0,100]}/>
              <Tooltip contentStyle={{backgroundColor:t.card,borderColor:t.border,borderRadius:8,fontSize:11}}/>
              <Area type="monotone" dataKey="cpu" stroke={C.BLUE} fill={C.BLUE} fillOpacity={.15} strokeWidth={2}/>
              <Area type="monotone" dataKey="ram" stroke={C.TEAL} fill={C.TEAL} fillOpacity={.1} strokeWidth={2}/>
            </AreaChart>
          </ResponsiveContainer>
        </Card>
        <Card t={t}>
          <div style={{fontWeight:600,fontSize:13,color:t.text,marginBottom:12}}>Alertas Ativos</div>
          <div style={{display:"flex",flexDirection:"column",gap:8}}>
            {ALERTS.filter(a=>a.status==="active").map(a=>(
              <div key={a.id} style={{background:t.thead,borderRadius:8,padding:"8px 10px",display:"flex",gap:8,alignItems:"flex-start"}}>
                <AlertTriangle size={12} style={{color:a.type==="critical"?C.RED:C.AMBER,flexShrink:0,marginTop:1}}/>
                <div style={{minWidth:0}}>
                  <div style={{fontSize:11,fontWeight:700,color:t.text,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{a.machine}</div>
                  <div style={{fontSize:11,color:t.sub,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{a.msg}</div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Quick table */}
      <div style={{backgroundColor:t.card,border:`1px solid ${t.border}`,borderRadius:12,overflow:"hidden"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"12px 16px",borderBottom:`1px solid ${t.border}`}}>
          <span style={{fontWeight:600,fontSize:13,color:t.text}}>Máquinas — Visão Rápida</span>
          <span style={{fontSize:12,fontWeight:600,color:C.BLUE,cursor:"pointer"}}>Ver todas →</span>
        </div>
        <table style={{width:"100%",borderCollapse:"collapse"}}>
          <thead>
            <tr style={{backgroundColor:t.thead}}>
              {["","Nome","Setor","CPU","RAM","Disco","Última atividade"].map(h=>(
                <th key={h} style={{textAlign:"left",padding:"8px 16px",fontSize:10,fontWeight:700,color:t.sub,textTransform:"uppercase",letterSpacing:"0.05em"}}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {MACHINES.slice(0,5).map(m=>(
              <tr key={m.id} style={{borderTop:`1px solid ${t.div}`}}>
                <td style={{padding:"9px 16px"}}><Dot s={m.status}/></td>
                <td style={{padding:"9px 16px"}}><div style={{fontSize:11,fontWeight:700,color:t.text}}>{m.name}</div><div style={{fontSize:10,color:t.sub}}>{m.ip}</div></td>
                <td style={{padding:"9px 16px",fontSize:11,color:t.sub}}>{m.sector}</td>
                <td style={{padding:"9px 16px",minWidth:70}}><div style={{fontSize:11,color:t.text,marginBottom:3}}>{m.cpu}%</div><UsageBar v={m.cpu}/></td>
                <td style={{padding:"9px 16px",minWidth:70}}><div style={{fontSize:11,color:t.text,marginBottom:3}}>{m.ram}%</div><UsageBar v={m.ram}/></td>
                <td style={{padding:"9px 16px",minWidth:70}}><div style={{fontSize:11,color:t.text,marginBottom:3}}>{m.disk}%</div><UsageBar v={m.disk}/></td>
                <td style={{padding:"9px 16px"}}><div style={{display:"flex",alignItems:"center",gap:4}}><Clock size={10} style={{color:t.sub}}/><span style={{fontSize:11,color:t.sub}}>{m.last}</span></div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── FLEET ─────────────────────────────────────────────────────
function Fleet({dark, onSelect}) {
  const t = dark?DK:LT;
  const [f,setF] = useState("all");
  const filtered = f==="all"?MACHINES:MACHINES.filter(m=>m.status===f);
  return (
    <div style={{padding:24,display:"flex",flexDirection:"column",gap:16}}>
      <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:12}}>
        {[{l:"Total",v:MACHINES.length,c:t.text},{l:"Online",v:MACHINES.filter(m=>m.status==="online").length,c:C.TEAL},{l:"Atenção",v:MACHINES.filter(m=>m.status==="warning").length,c:C.AMBER},{l:"Offline",v:MACHINES.filter(m=>m.status==="offline").length,c:C.RED}].map(s=>(
          <div key={s.l} style={{backgroundColor:t.card,border:`1px solid ${t.border}`,borderRadius:12,padding:"12px 16px",display:"flex",alignItems:"center",gap:12}}>
            <div style={{fontSize:28,fontWeight:900,color:s.c}}>{s.v}</div>
            <div style={{fontSize:11,color:t.sub}}>{s.l}</div>
          </div>
        ))}
      </div>
      <div style={{display:"flex",gap:10,alignItems:"center"}}>
        <div style={{display:"flex",gap:4,padding:4,background:t.card,border:`1px solid ${t.border}`,borderRadius:8}}>
          {["all","online","warning","offline"].map(v=>(
            <button key={v} onClick={()=>setF(v)} style={{padding:"5px 12px",borderRadius:6,fontSize:11,fontWeight:600,border:"none",cursor:"pointer",backgroundColor:f===v?C.BLUE:"transparent",color:f===v?C.WHITE:t.sub,textTransform:"capitalize"}}>{v==="all"?"Todos":v}</button>
          ))}
        </div>
        <div style={{flex:1}}/>
        <button style={{display:"flex",alignItems:"center",gap:6,padding:"6px 12px",borderRadius:8,border:`1px solid ${t.border}`,background:t.card,color:t.sub,fontSize:11,cursor:"pointer"}}><Filter size={11}/>Filtros</button>
        <button style={{display:"flex",alignItems:"center",gap:6,padding:"6px 12px",borderRadius:8,border:`1px solid ${t.border}`,background:t.card,color:t.sub,fontSize:11,cursor:"pointer"}}><Download size={11}/>Exportar</button>
      </div>
      <div style={{backgroundColor:t.card,border:`1px solid ${t.border}`,borderRadius:12,overflow:"hidden"}}>
        <table style={{width:"100%",borderCollapse:"collapse"}}>
          <thead>
            <tr style={{backgroundColor:t.thead}}>
              {["","Nome","Setor","IP","CPU","RAM","Disco","Última","Ações"].map(h=>(
                <th key={h} style={{textAlign:"left",padding:"10px 16px",fontSize:10,fontWeight:700,color:t.sub,textTransform:"uppercase",letterSpacing:"0.05em",borderBottom:`1px solid ${t.border}`}}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map(m=>(
              <tr key={m.id} onClick={()=>onSelect(m)} style={{borderTop:`1px solid ${t.div}`,cursor:"pointer"}}
                onMouseEnter={e=>e.currentTarget.style.backgroundColor=t.rowHover}
                onMouseLeave={e=>e.currentTarget.style.backgroundColor="transparent"}>
                <td style={{padding:"10px 16px"}}><Dot s={m.status}/></td>
                <td style={{padding:"10px 16px"}}><div style={{fontSize:11,fontWeight:700,color:t.text}}>{m.name}</div><div style={{fontSize:10,color:t.sub}}>{m.model}</div></td>
                <td style={{padding:"10px 16px"}}><Badge col={m.sector==="TI"?"blue":"gray"}>{m.sector}</Badge></td>
                <td style={{padding:"10px 16px",fontSize:11,fontFamily:"monospace",color:t.sub}}>{m.ip}</td>
                <td style={{padding:"10px 16px",minWidth:70}}><div style={{fontSize:11,color:m.cpu>80?C.RED:m.cpu>60?C.AMBER:t.text,marginBottom:3}}>{m.cpu}%</div><UsageBar v={m.cpu}/></td>
                <td style={{padding:"10px 16px",minWidth:70}}><div style={{fontSize:11,color:m.ram>80?C.RED:m.ram>60?C.AMBER:t.text,marginBottom:3}}>{m.ram}%</div><UsageBar v={m.ram}/></td>
                <td style={{padding:"10px 16px",minWidth:70}}><div style={{fontSize:11,color:m.disk>85?C.RED:m.disk>70?C.AMBER:t.text,marginBottom:3}}>{m.disk}%</div><UsageBar v={m.disk}/></td>
                <td style={{padding:"10px 16px"}}><div style={{display:"flex",alignItems:"center",gap:4}}><Clock size={10} style={{color:t.sub}}/><span style={{fontSize:11,color:t.sub}}>{m.last}</span></div></td>
                <td style={{padding:"10px 16px"}}><button onClick={e=>{e.stopPropagation();onSelect(m);}} style={{background:"none",border:"none",cursor:"pointer",color:C.BLUE,padding:4}}><Eye size={13}/></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── MACHINE DETAIL ─────────────────────────────────────────────
function MachineDetail({dark, machine, onBack}) {
  const t = dark?DK:LT;
  const [tab,setTab] = useState("overview");
  const data = useMemo(()=>genTel(machine),[machine.id]);
  const tabs = [{id:"overview",l:"Visão Geral"},{id:"telemetria",l:"Telemetria"},{id:"inventario",l:"Inventário"},{id:"acoes",l:"Ações Remotas"},{id:"historico",l:"Histórico"}];

  return (
    <div style={{padding:24}}>
      <button onClick={onBack} style={{display:"flex",alignItems:"center",gap:6,color:C.BLUE,background:"none",border:"none",cursor:"pointer",fontSize:12,fontWeight:600,marginBottom:16}}>
        <ArrowLeft size={13}/> Voltar ao parque
      </button>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:16}}>
        <div style={{display:"flex",alignItems:"center",gap:12}}>
          <Dot s={machine.status} size={11}/>
          <div>
            <h2 style={{fontSize:20,fontWeight:900,color:t.text,margin:0}}>{machine.name}</h2>
            <div style={{fontSize:12,color:t.sub}}>{machine.model} · {machine.ip} · {machine.sector}</div>
          </div>
        </div>
        <div style={{display:"flex",gap:8}}>
          <Btn bg={C.BLUE}><TermIcon size={12} style={{marginRight:6}}/>Terminal</Btn>
          <Btn bg="transparent" color={t.text} style={{border:`1px solid ${t.border}`}}><RefreshCw size={12} style={{marginRight:6}}/>Atualizar</Btn>
        </div>
      </div>

      {/* Tab bar */}
      <div style={{display:"flex",gap:0,borderBottom:`1px solid ${t.border}`,marginBottom:20}}>
        {tabs.map(tb=>(
          <button key={tb.id} onClick={()=>setTab(tb.id)} style={{padding:"8px 16px",fontSize:11,fontWeight:600,background:"none",border:"none",cursor:"pointer",borderBottom:`2px solid ${tab===tb.id?C.AMBER:"transparent"}`,color:tab===tb.id?t.text:t.sub}}>
            {tb.l}
          </button>
        ))}
      </div>

      {tab==="overview" && (
        <div style={{display:"grid",gridTemplateColumns:"240px 1fr",gap:14}}>
          <Card t={t} style={{display:"flex",flexDirection:"column",gap:10}}>
            <div style={{fontWeight:600,fontSize:13,color:t.text,marginBottom:4}}>Hardware</div>
            {[{l:"Processador",v:"Intel Core i7-12700"},{l:"RAM",v:"16 GB DDR4"},{l:"Disco",v:"512 GB SSD NVMe"},{l:"S.O.",v:machine.os},{l:"Nº de série",v:machine.serial}].map(i=>(
              <div key={i.l}><div style={{fontSize:10,color:t.sub,marginBottom:1}}>{i.l}</div><div style={{fontSize:11,fontWeight:600,color:t.text}}>{i.v}</div></div>
            ))}
          </Card>
          <div style={{display:"flex",flexDirection:"column",gap:12}}>
            <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:12}}>
              {[{l:"CPU",v:machine.cpu,icon:Cpu,c:machine.cpu>80?C.RED:C.BLUE},{l:"RAM",v:machine.ram,icon:Database,c:machine.ram>80?C.RED:C.TEAL},{l:"Disco",v:machine.disk,icon:HardDrive,c:machine.disk>85?C.RED:machine.disk>70?C.AMBER:C.TEAL2}].map(m=>(
                <Card key={m.l} t={t}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:10}}>
                    <span style={{fontSize:10,fontWeight:700,color:t.sub,textTransform:"uppercase"}}>{m.l}</span>
                    <m.icon size={13} style={{color:m.c}}/>
                  </div>
                  <div style={{fontSize:30,fontWeight:900,color:m.c,marginBottom:8}}>{m.v}%</div>
                  <UsageBar v={m.v} h={6}/>
                </Card>
              ))}
            </div>
            <Card t={t}>
              <div style={{fontWeight:600,fontSize:13,color:t.text,marginBottom:10}}>Status da Máquina</div>
              <div style={{display:"flex",gap:24,flexWrap:"wrap"}}>
                {[{l:"Status",v:machine.status,c:machine.status==="online"?C.TEAL:machine.status==="warning"?C.AMBER:C.RED},{l:"Setor",v:machine.sector,c:t.text},{l:"IP",v:machine.ip,c:t.text},{l:"Última atividade",v:machine.last,c:t.text},{l:"Agente Spektr",v:"v2.3.1 ✓",c:C.TEAL}].map(i=>(
                  <div key={i.l}><div style={{fontSize:10,color:t.sub,marginBottom:2}}>{i.l}</div><div style={{fontSize:11,fontWeight:700,color:i.c,textTransform:"capitalize"}}>{i.v}</div></div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab==="telemetria" && (
        <div style={{display:"flex",flexDirection:"column",gap:14}}>
          {[{k:"cpu",l:"CPU Usage",c:C.BLUE},{k:"ram",l:"RAM Usage",c:C.TEAL},{k:"disk",l:"Uso de Disco",c:C.AMBER}].map(ch=>(
            <Card key={ch.k} t={t}>
              <div style={{fontWeight:600,fontSize:13,color:t.text,marginBottom:12}}>{ch.l} — Últimas 24h</div>
              <ResponsiveContainer width="100%" height={110}>
                <AreaChart data={data} margin={{top:0,right:0,bottom:0,left:-20}}>
                  <CartesianGrid strokeDasharray="3 3" stroke={dark?"#1a2235":"#E5E9F0"}/>
                  <XAxis dataKey="t" tick={{fontSize:9,fill:t.sub}} tickLine={false} interval={3}/>
                  <YAxis tick={{fontSize:9,fill:t.sub}} tickLine={false} domain={[0,100]}/>
                  <Tooltip contentStyle={{backgroundColor:t.card,borderColor:t.border,borderRadius:8,fontSize:11}}/>
                  <Area type="monotone" dataKey={ch.k} stroke={ch.c} fill={ch.c} fillOpacity={.15} strokeWidth={2}/>
                </AreaChart>
              </ResponsiveContainer>
            </Card>
          ))}
        </div>
      )}

      {tab==="inventario" && (
        <div style={{backgroundColor:t.card,border:`1px solid ${t.border}`,borderRadius:12,overflow:"hidden"}}>
          <div style={{padding:"12px 16px",borderBottom:`1px solid ${t.border}`,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
            <span style={{fontWeight:600,fontSize:13,color:t.text}}>Software Instalado</span>
            <Badge col="blue">{SOFTWARE.length} itens</Badge>
          </div>
          <table style={{width:"100%",borderCollapse:"collapse"}}>
            <thead><tr style={{backgroundColor:t.thead}}>{["Nome","Versão","Fabricante","Instalado em"].map(h=><th key={h} style={{textAlign:"left",padding:"8px 16px",fontSize:10,fontWeight:700,color:t.sub,textTransform:"uppercase",letterSpacing:"0.05em"}}>{h}</th>)}</tr></thead>
            <tbody>{SOFTWARE.map((s,i)=><tr key={i} style={{borderTop:`1px solid ${t.div}`}}><td style={{padding:"9px 16px",fontSize:11,fontWeight:600,color:t.text}}>{s.name}</td><td style={{padding:"9px 16px",fontSize:11,fontFamily:"monospace",color:t.sub}}>{s.version}</td><td style={{padding:"9px 16px",fontSize:11,color:t.sub}}>{s.vendor}</td><td style={{padding:"9px 16px",fontSize:11,color:t.sub}}>{s.date}</td></tr>)}</tbody>
          </table>
        </div>
      )}

      {tab==="acoes" && (
        <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:14}}>
          {[{l:"Terminal Remoto",d:"Abrir terminal invisível com audit log automático",icon:TermIcon,c:C.BLUE,btn:"Conectar"},
            {l:"Deploy Silencioso",d:"Instalar software sem intervenção do usuário",icon:Package,c:C.TEAL,btn:"Iniciar Deploy"},
            {l:"Controle USB",d:"Bloquear ou desbloquear portas USB do dispositivo",icon:Usb,c:C.AMBER,btn:"Gerenciar USB"},
            {l:"Reiniciar",d:"Reiniciar o dispositivo remotamente de forma segura",icon:RefreshCw,c:C.GRAY,btn:"Reiniciar"},
            {l:"Coletar Inventário",d:"Forçar coleta imediata de hardware e software",icon:Database,c:C.ELEC,btn:"Coletar Agora"},
            {l:"Desligar",d:"Desligar o dispositivo de forma controlada",icon:Globe,c:C.RED,btn:"Desligar"},
          ].map(a=>(
            <Card key={a.l} t={t}>
              <a.icon size={20} style={{color:a.c,marginBottom:8}}/>
              <div style={{fontSize:13,fontWeight:600,color:t.text,marginBottom:4}}>{a.l}</div>
              <div style={{fontSize:11,color:t.sub,marginBottom:12}}>{a.d}</div>
              <Btn bg={a.c} style={{width:"100%",display:"block"}}>{a.btn}</Btn>
            </Card>
          ))}
        </div>
      )}

      {tab==="historico" && (
        <div style={{backgroundColor:t.card,border:`1px solid ${t.border}`,borderRadius:12,overflow:"hidden"}}>
          <table style={{width:"100%",borderCollapse:"collapse"}}>
            <thead><tr style={{backgroundColor:t.thead}}>{["Horário","Técnico","Ação","IP Origem"].map(h=><th key={h} style={{textAlign:"left",padding:"10px 16px",fontSize:10,fontWeight:700,color:t.sub,textTransform:"uppercase",letterSpacing:"0.05em",borderBottom:`1px solid ${t.border}`}}>{h}</th>)}</tr></thead>
            <tbody>{AUDIT.slice(0,4).map(l=><tr key={l.id} style={{borderTop:`1px solid ${t.div}`}}><td style={{padding:"10px 16px",fontSize:11,fontFamily:"monospace",color:t.sub}}>{l.time}</td><td style={{padding:"10px 16px",fontSize:11,fontWeight:700,color:t.text}}>{l.user}</td><td style={{padding:"10px 16px",fontSize:11,color:t.text}}>{l.action}</td><td style={{padding:"10px 16px",fontSize:11,fontFamily:"monospace",color:t.sub}}>{l.ip}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ── ALERTS PAGE ────────────────────────────────────────────────
function AlertsPage({dark}) {
  const t = dark?DK:LT;
  const [f,setF] = useState("all");
  const [alerts,setAlerts] = useState(ALERTS);
  const fl = f==="all"?alerts:f==="active"?alerts.filter(a=>a.status==="active"):f==="resolved"?alerts.filter(a=>a.status==="resolved"):alerts.filter(a=>a.type===f);

  return (
    <div style={{padding:24,display:"flex",flexDirection:"column",gap:16}}>
      <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:12}}>
        {[{l:"Total",v:alerts.length,c:t.text},{l:"Críticos",v:alerts.filter(a=>a.type==="critical").length,c:C.RED},{l:"Avisos",v:alerts.filter(a=>a.type==="warning").length,c:C.AMBER},{l:"Resolvidos",v:alerts.filter(a=>a.status==="resolved").length,c:C.TEAL}].map(s=>(
          <div key={s.l} style={{backgroundColor:t.card,border:`1px solid ${t.border}`,borderRadius:12,padding:"12px 16px",display:"flex",alignItems:"center",gap:12}}>
            <div style={{fontSize:28,fontWeight:900,color:s.c}}>{s.v}</div>
            <div style={{fontSize:11,color:t.sub}}>{s.l}</div>
          </div>
        ))}
      </div>
      <div style={{display:"flex",gap:8}}>
        {["all","active","critical","warning","resolved"].map(v=>(
          <button key={v} onClick={()=>setF(v)} style={{padding:"6px 14px",borderRadius:8,fontSize:11,fontWeight:600,border:`1px solid ${f===v?C.BLUE:t.border}`,backgroundColor:f===v?C.BLUE:t.card,color:f===v?C.WHITE:t.sub,cursor:"pointer"}}>
            {v==="all"?"Todos":v==="active"?"Ativos":v==="critical"?"Críticos":v==="warning"?"Avisos":"Resolvidos"}
          </button>
        ))}
      </div>
      <div style={{backgroundColor:t.card,border:`1px solid ${t.border}`,borderRadius:12,overflow:"hidden"}}>
        <table style={{width:"100%",borderCollapse:"collapse"}}>
          <thead><tr style={{backgroundColor:t.thead}}>{["Severidade","Máquina","Descrição","Horário","Status","Ação"].map(h=><th key={h} style={{textAlign:"left",padding:"10px 16px",fontSize:10,fontWeight:700,color:t.sub,textTransform:"uppercase",letterSpacing:"0.05em",borderBottom:`1px solid ${t.border}`}}>{h}</th>)}</tr></thead>
          <tbody>
            {fl.map(a=>(
              <tr key={a.id} style={{borderTop:`1px solid ${t.div}`}}>
                <td style={{padding:"10px 16px"}}><Badge col={a.type==="critical"?"red":a.type==="warning"?"amber":"blue"}>{a.type==="critical"?"Crítico":a.type==="warning"?"Aviso":"Info"}</Badge></td>
                <td style={{padding:"10px 16px",fontSize:11,fontWeight:700,color:t.text}}>{a.machine}</td>
                <td style={{padding:"10px 16px",fontSize:11,color:t.sub}}>{a.msg}</td>
                <td style={{padding:"10px 16px",fontSize:11,fontFamily:"monospace",color:t.sub}}>{a.time}</td>
                <td style={{padding:"10px 16px"}}><Badge col={a.status==="active"?"red":"green"}>{a.status==="active"?"Ativo":"Resolvido"}</Badge></td>
                <td style={{padding:"10px 16px"}}>
                  {a.status==="active" && <button onClick={()=>setAlerts(prev=>prev.map(al=>al.id===a.id?{...al,status:"resolved"}:al))} style={{fontSize:11,fontWeight:700,padding:"4px 10px",borderRadius:6,backgroundColor:C.TEAL,color:C.WHITE,border:"none",cursor:"pointer"}}>Resolver</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── MAP PAGE ───────────────────────────────────────────────────
function MapPage({dark}) {
  const t = dark?DK:LT;
  const [sel,setSel] = useState(null);
  return (
    <div style={{padding:24,display:"flex",gap:16,height:"calc(100vh - 112px)"}}>
      <div style={{flex:1,borderRadius:12,border:`1px solid ${t.border}`,overflow:"hidden",position:"relative",backgroundColor:dark?"#0a1520":"#dce8f0"}}>
        <div style={{position:"absolute",inset:0,backgroundImage:dark?"linear-gradient(rgba(24,95,165,.06) 1px,transparent 1px),linear-gradient(90deg,rgba(24,95,165,.06) 1px,transparent 1px)":"linear-gradient(rgba(24,95,165,.1) 1px,transparent 1px),linear-gradient(90deg,rgba(24,95,165,.1) 1px,transparent 1px)",backgroundSize:"40px 40px"}}/>
        <div style={{position:"absolute",top:12,left:12,fontSize:11,fontWeight:600,color:t.sub,backgroundColor:dark?"rgba(10,15,30,.85)":"rgba(255,255,255,.9)",padding:"4px 10px",borderRadius:6}}>São Paulo, SP · Escritório Central</div>

        {MACHINES.map(m=>(
          <button key={m.id} onClick={()=>setSel(sel?.id===m.id?null:m)} style={{position:"absolute",transform:"translate(-50%,-50%)",left:`${m.mx}%`,top:`${m.my}%`,background:"none",border:"none",cursor:"pointer",zIndex:10}}>
            <div style={{position:"relative"}}>
              <div style={{width:16,height:16,borderRadius:"50%",backgroundColor:m.status==="online"?C.TEAL:m.status==="warning"?C.AMBER:C.RED,border:`2px solid ${dark?"#080C12":"white"}`,boxShadow:`0 0 10px ${m.status==="online"?C.TEAL:m.status==="warning"?C.AMBER:C.RED}`,transition:"transform .15s"}}/>
            </div>
          </button>
        ))}

        {sel && (
          <div style={{position:"absolute",bottom:16,left:16,backgroundColor:t.card,border:`1px solid ${t.border}`,borderRadius:10,padding:14,minWidth:200,zIndex:20,boxShadow:"0 4px 20px rgba(0,0,0,.3)"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
              <div style={{fontWeight:700,fontSize:12,color:t.text}}>{sel.name}</div>
              <button onClick={()=>setSel(null)} style={{background:"none",border:"none",cursor:"pointer",color:t.sub,padding:0}}><X size={12}/></button>
            </div>
            <div style={{fontSize:11,color:t.sub,marginBottom:8}}>{sel.sector} · {sel.ip}</div>
            {sel.status!=="offline"&&<div style={{display:"flex",gap:12}}><span style={{fontSize:11,color:sel.cpu>80?C.RED:t.sub}}>CPU {sel.cpu}%</span><span style={{fontSize:11,color:sel.disk>85?C.RED:t.sub}}>Disco {sel.disk}%</span></div>}
            <Badge col={sel.status==="online"?"green":sel.status==="warning"?"amber":"red"} style={{marginTop:8}}>{sel.status}</Badge>
          </div>
        )}

        <div style={{position:"absolute",bottom:12,right:12,display:"flex",gap:12,fontSize:11,color:t.sub,backgroundColor:dark?"rgba(10,15,30,.85)":"rgba(255,255,255,.9)",padding:"6px 12px",borderRadius:6}}>
          {[{c:C.TEAL,l:"Online"},{c:C.AMBER,l:"Atenção"},{c:C.RED,l:"Offline"}].map(lg=>(
            <div key={lg.l} style={{display:"flex",alignItems:"center",gap:6}}><div style={{width:9,height:9,borderRadius:"50%",backgroundColor:lg.c}}/>{lg.l}</div>
          ))}
        </div>
      </div>

      <div style={{width:240,display:"flex",flexDirection:"column",gap:10,overflowY:"auto"}}>
        <div style={{fontSize:13,fontWeight:600,color:t.text,flexShrink:0}}>Dispositivos ({MACHINES.length})</div>
        {MACHINES.map(m=>(
          <div key={m.id} onClick={()=>setSel(sel?.id===m.id?null:m)} style={{padding:12,borderRadius:10,border:`1px solid ${sel?.id===m.id?C.BLUE:t.border}`,backgroundColor:sel?.id===m.id?dark?"#111827":"#EBF5FB":t.card,cursor:"pointer",flexShrink:0}}>
            <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:4}}><Dot s={m.status} size={7}/><div style={{fontSize:11,fontWeight:700,color:t.text}}>{m.name}</div></div>
            <div style={{fontSize:10,color:t.sub}}>{m.sector} · {m.ip}</div>
            {m.status!=="offline"&&<div style={{display:"flex",gap:10,marginTop:4}}><span style={{fontSize:10,color:m.cpu>80?C.RED:t.sub}}>CPU {m.cpu}%</span><span style={{fontSize:10,color:m.disk>85?C.RED:t.sub}}>Disco {m.disk}%</span></div>}
          </div>
        ))}
      </div>
    </div>
  );
}

// ── TERMINAL PAGE ──────────────────────────────────────────────
function TerminalPage({dark}) {
  const t = dark?DK:LT;
  const machine = MACHINES[1];
  const [input,setInput] = useState("");
  const [hist,setHist] = useState([
    {type:"sys",text:"Spektr RMM · Terminal Remoto v2.3.1 · Sessão gravada em audit log"},
    {type:"sys",text:`Conectado: ${MACHINES[1].name} (${MACHINES[1].ip}) · ${MACHINES[1].os}`},
    {type:"sys",text:"Modo invisível ativo · usuário remoto não será notificado"},
    {type:"cmd",text:'systeminfo | findstr "OS"'},
    {type:"out",text:"OS Name:    Microsoft Windows Server 2022 Standard"},
    {type:"out",text:"OS Version: 10.0.20348 N/A Build 20348"},
    {type:"cmd",text:"wmic diskdrive get size,status"},
    {type:"out",text:"Size               Status"},
    {type:"out",text:"512107542016       OK"},
    {type:"prompt",text:""},
  ]);
  const handleKey = e => {
    if(e.key==="Enter"&&input.trim()){
      setHist(h=>[...h,{type:"cmd",text:input},{type:"out",text:`Executando: ${input}...`},{type:"prompt",text:""}]);
      setInput("");
    }
  };
  return (
    <div style={{padding:24,display:"flex",flexDirection:"column",gap:14,height:"calc(100vh - 112px)"}}>
      <div style={{backgroundColor:t.card,border:`1px solid ${t.border}`,borderRadius:10,padding:"10px 16px",display:"flex",alignItems:"center",gap:12,flexShrink:0}}>
        <div style={{width:8,height:8,borderRadius:"50%",backgroundColor:C.TEAL}}/>
        <div><div style={{fontSize:11,fontWeight:700,color:t.text}}>Conectado em: {machine.name}</div><div style={{fontSize:10,color:t.sub}}>{machine.ip} · {machine.os} · Sessão ativa · Audit log registrando</div></div>
        <div style={{marginLeft:"auto",display:"flex",gap:8}}>
          <button style={{fontSize:11,padding:"5px 12px",borderRadius:7,border:`1px solid ${t.border}`,backgroundColor:t.card,color:t.sub,cursor:"pointer",fontWeight:600}}>Trocar máquina</button>
          <button style={{fontSize:11,padding:"5px 12px",borderRadius:7,backgroundColor:C.RED,color:C.WHITE,border:"none",cursor:"pointer",fontWeight:600}}>Encerrar sessão</button>
        </div>
      </div>
      <div style={{flex:1,borderRadius:12,overflow:"hidden",border:"1px solid #1a2235",display:"flex",flexDirection:"column",minHeight:0,backgroundColor:"#050810"}}>
        <div style={{display:"flex",alignItems:"center",gap:8,padding:"8px 16px",borderBottom:"1px solid #1a2235",backgroundColor:"#080C12",flexShrink:0}}>
          <div style={{display:"flex",gap:6}}>
            <div style={{width:11,height:11,borderRadius:"50%",backgroundColor:C.RED}}/>
            <div style={{width:11,height:11,borderRadius:"50%",backgroundColor:C.AMBER}}/>
            <div style={{width:11,height:11,borderRadius:"50%",backgroundColor:C.TEAL}}/>
          </div>
          <div style={{fontSize:11,color:C.GRAY,marginLeft:8}}>Terminal — {machine.name}</div>
        </div>
        <div style={{flex:1,padding:16,overflowY:"auto",fontFamily:"monospace",fontSize:12,lineHeight:1.7,minHeight:0}}>
          {hist.map((l,i)=>(
            <div key={i} style={{color:l.type==="sys"?C.ELEC:l.type==="cmd"?C.AMBER:l.type==="prompt"?C.TEAL:"#B4B2A9"}}>
              {l.type==="sys"?`// ${l.text}`:l.type==="cmd"?`> ${l.text}`:l.type==="prompt"?`${machine.name.toLowerCase()} > `:l.text}
            </div>
          ))}
        </div>
        <div style={{display:"flex",alignItems:"center",gap:8,padding:"10px 16px",borderTop:"1px solid #1a2235",flexShrink:0}}>
          <span style={{fontFamily:"monospace",fontSize:12,color:C.TEAL}}>{machine.name.toLowerCase()} {">"}</span>
          <input style={{flex:1,background:"transparent",border:"none",outline:"none",fontFamily:"monospace",fontSize:12,color:C.AMBER}} value={input} onChange={e=>setInput(e.target.value)} onKeyDown={handleKey} placeholder="Digite um comando e pressione Enter…"/>
        </div>
      </div>
    </div>
  );
}

// ── USB PAGE ───────────────────────────────────────────────────
function USBPage({dark}) {
  const t = dark?DK:LT;
  const [blocked,setBlocked] = useState(new Set([2,4]));
  const toggle = id => { const nb=new Set(blocked); blocked.has(id)?nb.delete(id):nb.add(id); setBlocked(nb); };
  return (
    <div style={{padding:24,display:"flex",flexDirection:"column",gap:16}}>
      <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:12}}>
        {[{l:"Total Gerenciadas",v:MACHINES.length,c:t.text},{l:"USB Bloqueado",v:blocked.size,c:C.AMBER},{l:"USB Permitido",v:MACHINES.length-blocked.size,c:C.TEAL}].map(s=>(
          <div key={s.l} style={{backgroundColor:t.card,border:`1px solid ${t.border}`,borderRadius:12,padding:"12px 16px",display:"flex",alignItems:"center",gap:12}}>
            <div style={{fontSize:28,fontWeight:900,color:s.c}}>{s.v}</div>
            <div style={{fontSize:11,color:t.sub}}>{s.l}</div>
          </div>
        ))}
      </div>
      <div style={{backgroundColor:t.card,border:`1px solid ${t.border}`,borderRadius:12,overflow:"hidden"}}>
        <table style={{width:"100%",borderCollapse:"collapse"}}>
          <thead><tr style={{backgroundColor:t.thead}}>{["Máquina","Setor","Status USB","Última alteração","Ação"].map(h=><th key={h} style={{textAlign:"left",padding:"10px 16px",fontSize:10,fontWeight:700,color:t.sub,textTransform:"uppercase",letterSpacing:"0.05em",borderBottom:`1px solid ${t.border}`}}>{h}</th>)}</tr></thead>
          <tbody>
            {MACHINES.map(m=>(
              <tr key={m.id} style={{borderTop:`1px solid ${t.div}`}}>
                <td style={{padding:"10px 16px"}}><div style={{fontSize:11,fontWeight:700,color:t.text}}>{m.name}</div><div style={{fontSize:10,color:t.sub}}>{m.ip}</div></td>
                <td style={{padding:"10px 16px",fontSize:11,color:t.sub}}>{m.sector}</td>
                <td style={{padding:"10px 16px"}}><Badge col={blocked.has(m.id)?"amber":"green"}>{blocked.has(m.id)?"🔒 Bloqueado":"✓ Permitido"}</Badge></td>
                <td style={{padding:"10px 16px",fontSize:11,color:t.sub}}>Hoje 14:15</td>
                <td style={{padding:"10px 16px"}}><button onClick={()=>toggle(m.id)} style={{fontSize:11,fontWeight:700,padding:"4px 12px",borderRadius:6,backgroundColor:blocked.has(m.id)?C.TEAL:C.AMBER,color:C.WHITE,border:"none",cursor:"pointer"}}>{blocked.has(m.id)?"Desbloquear":"Bloquear"}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── AI PAGE ────────────────────────────────────────────────────
function AIPage({dark}) {
  const t = dark?DK:LT;
  const preds = [
    {machine:"SRV-TI-03",risk:92,issue:"Falha de HD iminente",days:14,component:"HD 512GB NVMe",action:"Substituir disco",critical:true},
    {machine:"NB-DIR-07",risk:78,issue:"Temperatura CPU crítica",days:21,component:"CPU/Cooler",action:"Limpar cooler ou substituir pasta térmica",critical:true},
    {machine:"PC-MKT-12",risk:65,issue:"RAM com setores defeituosos",days:30,component:"Módulo RAM 8GB Slot 2",action:"Testar e substituir módulo",critical:false},
    {machine:"SRV-FILE-01",risk:41,issue:"HD com bad sectors detectados",days:60,component:"HD 4TB SATA",action:"Monitorar e planejar substituição",critical:false},
  ];
  const barData = MACHINES.map(m=>({name:m.name.replace("PC-","").replace("SRV-","").replace("NB-",""),risk:preds.find(p=>p.machine===m.name)?.risk||Math.round(15+Math.abs(Math.sin(m.id*3))*22)}));
  return (
    <div style={{padding:24,display:"flex",flexDirection:"column",gap:20}}>
      <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:14}}>
        {[{l:"Máquinas Monitoradas",v:"190",s:"parque completo",c:C.TEAL,icon:Monitor},{l:"Em Risco (>50%)",v:preds.filter(p=>p.risk>50).length,s:"requerem atenção",c:C.AMBER,icon:AlertTriangle},{l:"Críticos (>80%)",v:preds.filter(p=>p.risk>80).length,s:"ação imediata",c:C.RED,icon:Zap}].map(s=>(
          <Card key={s.l} t={t} style={{display:"flex",alignItems:"center",gap:16}}>
            <s.icon size={28} style={{color:s.c,flexShrink:0}}/>
            <div><div style={{fontSize:30,fontWeight:900,color:s.c}}>{s.v}</div><div style={{fontSize:12,fontWeight:600,color:t.text}}>{s.l}</div><div style={{fontSize:11,color:t.sub}}>{s.s}</div></div>
          </Card>
        ))}
      </div>
      <Card t={t}>
        <div style={{fontWeight:600,fontSize:13,color:t.text,marginBottom:14}}>Score de Risco por Máquina</div>
        <ResponsiveContainer width="100%" height={130}>
          <BarChart data={barData} margin={{top:0,right:0,bottom:0,left:-20}}>
            <CartesianGrid strokeDasharray="3 3" stroke={dark?"#1a2235":"#E5E9F0"}/>
            <XAxis dataKey="name" tick={{fontSize:9,fill:t.sub}} tickLine={false}/>
            <YAxis tick={{fontSize:9,fill:t.sub}} tickLine={false} domain={[0,100]}/>
            <Tooltip contentStyle={{backgroundColor:t.card,borderColor:t.border,borderRadius:8,fontSize:11}} formatter={v=>[`${Math.round(v)}% de risco`,"Score"]}/>
            <Bar dataKey="risk" radius={[3,3,0,0]} fill={C.AMBER}/>
          </BarChart>
        </ResponsiveContainer>
      </Card>
      <div style={{display:"flex",flexDirection:"column",gap:12}}>
        {preds.map(p=>(
          <div key={p.machine} style={{backgroundColor:t.card,border:`1px solid ${p.critical?C.RED:t.border}`,borderRadius:12,padding:16}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}>
              <div style={{display:"flex",gap:14,alignItems:"center"}}>
                <div style={{width:52,height:52,borderRadius:10,backgroundColor:p.risk>80?"rgba(226,75,74,.15)":p.risk>60?"rgba(239,159,39,.15)":"rgba(29,158,117,.15)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:14,fontWeight:900,color:p.risk>80?C.RED:p.risk>60?C.AMBER:C.TEAL,flexShrink:0}}>
                  {p.risk}%
                </div>
                <div>
                  <div style={{fontWeight:700,fontSize:13,color:t.text}}>{p.machine}</div>
                  <div style={{fontSize:11,color:t.sub}}>{p.issue}</div>
                  <div style={{fontSize:11,color:t.sub,marginTop:2}}>Componente: {p.component}</div>
                </div>
              </div>
              <div style={{textAlign:"right"}}>
                <div style={{fontSize:11,fontWeight:700,color:p.risk>80?C.RED:C.AMBER}}>Prazo estimado</div>
                <div style={{fontSize:16,fontWeight:900,color:t.text}}>{p.days} dias</div>
              </div>
            </div>
            <div style={{marginTop:12,paddingTop:12,borderTop:`1px solid ${t.div}`,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div style={{fontSize:11,color:t.sub}}>Ação: <span style={{color:t.text,fontWeight:600}}>{p.action}</span></div>
              <button style={{fontSize:11,fontWeight:700,padding:"5px 14px",borderRadius:8,backgroundColor:p.critical?C.RED:C.AMBER,color:p.critical?C.WHITE:C.BLACK,border:"none",cursor:"pointer"}}>Agendar manutenção</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── REPORTS PAGE ───────────────────────────────────────────────
function ReportsPage({dark}) {
  const t = dark?DK:LT;
  const [df,setDf] = useState("today");
  return (
    <div style={{padding:24,display:"flex",flexDirection:"column",gap:16}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}>
        <div><h2 style={{fontSize:18,fontWeight:900,color:t.text,margin:0}}>Trilha de Auditoria LGPD</h2><p style={{fontSize:11,color:t.sub,margin:"4px 0 0"}}>Logs imutáveis · Todas as ações de administradores</p></div>
        <button style={{display:"flex",alignItems:"center",gap:6,padding:"8px 16px",borderRadius:8,backgroundColor:C.BLUE,color:C.WHITE,border:"none",cursor:"pointer",fontSize:12,fontWeight:700}}><Download size={13}/>Exportar PDF Assinado</button>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:12}}>
        {[{l:"Ações hoje",v:AUDIT.length,c:t.text},{l:"Terminais abertos",v:1,c:C.BLUE},{l:"Deploys realizados",v:1,c:C.TEAL},{l:"Bloqueios USB",v:1,c:C.AMBER}].map(s=>(
          <div key={s.l} style={{backgroundColor:t.card,border:`1px solid ${t.border}`,borderRadius:12,padding:"12px 16px",display:"flex",alignItems:"center",gap:12}}>
            <div style={{fontSize:28,fontWeight:900,color:s.c}}>{s.v}</div>
            <div style={{fontSize:11,color:t.sub}}>{s.l}</div>
          </div>
        ))}
      </div>
      <div style={{display:"flex",gap:10,alignItems:"center"}}>
        <div style={{display:"flex",gap:4,padding:4,background:t.card,border:`1px solid ${t.border}`,borderRadius:8}}>
          {["today","week","month"].map(v=><button key={v} onClick={()=>setDf(v)} style={{padding:"5px 12px",borderRadius:6,fontSize:11,fontWeight:600,border:"none",cursor:"pointer",backgroundColor:df===v?C.BLUE:"transparent",color:df===v?C.WHITE:t.sub}}>{v==="today"?"Hoje":v==="week"?"7 dias":"30 dias"}</button>)}
        </div>
        <select style={{padding:"5px 10px",borderRadius:7,border:`1px solid ${t.border}`,backgroundColor:t.card,color:t.text,fontSize:11,outline:"none"}}><option>Todos os técnicos</option><option>Breno Mattos</option></select>
        <select style={{padding:"5px 10px",borderRadius:7,border:`1px solid ${t.border}`,backgroundColor:t.card,color:t.text,fontSize:11,outline:"none"}}><option>Todos os tipos</option><option>Terminal</option><option>Deploy</option><option>Controle</option></select>
      </div>
      <div style={{backgroundColor:t.card,border:`1px solid ${t.border}`,borderRadius:12,overflow:"hidden"}}>
        <table style={{width:"100%",borderCollapse:"collapse"}}>
          <thead><tr style={{backgroundColor:t.thead}}>{["Data/Hora","Técnico","Tipo","Ação","Máquina","IP Origem"].map(h=><th key={h} style={{textAlign:"left",padding:"10px 16px",fontSize:10,fontWeight:700,color:t.sub,textTransform:"uppercase",letterSpacing:"0.05em",borderBottom:`1px solid ${t.border}`}}>{h}</th>)}</tr></thead>
          <tbody>
            {AUDIT.map(l=>(
              <tr key={l.id} style={{borderTop:`1px solid ${t.div}`}}>
                <td style={{padding:"10px 16px",fontSize:11,fontFamily:"monospace",color:t.sub}}>{l.time}</td>
                <td style={{padding:"10px 16px",fontSize:11,fontWeight:700,color:t.text}}>{l.user}</td>
                <td style={{padding:"10px 16px"}}><Badge col={l.type==="remote"?"blue":l.type==="deploy"?"green":l.type==="control"?"amber":"gray"}>{l.type==="remote"?"Terminal":l.type==="deploy"?"Deploy":l.type==="control"?"Controle":"Sistema"}</Badge></td>
                <td style={{padding:"10px 16px",fontSize:11,color:t.text}}>{l.action}</td>
                <td style={{padding:"10px 16px",fontSize:11,fontWeight:700,color:t.text}}>{l.machine}</td>
                <td style={{padding:"10px 16px",fontSize:11,fontFamily:"monospace",color:t.sub}}>{l.ip}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── SETTINGS PAGE ──────────────────────────────────────────────
function SettingsPage({dark}) {
  const t = dark?DK:LT;
  const [tab,setTab] = useState("profile");
  const stabs = [{id:"profile",l:"Perfil",icon:User},{id:"team",l:"Equipe",icon:Users},{id:"plan",l:"Plano & Cobrança",icon:CreditCard},{id:"notifications",l:"Notificações",icon:Bell},{id:"api",l:"API & Integrações",icon:Key}];
  return (
    <div style={{padding:24,display:"flex",gap:24}}>
      <div style={{width:180,flexShrink:0}}>
        <div style={{fontWeight:700,fontSize:13,color:t.text,marginBottom:12}}>Configurações</div>
        <div style={{display:"flex",flexDirection:"column",gap:2}}>
          {stabs.map(st=>{const Icon=st.icon;return <button key={st.id} onClick={()=>setTab(st.id)} style={{display:"flex",alignItems:"center",gap:8,padding:"8px 10px",borderRadius:8,border:"none",borderLeft:`3px solid ${tab===st.id?C.AMBER:"transparent"}`,backgroundColor:tab===st.id?dark?"#111827":"#EBF5FB":"transparent",color:tab===st.id?C.BLUE:t.sub,fontSize:11,fontWeight:600,cursor:"pointer",textAlign:"left",width:"100%"}}><Icon size={12}/>{st.l}</button>;})}
        </div>
      </div>
      <div style={{flex:1,maxWidth:600}}>
        {tab==="profile"&&<div style={{display:"flex",flexDirection:"column",gap:14}}>
          <div style={{fontWeight:700,fontSize:17,color:t.text}}>Perfil</div>
          <Card t={t} style={{display:"flex",flexDirection:"column",gap:14}}>
            <div style={{display:"flex",alignItems:"center",gap:14}}>
              <div style={{width:52,height:52,borderRadius:"50%",backgroundColor:C.BLUE,display:"flex",alignItems:"center",justifyContent:"center",fontSize:16,fontWeight:900,color:C.WHITE}}>BM</div>
              <div><div style={{fontWeight:700,color:t.text}}>Breno Mattos</div><div style={{fontSize:11,color:t.sub}}>Administrador · Plano Premium</div><button style={{fontSize:11,fontWeight:600,color:C.BLUE,background:"none",border:"none",cursor:"pointer",padding:0,marginTop:3}}>Alterar foto</button></div>
            </div>
            {[{l:"Nome completo",v:"Breno Mattos Vilela"},{l:"E-mail",v:"breno@spektr.io"},{l:"Cargo",v:"Analista de Planejamento"},{l:"Empresa",v:"Objetiva Atacadista da Construção"}].map(f=>(
              <div key={f.l}><label style={{fontSize:11,fontWeight:700,color:t.sub,display:"block",marginBottom:5}}>{f.l}</label><input defaultValue={f.v} style={{width:"100%",padding:"8px 12px",borderRadius:8,border:`1px solid ${t.border}`,backgroundColor:t.input,color:t.text,fontSize:12,outline:"none",boxSizing:"border-box"}}/></div>
            ))}
            <button style={{alignSelf:"flex-start",padding:"8px 18px",borderRadius:8,backgroundColor:C.BLUE,color:C.WHITE,border:"none",cursor:"pointer",fontSize:12,fontWeight:700}}>Salvar alterações</button>
          </Card>
        </div>}
        {tab==="team"&&<div style={{display:"flex",flexDirection:"column",gap:14}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
            <div style={{fontWeight:700,fontSize:17,color:t.text}}>Equipe</div>
            <button style={{display:"flex",alignItems:"center",gap:6,padding:"7px 14px",borderRadius:8,backgroundColor:C.BLUE,color:C.WHITE,border:"none",cursor:"pointer",fontSize:12,fontWeight:700}}><Plus size={12}/>Convidar membro</button>
          </div>
          <div style={{backgroundColor:t.card,border:`1px solid ${t.border}`,borderRadius:12,overflow:"hidden"}}>
            {[{name:"Breno Mattos",email:"breno@spektr.io",role:"Admin",status:"ativo"},{name:"Carlos Silva",email:"carlos@spektr.io",role:"Técnico",status:"ativo"},{name:"Ana Rodrigues",email:"ana@spektr.io",role:"Visualizador",status:"pendente"}].map((u,i)=>(
              <div key={i} style={{display:"flex",alignItems:"center",gap:12,padding:"12px 16px",borderBottom:i<2?`1px solid ${t.border}`:"none"}}>
                <div style={{width:32,height:32,borderRadius:"50%",backgroundColor:C.BLUE,display:"flex",alignItems:"center",justifyContent:"center",fontSize:11,fontWeight:700,color:C.WHITE,flexShrink:0}}>{u.name.split(" ").map(n=>n[0]).join("")}</div>
                <div style={{flex:1}}><div style={{fontSize:12,fontWeight:700,color:t.text}}>{u.name}</div><div style={{fontSize:11,color:t.sub}}>{u.email}</div></div>
                <Badge col={u.role==="Admin"?"amber":u.role==="Técnico"?"blue":"gray"}>{u.role}</Badge>
                <Badge col={u.status==="ativo"?"green":"gray"}>{u.status}</Badge>
              </div>
            ))}
          </div>
        </div>}
        {tab==="plan"&&<div style={{display:"flex",flexDirection:"column",gap:14}}>
          <div style={{fontWeight:700,fontSize:17,color:t.text}}>Plano & Cobrança</div>
          <Card t={t} style={{borderTop:`3px solid ${C.AMBER}`}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:16}}>
              <div><div style={{fontWeight:900,fontSize:18,color:t.text}}>Plano Premium</div><div style={{fontSize:11,color:t.sub}}>Dispositivos ilimitados · IA Preditiva · LGPD</div></div>
              <div style={{textAlign:"right"}}><div style={{fontSize:24,fontWeight:900,color:C.AMBER}}>R$ 4.200</div><div style={{fontSize:11,color:t.sub}}>/mês</div></div>
            </div>
            <div style={{display:"flex",flexDirection:"column",gap:8}}>
              {["Dispositivos ilimitados","IA Preditiva nativa","Relatórios LGPD automáticos","SLA de suporte 4h","Retenção histórica 10TB","Hash profundo de hardware"].map(f=>(
                <div key={f} style={{display:"flex",alignItems:"center",gap:8,fontSize:12,color:t.text}}><CheckCircle size={12} style={{color:C.TEAL}}/>{f}</div>
              ))}
            </div>
            <div style={{marginTop:16,paddingTop:16,borderTop:`1px solid ${t.div}`,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div style={{fontSize:11,color:t.sub}}>Próxima cobrança: 18/06/2026</div>
              <button style={{fontSize:11,fontWeight:700,padding:"5px 12px",borderRadius:7,border:`1px solid ${t.border}`,backgroundColor:"transparent",color:t.sub,cursor:"pointer"}}>Cancelar plano</button>
            </div>
          </Card>
        </div>}
        {tab==="notifications"&&<div style={{display:"flex",flexDirection:"column",gap:14}}>
          <div style={{fontWeight:700,fontSize:17,color:t.text}}>Notificações</div>
          <div style={{backgroundColor:t.card,border:`1px solid ${t.border}`,borderRadius:12,overflow:"hidden"}}>
            {[{l:"Alertas críticos",d:"Disco >85%, offline, CPU >95%",v:true},{l:"Alertas de aviso",d:"RAM >80%, temperatura elevada",v:true},{l:"Relatório diário",d:"Resumo às 08:00",v:true},{l:"Atualizações do agente",d:"Nova versão disponível",v:false},{l:"Atividade de terminal",d:"Sessão remota iniciada",v:true}].map((n,i,arr)=>(
              <div key={i} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"12px 16px",borderBottom:i<arr.length-1?`1px solid ${t.border}`:"none"}}>
                <div><div style={{fontSize:12,fontWeight:700,color:t.text}}>{n.l}</div><div style={{fontSize:11,color:t.sub}}>{n.d}</div></div>
                <div style={{width:40,height:20,borderRadius:99,backgroundColor:n.v?C.TEAL:"#1a2235",position:"relative",cursor:"pointer",flexShrink:0}}>
                  <div style={{position:"absolute",top:2,width:16,height:16,borderRadius:"50%",backgroundColor:"white",left:n.v?"calc(100% - 18px)":"2px",transition:"left .2s"}}/>
                </div>
              </div>
            ))}
          </div>
        </div>}
        {tab==="api"&&<div style={{display:"flex",flexDirection:"column",gap:14}}>
          <div style={{fontWeight:700,fontSize:17,color:t.text}}>API & Integrações</div>
          <Card t={t}>
            <div style={{fontWeight:600,fontSize:13,color:t.text,marginBottom:12}}>Chaves de API</div>
            <div style={{display:"flex",alignItems:"center",gap:10,padding:"8px 12px",borderRadius:8,border:`1px solid ${t.border}`,backgroundColor:t.input}}>
              <Key size={12} style={{color:C.GRAY,flexShrink:0}}/>
              <code style={{flex:1,fontSize:11,fontFamily:"monospace",color:t.sub}}>sk_live_xxx••••••••••••••••••••••xx</code>
              <button style={{fontSize:11,fontWeight:600,color:C.BLUE,background:"none",border:"none",cursor:"pointer"}}>Copiar</button>
              <button style={{fontSize:11,fontWeight:600,color:C.RED,background:"none",border:"none",cursor:"pointer"}}>Revogar</button>
            </div>
            <button style={{display:"flex",alignItems:"center",gap:6,fontSize:11,fontWeight:600,color:C.BLUE,background:"none",border:"none",cursor:"pointer",marginTop:10,padding:0}}><Plus size={11}/>Gerar nova chave</button>
          </Card>
          <Card t={t}>
            <div style={{fontWeight:600,fontSize:13,color:t.text,marginBottom:12}}>Webhooks</div>
            {[{url:"https://empresa.com/webhook/ti",events:"Alertas críticos",active:true},{url:"https://empresa.com/webhook/reports",events:"Relatórios LGPD",active:false}].map((w,i)=>(
              <div key={i} style={{display:"flex",alignItems:"center",gap:10,padding:"8px 12px",borderRadius:8,border:`1px solid ${t.border}`,backgroundColor:t.input,marginBottom:i<1?8:0}}>
                <div style={{flex:1}}><div style={{fontSize:11,fontFamily:"monospace",color:t.text}}>{w.url}</div><div style={{fontSize:10,color:t.sub}}>{w.events}</div></div>
                <Badge col={w.active?"green":"gray"}>{w.active?"Ativo":"Inativo"}</Badge>
              </div>
            ))}
          </Card>
        </div>}
      </div>
    </div>
  );
}

// ── LOGIN PAGE ─────────────────────────────────────────────────
function LoginPage({onLogin}) {
  const [step,setStep] = useState("creds");
  const [email,setEmail] = useState("breno@spektr.io");
  const [pass,setPass] = useState("");
  return (
    <div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",padding:24,backgroundColor:C.BLACK,position:"relative"}}>
      <div style={{position:"absolute",top:0,left:0,right:0,height:4,display:"flex"}}>
        {[C.VIOLET,C.BLUE,C.ELEC,C.AMBER,C.TEAL,C.TEAL2].map(c=><div key={c} style={{flex:1,backgroundColor:c}}/>)}
      </div>
      <div style={{width:"100%",maxWidth:360}}>
        <div style={{textAlign:"center",marginBottom:32}}>
          <div style={{display:"flex",alignItems:"center",justifyContent:"center",gap:12,marginBottom:8}}>
            <svg width="24" height="20" viewBox="0 0 24 20">
              <polygon points="12,1 4,19 20,19" fill="#0D1117"/>
              <polygon points="12,10 20,1 20,9" fill={C.BLUE}/>
              <polygon points="12,10 20,9 20,13" fill={C.AMBER}/>
              <polygon points="12,10 20,13 20,19" fill={C.TEAL}/>
            </svg>
            <span style={{fontSize:24,fontWeight:900,letterSpacing:"0.12em",color:C.WHITE}}>SPEKTR</span>
          </div>
          <div style={{fontSize:9,color:C.GRAY,letterSpacing:"0.2em"}}>FULL SPECTRUM CONTROL</div>
        </div>

        <div style={{backgroundColor:"#111827",border:"1px solid #1a2235",borderRadius:16,padding:32}}>
          {step==="creds" ? <>
            <div style={{fontWeight:700,fontSize:17,color:C.WHITE,marginBottom:4}}>Entrar na sua conta</div>
            <div style={{fontSize:11,color:C.GRAY,marginBottom:24}}>Acesso seguro à plataforma RMM</div>
            <div style={{display:"flex",flexDirection:"column",gap:14}}>
              <div><label style={{fontSize:11,fontWeight:600,color:C.GRAY,display:"block",marginBottom:6}}>E-mail</label><input value={email} onChange={e=>setEmail(e.target.value)} style={{width:"100%",padding:"10px 14px",borderRadius:10,border:"1px solid #2a3345",backgroundColor:"#1a2235",color:C.WHITE,fontSize:13,outline:"none",boxSizing:"border-box"}}/></div>
              <div><label style={{fontSize:11,fontWeight:600,color:C.GRAY,display:"block",marginBottom:6}}>Senha</label><input type="password" value={pass} onChange={e=>setPass(e.target.value)} placeholder="••••••••" style={{width:"100%",padding:"10px 14px",borderRadius:10,border:"1px solid #2a3345",backgroundColor:"#1a2235",color:C.WHITE,fontSize:13,outline:"none",boxSizing:"border-box"}}/></div>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                <label style={{display:"flex",alignItems:"center",gap:6,fontSize:11,color:C.GRAY,cursor:"pointer"}}><input type="checkbox" style={{borderRadius:3}}/>Lembrar acesso</label>
                <button style={{fontSize:11,fontWeight:600,color:C.BLUE,background:"none",border:"none",cursor:"pointer",padding:0}}>Esqueci a senha</button>
              </div>
              <button onClick={()=>setStep("2fa")} style={{width:"100%",padding:"12px",borderRadius:10,backgroundColor:C.BLUE,color:C.WHITE,border:"none",cursor:"pointer",fontSize:13,fontWeight:700}}>Continuar →</button>
            </div>
          </> : <>
            <button onClick={()=>setStep("creds")} style={{display:"flex",alignItems:"center",gap:4,fontSize:11,fontWeight:600,color:C.BLUE,background:"none",border:"none",cursor:"pointer",padding:0,marginBottom:16}}>
              <ArrowLeft size={12}/>Voltar
            </button>
            <div style={{fontWeight:700,fontSize:17,color:C.WHITE,marginBottom:4}}>Autenticação 2FA</div>
            <div style={{fontSize:11,color:C.GRAY,marginBottom:24}}>Código de 6 dígitos do autenticador</div>
            <div style={{display:"flex",gap:8,justifyContent:"center",marginBottom:24}}>
              {[0,1,2,3,4,5].map(i=><input key={i} maxLength={1} style={{width:44,height:52,textAlign:"center",fontWeight:900,fontSize:18,borderRadius:10,border:"1px solid #2a3345",backgroundColor:"#1a2235",color:C.WHITE,outline:"none"}}/>)}
            </div>
            <button onClick={onLogin} style={{width:"100%",padding:"12px",borderRadius:10,backgroundColor:C.AMBER,color:C.BLACK,border:"none",cursor:"pointer",fontSize:13,fontWeight:700}}>Verificar e Entrar ✓</button>
            <div style={{textAlign:"center",marginTop:12,fontSize:11,color:C.GRAY}}>Não recebeu? <button style={{color:C.BLUE,background:"none",border:"none",cursor:"pointer",fontWeight:600}}>Reenviar</button></div>
          </>}
        </div>
        <div style={{textAlign:"center",marginTop:16,fontSize:11,color:C.GRAY}}>Spektr RMM v2.3.1 · <span style={{color:C.TEAL}}>LGPD Compliant</span></div>
      </div>
    </div>
  );
}

// ── APP ROOT ───────────────────────────────────────────────────
export default function App() {
  const [loggedIn,setLoggedIn] = useState(false);
  const [page,setPage] = useState("dashboard");
  const [dark,setDark] = useState(true);
  const [mach,setMach] = useState(null);
  const t = dark?DK:LT;

  const titles = {
    dashboard:{title:"Dashboard",sub:"Visão geral do parque tecnológico"},
    fleet:{title:mach?mach.name:"Parque de Máquinas",sub:mach?`${mach.sector} · ${mach.ip}`:`${MACHINES.length} dispositivos gerenciados`},
    alerts:{title:"Alertas",sub:"Central de alertas e notificações"},
    map:{title:"Mapa de Dispositivos",sub:"Geolocalização híbrida IP + GPS"},
    terminal:{title:"Terminal Remoto",sub:"Acesso remoto seguro com audit log imutável"},
    usb:{title:"Bloqueio USB",sub:"Controle granular de portas USB"},
    ai:{title:"IA Preditiva",sub:"Análise de anomalias e previsão de falhas de hardware"},
    reports:{title:"Relatórios LGPD",sub:"Trilha de auditoria imutável · Conformidade total"},
    settings:{title:"Configurações",sub:"Perfil, equipe e preferências do sistema"},
  };

  if(!loggedIn) return <LoginPage onLogin={()=>setLoggedIn(true)}/>;

  const pt = titles[page]||{title:page,sub:""};
  return (
    <div style={{display:"flex",height:"100vh",overflow:"hidden",backgroundColor:t.bg}}>
      <style>{`@keyframes ping{0%,100%{transform:scale(1);opacity:.3}50%{transform:scale(2);opacity:0}}`}</style>
      <Sidebar page={page} setPage={p=>{setPage(p);setMach(null);}} dark={dark} setDark={setDark}/>
      <div style={{flex:1,display:"flex",flexDirection:"column",overflow:"hidden"}}>
        <TopBar title={pt.title} sub={pt.sub} dark={dark}/>
        <main style={{flex:1,overflowY:"auto"}}>
          {page==="dashboard" && <Dashboard dark={dark}/>}
          {page==="fleet" && !mach && <Fleet dark={dark} onSelect={m=>setMach(m)}/>}
          {page==="fleet" && mach && <MachineDetail dark={dark} machine={mach} onBack={()=>setMach(null)}/>}
          {page==="alerts" && <AlertsPage dark={dark}/>}
          {page==="map" && <MapPage dark={dark}/>}
          {page==="terminal" && <TerminalPage dark={dark}/>}
          {page==="usb" && <USBPage dark={dark}/>}
          {page==="ai" && <AIPage dark={dark}/>}
          {page==="reports" && <ReportsPage dark={dark}/>}
          {page==="settings" && <SettingsPage dark={dark}/>}
        </main>
      </div>
    </div>
  );
}
