// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Browser-Hälfte der Remote-Sessions:
//   1. Kontextmenü auf Arbeitsbereichen: "Neue Remote-Session" (order 50)
//      und "Remote-Tool herunterladen" (order 60).
//   2. Native <dialog>-Formulare: Ziel wählen (Agent oder SSH), Session
//      anlegen (remote.session.create) und als Remote-Session markieren.
//   3. Badge "Remote" in der Session-Liste (sidebar.session.row.trailing).
window.__ModuleLoader__.load({id:`@augmentares/dsh-remote-session`,factory:require=>{
var module={exports:{}};var exports=module.exports;
const React=require('react');
const {useEffect,useRef,useState}=React;
const h=React.createElement;

const NS='augmentaresRemote';
const SIG=()=>AbortSignal.timeout(60000);

const field={display:'block',width:'100%',padding:'7px 9px',border:'1px solid rgba(128,128,128,.4)',borderRadius:6,background:'transparent',color:'inherit',font:'inherit'};
const label={display:'block',fontSize:12,opacity:0.8,margin:'10px 0 4px'};
const btn={padding:'7px 12px',borderRadius:6,border:'1px solid rgba(128,128,128,.4)',background:'transparent',color:'inherit',cursor:'pointer',font:'inherit'};
const dialogStyle={padding:20,borderRadius:10,border:'1px solid rgba(128,128,128,.4)',background:'var(--bg, #1c1c1e)',color:'inherit',minWidth:340,maxWidth:480};

function downloadFile(filename, content, type){
  const url=URL.createObjectURL(new Blob([content],{type:type||'text/plain;charset=utf-8'}));
  const a=document.createElement('a');
  a.href=url; a.download=filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}

function RemoteBadge(props){
  const {sessionId, remote}=props;
  const [meta,setMeta]=useState(undefined);
  useEffect(()=>{
    let live=true;
    const load=()=>{ remote.augmentaresRemote.getSessionMeta(sessionId, SIG()).then(m=>{ if(live) setMeta(m); }).catch(()=>{}); };
    load();
    const id=setInterval(load, 15000);
    return ()=>{ live=false; clearInterval(id); };
  },[sessionId]);
  if(!meta) return null;
  const title=meta.transport==='agent' ? ('Remote-Agent: '+(meta.agentId||'')) : ('SSH: '+(meta.sshDestination||''));
  return h('span',{title,style:{fontSize:11,padding:'1px 7px',borderRadius:999,border:'1px solid rgba(128,128,128,.5)',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis',maxWidth:160}},
    'Remote · '+meta.name);
}

function CreateDialog(props){
  const {remote, workspaceId, onClose}=props;
  const [agents,setAgents]=useState([]);
  const [transport,setTransport]=useState('agent');
  const [agentId,setAgentId]=useState('');
  const [sshDestination,setSshDestination]=useState('');
  const [remoteCwd,setRemoteCwd]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const dialogRef=useRef(null);
  useEffect(()=>{ if(dialogRef.current) dialogRef.current.showModal(); },[]);
  useEffect(()=>{
    remote.augmentaresRemote.listAgents(SIG()).then(list=>{
      setAgents(list.filter(a=>a.online));
      if(list.length>0){ setAgentId(list[0].id); setRemoteCwd(list[0].cwd||''); }
    }).catch(()=>{});
  },[]);
  const selected=agents.find(a=>a.id===agentId);
  const submit=async()=>{
    setBusy(true); setError('');
    try{
      const created=await remote.session.create({workspaceId:workspaceId}, SIG());
      await remote.augmentaresRemote.markSession(created.sessionId,{
        name: selected?selected.name : sshDestination,
        transport:transport,
        agentId: transport==='agent'?agentId:undefined,
        sshDestination: transport==='ssh'?sshDestination:undefined,
        remoteCwd: remoteCwd.trim()===''? (selected?selected.cwd:'~') : remoteCwd.trim(),
      }, SIG());
      onClose();
    }catch(e){ setError(String(e&&e.message||e)); setBusy(false); }
  };
  return h('dialog',{ref:dialogRef, onClose:()=>onClose(), onCancel:()=>onClose(), style:dialogStyle},
    h('h3',{style:{margin:'0 0 4px'}},'Neue Remote-Session'),
    h('p',{style:{margin:0,fontSize:13,opacity:0.8}},'Die Session wird remote-default: Befehle, Dateien und Bildschirm laufen auf dem Zielrechner.'),
    h('div',{style:{display:'flex',gap:16,marginTop:12}},
      h('label',{style:{display:'flex',gap:6,alignItems:'center'}},h('input',{type:'radio',name:'transport',checked:transport==='agent',onChange:()=>setTransport('agent')}),'Agent (Long-Polling)'),
      h('label',{style:{display:'flex',gap:6,alignItems:'center'}},h('input',{type:'radio',name:'transport',checked:transport==='ssh',onChange:()=>setTransport('ssh')}),'SSH'),
    ),
    transport==='agent'?h(React.Fragment,null,
      h('label',{style:label},'Verbundener Agent'),
      h('select',{style:field,value:agentId,onChange:e=>{setAgentId(e.target.value); const a=agents.find(x=>x.id===e.target.value); if(a) setRemoteCwd(a.cwd||'');}},
        agents.length===0?h('option',{value:''},'Keine Agents verbunden — zuerst Remote-Tool herunterladen'):agents.map(a=>h('option',{key:a.id,value:a.id},a.name+' · '+a.hostname))),
    ):h(React.Fragment,null,
      h('label',{style:label},'SSH-Destination (user@host, host:port oder Alias)'),
      h('input',{style:field,value:sshDestination,placeholder:'user@zielrechner',onChange:e=>setSshDestination(e.target.value)}),
    ),
    h('label',{style:label},'Arbeitsverzeichnis auf dem Ziel'),
    h('input',{style:field,value:remoteCwd,placeholder:'~/projekte',onChange:e=>setRemoteCwd(e.target.value)}),
    error?h('p',{role:'alert',style:{color:'#ff9aa2',fontSize:13}},error):null,
    h('div',{style:{display:'flex',justifyContent:'flex-end',gap:8,marginTop:16}},
      h('button',{style:btn,onClick:()=>onClose()},'Abbrechen'),
      h('button',{style:btn,disabled:busy||(transport==='agent'&&agents.length===0)||(transport==='ssh'&&sshDestination.trim()===''),onClick:()=>void submit()},busy?'Erstelle …':'Remote-Session erstellen'),
    ),
  );
}

function DownloadDialog(props){
  const {remote, onClose}=props;
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(true);
  const [info,setInfo]=useState(null);
  const [command,setCommand]=useState('');
  const dialogRef=useRef(null);
  useEffect(()=>{ if(dialogRef.current) dialogRef.current.showModal(); },[]);
  useEffect(()=>{
    (async()=>{
      try{
        const conn=await remote.augmentaresRemote.getConnectionInfo(SIG());
        const host=conn.host||window.location.origin;
        setInfo(conn);
        setCommand('curl -fsSL '+host+'/remote-agent/install.sh -o install-remote-agent.sh\n./install-remote-agent.sh --host '+host+' --token '+conn.token);
      }catch(e){ setError(String(e&&e.message||e)); }
      finally{ setBusy(false); }
    })();
  },[]);
  const saveInstall=async()=>{
    setBusy(true);
    try{
      const script=await remote.augmentaresRemote.getInstallScript(SIG());
      downloadFile(script.filename, script.content, 'text/x-sh');
    }catch(e){ setError(String(e&&e.message||e)); }
    finally{ setBusy(false); }
  };
  const saveAgent=async()=>{
    setBusy(true);
    try{
      const script=await remote.augmentaresRemote.getAgentScript(SIG());
      downloadFile(script.filename, script.content, 'text/javascript');
    }catch(e){ setError(String(e&&e.message||e)); }
    finally{ setBusy(false); }
  };
  return h('dialog',{ref:dialogRef, onClose:()=>onClose(), onCancel:()=>onClose(), style:dialogStyle},
    h('h3',{style:{margin:'0 0 4px'}},'Remote-Tool herunterladen (Linux)'),
    h('p',{style:{margin:0,fontSize:13,opacity:0.8}},'Der Agent meldet sich aktiv bei Augmentares an — auf dem Zielrechner ist kein offener Port nötig. Er läuft mit deinen Rechten; Bildschirmsteuerung nur, wenn ein Display gesetzt ist.'),
    info?h('div',{style:{marginTop:12}},
      h('button',{style:{...btn,marginRight:8},disabled:busy,onClick:()=>void saveInstall()},'install-remote-agent.sh herunterladen'),
      h('button',{style:btn,disabled:busy,onClick:()=>void saveAgent()},'agent.mjs (manuell)'),
      h('label',{style:label},'Oder per Kommandozeile auf dem Ziel:'),
      h('pre',{style:{whiteSpace:'pre-wrap',wordBreak:'break-all',fontSize:12,padding:10,borderRadius:6,background:'rgba(128,128,128,.15)'},tabIndex:0},command),
    ):null,
    error?h('p',{role:'alert',style:{color:'#ff9aa2',fontSize:13}},error):null,
    h('div',{style:{display:'flex',justifyContent:'flex-end',marginTop:16}},
      h('button',{style:btn,onClick:()=>onClose()},'Schließen'),
    ),
  );
}

let dialogState=null;
function openDialog(kind, payload){
  dialogState={kind:kind, payload:payload};
  const evt=new CustomEvent('augmentares-remote-dialog', {detail:dialogState});
  window.dispatchEvent(evt);
}

function DialogHost(props){
  const {remote}=props;
  const [state,setState]=useState(null);
  useEffect(()=>{
    const onEvt=e=>setState(e.detail);
    window.addEventListener('augmentares-remote-dialog', onEvt);
    return ()=>window.removeEventListener('augmentares-remote-dialog', onEvt);
  },[]);
  if(!state) return null;
  if(state.kind==='create') return h(CreateDialog,{remote:remote, workspaceId:state.payload.workspaceId, onClose:()=>setState(null)});
  if(state.kind==='download') return h(DownloadDialog,{remote:remote, onClose:()=>setState(null)});
  return null;
}

function apply(ctx){
  ctx.effect(()=>ctx.locale.register(NS,{
    de:{newRemoteSession:'Neue Remote-Session',downloadRemoteTool:'Remote-Tool herunterladen'},
    en:{newRemoteSession:'New Remote Session',downloadRemoteTool:'Download Remote Tool'},
  },'augmentares-remote-session: dictionaries'));
  ctx.effect(()=>ctx.contextMenus.register({
    id:'augmentares-remote.new-session', target:'workspace', order:50,
    resolve: async (target, signal)=>{
      signal.throwIfAborted();
      return [{ id:'new-remote-session', label:'Neue Remote-Session',
        run:()=>openDialog('create', {workspaceId:target.workspaceId}) }];
    },
  }),'augmentares-remote-session: new session menu');
  ctx.effect(()=>ctx.contextMenus.register({
    id:'augmentares-remote.download-tool', target:'workspace', order:60,
    resolve: async (_target, signal)=>{
      signal.throwIfAborted();
      return [{ id:'download-remote-tool', label:'Remote-Tool herunterladen (Linux)',
        run:()=>openDialog('download', {}) }];
    },
  }),'augmentares-remote-session: download menu');
  ctx.effect(()=>ctx.slots.inject('sidebar.session.row.trailing',()=>ctx.slots.register(
    {name:'sidebar.session.row.trailing', id:'augmentares-remote-badge', order:100},
    props=>h(RemoteBadge,{...props, remote:ctx.remote}),
  )),'augmentares-remote-session: badge');
  ctx.effect(()=>ctx.slots.inject('shell.overlay',()=>ctx.slots.register({
    name:'shell.overlay', id:'augmentares-remote-dialogs', locale:NS,
  },()=>h(DialogHost,{remote:ctx.remote}))),'augmentares-remote-session: dialog host');
}
const inject=['slots','locale','contextMenus','remote','remote.augmentaresRemote','remote.session'];
exports.apply=apply; exports.inject=inject; return module.exports;
},meta:()=>({})});
