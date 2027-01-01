import {getSupabaseAdminClient} from '@/lib/supabase/admin';
import {isFullAccessUser} from '@/lib/subscription/accessControl';
export async function canUseMemoryAi(userId:string){
  if(isFullAccessUser(userId))return true;
  const {data,error}=await getSupabaseAdminClient().from('user_subscriptions').select('features').eq('user_id',userId).maybeSingle();
  return !error&&data?.features?.memory===true&&data?.features?.ai===true;
}
