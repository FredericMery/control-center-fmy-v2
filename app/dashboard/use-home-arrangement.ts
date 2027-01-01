"use client";
import {useEffect,useRef,useState} from "react";
import {supabase} from "@/lib/supabase/client";
import {HOME_ARRANGEMENT_METADATA,homeArrangementKey,parseHomeArrangement,type HomeArrangement,type HomePositions} from "@/lib/identity/homeArrange";

export function useHomeArrangement(accountId:string|undefined,signature:string,metadata:unknown){
  const [stored,setStored]=useState<{accountId:string|undefined;value:HomeArrangement|null}>({accountId:undefined,value:null});
  const [warning,setWarning]=useState("");
  const queue=useRef<Promise<void>>(Promise.resolve());
  const currentAccount=useRef(accountId);
  currentAccount.current=accountId;
  useEffect(()=>{
    let local:HomeArrangement|null=null;
    if(accountId)try{local=parseHomeArrangement(localStorage.getItem(homeArrangementKey(accountId)),signature)}catch{}
    const remote=parseHomeArrangement(metadata,signature);
    const value=local&&(!remote||local.updatedAt>=remote.updatedAt)?local:remote;
    setStored({accountId,value});
  },[accountId,signature,metadata]);
  useEffect(()=>setWarning(""),[accountId,signature]);
  const arrangement=stored.accountId===accountId&&stored.value?.signature===signature?stored.value:null;
  function save(positions:HomePositions){
    if(!accountId)return;
    const value:HomeArrangement={version:1,signature,updatedAt:Math.max(Date.now(),(arrangement?.updatedAt??0)+1),positions:{...arrangement?.positions,...positions}};
    setStored({accountId,value});
    let localSaved=false;
    try{localStorage.setItem(homeArrangementKey(accountId),JSON.stringify(value));localSaved=true}catch{}
    setWarning("");
    // Serial writes prevent an older drag from overwriting the latest arrangement.
    queue.current=queue.current.catch(()=>{}).then(async()=>{
      if(currentAccount.current!==accountId)return;
      try{
        const {data}=await supabase.auth.getSession();
        if(data.session?.user.id!==accountId)return;
        const {error}=await supabase.auth.updateUser({data:{[HOME_ARRANGEMENT_METADATA]:value}});
        if(error)throw error;
        if(currentAccount.current===accountId)setWarning("");
      }catch{
        if(currentAccount.current===accountId)setWarning(localSaved?"Enregistré sur cet appareil · synchronisation du compte indisponible.":"Enregistrement impossible. Réessaie.");
      }
    });
  }
  return {positions:arrangement?.positions,save,warning};
}
