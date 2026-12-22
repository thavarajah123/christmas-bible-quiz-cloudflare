import assert from 'node:assert/strict';
import fs from 'node:fs';
const modern=JSON.parse(fs.readFileSync('src/bank.json','utf8'));
const legacy=JSON.parse(fs.readFileSync('src/bank-v4.json','utf8'));
const code=fs.readFileSync('src/worker.js','utf8').replace("import modernBank from './bank.json';",'const modernBank='+JSON.stringify(modern)+';').replace("import legacyBank from './bank-v4.json';",'const legacyBank='+JSON.stringify(legacy)+';').replace("import { DurableObject } from 'cloudflare:workers';",'class DurableObject{}');
const {QuizRoom}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
let saved;let ctx={storage:{get:async()=>structuredClone(saved),put:async(_,v)=>{saved=structuredClone(v)}}};
let room=new QuizRoom(ctx,{ADMIN_PASSWORD:'test-only'});
const api=async (route,data)=>{let res=await room.fetch(new Request('https://example.test/api/'+route,data===undefined?{}:{method:'POST',body:JSON.stringify(data)}));return [res.status,await res.json()]};
const admin=async action=>(await api('admin',{password:'test-only',action}))[1];
const types={choice:45,blank:20,character:15,truefalse:10,order:10};
assert.equal(modern.length,100);
for(let [t,num] of Object.entries(types))assert.equal(modern.filter(q=>q.type===t).length,num);
assert.equal((await api('admin',{password:'wrong'}))[0],403);
let l=await admin('lobby');assert.equal(l.questions.length,20);
assert.deepEqual([7,8,5],['Easy','Medium','Hard'].map(d=>l.questions.filter(q=>q.difficulty===d).length));
assert.deepEqual({choice:8,blank:4,character:3,truefalse:2,order:3},Object.fromEntries(Object.keys(types).map(t=>[t,l.questions.filter(q=>q.type===t).length])));
let p=await Promise.all(['A','B'].map(async name=>(await api('join',{name}))[1]));
await admin('start');
const now=Date.now();Date.now=()=>now+3100;
function answerFor(q,orig){
 if(q.type==='blank'){assert.deepEqual(q.options,[]);return ' '+orig.options[0].toUpperCase()+' ';}
 if(q.type==='order')return orig.options.map(x=>q.options.indexOf(x));
 return q.options.indexOf(orig.options[0]);
}
let seen=new Set();
await Promise.all(p.map(async ({token})=>{
 let q=(await api('current',{token}))[1];
 for(let i=0;i<20;i++){
   assert.equal(q.index,i);assert(!Object.hasOwn(q,'aliases'));let item=saved.players[token].items[i],orig=modern[item.id-1];seen.add(q.type);
   let a=answerFor(q,orig);q=(await api('answer',{token,index:i,answer:a}))[1];
 }
 assert(q.done);assert.equal(q.score,380);
}));
assert.equal(seen.size,5);
assert.equal((await admin('tie')).phase,'tie');
for(let i=0;i<2;i++){let token=p[i].token,q=(await api('current',{token}))[1];assert(q.tie);assert(!['blank','order'].includes(q.type));let orig=modern[saved.tie.id-1];let a=answerFor(q,orig);await api('answer',{token,tie:true,index:q.index,answer:i===0?a:-1})}
assert.equal((await admin('view')).phase,'review');assert.equal((await admin('close')).ranking[0].name,'A');
room=new QuizRoom(ctx,{ADMIN_PASSWORD:'test-only'});assert.equal((await api('current',{token:p[0].token}))[1].final,true);
// Verify wrong answers for typed and ordering questions score zero, and timed-out questions advance.
await admin('reset');await admin('lobby');let {token}=(await api('join',{name:'C'}))[1];await admin('start');Date.now=()=>now+6200;
let q=(await api('current',{token}))[1];
for(let i=0;i<20;i++){let a=q.type==='blank'?'!wrong!':q.type==='order'?[0,0,0]:-1;q=(await api('answer',{token,index:i,answer:a}))[1]}
assert(q.done);assert.equal(q.score,0);
// Existing V4 rounds remain readable under the legacy bank.
saved={round:'old',phase:'playing',startAt:now-1000,ids:[1],players:{old:{name:'Old',items:[{id:1,order:[0,1,2,3]}],index:0,started:now+6200,score:0,ms:0,done:false}}};
q=(await api('current',{token:'old'}))[1];assert.equal(q.q,legacy[0].q);assert.equal(q.type,'choice');
console.log('PASS: 100 questions; quotas; simultaneous players; all 5 answer formats; invalid submissions; 380-point scoring; tie; persistence; legacy compatibility.');
