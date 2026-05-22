import { useState } from "react";
import {
  Check, X, ChevronRight, ChevronLeft, Sparkles, Building2,
  Globe, Shield, Cpu, Layers, Users, Headphones, Zap, MapPin,
  Terminal, Usb, FileText, BarChart, Bot, ArrowRight,
  Phone, Mail, Building, Hash, HardDrive, Activity, Key,
  Database, Package, Star, CheckCircle2, Send
} from "lucide-react";

// ── BRAND ─────────────────────────────────────────────────────
const C = {
  BLACK:"#0A0F1E", AMBER:"#EF9F27", BLUE:"#185FA5",
  ELEC:"#378ADD", TEAL:"#1D9E75", TEAL2:"#5DCAA5",
  RED:"#E24B4A", GRAY:"#888780", WHITE:"#F0F6FF", VIOLET:"#534AB7",
};
const SPECTRUM = [C.VIOLET, C.BLUE, C.ELEC, C.AMBER, C.TEAL, C.TEAL2];

// ── PLANS ─────────────────────────────────────────────────────
const PLANS = [
  {
    id:"basico", name:"Básico", price:1200, color:C.TEAL,
    subtitle:"Para equipes iniciando o monitoramento",
    badge:null, devices:"Até 50 dispositivos",
    features:[
      {t:"Dashboard com métricas de saúde"},
      {t:"Parque de máquinas (listagem)"},
      {t:"Inventário hardware & software"},
      {t:"Alertas por e-mail"},
      {t:"Histórico de 30 dias"},
      {t:"Agente Spektr silencioso"},
      {t:"Suporte via ticket · 72h"},
    ],
    missing:["Mapa de geolocalização","Terminal remoto","Bloqueio USB","IA Preditiva","Relatórios LGPD"],
  },
  {
    id:"intermediario", name:"Intermediário", price:2400, color:C.ELEC,
    subtitle:"Para gestão avançada do parque",
    badge:"Melhor custo-benefício", devices:"Até 150 dispositivos",
    features:[
      {t:"Tudo do plano Básico"},
      {t:"Mapa de geolocalização"},
      {t:"Terminal remoto invisível"},
      {t:"Bloqueio & controle USB"},
      {t:"Deploy silencioso"},
      {t:"Trilha de auditoria LGPD"},
      {t:"Histórico de 90 dias"},
      {t:"Suporte via ticket · 24h"},
    ],
    missing:["IA Preditiva","Relatórios LGPD automáticos","Multi-tenant"],
  },
  {
    id:"premium", name:"Premium", price:4200, color:C.AMBER,
    subtitle:"Para operações críticas e compliance",
    badge:"Mais popular", devices:"Até 500 dispositivos",
    features:[
      {t:"Tudo do plano Intermediário"},
      {t:"IA Preditiva nativa"},
      {t:"Relatórios LGPD automáticos"},
      {t:"Hash profundo de hardware"},
      {t:"Retenção histórica 10 TB"},
      {t:"Análise de anomalias avançada"},
      {t:"Histórico ilimitado"},
      {t:"Suporte prioritário · SLA 4h"},
    ],
    missing:[],
  },
  {
    id:"empresarial", name:"Empresarial", price:null, color:C.VIOLET,
    subtitle:"Para grandes operações e redes corporativas",
    badge:"Personalizado", devices:"Dispositivos ilimitados",
    features:[
      {t:"Tudo do plano Premium"},
      {t:"Multi-tenant · gestão de filiais"},
      {t:"White-label · marca própria"},
      {t:"Instalação on-premise"},
      {t:"SSO · Azure AD, Okta, SAML 2.0"},
      {t:"Módulos customizados"},
      {t:"Integrações ITSM · ServiceNow, JIRA"},
      {t:"Suporte 24/7 · SLA 1h"},
      {t:"Gerente de conta exclusivo"},
      {t:"Treinamento & onboarding dedicado"},
    ],
    missing:[],
  },
];

// Comparison table data
const COMPARE_SECTIONS = [
  { label:"Monitoramento", rows:[
    {f:"Dashboard de saúde",v:[true,true,true,true]},
    {f:"Inventário HW & SW",v:[true,true,true,true]},
    {f:"Alertas automáticos",v:["E-mail","E-mail + Push","E-mail + Push + SMS","Customizável"]},
    {f:"Histórico de dados",v:["30 dias","90 dias","Ilimitado","Ilimitado"]},
    {f:"Número de dispositivos",v:["50","150","500","Ilimitado"]},
  ]},
  { label:"Controle Remoto", rows:[
    {f:"Mapa de geolocalização",v:[false,true,true,true]},
    {f:"Terminal invisível",v:[false,true,true,true]},
    {f:"Bloqueio USB",v:[false,true,true,true]},
    {f:"Deploy silencioso",v:[false,true,true,true]},
  ]},
  { label:"Inteligência & LGPD", rows:[
    {f:"IA Preditiva",v:[false,false,true,true]},
    {f:"Análise de anomalias",v:[false,false,true,true]},
    {f:"Retenção 10 TB",v:[false,false,true,true]},
    {f:"Trilha de auditoria LGPD",v:[false,true,true,true]},
    {f:"Relatórios LGPD automáticos",v:[false,false,true,true]},
  ]},
  { label:"Infraestrutura", rows:[
    {f:"Multi-tenant (filiais)",v:[false,false,false,true]},
    {f:"White-label",v:[false,false,false,true]},
    {f:"On-premise",v:[false,false,false,true]},
    {f:"SSO Corporativo",v:[false,false,false,true]},
    {f:"Módulos customizados",v:[false,false,false,true]},
    {f:"Integrações ITSM",v:[false,false,false,true]},
  ]},
  { label:"Suporte", rows:[
    {f:"Canal de suporte",v:["Ticket","Ticket","Prioritário","Dedicado 24/7"]},
    {f:"SLA de atendimento",v:["72h","24h","4h","1h"]},
    {f:"Gerente de conta",v:[false,false,false,true]},
    {f:"Onboarding dedicado",v:[false,false,false,true]},
  ]},
];

