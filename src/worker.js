import modernBank from './bank.json';
import legacyBank from './bank-v4.json';
import { DurableObject } from 'cloudflare:workers';

const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});

export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    if(url.pathname.startsWith('/api/')){
      try {return await env.QUIZ.get(env.QUIZ.idFromName('christmas-2026')).fetch(request)}
      catch(e){console.error('Quiz binding:',e);return json({error:'Quiz server temporarily unavailable'},503)}
    }
    if(request.method!=='GET'&&request.method!=='HEAD')return json({error:'Method not allowed'},405);
    if(url.pathname==='/admin'||url.pathname==='/admin/'){
      url.pathname='/';
      return env.ASSETS.fetch(new Request(url,request));
    }
    return env.ASSETS.fetch(request);
  }
};

export class QuizRoom extends DurableObject {
  constructor(ctx,env){super(ctx,env);this.ctx=ctx;this.env=env;this.queue=Promise.resolve();}
  async fetch(request){
    // Serialize all state updates so simultaneous players cannot overwrite one another.
    const job=this.queue.then(()=>this.handle(request));
    this.queue=job.catch(()=>{});
    try{return await job}catch(e){console.error('Quiz storage:',e);return json({error:'Game temporarily unavailable. Please reconnect.'},503)}
  }
  async handle(request){
    const url=new URL(request.url);
    const password=this.env.ADMIN_PASSWORD;
    const send=(status,data)=>json(data,status);
    let b={};
    if(request.method==='POST'){
      try {const raw=await request.text();if(raw.length>20000)return send(413,{error:'Request too large'});b=JSON.parse(raw||'{}');if(!b||typeof b!=='object'||Array.isArray(b))throw new Error('bad data');}
      catch(e){return send(400,{error:'Invalid JSON request'})}
    }else if(request.method!=='GET')return send(405,{error:'Method not allowed'});
    const shuffle=a=>{a=[...a];for(let i=a.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
function fresh(){return {version:5,round:crypto.randomUUID(),open:false,phase:"idle",ids:[],players:{}}}const previous=await this.ctx.storage.get('game');let state=previous || fresh();
let bank=state.version===5?modernBank:legacyBank;
let dirty=!previous;
const type=q=>q.type||'choice';
const optionsOrder=q=>shuffle(q.options.map((_,i)=>i));
const normalize=s=>typeof s==='string'?s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' '):'';
function isCorrect(q,order,answer){
  if(type(q)==='blank')return typeof answer==='string' && answer.length<=100 && (q.aliases||[q.options[0]]).some(a=>normalize(a)===normalize(answer));
  if(type(q)==='order')return Array.isArray(answer)&&answer.length===q.options.length&&answer.every((a,i)=>Number.isInteger(a)&&a>=0&&a<order.length&&order[a]===i);
  return Number.isInteger(answer)&&answer>=0&&answer<order.length&&order[answer]===0;
}
function payload(q,order){return {q:q.q,type:type(q),options:type(q)==='blank'?[]:order.map(i=>q.options[i])}}
function chooseRound(){
  const levels=['Easy','Medium','Hard'];
  const quotas=[{choice:3,blank:1,character:1,truefalse:1,order:1},{choice:3,blank:2,character:1,truefalse:1,order:1},{choice:2,blank:1,character:1,order:1}];
  return levels.flatMap((d,i)=>Object.entries(quotas[i]).flatMap(([t,n])=>shuffle(bank.filter(q=>q.difficulty===d&&type(q)===t)).slice(0,n).map(q=>q.id)));
}
function tiePool(t){return bank.filter(q=>!state.ids.includes(q.id)&&!t.used.includes(q.id)&&!['blank','order'].includes(type(q)))}

function save(){dirty=true}
const pts=i=>i<7?10:i<15?20:30;
function ranking(){return Object.values(state.players).filter(p=>p.done).sort((a,b)=>b.score-a.score||(b.tieRank||0)-(a.tieRank||0)||a.ms-b.ms).map(p=>({name:p.name,score:p.score,correct:p.correct||0,seconds:Math.round(p.ms/100)/10}))}
function tick(p){if(state.phase!=="playing"||Date.now()<state.startAt)return;while(!p.done&&Date.now()>=p.started+15000){p.ms+=15000;p.index++;p.started+=15000;if(p.index>=20)p.done=true;save()}}
function settle(){if(state.phase!=="tie")return;let t=state.tie;if(Date.now()<t.end&&!t.active.every(k=>Object.hasOwn(t.answers,k)))return;let winners=t.active.filter(k=>t.answers[k]===0);if(winners.length&&winners.length<t.active.length){for(const p of Object.values(state.players)){if(p.score===state.players[winners[0]].score&&(p.tieRank||0)<(state.players[winners[0]].tieRank||0))p.tieRank=(p.tieRank||0)-1;}for(const k of t.active.filter(k=>!winners.includes(k)))state.players[k].tieRank=(state.players[k].tieRank||0)-1;t.active=winners;}if(t.active.length===1||!tiePool(t).length){state.phase="review";save();return}nextTie()}
function nextTie(){let t=state.tie,q=shuffle(tiePool(t))[0];t.used.push(q.id);t.id=q.id;t.order=optionsOrder(q);t.answers={};t.end=Date.now()+10000;save()}
function current(p){tick(p);settle();if(state.phase==="tie"){let t=state.tie,k=Object.keys(state.players).find(k=>state.players[k]===p);if(!t.active.includes(k)||Object.hasOwn(t.answers,k))return {done:true,tieWaiting:true};let q=bank[t.id-1];return {tie:true,index:t.id,...payload(q,t.order),remaining:Math.max(0,t.end-Date.now())}}if(state.phase==="review")return {done:true};if(state.phase==="lobby")return {waiting:true,name:p.name,count:Object.keys(state.players).length};if(state.phase==="ended")return {done:true,final:true,score:p.score,correct:p.correct||0,name:p.name,ranking:ranking()};if(state.phase==="playing"&&Date.now()<state.startAt)return {countdown:true,remaining:state.startAt-Date.now(),name:p.name};if(p.done)return {done:true,score:p.score,name:p.name};let item=p.items[p.index],q=bank[item.id-1];return {index:p.index,total:20,...payload(q,item.order),remaining:Math.max(0,15000-(Date.now()-p.started)),done:false}}
function advance(p,answer){let elapsed=Date.now()-p.started;let item=p.items[p.index];if(elapsed>=0&&elapsed<=15000&&isCorrect(bank[item.id-1],item.order,answer)){p.score+=pts(p.index);p.correct=(p.correct||0)+1};p.ms+=Math.min(15000,Math.max(0,elapsed));p.index++;p.started=Date.now();if(p.index===20)p.done=true;save();return current(p)}

    const run=()=>{settle();if(url.pathname==='/api/status')return send(200,{open:state.open,phase:state.phase,round:state.round,ranking:state.phase==="ended"?ranking():[]});
if(url.pathname==='/api/admin'&&request.method==='POST'){if(!password)return send(503,{error:'Host password has not been configured. Set ADMIN_PASSWORD in Cloudflare.'});if(b.password!==password)return send(403,{error:'Incorrect password'});settle();for(const p of Object.values(state.players))tick(p);if(b.action==='lobby'){if(state.phase!=='idle')return send(409,{error:'Round already open'});if(state.ids.length)return send(409,{error:'Reset before starting another round'});state.version=5;bank=modernBank;state.ids=chooseRound();state.open=true;state.phase="lobby";save()}if(b.action==="start"){if(state.phase!=="lobby")return send(409,{error:"Open lobby first"});state.open=false;state.phase="playing";state.startAt=Date.now()+3000;for(const p of Object.values(state.players))p.started=state.startAt;save()}if(b.action==='tie'){if(!['playing','review'].includes(state.phase))return send(409,{error:'Not ready'});for(const p of Object.values(state.players))tick(p);if(Object.values(state.players).some(p=>!p.done))return send(409,{error:'Wait until all players finish'});let rows=Object.entries(state.players).sort((a,b)=>b[1].score-a[1].score||(b[1].tieRank||0)-(a[1].tieRank||0));let group=rows.slice(0,3).map(([k,p])=>rows.filter(([k2,x])=>x.score===p.score&&(x.tieRank||0)===(p.tieRank||0)).map(([k])=>k)).find(g=>g.length>1);if(!group)return send(409,{error:'No unresolved podium tie'});state.tie={active:group,used:state.tie?.used||[]};if(!tiePool(state.tie).length)return send(409,{error:'No unused questions; reveal results using time tiebreaker'});state.phase='tie';nextTie()}if(b.action==='close'){if(!['playing','review','tie'].includes(state.phase))return send(409,{error:"Game is not running"});state.open=false;state.phase="ended";for(const p of Object.values(state.players)){if(!p.done)p.ms+=15000*(20-p.index);p.done=true;}save()}if(b.action==='reset'){state=fresh();bank=modernBank;save()}return send(200,{open:state.open,phase:state.phase,started:!!state.ids.length,players:Object.values(state.players).map(p=>({name:p.name,progress:p.index,done:p.done,score:p.score})),ranking:ranking(),questions:state.ids.map(i=>bank[i-1])})}
if(url.pathname==='/api/join'&&request.method==='POST'){if(!state.open)return send(409,{error:'Registration is closed. Ask the host.'});let name=String(b.name||'').trim().slice(0,40);if(!name)return send(400,{error:'Enter your name'});if(Object.values(state.players).some(p=>p.name.toLowerCase()===name.toLowerCase()))return send(409,{error:'Name already used. Ask the host.'});if(Object.keys(state.players).length>=100)return send(409,{error:'The game is full'});let token=crypto.randomUUID(),p={name,index:0,score:0,ms:0,done:false,started:Date.now(),items:[...shuffle(state.ids.slice(0,7)),...shuffle(state.ids.slice(7,15)),...shuffle(state.ids.slice(15))].map(id=>({id,order:optionsOrder(bank[id-1])}))};state.players[token]=p;save();return send(200,{token,round:state.round,...current(p)})}
if(['/api/current','/api/answer'].includes(url.pathname)&&request.method==='POST'){let p=state.players[b.token];if(!p||!Object.hasOwn(state.players,b.token))return send(404,{error:'Session expired'});settle();if(state.phase==='tie'&&url.pathname==='/api/answer'){let t=state.tie;if(b.tie===true&&t.active.includes(b.token)&&!Object.hasOwn(t.answers,b.token)&&b.index===t.id&&Date.now()<t.end){t.answers[b.token]=isCorrect(bank[t.id-1],t.order,b.answer)?0:1;save();settle()}return send(200,current(p))}tick(p);if(url.pathname==='/api/current'||p.done||state.phase!=='playing')return send(200,current(p));if(Date.now()<state.startAt||b.index!==p.index||b.tie)return send(200,current(p));return send(200,advance(p,b.answer))}return send(404,{error:'Not found'})};
    const result=run();
    if(dirty)await this.ctx.storage.put('game',state);
    return result;
  }
}
