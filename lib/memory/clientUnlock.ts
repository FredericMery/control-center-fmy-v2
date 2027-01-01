// Memory-only cache for the open application tab; never persisted to disk.
let validatedCode='';
export function readMemoryCode(){return validatedCode;}
export function rememberMemoryCode(code:string){validatedCode=code;}
export function clearMemoryCode(){validatedCode='';}
