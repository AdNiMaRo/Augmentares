window.__ModuleLoader__.load({id:`@augmentares/dsh-memory-ui`,factory:require=>{
var module={exports:{}};var exports=module.exports;
const React=require('react');
const {useCallback,useEffect,useMemo,useRef,useState}=React;
const h=React.createElement;

const ID='@augmentares/dsh-memory-ui';
const KIND='augmentares-memory';
const NS='augmentaresMemory';

// Typ -> Farbe + Symbol (Form). Deklarativ vs. episodisch getrennt lesbar.
const TYPES={
  fact:{color:'#4da3ff',symbol:'●',label:'Fakt'},
  preference:{color:'#ffb84d',symbol:'◆',label:'Präferenz'},
  experience:{color:'#7be08a',symbol:'▲',label:'Erfahrung'},
  decision:{color:'#ff7ab6',symbol:'■',label:'Entscheidung'},
};
const SCOPES={global:'global',user:'user',project:'projekt'};

// Deterministische Position je Knoten: Typ = X-Cluster, Scope = Z-Cluster, Hash-Jitter.
function hash(str){let x=2166136261;for(let i=0;i<str.length;i++){x^=str.charCodeAt(i);x=Math.imul(x,16777619)}return (x>>>0)/4294967296}
function position(node){
  const ti=Object.keys(TYPES).indexOf(node.type);
  const si=['global','user','project'].indexOf(node.scope);
  return {
    x:(ti-1.5)*3.2+(hash(node.id+'x')-0.5)*1.6,
    y:(hash(node.id+'y')-0.5)*3.4,
    z:(si-1)*3.2+(hash(node.id+'z')-0.5)*1.6,
  };
}
function project(p,rot,zoom,w,h2){
  const cy=Math.cos(rot.y),sy=Math.sin(rot.y),cx=Math.cos(rot.x),sx=Math.sin(rot.x);
  let x=p.x*cy-p.z*sy, z=p.x*sy+p.z*cy;
  let y=p.y*cx-z*sx; z=p.y*sx+z*cx;
  const fov=6; const s=(fov/(fov+z+6))*zoom;
  return {x:w/2+x*70*s, y:h2/2+y*70*s, scale:s, depth:z};
}
function openTextTab(text,filename,mime){
  const url=URL.createObjectURL(new Blob([text],{type:mime}));
  window.open(url,'_blank');
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}

function MemoryGraphBody({sessionId,remote}){
  const canvasRef=useRef(null);
  const [index,setIndex]=useState(null);
  const [error,setError]=useState('');
  const [details,setDetails]=useState({}); // id -> detail (mit Body)
  const [selected,setSelected]=useState(null);
  const [showIndex,setShowIndex]=useState(false);
  const [filters,setFilters]=useState({fact:true,preference:true,experience:true,decision:true});
  const rotRef=useRef({x:-0.35,y:0.6});
  const zoomRef=useRef(1);
  const dragRef=useRef(null);
  const [tick,setTick]=useState(0);

  const loadIndex=useCallback(async()=>{
    setError('');
    try{
      const signal=AbortSignal.timeout(30000);
      const idx=await remote.augmentaresMemory.index(sessionId||undefined,signal);
      setIndex(idx); setDetails({}); setSelected(null);
    }catch(e){ setError(String(e&&e.message||e)); }
  },[remote,sessionId]);

  useEffect(()=>{ void loadIndex(); },[loadIndex]);

  const nodes=useMemo(()=> (index?index.nodes:[]).filter(n=>filters[n.type]),[index,filters]);
  const nodeById=useMemo(()=>{const m=new Map();for(const n of nodes)m.set(n.id,n);return m},[nodes]);
  const edges=useMemo(()=> (index?index.edges:[]).filter(e=>nodeById.has(e.from)&&nodeById.has(e.to)),[index,nodeById]);

  const draw=useCallback(()=>{
    const canvas=canvasRef.current; if(!canvas||!index) return;
    const dpr=window.devicePixelRatio||1;
    const w=canvas.clientWidth,h2=canvas.clientHeight;
    if(canvas.width!==w*dpr){canvas.width=w*dpr;canvas.height=h2*dpr}
    const g=canvas.getContext('2d'); g.setTransform(dpr,0,0,dpr,0,0);
    g.clearRect(0,0,w,h2);
    const pts=new Map();
    for(const n of nodes) pts.set(n.id,project(position(n),rotRef.current,zoomRef.current,w,h2));
    for(const e of edges){
      const a=pts.get(e.from),b=pts.get(e.to); if(!a||!b) continue;
      g.strokeStyle='rgba(140,160,190,0.35)'; g.lineWidth=1;
      g.beginPath(); g.moveTo(a.x,a.y); g.lineTo(b.x,b.y); g.stroke();
    }
    const sorted=[...nodes].sort((a,b)=>pts.get(b.id).depth-pts.get(a.id).depth);
    for(const n of sorted){
      const p=pts.get(n.id); const t=TYPES[n.type]||TYPES.fact;
      const loaded=details[n.id]!==undefined;
      const r=(loaded?7:5)*p.scale;
      g.fillStyle=t.color; g.globalAlpha=Math.max(0.35,Math.min(1,p.scale));
      g.beginPath(); g.arc(p.x,p.y,r,0,Math.PI*2); g.fill();
      if(selected===n.id){ g.strokeStyle='#fff'; g.lineWidth=2; g.beginPath(); g.arc(p.x,p.y,r+4,0,Math.PI*2); g.stroke(); }
      g.globalAlpha=1;
      g.fillStyle='rgba(230,236,245,0.9)'; g.font='11px system-ui,sans-serif';
      g.fillText(t.symbol+' '+n.name, p.x+r+3, p.y+4);
    }
  },[index,nodes,edges,details,selected]);
  useEffect(()=>{draw()},[draw]);
  useEffect(()=>{ const onResize=()=>setTick(t=>t+1); window.addEventListener('resize',onResize); return ()=>window.removeEventListener('resize',onResize); },[]);

  const hitTest=(evt)=>{
    const rect=canvasRef.current.getBoundingClientRect();
    const x=evt.clientX-rect.left, y=evt.clientY-rect.top;
    let best=null,bestDist=16;
    for(const n of nodes){
      const p=project(position(n),rotRef.current,zoomRef.current,rect.width,rect.height);
      const d=Math.hypot(p.x-x,p.y-y);
      if(d<bestDist){bestDist=d;best=n}
    }
    return best;
  };

  const loadNode=async(n)=>{
    setSelected(n.id);
    if(details[n.id]) return;
    try{
      const d=await remote.augmentaresMemory.load(sessionId||undefined,n.scope,n.name,AbortSignal.timeout(30000));
      if(d) setDetails(prev=>({...prev,[d.id]:d}));
    }catch(e){ setError(String(e&&e.message||e)); }
  };

  const loadAll=async()=>{
    try{
      const all=await remote.augmentaresMemory.loadAll(sessionId||undefined,AbortSignal.timeout(60000));
      const map={}; for(const d of all) map[d.id]=d;
      setDetails(map);
    }catch(e){ setError(String(e&&e.message||e)); }
  };

  const openAsMd=async(n)=>{
    const d=details[n.id];
    if(d){ openTextTab(d.raw, n.name+'.md', 'text/markdown'); return; }
    try{
      const loaded=await remote.augmentaresMemory.load(sessionId||undefined,n.scope,n.name,AbortSignal.timeout(30000));
      if(loaded) openTextTab(loaded.raw, n.name+'.md', 'text/markdown');
    }catch(e){ setError(String(e&&e.message||e)); }
  };

  const openAsSvg=()=>{
    if(!index) return;
    const rect=canvasRef.current.getBoundingClientRect();
    let svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${rect.width}" height="${rect.height}"><rect width="100%" height="100%" fill="#0b0e13"/>`;
    for(const n of nodes){
      const p=project(position(n),rotRef.current,zoomRef.current,rect.width,rect.height);
      svg+=`<circle cx="${p.x}" cy="${p.y}" r="${5*p.scale}" fill="${(TYPES[n.type]||TYPES.fact).color}"/><text x="${p.x+8}" y="${p.y+4}" fill="#e6ecf5" font-size="11">${n.name}</text>`;
    }
    svg+='</svg>';
    openTextTab(svg,'memory-graph.svg','image/svg+xml');
  };

  const sel=selected&&nodeById.get(selected);
  const selDetail=sel?details[sel.id]:undefined;

  return h('div',{style:{display:'flex',flexDirection:'column',height:'100%',padding:10,boxSizing:'border-box',gap:8,fontFamily:'system-ui,sans-serif',color:'#e6ecf5'}},
    h('div',{style:{display:'flex',flexWrap:'wrap',gap:6,alignItems:'center'}},
      Object.keys(TYPES).map(t=>h('button',{key:t,type:'button',
        onClick:()=>setFilters(f=>({...f,[t]:!f[t]})),
        style:{padding:'4px 8px',borderRadius:12,border:'1px solid '+(filters[t]?TYPES[t].color:'#555'),background:filters[t]?'rgba(255,255,255,0.08)':'transparent',color:filters[t]?TYPES[t].color:'#999',cursor:'pointer'}},
        TYPES[t].symbol+' '+TYPES[t].label)),
      h('button',{type:'button',onClick:()=>void loadAll(),style:{padding:'4px 8px',cursor:'pointer'}},'Alles laden'),
      h('button',{type:'button',onClick:()=>void loadIndex(),style:{padding:'4px 8px',cursor:'pointer'}},'Minimaler Index'),
      h('button',{type:'button',onClick:()=>setShowIndex(s=>!s),style:{padding:'4px 8px',cursor:'pointer'}},'Index anzeigen'),
      h('button',{type:'button',onClick:openAsSvg,style:{padding:'4px 8px',cursor:'pointer'}},'Als SVG öffnen'),
    ),
    error?h('div',{role:'alert',style:{color:'#ff9aa2'}},error):null,
    showIndex&&index?h('div',{style:{maxHeight:160,overflow:'auto',border:'1px solid #444',padding:8,borderRadius:6,whiteSpace:'pre-wrap',fontSize:12}},
      'Generiert: '+index.generated+'\n'+index.nodes.map(n=>`${SCOPES[n.scope]} · ${TYPES[n.type].label} · ${n.name} — ${n.description}`).join('\n')):null,
    h('canvas',{ref:canvasRef,style:{flex:1,minHeight:180,background:'#0b0e13',borderRadius:8,cursor:'grab',touchAction:'none'},
      onPointerDown:e=>{canvasRef.current.setPointerCapture(e.pointerId);dragRef.current={x:e.clientX,y:e.clientY,button:e.button};},
      onPointerMove:e=>{const d=dragRef.current;if(!d)return;rotRef.current.y+=(e.clientX-d.x)*0.008;rotRef.current.x=Math.max(-1.4,Math.min(1.4,rotRef.current.x+(e.clientY-d.y)*0.008));dragRef.current={x:e.clientX,y:e.clientY,button:d.button};setTick(t=>t+1);},
      onPointerUp:e=>{const d=dragRef.current;dragRef.current=null;if(d&&Math.hypot(e.clientX-d.x,e.clientY-d.y)<4){const n=hitTest(e);if(n)void loadNode(n);}},
      onDblClick:e=>{const n=hitTest(e);if(n)void openAsMd(n);},
      onWheel:e=>{e.preventDefault();zoomRef.current=Math.max(0.4,Math.min(3,zoomRef.current-e.deltaY*0.001));setTick(t=>t+1);},
    }),
    h('div',{style:{fontSize:12,color:'#9aa7b8'}},'Ziehen: rotieren · Scrollen: zoomen · Klick: laden · Doppelklick: .md im neuen Tab'),
    sel?h('div',{style:{border:'1px solid #444',borderRadius:6,padding:8,maxHeight:220,overflow:'auto'}},
      h('strong',null,`${SCOPES[sel.scope]} · ${TYPES[sel.type].label} · ${sel.name}`),
      h('div',{style:{color:'#9aa7b8'}},sel.description),
      selDetail?h('pre',{style:{whiteSpace:'pre-wrap',fontSize:12,marginTop:6}},selDetail.body):h('div',{style:{color:'#9aa7b8'}},'lädt …'),
      h('button',{type:'button',onClick:()=>void openAsMd(sel),style:{marginTop:6,cursor:'pointer'}},'Als .md öffnen'),
    ):null,
  );
}

function MemoryGraphTitle({useTabInfo}){
  return h(React.Fragment,null,h('span',null,'🧠 Gedächtnis'));
}

function apply(ctx){
  const t=ctx.locale.bind(NS);
  ctx.effect(()=>ctx.sidebarRightTabs.register({
    id:ID, kind:KIND, priority:'builtin',
    title:()=>t('tab.title'),
    // Ohne Guide-Eintrag ist der Tab zwar registriert, aber nirgends
    // aufrufbar: Die Tab-Leiste zeigt nur geöffnete Tabs.
    guide:[{ id:'memory', order:20, title:()=>t('guide.title'), description:()=>t('guide.description') }],
  }),'augmentares-memory-ui: tab definition');
  ctx.effect(()=>ctx.slots.inject('sidebar.right.pane.tab',()=>ctx.slots.register({
    name:'sidebar.right.pane.tab', key:ID, locale:NS,
  },({sessionId})=>h(MemoryGraphBody,{sessionId, remote:ctx.remote}))),'augmentares-memory-ui: graph body');
  ctx.effect(()=>ctx.slots.inject('sidebar.right.pane.tab.title',()=>ctx.slots.register({
    name:'sidebar.right.pane.tab.title', key:ID,
  },MemoryGraphTitle)),'augmentares-memory-ui: graph title');
  ctx.effect(()=>ctx.locale.register(NS,{
    de:{'tab.title':'Gedächtnis','guide.title':'Gedächtnis-Graph','guide.description':'Memory-Einträge als rotierbaren 3D-Graphen'},
    en:{'tab.title':'Memory','guide.title':'Memory graph','guide.description':'Memory entries as a rotatable 3D graph'},
  },'augmentares-memory-ui: dictionaries'));
}
const inject=['slots','locale','sidebarRightTabs','sidebarRight','remote','remote.augmentaresMemory'];
exports.apply=apply; exports.inject=inject; return module.exports;
},meta:()=>({})});
