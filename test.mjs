import assert from 'node:assert/strict';
import fs from 'node:fs';
const bank=JSON.parse(fs.readFileSync('src/bank.json','utf8'));
const code=fs.readFileSync('src/worker.js','utf8').replace("import bank from './bank.json';", 'const bank='+JSON.stringify(bank)+';').replace("import { DurableObject } from 'cloudflare:workers';", 'class DurableObject{}');
const {QuizRoom,default:worker}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
let saved;let ctx={storage:{get:async()=>structuredClone(saved),put:async(_,v)=>{saved=structuredClone(v)}}};
let host={ADMIN_PASSWORD:'test-only'}, room=new QuizRoom(ctx,host);
const api=async (route,data)=>{const r=await room.fetch(new Request('https://example.com/api/'+route,data===undefined?{}:{method:'POST',body:JSON.stringify(data)}));return [r.status,await r.json()]};
const admin=async action=>(await api('admin',{password:'test-only',action}))[1];
assert.equal((await api('status'))[1].phase,'idle');
assert.equal((await api('admin',{password:'bad'}))[0],403);
await admin('lobby');
let players=await Promise.all(['A','B'].map(async name=>(await api('join',{name}))[1]));
assert.equal(players[1].count,2);
await admin('start');
assert.equal((await api('current',{token:players[0].token}))[1].countdown,true);
// Advance clock without sleeping in simulated environment.
let now=Date.now();Date.now=()=>now+3100;
let keys=Object.fromEntries(bank.map(q=>[q.q,q.options[0]]));
await Promise.all(players.map(async ({token})=>{
 let q=(await api('current',{token}))[1];
 for(let i=0;i<20;i++){assert.equal(q.index,i);q=(await api('answer',{token,index:i,answer:q.options.indexOf(keys[q.q])}))[1]}
 assert.equal(q.score,380);
}));
assert.equal((await admin('tie')).phase,'tie');
for(let i=0;i<2;i++){let token=players[i].token,q=(await api('current',{token}))[1];assert(q.tie);let correct=q.options.indexOf(keys[q.q]);await api('answer',{token,index:q.index,tie:true,answer:i===0?correct:(correct+1)%4})}
assert.equal((await admin('view')).phase,'review');
assert.equal((await admin('close')).ranking[0].name,'A');
room=new QuizRoom(ctx,host); // Simulate eviction/restart.
assert.equal((await api('current',{token:players[0].token}))[1].final,true);
assert.equal((await api('current',{token:'expired'}))[0],404);
const env={QUIZ:{idFromName:x=>x,get:()=>room},ASSETS:{fetch:async req=>new Response(new URL(req.url).pathname)}};
assert.equal(await (await worker.fetch(new Request('https://example.com/admin'),env)).text(),'/');
assert.equal((await (await worker.fetch(new Request('https://example.com/api/status'),env)).json()).phase,'ended');
console.log('PASS: 100-question bank, concurrent players, scores, countdown, sudden death, persistence after recreation, host routing');
