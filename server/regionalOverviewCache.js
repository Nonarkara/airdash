// Public, unfiltered overview only. Retain generated_at; retrieval is not freshness.
export const REGION_CACHE_KEY='regional_overview_v1'
const FRESH_MS=5*60000
const LAST_KNOWN_MS=20*60000
export function createRegionalOverviewReader(db,build,clock=Date.now,accept=()=>true,onBuild){
 let pending=null,failedUntil=0
 let lastStored, parsed
 function refresh(deferred=false){
  if(pending)return pending
  // Defer background CPU/SQLite work until the previous overview's HTTP
  // response can flush. An already-resolved provider promise otherwise runs
  // its heavy continuation before the route can send that previous overview.
  pending=(deferred?new Promise(resolve=>setImmediate(resolve)):Promise.resolve())
   .then(build)
   .then(payload=>{
    const stored=JSON.stringify(payload)
    db.kvSet(REGION_CACHE_KEY,stored)
    lastStored=stored;parsed=payload;failedUntil=0
    onBuild?.(payload)
    return payload
   })
   .catch(error=>{failedUntil=clock()+60000;throw error})
   .finally(()=>{pending=null})
  return pending
 }
 function peek(){
  try{
   const stored=db.kvGet(REGION_CACHE_KEY)
   if(stored!==lastStored){parsed=null;lastStored=stored;parsed=JSON.parse(stored??'null')}
   const value=parsed
   const elapsed=clock()-Date.parse(value?.generated_at)
   if(elapsed>=0&&elapsed<LAST_KNOWN_MS&&value?.regional_wind&&value?.fires&&Array.isArray(value?.observations)&&accept(value))return value
  }catch{}
  return null
 }
 async function read(){
  const cached=peek(),age=clock()-Date.parse(cached?.generated_at)
  if(cached&&age<FRESH_MS)return cached
  if(cached&&age<LAST_KNOWN_MS){
   if(clock()>=failedUntil)void refresh(true).catch(()=>{})
   return {...cached,overview_status:clock()<failedUntil?'refresh_failed':'refreshing'}
  }
  // Do not invent a last-known picture when no recent valid one exists.
  return refresh()
 }
 read.peek=peek
 return read
}