// Quote form modules
const MODULES = [
  {id:"multitenant",icon:Building2,label:"Multi-tenant",desc:"Gestão centralizada de múltiplas filiais e empresas"},
  {id:"whitelabel",icon:Star,label:"White-label",desc:"Interface com a identidade visual da sua empresa"},
  {id:"onpremise",icon:Database,label:"On-premise",desc:"Instalação nos servidores do seu datacenter"},
  {id:"sso",icon:Key,label:"SSO Corporativo",desc:"Integração com Azure AD, Okta, SAML 2.0"},
  {id:"modulos",icon:Layers,label:"Módulos customizados",desc:"Funcionalidades desenvolvidas sob medida"},
  {id:"itsm",icon:Package,label:"Integrações ITSM",desc:"ServiceNow, JIRA, Zendesk e outros"},
  {id:"relatorios",icon:BarChart,label:"Relatórios customizados",desc:"Templates e agendamento automático"},
  {id:"compliance",icon:Shield,label:"Conformidade avançada",desc:"Certificação ISO 27001, SOC 2, NIST"},
];

// ── HELPERS ───────────────────────────────────────────────────
const fmt = (v, annual) => {
  if(!v) return null;
  const m = annual ? Math.round(v * 0.8) : v;
  return m.toLocaleString("pt-BR");
};

function CellValue({v}) {
  if(v === true) return <Check size={16} color={C.TEAL}/>;
  if(v === false) return <X size={14} color={C.GRAY} style={{opacity:.4}}/>;
  return <span style={{fontSize:12,color:C.ELEC,fontWeight:600}}>{v}</span>;
}

