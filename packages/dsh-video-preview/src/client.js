// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Browser-Hälfte: MP4 (H.264) u. verwandte Container als Video-Vorschau im
// Dokument-Preview (rechtes Sidebar, Dateitab). Zwei Registrationen, beide
// öffentlich:
//   1. ctx.documentPreviews.register(...) — Metadaten (Endungen, Binär,
//      Lademodus 'bytes-complete': der Owner liefert die ganzen Bytes).
//   2. Keyed Body unter 'sidebar.right.tab.document' — wie der Image-Body:
//      Bytes → Blob-URL → <video>.
// Vorbild: packages/dsh-memory-ui/src/client.js (gleiche Handbuch-Bundle-
// Form, nur 'react' extern, kein Bundler).
window.__ModuleLoader__.load({id:`@augmentares/dsh-video-preview`,factory:require=>{
var module={exports:{}};var exports=module.exports;
const React=require('react');
const {useEffect,useMemo,useState}=React;
const h=React.createElement;

const ID='@augmentares/dsh-video-preview/video';
const NS='augmentaresVideo';

// Endung → Media-Typ. m4v/mov sind derselbe ISO-Container wie mp4;
// H.264 in MP4 dekodet jeder aktuelle Browser.
const MEDIA={mp4:'video/mp4',m4v:'video/mp4',webm:'video/webm',mov:'video/quicktime'};

function extOf(address){
  const s=String(address??'').replaceAll('\\','/');
  const name=s.slice(s.lastIndexOf('/')+1).toLowerCase();
  return name.slice(name.lastIndexOf('.')+1);
}

function VideoBody(props){
  const {content,resourceAddress,t}=props;
  const mime=useMemo(()=>MEDIA[extOf(resourceAddress)],[resourceAddress]);
  const data=content&&content.kind==='bytes'?content.data:undefined;
  const [url,setUrl]=useState('');
  const [failed,setFailed]=useState(false);

  // Bytes → Blob-URL; Revocation bei neuer Revision oder Unmount.
  useEffect(()=>{
    if(data===undefined||mime===undefined){setUrl('');return undefined;}
    let u;
    try{
      u=URL.createObjectURL(new Blob([data],{type:mime}));
      setUrl(u);
      setFailed(false);
    }catch{
      setUrl('');
    }
    return ()=>{if(u!==undefined)URL.revokeObjectURL(u);};
  },[data,mime]);

  const box={display:'flex',alignItems:'center',justifyContent:'center',width:'100%',height:'100%',minHeight:0};
  if(data===undefined||mime===undefined){
    return h('div',{style:box},h('p',{role:'alert',style:{opacity:0.7}},t('unsupported')));
  }
  if(url===''||failed){
    return h('div',{style:box},h('p',{role:'alert',style:{opacity:0.7}},t('failed')));
  }
  return h('div',{style:box},h('video',{
    src:url,controls:true,playsInline:true,preload:'metadata',
    onError:()=>setFailed(true),
    style:{maxWidth:'100%',maxHeight:'100%',outline:'none'},
  }));
}

function apply(ctx){
  const t=ctx.locale.bind(NS);
  ctx.effect(()=>ctx.locale.register(NS,{
    de:{title:'Video',unsupported:'Für dieses Video ist keine Vorschau registriert.',failed:'Video konnte nicht dekodiert werden — Container oder Codec wird vom Browser nicht unterstützt.'},
    en:{title:'Video',unsupported:'No video preview is registered for this file.',failed:'The video could not be decoded — the browser does not support its container or codec.'},
  },'augmentares-video-preview: dictionaries'));
  ctx.effect(()=>ctx.documentPreviews.register({
    id:ID,
    extensions:['mp4','m4v','webm','mov'],
    binaryExtensions:['mp4','m4v','webm','mov'],
    priority:'extension',
    title:()=>t('title'),
    loading:'bytes-complete',
    wrap:false,
  }),'augmentares-video-preview: metadata');
  ctx.effect(()=>ctx.slots.inject('sidebar.right.tab.document',()=>ctx.slots.register({
    name:'sidebar.right.tab.document',key:ID,locale:NS,
  },VideoBody)),'augmentares-video-preview: body');
}
const inject=['slots','locale','documentPreviews'];
exports.apply=apply; exports.inject=inject; return module.exports;
},meta:()=>({})});