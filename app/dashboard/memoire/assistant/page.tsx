'use client';
import Link from 'next/link';
import {useRef,useState} from 'react';
import {getAuthHeaders} from '@/lib/auth/clientSession';
import {readMemoryCode,rememberMemoryCode,clearMemoryCode} from '@/lib/memory/clientUnlock';
import MemoryRealtimeVoice from '@/components/memory/MemoryRealtimeVoice';
type Source={id:string;title:string;category:string};
type Message={role:'user'|'assistant';content:string;sources?:Source[]};
export default function MemoryAssistantPage(){
  const [code,setCode]=useState(readMemoryCode),[question,setQuestion]=useState(''),[messages,setMessages]=useState<Message[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[voice,setVoice]=useState(false);
  const history=useRef<Message[]>([]),lock=useRef(false);
  async function ask(prompt:string){
    if(lock.current)throw Error('Recherche en cours');
    lock.current=true;setBusy(true);setError('');
    try{
      const r=await fetch('/api/memory/ask',{method:'POST',headers:await getAuthHeaders(),body:JSON.stringify({question:prompt,validationCode:code,history:history.current.slice(-8).map(({role,content})=>({role,content}))})});
      const j=await r.json();if(!r.ok){if(r.status===401)clearMemoryCode();throw Error(j.error||'Assistant indisponible');}rememberMemoryCode(code);
      const next:Message[]=[...history.current,{role:'user',content:prompt},{role:'assistant',content:j.answer,sources:j.usedMemories||[]}];history.current=next;setMessages(next);
      return {answer:String(j.answer||'')};
    }catch(e){setError(e instanceof Error?e.message:'Assistant indisponible');throw e;}
    finally{lock.current=false;setBusy(false);}
  }
  function submit(e:React.FormEvent){e.preventDefault();const q=question.trim();if(!q||!code||busy)return;setQuestion('');void ask(q).catch(()=>setQuestion(q));}
  return <main className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 p-4 text-white"><div className="mx-auto max-w-xl space-y-4 pb-20">
    <header className="flex items-center justify-between"><Link href="/dashboard/memoire" className="rounded-xl border border-slate-600 px-4 py-2 text-sm">‹ Mémoire</Link><button className="text-sm text-slate-400" disabled={busy||voice} onClick={()=>{history.current=[];setMessages([]);setError('');}}>Nouvelle conversation</button></header>
    <section className="rounded-3xl border border-indigo-300/25 bg-gradient-to-br from-cyan-900/35 to-indigo-900/40 p-5 space-y-4"><div className="flex items-center gap-3"><div className="grid h-14 w-14 place-items-center rounded-full bg-gradient-to-br from-cyan-300 to-indigo-700 text-3xl shadow-lg shadow-cyan-300/20">✦</div><div><h1 className="text-xl font-semibold">Mon assistant H+</h1><p className="text-sm text-slate-300">Tes mémoires, à portée de voix</p></div></div>
    <label className="block text-xs text-slate-300">Code de validation IA<input className="mt-1 w-full rounded-xl border border-slate-600 bg-slate-950/60 p-3 text-white" type="password" autoComplete="off" value={code} onChange={e=>setCode(e.target.value)}/></label>
    <button disabled={!code.trim()||busy} onClick={()=>setVoice(true)} className="w-full rounded-xl bg-indigo-200 p-3 font-semibold text-slate-900 disabled:opacity-40">Parler à mon assistant</button></section>
    {!messages.length&&<div className="space-y-2">{['Retrouve les vins que j’ai le mieux notés.','Quelles idées ai-je mémorisées ce mois-ci ?','Résume mes dernières mémoires.'].map(q=><button key={q} disabled={!code||busy} onClick={()=>void ask(q).catch(()=>{})} className="block w-full rounded-xl border border-slate-600 bg-slate-900/60 p-3 text-left text-sm disabled:opacity-50">{q}</button>)}</div>}
    {messages.map((m,i)=><div key={i} className={'rounded-2xl p-4 whitespace-pre-wrap text-sm '+(m.role==='user'?'ml-8 bg-indigo-900/50':'mr-4 border border-slate-700 bg-slate-900/70')}><p>{m.content}</p>{!!m.sources?.length&&<div className="mt-3 border-t border-slate-600/50 pt-2"><p className="text-xs text-slate-400">Mémoires utilisées</p>{m.sources.map(s=><p key={s.id} className="mt-1 text-xs text-cyan-200">• {s.title} · {s.category}</p>)}<Link href="/dashboard/memoire/list" className="mt-2 block text-xs text-cyan-200 underline">Ouvrir mes mémoires</Link></div>}</div>)}
    {busy&&<p role="status" className="text-sm text-indigo-200">Recherche en cours…</p>}{error&&<p role="alert" className="rounded-xl bg-rose-900/40 p-3 text-sm text-rose-100">{error}</p>}
    <form onSubmit={submit} className="flex gap-2"><input maxLength={2000} value={question} onChange={e=>setQuestion(e.target.value)} placeholder="Ou pose une question…" className="min-w-0 flex-1 rounded-xl border border-slate-600 bg-slate-900 p-3 text-sm"/><button disabled={busy||!code||!question.trim()} className="rounded-xl bg-cyan-200 px-4 font-semibold text-slate-900 disabled:opacity-40" aria-label="Envoyer">→</button></form>
    {voice&&<MemoryRealtimeVoice ask={ask} code={code} onClose={()=>setVoice(false)} onFallback={()=>setVoice(false)}/>}
  </div></main>;
}
