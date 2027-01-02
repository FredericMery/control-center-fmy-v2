import { parseMemoryPhotoUrls,MAX_MEMORY_PHOTOS } from '@/lib/memoryPhotoValue';
/** Stored photos only; the app never fetches a remote URL on behalf of the caller. */
export function rescanPhotos(value:string|null):string[]{
  const photos=parseMemoryPhotoUrls(value);
  if(!photos.length||photos.length>MAX_MEMORY_PHOTOS)throw Error('Aucune photo disponible.');
  if(photos.reduce((n,x)=>n+x.length,0)>25_000_000)throw Error('Les photos sont trop volumineuses pour une analyse complète.');
  for(const photo of photos){
    if(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(photo))continue;
    try{const u=new URL(photo);if(u.protocol==='https:'&&!u.username&&!u.password&&u.hostname.includes('.')&&photo.length<4096)continue;}catch{}
    throw Error('Une photo ne peut pas être analysée. Aucune analyse partielle effectuée.');
  }
  return photos;
}
export function mergeMissingFields(current:Record<string,string>,suggestions:Record<string,string>){
  const next={...current};
  for(const [key,value] of Object.entries(suggestions)){
    if(typeof value==='string'&&value.trim()&&!next[key]?.trim())next[key]=value;
  }
  return next;
}
