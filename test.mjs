import assert from 'node:assert/strict';
import fs from 'node:fs';
import {webcrypto} from 'node:crypto';
globalThis.crypto ||= webcrypto;
const load=name=>JSON.parse(fs.readFileSync('src/'+name+'.json','utf8'));
const bank=load('bank'),v5=load('bank-v5'),v4=load('bank-v4');
let code=fs.readFileSync('src/worker.js','utf8');
for(const [variable,file,data] of [['bankV6','bank',bank],['modernBank','bank-v5',v5],['legacyBank','bank-v4',v4]])code=code.replace("import "+variable+" from './"+file+".json';","const "+variable+"="+JSON.stringify(data)+";");
code=code.replace("import { DurableObject } from 'cloudflare:workers';",'class DurableObject{}');
const {QuizRoom}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
let saved,now=10000000;
Date.now=()=>now;
let ctx={storage:{get:async()=>structuredClone(saved),put:async(_,v)=>{saved=structuredClone(v)}}};
let room=new QuizRoom(ctx,{ADMIN_PASSWORD:'test-only'});
const api=async(route,data)=>{let res=await room.fetch(new Request('https://example.test/api/'+route,data===undefined?{}:{method:'POST',body:JSON.stringify(data)}));let j=await res.json();assert.equal(res.status,200,JSON.stringify(j));return j};
const admin=action=>api('admin',{password:'test-only',action});
const current=token=>api('current',{token});
const join=async name=>(await api('join',{name})).token;
const answerFor=(q,orig)=>q.type==='blank'?' '+orig.options[0].toUpperCase()+' ':q.type==='order'?orig.options.map(x=>q.options.indexOf(x)):q.options.indexOf(orig.options[0]);
assert.equal(bank.length,100);assert.equal(new Set(bank.map(q=>q.id)).size,100);assert(bank.every((q,i)=>q.id===i+1));
assert.equal(bank.filter(q=>q.type==='blank').length,20);
for(let i=0;i<40;i++){
 await admin('reset');let l=await admin('lobby');
 assert.equal(l.questions.length,20);assert.equal(new Set(l.questions.map(q=>q.id)).size,20);
 assert(l.questions.slice(0,7).every(q=>q.difficulty==='Easy'));assert(l.questions.slice(7).every(q=>q.difficulty==='Medium'));
 assert(l.questions.some(q=>q.topic==='faith'));assert(l.questions.some(q=>q.topic==='love'));
 assert.deepEqual(['choice','blank','character','truefalse','order'].map(t=>l.questions.filter(q=>q.type===t).length),[8,4,3,2,3]);
}
let tokens=[];for(let name of ['A','B','C','D'])tokens.push(await join(name));
await admin('start');now+=3100;
for(let n=0;n<tokens.length;n++){
 let token=tokens[n],q=await current(token);
 for(let i=0;i<20;i++){
  assert.equal(q.index,i);assert.equal(q.duration,30000);assert(!Object.hasOwn(q,'aliases'));
  let orig=bank[saved.players[token].items[i].id-1],a=answerFor(q,orig);
  if(n===3)a=-1;
  now+=100;q=await api('answer',{token,index:i,answer:a});
 }
 assert(q.done||q.countdown);
 if(n===0){assert.equal(q.score,380);assert.equal(q.correct,20);}
}
assert.equal(saved.phase,'championship');assert.deepEqual(Object.values(saved.players).filter(p=>p.finalist).map(p=>p.name),['A','B','C']);
assert((await current(tokens[3])).championshipWaiting);
assert((await current(tokens[0])).countdown);
now+=8100;
let first=await current(tokens[0]);
await api('answer',{token:tokens[0],index:first.index,answer:0}); // stale main submission cannot answer the final
assert.equal((await current(tokens[0])).index,0);
for(let n=0;n<3;n++){
 let token=tokens[n],q=await current(token);
 for(let i=0;i<5;i++){
  assert(q.championship);assert.equal(q.index,i);assert.equal(q.duration,30000);
  let orig=bank[saved.players[token].finalItems[i].id-1];assert.equal(orig.difficulty,'Hard');assert.equal(orig.type,'choice');
  let a=(n===0&&i===0)||(n===2&&i<2)?-1:answerFor(q,orig);
  now+=100;q=await api('answer',{token,championship:true,index:i,answer:a});
 }
 assert(q.done);
}
assert.equal(saved.phase,'ended');
let result=await current(tokens[3]);assert(result.final);assert.deepEqual(result.ranking.map(p=>p.name),['B','A','C','D']);assert.equal(result.ranking[0].finalScore,50);
room=new QuizRoom(ctx,{ADMIN_PASSWORD:'test-only'});assert((await current(tokens[1])).final);
// A clear first place skips the championship even when lower positions tie.
await admin('reset');await admin('lobby');
let unique=[];for(let name of ['Winner','Second','Third'])unique.push(await join(name));
await admin('start');now+=3100;
for(let n=0;n<3;n++){
 let token=unique[n],q=await current(token);
 for(let i=0;i<20;i++){
  let orig=bank[saved.players[token].items[i].id-1];now+=100;
  q=await api('answer',{token,index:i,answer:n===0||i!==0?answerFor(q,orig):-1});
 }
}
assert.equal(saved.phase,'ended');assert.equal((await current(unique[2])).ranking[0].name,'Winner');assert(!saved.champ);
// Exactly two tied leaders qualify; third-place player waits, even if another player ties third.
await admin('reset');await admin('lobby');
let two=[];for(let name of ['TieA','TieB','LowerC','LowerD'])two.push(await join(name));
await admin('start');now+=3100;
for(let n=0;n<4;n++){
 let token=two[n],q=await current(token);
 for(let i=0;i<20;i++){
  let orig=bank[saved.players[token].items[i].id-1];now+=100;
  q=await api('answer',{token,index:i,answer:n<2||i!==0?answerFor(q,orig):-1});
 }
}
assert.equal(saved.phase,'championship');
assert.deepEqual(Object.values(saved.players).filter(p=>p.finalist).map(p=>p.name),['TieA','TieB']);
assert((await current(two[2])).championshipWaiting);
// In a four-way first-place tie, restrict the tiebreaker to the three fastest.
await admin('reset');await admin('lobby');
let four=[];for(let name of ['Fast1','Fast2','Fast3','Slow4'])four.push(await join(name));
await admin('start');now+=3100;
for(let n=0;n<4;n++){
 let token=four[n],q=await current(token);
 for(let i=0;i<20;i++){
  let orig=bank[saved.players[token].items[i].id-1];now+=100;
  q=await api('answer',{token,index:i,answer:answerFor(q,orig)});
 }
}
assert.equal(saved.phase,'championship');
assert.deepEqual(Object.values(saved.players).filter(p=>p.finalist).map(p=>p.name),['Fast1','Fast2','Fast3']);

