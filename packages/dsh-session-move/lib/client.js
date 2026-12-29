window.__ModuleLoader__.load({id:`@augmentares/dsh-session-move`,factory:require=>{
var module={exports:{}};var exports=module.exports;
const React=require('react');
const {useState}=React;
const h=React.createElement;

const NS='augmentaresSessionMove';

function MoveMenuItem({sessionId, useWorkspaces, useMenuOpenState, remote}){
  const [,setMenuOpen]=useMenuOpenState();
  const [open,setOpen]=useState(false);
  const [busy,setBusy]=useState('');
  const [error,setError]=useState('');
  const snapshot=useWorkspaces?useWorkspaces(s=>s):null;
  const items=snapshot?snapshot.items:[];
  const current=items.find(w=>(w.sessionIds||[]).includes(sessionId));
  const targets=items.filter(w=>w.id!==current?.id);
  const move=async(w)=>{
    setBusy(w.id); setError('');
    try{
      await remote.augmentaresSessionMove.move(sessionId, w.id, AbortSignal.timeout(60000));
      setMenuOpen(false); setOpen(false);
    }catch(e){ setError(String(e&&e.message||e)); }
    finally{ setBusy(''); }
  };
  return h(React.Fragment,null,
    h('button',{type:'button',role:'menuitem',onClick:()=>setOpen(o=>!o),style:{display:'block',width:'100%',textAlign:'left',padding:'6px 10px',background:'transparent',border:0,color:'inherit',cursor:'pointer',font:'inherit'}},
      'In anderen Arbeitsbereich verschieben …'),
    open?h('div',{role:'group',style:{padding:'4px 6px'}},
      targets.length===0?h('div',{style:{padding:'4px 6px',opacity:0.7}},'Keine anderen Arbeitsbereiche'):null,
      targets.map(w=>h('button',{key:w.id,type:'button',role:'menuitem',disabled:busy!==''&&busy!==w.id,
        onClick:()=>void move(w),
        style:{display:'block',width:'100%',textAlign:'left',padding:'5px 8px',background:'transparent',border:0,color:'inherit',cursor:'pointer',font:'inherit'}},
        (busy===w.id?'Verschiebe … · ':'')+w.title+' — '+w.path)),
      error?h('div',{role:'alert',style:{color:'#ff9aa2',padding:'4px 8px',fontSize:12}},error):null,
    ):null
  );
}

function apply(ctx){
  ctx.effect(()=>ctx.slots.inject('sidebar.workspaces.session.menu.item',()=>ctx.slots.register(
    {name:'sidebar.workspaces.session.menu.item', id:'augmentares-move-session', order:450},
    props=>h(MoveMenuItem,{...props, remote:ctx.remote}),
  )),'augmentares-session-move: menu item');
  ctx.effect(()=>ctx.locale.register(NS,{de:{},en:{}},'augmentares-session-move: dictionaries'));
}
const inject=['slots','locale','remote','remote.augmentaresSessionMove'];
exports.apply=apply; exports.inject=inject; return module.exports;
},meta:()=>({})});
