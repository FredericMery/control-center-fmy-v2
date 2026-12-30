import { NextRequest, NextResponse } from 'next/server';
import { getUserIdFromRequest } from '@/lib/auth/serverAuth';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { addDays, parisDay, parisMidnight, dailyReport, type UsageRow } from '@/lib/budget/daily';

import { isBudgetOwner } from '@/lib/budget/access';

export const dynamic='force-dynamic';
export async function GET(req:NextRequest){
  try{
    const uid=await getUserIdFromRequest(req);
    if(!uid)return NextResponse.json({error:'Connexion requise.'},{status:401});
    if(!isBudgetOwner(uid))return NextResponse.json({error:'Accès réservé.'},{status:403,headers:{'Cache-Control':'private, no-store'}});
    const range=Number(req.nextUrl.searchParams.get('days')||30);
    if(![7,30,90].includes(range))return NextResponse.json({error:'Période invalide.'},{status:400});
    const to=parisDay(new Date()),from=addDays(to,1-range),db=getSupabaseAdminClient();
    const base='id,created_at,provider,service,cost_estimate,tokens_used';
    async function load(extended:boolean,legacyPrefix?:string){
      const rows:UsageRow[]=[];
      for(let offset=0;offset<100000;offset+=1000){
        let q=db.from('ai_usage_logs').select(extended?base+',module,cost_kind,feature,model':base).eq('user_id',uid);
        q=legacyPrefix?q.like('service',legacyPrefix+'%'):q.gte('created_at',parisMidnight(from)).lt('created_at',parisMidnight(addDays(to,1)));
        const {data,error}=await q.order('created_at',{ascending:true}).order('id',{ascending:true}).range(offset,offset+999);
        if(error)throw error;
        rows.push(...((data||[]) as unknown as UsageRow[]));
        if(!data||data.length<1000)return rows;
      }
      throw new Error('Trop de données pour cette période.');
    }
    const all=async(extended:boolean)=>{
      const [period,reserve,settle]=await Promise.all([load(extended),load(extended,'english:rt-reserve:'),load(extended,'english:rt-settle:')]);
      return [...period.filter(r=>!/^english:rt-(reserve|settle):/.test(r.service)),...reserve,...settle];
    };
    let rows:UsageRow[],extended=true;
    try{rows=await all(true);}catch(e){
      const code=(e as {code?:string})?.code;
      if(code!=='42703'&&code!=='PGRST204')throw e;
      extended=false;rows=await all(false);
    }
    return NextResponse.json({from,to,extended,...dailyReport(rows,from,to)},{headers:{'Cache-Control':'private, no-store'}});
  }catch{return NextResponse.json({error:'Impossible de charger le budget.'},{status:500});}
}