await admin('reset');await admin('lobby');let x=await join('X'),y=await join('Y');await admin('start');now+=603100;
assert.equal((await api('status')).phase,'championship');now+=158100;assert.equal((await api('status')).phase,'ended');assert((await current(x)).final);
await admin('reset');await admin('lobby');let z=await join('Z');await admin('start');now+=3100;
// Inject an exact known blank to test grading independently of random selection.
let blank=bank.find(q=>q.options[0]==='shepherd');saved.players[z].items[0]={id:blank.id,order:[0]};
let q=await current(z);assert.equal(q.ref,'Psalm 23:1');assert.deepEqual(q.options,[]);
await api('answer',{token:z,index:0,answer:'Sheperd'});assert.equal(saved.players[z].score,10);
now+=600000;assert.equal((await api('status')).phase,'ended');assert((await current(z)).final);
saved={version:5,round:'old',phase:'playing',startAt:now-1000,ids:[1],players:{old:{name:'Old',items:[{id:1,order:[0]}],index:0,started:now,score:0,ms:0,done:false}}};
q=await current('old');assert.equal(q.q,v5[0].q);assert.equal(q.duration,15000);
console.log('PASS: bank/quota checks across 40 trials; four players; automatic first-place tie only (two, three, four tied; clear winner skips; lower-position ties skip); timer; winner; reconnection; timeout; one-player game; typo tolerance; V5 compatibility.');
// Verify the rotating lobby verse content and interval without a browser.
const vm=await import('node:vm');
const html=fs.readFileSync('public/index.html','utf8');
let card={innerHTML:''},rotate,delay;
const start=html.indexOf('const encouragements='),end=html.indexOf('function show(j)',start);
vm.runInNewContext(html.slice(start,end)+'\nstartVerses();',{
 document:{getElementById:id=>id==='verse-card'?card:null},
 esc:s=>String(s),
 setInterval:(fn,ms)=>{rotate=fn;delay=ms;return 1}
});
assert.equal(delay,8000);assert.match(card.innerHTML,/Isaiah 41:10/);
rotate();assert.match(card.innerHTML,/Philippians 4:13/);
for(let i=0;i<6;i++)rotate();
assert.match(card.innerHTML,/Isaiah 41:10/);
assert(html.includes('startVerses();poll=setInterval'));
assert(html.includes('clearInterval(timer)'));
console.log('PASS: waiting lobby verse rendering, eight-second rotation, wraparound and timer cleanup wiring.');
