import vm from 'node:vm'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../public/js/region.js',import.meta.url),'utf8')
const start=source.indexOf('async function load()'),end=source.indexOf('translate();load()',start)
assert.ok(start>0&&end>start)
const receipt={generated_at:'2026-12-12T20:17:00Z',observations:[],countries:[],resources:[]}
async function run(states){
 let calls=0;const timers=[],nodes={refresh:{},status:{},resources:{}}
 const ctx=vm.createContext({hazeEnabled:true,loading:false,data:null,lastError:false,refreshFollowups:0,refreshFollowupTimer:null,byId:id=>nodes[id],paint(){},tr:(th,en)=>en,AbortSignal,
  setTimeout:fn=>{timers.push(fn);return timers.length},clearTimeout(){},
  fetch:async url=>{assert.equal(url,'/api/region?view=haze-v1');calls++;return{ok:true,json:async()=>({...receipt,overview_status:states[Math.min(calls-1,states.length-1)]})}}
 })
 vm.runInContext(source.slice(start,end),ctx)
 await ctx.load()
 let steps=0
 while(timers.length){assert.ok(++steps<8,'unbounded refresh loop');timers.shift()();for(let i=0;i<20;i++)await Promise.resolve()}
 return calls
}
assert.equal(await run(['refreshing','refreshing',undefined]),3,'completed rebuild reaches the open page')
assert.equal(await run(['refreshing']),4,'stalled rebuild produces at most three follow-up reads')
assert.equal(await run(['refresh_failed']),1,'failure respects server cooldown without polling')
const paints=[],nodes={refresh:{},status:{},resources:{}}
let response={ok:true,json:async()=>receipt}
const retained=vm.createContext({
 hazeEnabled:false,loading:false,data:null,lastError:false,refreshFollowups:0,refreshFollowupTimer:15,byId:id=>nodes[id],
 paint(){paints.push({data:retained.data,lastError:retained.lastError})},tr:(_th,en)=>en,AbortSignal,
 setTimeout:()=>{throw Error('unexpected retry')},clearTimeout:()=>{},fetch:async url=>{
  assert.equal(url,'/api/region');return response
 },
})
vm.runInContext(source.slice(start,end),retained)
await retained.load()
response={ok:false}
await retained.load()
response={ok:true,json:async()=>({generated_at:'2026-12-12T20:22:00Z'})}
await retained.load()
assert.deepEqual(paints.map(p=>p.lastError),[false,true,true])
assert.ok(paints.every(p=>p.data===receipt),'failed or invalid refresh retains the dated evidence')
nodes.refresh.onclick()
assert.equal(retained.refreshFollowupTimer,null,'manual refresh clears pending follow-up before reloading')
console.log('PASS bounded follow-ups, retained evidence on errors, and manual refresh coalescing')