// ── PRICING PAGE ───────────────────────────────────────────────
function PricingPage({onQuote}) {
  const [annual, setAnnual] = useState(false);
  const [showTable, setShowTable] = useState(false);

  return (
    <div style={{minHeight:"100vh",backgroundColor:C.BLACK,fontFamily:"'Segoe UI',system-ui,sans-serif",overflowX:"hidden"}}>
      {/* Spectrum top bar */}
      <div style={{height:4,display:"flex"}}>
        {SPECTRUM.map(c=><div key={c} style={{flex:1,backgroundColor:c}}/>)}
      </div>

      {/* Nav */}
      <nav style={{display:"flex",alignItems:"center",padding:"14px 48px",borderBottom:"1px solid #1a2235"}}>
        <div style={{display:"flex",alignItems:"center",gap:10}}>
          <svg width="20" height="16" viewBox="0 0 20 16">
            <polygon points="10,1 3,15 17,15" fill="#0D1117"/>
            <polygon points="10,8 17,1 17,7" fill={C.BLUE}/>
            <polygon points="10,8 17,7 17,10.5" fill={C.AMBER}/>
            <polygon points="10,8 17,10.5 17,15" fill={C.TEAL}/>
          </svg>
          <span style={{color:C.WHITE,fontWeight:900,letterSpacing:"0.12em",fontSize:15}}>SPEKTR</span>
        </div>
        <div style={{flex:1}}/>
        <button style={{fontSize:12,fontWeight:600,color:C.GRAY,background:"none",border:"none",cursor:"pointer",marginRight:16}}>Entrar</button>
        <button style={{fontSize:12,fontWeight:700,padding:"7px 18px",borderRadius:8,backgroundColor:C.BLUE,color:C.WHITE,border:"none",cursor:"pointer"}}>Começar grátis</button>
      </nav>

      {/* Hero */}
      <div style={{textAlign:"center",padding:"72px 24px 48px"}}>
        <div style={{display:"inline-flex",alignItems:"center",gap:6,backgroundColor:"#1a2235",border:"1px solid #2a3345",borderRadius:99,padding:"5px 14px",marginBottom:24}}>
          <Sparkles size={12} style={{color:C.AMBER}}/>
          <span style={{fontSize:11,fontWeight:600,color:C.AMBER,letterSpacing:"0.05em"}}>FULL SPECTRUM CONTROL</span>
        </div>
        <h1 style={{fontSize:48,fontWeight:900,color:C.WHITE,margin:"0 0 16px",lineHeight:1.1,letterSpacing:"-0.02em"}}>
          Escolha o plano<br/>
          <span style={{background:`linear-gradient(90deg, ${C.BLUE}, ${C.ELEC}, ${C.TEAL})`,WebkitBackgroundClip:"text",WebkitTextFillColor:"transparent"}}>ideal para sua equipe</span>
        </h1>
        <p style={{fontSize:16,color:C.GRAY,maxWidth:520,margin:"0 auto 36px",lineHeight:1.6}}>
          Do monitoramento básico à gestão corporativa completa. Escale conforme sua operação cresce.
        </p>

        {/* Annual toggle */}
        <div style={{display:"inline-flex",alignItems:"center",gap:12,backgroundColor:"#111827",border:"1px solid #1a2235",borderRadius:10,padding:"8px 14px"}}>
          <span style={{fontSize:13,fontWeight:600,color:!annual?C.WHITE:C.GRAY}}>Mensal</span>
          <button onClick={()=>setAnnual(!annual)} style={{position:"relative",width:44,height:24,borderRadius:99,backgroundColor:annual?C.TEAL:"#1a2235",border:"none",cursor:"pointer",transition:"background .2s"}}>
            <span style={{position:"absolute",top:3,width:18,height:18,borderRadius:"50%",backgroundColor:C.WHITE,transition:"left .2s",left:annual?"calc(100% - 21px)":"3px",display:"block"}}/>
          </button>
          <span style={{fontSize:13,fontWeight:600,color:annual?C.WHITE:C.GRAY}}>Anual</span>
          {annual && <span style={{fontSize:11,fontWeight:700,color:C.TEAL,backgroundColor:"rgba(29,158,117,.15)",padding:"2px 8px",borderRadius:99}}>-20%</span>}
        </div>
      </div>

      {/* Plan cards */}
      <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:16,padding:"0 48px 64px",maxWidth:1280,margin:"0 auto"}}>
        {PLANS.map((plan,i) => {
          const isEnterprise = plan.id === "empresarial";
          const isPremium = plan.id === "premium";
          const price = fmt(plan.price, annual);
          return (
            <div key={plan.id} style={{
              position:"relative",
              backgroundColor: isPremium ? "#111827" : "#0D1117",
              border:`1px solid ${isPremium ? C.AMBER : isEnterprise ? C.VIOLET : "#1a2235"}`,
              borderRadius:16,
              padding:"28px 24px",
              display:"flex",flexDirection:"column",
              ...(isPremium ? {boxShadow:`0 0 40px rgba(239,159,39,.15)`} : {}),
              ...(isEnterprise ? {boxShadow:`0 0 40px rgba(83,74,183,.15)`, background:`linear-gradient(135deg, #0D1117 0%, #0f0d1f 100%)`} : {}),
            }}>
              {/* Badge */}
              {plan.badge && (
                <div style={{position:"absolute",top:-12,left:"50%",transform:"translateX(-50%)",backgroundColor:plan.color,color:isPremium?C.BLACK:C.WHITE,fontSize:10,fontWeight:800,padding:"3px 12px",borderRadius:99,whiteSpace:"nowrap",letterSpacing:"0.05em"}}>
                  {plan.badge}
                </div>
              )}

              {/* Header */}
              <div style={{marginBottom:20}}>
                <div style={{fontSize:11,fontWeight:700,color:plan.color,letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:6}}>{plan.name}</div>
                <div style={{fontSize:12,color:C.GRAY,marginBottom:16,lineHeight:1.4}}>{plan.subtitle}</div>
                {isEnterprise ? (
                  <div>
                    <div style={{fontSize:28,fontWeight:900,color:C.WHITE,lineHeight:1}}>Sob consulta</div>
                    <div style={{fontSize:11,color:C.GRAY,marginTop:4}}>Proposta personalizada</div>
                  </div>
                ) : (
                  <div>
                    <div style={{display:"flex",alignItems:"baseline",gap:4}}>
                      <span style={{fontSize:13,fontWeight:600,color:C.GRAY}}>R$</span>
                      <span style={{fontSize:36,fontWeight:900,color:C.WHITE,lineHeight:1}}>{price}</span>
                      <span style={{fontSize:13,color:C.GRAY}}>/mês</span>
                    </div>
                    {annual && (
                      <div style={{fontSize:11,color:C.TEAL,marginTop:4}}>
                        R$ {(plan.price * 0.8 * 12).toLocaleString("pt-BR")}/ano
                        <span style={{color:C.GRAY}}> · economize R$ {(plan.price * 0.2 * 12).toLocaleString("pt-BR")}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Devices */}
              <div style={{display:"flex",alignItems:"center",gap:6,padding:"8px 10px",backgroundColor:"rgba(255,255,255,.04)",borderRadius:8,marginBottom:20}}>
                <Cpu size={12} style={{color:plan.color,flexShrink:0}}/>
                <span style={{fontSize:12,fontWeight:600,color:C.WHITE}}>{plan.devices}</span>
              </div>

              {/* CTA */}
              <button onClick={isEnterprise?onQuote:undefined} style={{
                width:"100%",padding:"11px 0",borderRadius:10,fontSize:13,fontWeight:700,cursor:"pointer",marginBottom:24,
                backgroundColor:isEnterprise?C.VIOLET:isPremium?C.AMBER:"transparent",
                color:isPremium?C.BLACK:C.WHITE,
                border:`1.5px solid ${isEnterprise?C.VIOLET:isPremium?C.AMBER:plan.color}`,
                ...(isEnterprise?{boxShadow:`0 0 20px rgba(83,74,183,.3)`}:{}),
                ...(isPremium?{boxShadow:`0 0 20px rgba(239,159,39,.25)`}:{}),
              }}>
                {isEnterprise ? <span style={{display:"flex",alignItems:"center",justifyContent:"center",gap:6}}>{plan.cta} <ArrowRight size={13}/></span> : plan.cta}
              </button>

              {/* Features */}
              <div style={{display:"flex",flexDirection:"column",gap:9,flex:1}}>
                {plan.features.map((f,j)=>(
                  <div key={j} style={{display:"flex",alignItems:"flex-start",gap:8}}>
                    <Check size={13} style={{color:plan.color,flexShrink:0,marginTop:1}}/>
                    <span style={{fontSize:12,color:j===0&&plan.id!=="basico"?C.WHITE:C.GRAY,lineHeight:1.4,fontWeight:j===0&&plan.id!=="basico"?600:400}}>{f.t}</span>
                  </div>
                ))}
                {plan.missing.map((f,j)=>(
                  <div key={j} style={{display:"flex",alignItems:"flex-start",gap:8,opacity:.4}}>
                    <X size={13} style={{color:C.GRAY,flexShrink:0,marginTop:1}}/>
                    <span style={{fontSize:12,color:C.GRAY,lineHeight:1.4,textDecoration:"line-through"}}>{f}</span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Compare toggle */}
      <div style={{textAlign:"center",paddingBottom:24}}>
        <button onClick={()=>setShowTable(!showTable)} style={{fontSize:13,fontWeight:600,color:C.ELEC,background:"none",border:"none",cursor:"pointer",display:"inline-flex",alignItems:"center",gap:6}}>
          {showTable?"Ocultar":"Ver"} comparação completa de funcionalidades
          <ChevronRight size={14} style={{transform:showTable?"rotate(90deg)":"none",transition:"transform .2s"}}/>
        </button>
      </div>

      {/* Comparison table */}
      {showTable && (
        <div style={{maxWidth:1100,margin:"0 auto",padding:"0 48px 80px",overflowX:"auto"}}>
          <table style={{width:"100%",borderCollapse:"collapse"}}>
            <thead>
              <tr>
                <th style={{textAlign:"left",padding:"12px 16px",fontSize:12,fontWeight:700,color:C.GRAY,width:"35%"}}></th>
                {PLANS.map(p=>(
                  <th key={p.id} style={{textAlign:"center",padding:"12px 16px",fontSize:12,fontWeight:800,color:p.color,textTransform:"uppercase",letterSpacing:"0.08em"}}>{p.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {COMPARE_SECTIONS.map(sec=>(
                <>
                  <tr key={sec.label}>
                    <td colSpan={5} style={{padding:"16px 16px 6px",fontSize:11,fontWeight:800,color:C.ELEC,textTransform:"uppercase",letterSpacing:"0.1em",borderTop:"1px solid #1a2235"}}>{sec.label}</td>
                  </tr>
                  {sec.rows.map((row,i)=>(
                    <tr key={i} style={{backgroundColor:i%2===0?"transparent":"rgba(255,255,255,.02)"}}>
                      <td style={{padding:"10px 16px",fontSize:12,color:C.GRAY}}>{row.f}</td>
                      {row.v.map((v,j)=>(
                        <td key={j} style={{padding:"10px 16px",textAlign:"center"}}><CellValue v={v}/></td>
                      ))}
                    </tr>
                  ))}
                </>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Enterprise CTA banner */}
      <div style={{margin:"0 48px 80px",background:`linear-gradient(135deg, rgba(83,74,183,.15) 0%, rgba(24,95,165,.1) 100%)`,border:"1px solid rgba(83,74,183,.3)",borderRadius:16,padding:"40px 48px",display:"flex",alignItems:"center",gap:32,maxWidth:1184,marginLeft:"auto",marginRight:"auto"}}>
        <div style={{flex:1}}>
          <div style={{fontSize:11,fontWeight:700,color:C.VIOLET,letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:8}}>Plano Empresarial</div>
          <h3 style={{fontSize:26,fontWeight:900,color:C.WHITE,margin:"0 0 8px"}}>Precisa de algo maior ou diferente?</h3>
          <p style={{fontSize:14,color:C.GRAY,margin:0,lineHeight:1.6}}>
            Multi-tenant, white-label, on-premise, módulos customizados e suporte 24/7 com SLA de 1h. Nossa equipe monta uma proposta sob medida para a sua operação.
          </p>
        </div>
        <div style={{flexShrink:0,display:"flex",flexDirection:"column",gap:10,alignItems:"flex-end"}}>
          <button onClick={onQuote} style={{padding:"13px 28px",borderRadius:10,backgroundColor:C.VIOLET,color:C.WHITE,fontWeight:700,fontSize:14,border:"none",cursor:"pointer",display:"flex",alignItems:"center",gap:8,boxShadow:`0 0 24px rgba(83,74,183,.4)`}}>
            Solicitar Orçamento <ArrowRight size={15}/>
          </button>
          <div style={{fontSize:11,color:C.GRAY,display:"flex",alignItems:"center",gap:4}}>
            <CheckCircle2 size={11} style={{color:C.TEAL}}/> Resposta em até 24h úteis
          </div>
        </div>
      </div>

      {/* Footer */}
      <div style={{borderTop:"1px solid #1a2235",padding:"24px 48px",display:"flex",alignItems:"center",justifyContent:"space-between"}}>
        <div style={{display:"flex",alignItems:"center",gap:8}}>
          <svg width="16" height="13" viewBox="0 0 16 13"><polygon points="8,1 2,12 14,12" fill="#0D1117"/><polygon points="8,6 14,1 14,5.5" fill={C.BLUE}/><polygon points="8,6 14,5.5 14,8" fill={C.AMBER}/><polygon points="8,6 14,8 14,12" fill={C.TEAL}/></svg>
          <span style={{color:C.GRAY,fontWeight:600,fontSize:11,letterSpacing:"0.1em"}}>SPEKTR</span>
        </div>
        <div style={{fontSize:11,color:C.GRAY}}>© 2026 Spektr · LGPD Compliant · Todos os direitos reservados</div>
        <div style={{display:"flex",gap:8}}>
          {[C.VIOLET,C.BLUE,C.ELEC,C.AMBER,C.TEAL,C.TEAL2].map(c=><div key={c} style={{width:8,height:8,borderRadius:"50%",backgroundColor:c,opacity:.6}}/>)}
        </div>
      </div>
    </div>
  );
}

// ── QUOTE FORM ─────────────────────────────────────────────────
const SECTORS = ["Tecnologia da Informação","Varejo / Atacado","Indústria","Construção Civil","Saúde","Educação","Financeiro","Logística","Outro"];
const DEVICE_RANGES = ["501 – 1.000","1.001 – 3.000","3.001 – 5.000","5.001 – 10.000","Mais de 10.000"];
const ORIGIN = ["Indicação","Google","LinkedIn","Evento","Imprensa / Blog","Outro"];

function QuoteForm({onBack}) {
  const [step, setStep] = useState(1);
  const [submitted, setSubmitted] = useState(false);
  const [data, setData] = useState({
    empresa:"", cnpj:"", setor:"", filiais:"nao", numFiliais:"",
    dispositivos:"", nome:"", cargo:"", email:"", telefone:"",
    horario:"", modulos:new Set(), mensagem:"", origem:"",
  });

  const set = (k,v) => setData(d=>({...d,[k]:v}));
  const toggleMod = id => {
    const m = new Set(data.modulos);
    m.has(id)?m.delete(id):m.add(id);
    set("modulos",m);
  };

  const STEPS = ["Sua empresa","Seu contato","Módulos","Confirmação"];

  if(submitted) return <SuccessScreen onBack={onBack} data={data}/>;

  return (
    <div style={{minHeight:"100vh",backgroundColor:C.BLACK,display:"flex",flexDirection:"column",fontFamily:"'Segoe UI',system-ui,sans-serif"}}>
      {/* Spectrum bar */}
      <div style={{height:4,display:"flex"}}>
        {SPECTRUM.map(c=><div key={c} style={{flex:1,backgroundColor:c}}/>)}
      </div>

      {/* Header */}
      <div style={{padding:"16px 40px",borderBottom:"1px solid #1a2235",display:"flex",alignItems:"center",gap:16}}>
        <button onClick={onBack} style={{display:"flex",alignItems:"center",gap:6,color:C.GRAY,background:"none",border:"none",cursor:"pointer",fontSize:12,fontWeight:600}}>
          <ChevronLeft size={14}/> Voltar aos planos
        </button>
        <div style={{width:1,height:16,backgroundColor:"#1a2235"}}/>
        <div style={{display:"flex",alignItems:"center",gap:8}}>
          <svg width="16" height="13" viewBox="0 0 16 13"><polygon points="8,1 2,12 14,12" fill="#0D1117"/><polygon points="8,6 14,1 14,5.5" fill={C.BLUE}/><polygon points="8,6 14,5.5 14,8" fill={C.AMBER}/><polygon points="8,6 14,8 14,12" fill={C.TEAL}/></svg>
          <span style={{color:C.WHITE,fontWeight:900,letterSpacing:"0.12em",fontSize:13}}>SPEKTR</span>
          <span style={{color:C.GRAY,fontSize:12}}>· Solicitação de Orçamento</span>
        </div>
      </div>

      {/* Content */}
      <div style={{flex:1,display:"flex",alignItems:"flex-start",justifyContent:"center",padding:"48px 24px"}}>
        <div style={{width:"100%",maxWidth:620}}>

          {/* Step indicator */}
          <div style={{display:"flex",alignItems:"center",gap:0,marginBottom:40}}>
            {STEPS.map((s,i)=>(
              <div key={i} style={{display:"flex",alignItems:"center",flex:i<3?1:0}}>
                <div style={{display:"flex",alignItems:"center",gap:8,flexShrink:0}}>
                  <div style={{
                    width:28,height:28,borderRadius:"50%",display:"flex",alignItems:"center",justifyContent:"center",
                    fontSize:12,fontWeight:700,
                    backgroundColor: step>i+1?C.TEAL:step===i+1?C.VIOLET:"#1a2235",
                    color: step>i+1||step===i+1?C.WHITE:C.GRAY,
                    border:`2px solid ${step>i+1?C.TEAL:step===i+1?C.VIOLET:"#1a2235"}`,
                  }}>
                    {step>i+1 ? <Check size={12}/> : i+1}
                  </div>
                  <span style={{fontSize:12,fontWeight:600,color:step===i+1?C.WHITE:step>i+1?C.TEAL:C.GRAY,whiteSpace:"nowrap"}}>{s}</span>
                </div>
                {i<3 && <div style={{flex:1,height:1,backgroundColor:step>i+1?"rgba(29,158,117,.4)":"#1a2235",marginLeft:8,marginRight:8}}/>}
              </div>
            ))}
          </div>

          {/* Card */}
          <div style={{backgroundColor:"#0D1117",border:"1px solid #1a2235",borderRadius:16,padding:36}}>

            {/* STEP 1 */}
            {step===1 && <StepEmpresa data={data} set={set}/>}
            {/* STEP 2 */}
            {step===2 && <StepContato data={data} set={set}/>}
            {/* STEP 3 */}
            {step===3 && <StepModulos data={data} toggleMod={toggleMod}/>}
            {/* STEP 4 */}
            {step===4 && <StepConfirmar data={data} set={set}/>}

            {/* Navigation */}
            <div style={{display:"flex",justifyContent:"space-between",marginTop:32,paddingTop:24,borderTop:"1px solid #1a2235"}}>
              {step>1 ? (
                <button onClick={()=>setStep(s=>s-1)} style={{display:"flex",alignItems:"center",gap:6,padding:"10px 20px",borderRadius:9,border:"1px solid #1a2235",backgroundColor:"transparent",color:C.GRAY,fontSize:13,fontWeight:600,cursor:"pointer"}}>
                  <ChevronLeft size={14}/> Anterior
                </button>
              ) : <div/>}
              {step<4 ? (
                <button onClick={()=>setStep(s=>s+1)} style={{display:"flex",alignItems:"center",gap:6,padding:"10px 24px",borderRadius:9,backgroundColor:C.VIOLET,border:"none",color:C.WHITE,fontSize:13,fontWeight:700,cursor:"pointer",boxShadow:`0 0 20px rgba(83,74,183,.3)`}}>
                  Próximo <ChevronRight size={14}/>
                </button>
              ) : (
                <button onClick={()=>setSubmitted(true)} style={{display:"flex",alignItems:"center",gap:6,padding:"10px 24px",borderRadius:9,backgroundColor:C.TEAL,border:"none",color:C.WHITE,fontSize:13,fontWeight:700,cursor:"pointer",boxShadow:`0 0 20px rgba(29,158,117,.3)`}}>
                  Enviar proposta <Send size={14}/>
                </button>
              )}
            </div>
          </div>

          {/* Trust signals */}
          <div style={{display:"flex",justifyContent:"center",gap:24,marginTop:24}}>
            {[{icon:Shield,t:"Dados protegidos (LGPD)"},{icon:CheckCircle2,t:"Resposta em 24h úteis"},{icon:Headphones,t:"Sem compromisso"}].map(s=>(
              <div key={s.t} style={{display:"flex",alignItems:"center",gap:5,fontSize:11,color:C.GRAY}}>
                <s.icon size={12} style={{color:C.TEAL}}/>{s.t}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── FORM STEPS ─────────────────────────────────────────────────
function FieldGroup({children}) {
  return <div style={{display:"flex",flexDirection:"column",gap:16}}>{children}</div>;
}
function Field({label, required, children}) {
  return (
    <div>
      <label style={{fontSize:12,fontWeight:700,color:C.GRAY,display:"block",marginBottom:7}}>
        {label} {required&&<span style={{color:C.AMBER}}>*</span>}
      </label>
      {children}
    </div>
  );
}
const inputStyle = {width:"100%",padding:"10px 14px",borderRadius:9,border:"1px solid #1a2235",backgroundColor:"#080C12",color:C.WHITE,fontSize:13,outline:"none",boxSizing:"border-box",fontFamily:"inherit"};
const selectStyle = {...inputStyle,cursor:"pointer"};

function StepEmpresa({data, set}) {
  return (
    <FieldGroup>
      <div style={{fontWeight:700,fontSize:17,color:C.WHITE,marginBottom:4}}>Sobre a empresa</div>
      <div style={{fontSize:12,color:C.GRAY,marginBottom:8}}>Precisamos entender o porte e contexto da sua operação.</div>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14}}>
        <Field label="Nome da empresa" required><input value={data.empresa} onChange={e=>set("empresa",e.target.value)} style={inputStyle} placeholder="Ex: Objetiva Atacadista S.A."/></Field>
        <Field label="CNPJ" required><input value={data.cnpj} onChange={e=>set("cnpj",e.target.value)} style={inputStyle} placeholder="00.000.000/0000-00"/></Field>
      </div>
      <Field label="Setor / Segmento" required>
        <select value={data.setor} onChange={e=>set("setor",e.target.value)} style={selectStyle}>
          <option value="">Selecione o setor</option>
          {SECTORS.map(s=><option key={s}>{s}</option>)}
        </select>
      </Field>
      <Field label="Quantidade estimada de dispositivos para gerenciar" required>
        <select value={data.dispositivos} onChange={e=>set("dispositivos",e.target.value)} style={selectStyle}>
          <option value="">Selecione a faixa</option>
          {DEVICE_RANGES.map(s=><option key={s}>{s}</option>)}
        </select>
      </Field>
      <Field label="A empresa possui filiais ou unidades separadas?">
        <div style={{display:"flex",gap:10}}>
          {["nao","sim"].map(v=>(
            <button key={v} onClick={()=>set("filiais",v)} style={{flex:1,padding:"9px 0",borderRadius:9,border:`1px solid ${data.filiais===v?C.VIOLET:"#1a2235"}`,backgroundColor:data.filiais===v?"rgba(83,74,183,.15)":"transparent",color:data.filiais===v?C.WHITE:C.GRAY,fontSize:13,fontWeight:600,cursor:"pointer",textTransform:"capitalize"}}>
              {v==="sim"?"Sim, tenho filiais":"Não"}
            </button>
          ))}
        </div>
      </Field>
      {data.filiais==="sim" && (
        <Field label="Quantas filiais / unidades?">
          <input value={data.numFiliais} onChange={e=>set("numFiliais",e.target.value)} style={inputStyle} placeholder="Ex: 12 filiais em 3 estados" type="text"/>
        </Field>
      )}
    </FieldGroup>
  );
}

function StepContato({data, set}) {
  return (
    <FieldGroup>
      <div style={{fontWeight:700,fontSize:17,color:C.WHITE,marginBottom:4}}>Dados de contato</div>
      <div style={{fontSize:12,color:C.GRAY,marginBottom:8}}>Quem será o responsável técnico ou decisor deste projeto?</div>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14}}>
        <Field label="Nome completo" required><input value={data.nome} onChange={e=>set("nome",e.target.value)} style={inputStyle} placeholder="Breno Mattos Vilela"/></Field>
        <Field label="Cargo / Função" required><input value={data.cargo} onChange={e=>set("cargo",e.target.value)} style={inputStyle} placeholder="Analista de TI · Gerente · CTO"/></Field>
      </div>
      <Field label="E-mail corporativo" required>
        <div style={{position:"relative"}}>
          <Mail size={14} style={{position:"absolute",left:12,top:"50%",transform:"translateY(-50%)",color:C.GRAY}}/>
          <input value={data.email} onChange={e=>set("email",e.target.value)} style={{...inputStyle,paddingLeft:34}} placeholder="nome@empresa.com.br" type="email"/>
        </div>
      </Field>
      <Field label="Telefone / WhatsApp" required>
        <div style={{position:"relative"}}>
          <Phone size={14} style={{position:"absolute",left:12,top:"50%",transform:"translateY(-50%)",color:C.GRAY}}/>
          <input value={data.telefone} onChange={e=>set("telefone",e.target.value)} style={{...inputStyle,paddingLeft:34}} placeholder="(11) 99999-9999"/>
        </div>
      </Field>
      <Field label="Melhor horário para contato">
        <select value={data.horario} onChange={e=>set("horario",e.target.value)} style={selectStyle}>
          <option value="">Indiferente</option>
          <option>Manhã (8h–12h)</option>
          <option>Tarde (13h–17h)</option>
          <option>Final do dia (17h–19h)</option>
        </select>
      </Field>
    </FieldGroup>
  );
}

function StepModulos({data, toggleMod}) {
  return (
    <div>
      <div style={{fontWeight:700,fontSize:17,color:C.WHITE,marginBottom:4}}>Módulos de interesse</div>
      <div style={{fontSize:12,color:C.GRAY,marginBottom:20}}>Selecione as funcionalidades prioritárias para a sua proposta. Pode marcar mais de um.</div>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
        {MODULES.map(m=>{
          const active = data.modulos.has(m.id);
          return (
            <button key={m.id} onClick={()=>toggleMod(m.id)} style={{
              display:"flex",alignItems:"flex-start",gap:12,padding:"14px 14px",borderRadius:10,
              border:`1.5px solid ${active?C.VIOLET:"#1a2235"}`,
              backgroundColor:active?"rgba(83,74,183,.1)":"#080C12",
              cursor:"pointer",textAlign:"left",
            }}>
              <div style={{width:32,height:32,borderRadius:8,backgroundColor:active?"rgba(83,74,183,.2)":"#1a2235",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                <m.icon size={15} style={{color:active?C.VIOLET:C.GRAY}}/>
              </div>
              <div>
                <div style={{fontSize:12,fontWeight:700,color:active?C.WHITE:C.GRAY,marginBottom:2}}>{m.label}</div>
                <div style={{fontSize:11,color:active?"rgba(240,246,255,.5)":C.GRAY,lineHeight:1.3}}>{m.desc}</div>
              </div>
              {active && <Check size={13} style={{color:C.VIOLET,flexShrink:0,marginLeft:"auto"}}/>}
            </button>
          );
        })}
      </div>
      {data.modulos.size>0 && (
        <div style={{marginTop:14,padding:"8px 14px",backgroundColor:"rgba(83,74,183,.1)",border:"1px solid rgba(83,74,183,.2)",borderRadius:8,fontSize:12,color:C.VIOLET,fontWeight:600}}>
          ✓ {data.modulos.size} módulo{data.modulos.size>1?"s":""} selecionado{data.modulos.size>1?"s":""}
        </div>
      )}
    </div>
  );
}

function StepConfirmar({data, set}) {
  const modNames = MODULES.filter(m=>data.modulos.has(m.id)).map(m=>m.label);
  return (
    <div>
      <div style={{fontWeight:700,fontSize:17,color:C.WHITE,marginBottom:4}}>Confirme sua solicitação</div>
      <div style={{fontSize:12,color:C.GRAY,marginBottom:20}}>Revise os dados e adicione contexto adicional se desejar.</div>

      {/* Summary */}
      <div style={{backgroundColor:"rgba(255,255,255,.03)",border:"1px solid #1a2235",borderRadius:10,padding:16,marginBottom:20,display:"flex",flexDirection:"column",gap:10}}>
        {[
          {l:"Empresa",v:data.empresa||"—"},
          {l:"Setor",v:data.setor||"—"},
          {l:"Dispositivos",v:data.dispositivos||"—"},
          {l:"Filiais",v:data.filiais==="sim"?`Sim · ${data.numFiliais||"?"}":"Não"},
          {l:"Responsável",v:data.nome?`${data.nome} · ${data.cargo}`:"—"},
          {l:"Contato",v:data.email||"—"},
          {l:"Módulos",v:modNames.length>0?modNames.join(", "):"Nenhum selecionado"},
        ].map(r=>(
          <div key={r.l} style={{display:"flex",gap:10,alignItems:"flex-start"}}>
            <span style={{fontSize:11,fontWeight:700,color:C.GRAY,width:90,flexShrink:0}}>{r.l}</span>
            <span style={{fontSize:12,color:C.WHITE}}>{r.v}</span>
          </div>
        ))}
      </div>

      <Field label="Contexto adicional ou necessidades específicas">
        <textarea value={data.mensagem} onChange={e=>set("mensagem",e.target.value)} rows={4}
          style={{...inputStyle,resize:"vertical",lineHeight:1.5}}
          placeholder="Descreva desafios específicos, integrações necessárias, prazos ou qualquer informação relevante para a proposta…"/>
      </Field>

      <div style={{marginTop:16}}>
        <Field label="Como conheceu o Spektr?">
          <select value={data.origem} onChange={e=>set("origem",e.target.value)} style={selectStyle}>
            <option value="">Selecione</option>
            {ORIGIN.map(s=><option key={s}>{s}</option>)}
          </select>
        </Field>
      </div>
    </div>
  );
}

// ── SUCCESS SCREEN ─────────────────────────────────────────────
function SuccessScreen({onBack, data}) {
  const modNames = MODULES.filter(m=>data.modulos.has(m.id)).map(m=>m.label);
  return (
    <div style={{minHeight:"100vh",backgroundColor:C.BLACK,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",padding:24,fontFamily:"'Segoe UI',system-ui,sans-serif",textAlign:"center"}}>
      <div style={{height:4,display:"flex",position:"absolute",top:0,left:0,right:0}}>
        {SPECTRUM.map(c=><div key={c} style={{flex:1,backgroundColor:c}}/>)}
      </div>

      {/* Icon */}
      <div style={{width:72,height:72,borderRadius:"50%",backgroundColor:"rgba(29,158,117,.15)",border:`2px solid ${C.TEAL}`,display:"flex",alignItems:"center",justifyContent:"center",marginBottom:24,boxShadow:`0 0 40px rgba(29,158,117,.3)`}}>
        <CheckCircle2 size={32} style={{color:C.TEAL}}/>
      </div>

      <h2 style={{fontSize:32,fontWeight:900,color:C.WHITE,margin:"0 0 12px"}}>Proposta recebida!</h2>
      <p style={{fontSize:15,color:C.GRAY,maxWidth:460,lineHeight:1.6,margin:"0 0 32px"}}>
        Nossa equipe comercial entrará em contato com <strong style={{color:C.WHITE}}>{data.email||"você"}</strong> em até <strong style={{color:C.TEAL}}>24 horas úteis</strong> com uma proposta personalizada.
      </p>

      {/* Summary card */}
      <div style={{backgroundColor:"#0D1117",border:"1px solid #1a2235",borderRadius:12,padding:"20px 28px",marginBottom:32,textAlign:"left",width:"100%",maxWidth:400}}>
        <div style={{fontSize:11,fontWeight:700,color:C.VIOLET,marginBottom:12,textTransform:"uppercase",letterSpacing:"0.1em"}}>Resumo da solicitação</div>
        {[
          {l:"Empresa",v:data.empresa},
          {l:"Responsável",v:data.nome},
          {l:"Dispositivos",v:data.dispositivos},
          {l:"Módulos",v:modNames.length>0?`${modNames.length} selecionados`:"Plano base"},
        ].filter(r=>r.v).map(r=>(
          <div key={r.l} style={{display:"flex",gap:10,marginBottom:8}}>
            <span style={{fontSize:12,color:C.GRAY,width:90,flexShrink:0}}>{r.l}</span>
            <span style={{fontSize:12,fontWeight:600,color:C.WHITE}}>{r.v}</span>
          </div>
        ))}
      </div>

      {/* Spectrum bar decoration */}
      <div style={{display:"flex",gap:6,marginBottom:32}}>
        {SPECTRUM.map(c=><div key={c} style={{width:32,height:4,borderRadius:99,backgroundColor:c}}/>)}
      </div>

      <button onClick={onBack} style={{fontSize:13,fontWeight:600,color:C.ELEC,background:"none",border:"none",cursor:"pointer",display:"flex",alignItems:"center",gap:5}}>
        <ChevronLeft size={14}/> Voltar à página de planos
      </button>
    </div>
  );
}

// ── APP ────────────────────────────────────────────────────────
export default function App() {
  const [page, setPage] = useState("pricing");
  return page==="pricing"
    ? <PricingPage onQuote={()=>setPage("orcamento")}/>
    : <QuoteForm onBack={()=>setPage("pricing")}/>;
}
