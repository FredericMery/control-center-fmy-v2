"use client";
import { createContext, useContext, useEffect, useState } from "react";
import { DEFAULT_HOME_DISPLAY, homeDisplayPreferenceKey, parseHomeDisplay, type HomeDisplayMode } from "@/lib/identity/homeDisplay";

type HomeDisplayValue={mode:HomeDisplayMode;toggle:()=>void};
export const HomeDisplayContext=createContext<HomeDisplayValue>({mode:DEFAULT_HOME_DISPLAY,toggle:()=>{}});
export function useHomeDisplay(){return useContext(HomeDisplayContext);}

export function useHomeDisplayPreference(accountId:string|undefined):HomeDisplayValue {
  const [preference,setPreference]=useState<{accountId:string|undefined;mode:HomeDisplayMode}>({accountId:undefined,mode:DEFAULT_HOME_DISPLAY});
  const mode=preference.accountId===accountId?preference.mode:DEFAULT_HOME_DISPLAY;
  useEffect(()=>{
    let next=DEFAULT_HOME_DISPLAY;
    if(accountId)try{next=parseHomeDisplay(window.localStorage.getItem(homeDisplayPreferenceKey(accountId)));}catch{}
    setPreference({accountId,mode:next});
  },[accountId]);
  const toggle=()=>{
    const next=mode==="classic"?"personalized":"classic";
    setPreference({accountId,mode:next});
    if(accountId)try{window.localStorage.setItem(homeDisplayPreferenceKey(accountId),next);}catch{}
  };
  return {mode,toggle};
}
