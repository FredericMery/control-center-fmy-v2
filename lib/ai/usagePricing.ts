// Standard API token rates in USD per million, from official OpenAI model pages.
// No guessed prices for models or modalities not included in this table.
const rates: Record<string, readonly [number,number,number]> = {
  'gpt-4.1-mini':[.4,.1,1.6], 'gpt-4.1-mini-2025-04-14':[.4,.1,1.6],
  'gpt-4.1':[2,.5,8], 'gpt-4.1-2025-04-14':[2,.5,8],
  'gpt-4.1-nano':[.1,.025,.4], 'gpt-4.1-nano-2025-04-14':[.1,.025,.4],
  'gpt-4o-mini':[.15,.075,.6], 'gpt-4o-mini-2024-07-18':[.15,.075,.6],
  'gpt-4o':[2.5,1.25,10], 'gpt-4o-2024-11-20':[2.5,1.25,10],
  'text-embedding-3-small':[.02,.02,0], 'text-embedding-3-large':[.13,.13,0],
};
type Usage={ input_tokens?:number; prompt_tokens?:number; output_tokens?:number; completion_tokens?:number; total_tokens?:number; input_tokens_details?:{cached_tokens?:number;audio_tokens?:number}; prompt_tokens_details?:{cached_tokens?:number;audio_tokens?:number}; output_tokens_details?:{audio_tokens?:number}; completion_tokens_details?:{audio_tokens?:number} };
const valid=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
export function priceOpenAiUsage(model:string, usage:Usage|undefined):number|null{
  const rate=rates[model.toLowerCase()];
  if(!rate||!usage)return null;
  const embedding=model.startsWith('text-embedding-');
  const input=usage.input_tokens??usage.prompt_tokens??(embedding?usage.total_tokens:undefined);
  const output=usage.output_tokens??usage.completion_tokens??(embedding?0:undefined);
  const detail=usage.input_tokens_details??usage.prompt_tokens_details;
  const cached=detail?.cached_tokens??0;
  if(!valid(input)||!valid(output)||!valid(cached)||cached>input||detail?.audio_tokens||usage.output_tokens_details?.audio_tokens||usage.completion_tokens_details?.audio_tokens)return null;
  return Number((((input-cached)*rate[0]+cached*rate[1]+output*rate[2])/1e6).toFixed(6));
}
