import bank from './bank.json';
import characters from './characters.json';
import words from './words.json';

const LIMIT=30000, REVEAL=6000, MAX=100;
const titles={quiz:'Bible Quiz',who:'Who Am I?',scramble:'Bible Word Scramble'};
const maxScores={quiz:380,who:500,scramble:1000};
const totals={quiz:20,who:5,scramble:10};
const modes=Object.keys(titles);
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const shuffle=a=>{a=[...a];for(let i=a.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
const norm=s=>typeof s==='string'?s.normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' '):'';
function near(a,b){
 a=norm(a);b=norm(b);if(a===b)return true;
 if(!/^[a-z]+$/.test(a)||!/^[a-z]+$/.test(b))return false;
 if(a.length===b.length&&b.length>=4){let d=[];for(let i=0;i<a.length;i++)if(a[i]!==b[i])d.push(i);if(d.length===2&&d[1]===d[0]+1&&a[d[0]]===b[d[1]]&&a[d[1]]===b[d[0]])return true}
 if(b.length<5||Math.abs(a.length-b.length)>1)return false;
 let i=0,j=0,e=0;while(i<a.length&&j<b.length){if(a[i]===b[j]){i++;j++;continue}if(++e>1)return false;if(a.length>=b.length)i++;if(b.length>=a.length)j++}return e+a.length-i+b.length-j<=1
}
const type=q=>q.type||'choice', order=q=>shuffle(q.options.map((_,i)=>i));
function grade(q,o,a){
 if(type(q)==='blank')return typeof a==='string'&&a.length<=100&&(q.aliases||[q.options[0]]).some(x=>near(a,x));
 if(type(q)==='order')return Array.isArray(a)&&a.length===q.options.length&&a.every((v,i)=>Number.isInteger(v)&&v>=0&&v<o.length&&o[v]===i);
 return Number.isInteger(a)&&a>=0&&a<o.length&&o[a]===0;
}
function chooseQuiz(){
 const quotas=[{choice:3,blank:1,character:1,truefalse:1,order:1},{choice:3,blank:2,character:1,truefalse:1,order:1},{choice:2,blank:1,character:1,order:1}];
 let used=[];
 return quotas.flatMap((quota,i)=>Object.entries(quota).flatMap(([t,n])=>{
   let pool=bank.filter(q=>q.difficulty===(i===0?'Easy':'Medium')&&type(q)===t&&!used.includes(q.id)), picks=[];
   if(i===1&&t==='choice')for(const topic of ['faith','love']){let q=shuffle(pool.filter(q=>q.topic===topic))[0];if(q){picks.push(q);pool=pool.filter(x=>x.id!==q.id)}}
   picks.push(...shuffle(pool).slice(0,n-picks.length));let ids=picks.map(q=>q.id);used.push(...ids);return ids;
 }));
}
const makeItem=id=>({id,order:order(bank[id-1])});
const points=i=>i<7?10:i<15?20:30;
function pickUnused(e,key,pool,n){
 const seen=e.history[key]||[];let available=pool.filter(i=>!seen.includes(i)),chosen;
 if(available.length>=n){chosen=shuffle(available).slice(0,n);e.history[key]=[...seen,...chosen]}
 else{chosen=[...shuffle(available),...shuffle(pool.filter(i=>!available.includes(i))).slice(0,n-available.length)];e.history[key]=[...chosen]}
 return chosen
}
function jumble(word){for(let i=0;i<30;i++){let s=shuffle([...word]).join('');if(s!==word)return s}return [...word].reverse().join('')}
function fresh(history={}){return {id:crypto.randomUUID(),open:false,players:{},games:{},active:null,lastCompleted:null,history}}
function baseCompare(a,b){return b.score-a.score||a.ms-b.ms||a.name.localeCompare(b.name)||a.joined-b.joined}
function rank(g){
 let list=Object.values(g.players).sort((a,b)=>{
 if(g.mode==='quiz'&&g.champ&&g.phase==='ended')return Number(!!b.finalist)-Number(!!a.finalist)||(a.finalist&&b.finalist?b.finalScore-a.finalScore||a.finalMs-b.finalMs:0)||baseCompare(a,b);
 return baseCompare(a,b)
 });
 return list.map((p,i)=>({rank:i+1,name:p.name,score:p.score,correct:p.correct,seconds:Math.round(p.ms/100)/10,...(p.finalist?{finalScore:p.finalScore,finalSeconds:Math.round(p.finalMs/100)/10}: {})}));
}
function begin(e,mode,now){
 let g={id:crypto.randomUUID(),mode,phase:'countdown',startAt:now+3000,players:{},index:0,clue:0,deadline:now+3000,seq:0};
 if(mode==='quiz')g.ids=chooseQuiz();
 if(mode==='who'){
 let easy=characters.map((c,i)=>c.level==='easy'?i:-1).filter(i=>i>=0),hard=characters.map((c,i)=>c.level==='hard'?i:-1).filter(i=>i>=0);
 g.ids=[...pickUnused(e,'easy',easy,3),...pickUnused(e,'hard',hard,2)]
 }
 if(mode==='scramble'){g.ids=pickUnused(e,'words',words.map((_,i)=>i),10);g.scrambled=g.ids.map(i=>jumble(words[i][0]))}
 for(const [token,p] of Object.entries(e.players)){
 let q={name:p.name,joined:p.joined,score:0,correct:0,ms:0,index:0,started:g.startAt,done:false,attempted:false,solved:false,result:null};
 if(mode==='quiz')q.items=[...shuffle(g.ids.slice(0,7)),...shuffle(g.ids.slice(7,15)),...shuffle(g.ids.slice(15))].map(makeItem);
 g.players[token]=q;
 }
 e.games[mode]=g;e.active=mode;e.open=false;
}
function finish(e,g){g.phase='ended';g.results=rank(g);e.active=null;e.lastCompleted=g.mode;e.open=false}
function expireQuiz(p,now,final=false){
 let start=final?'finalStarted':'started',idx=final?'finalIndex':'index',ms=final?'finalMs':'ms',total=final?5:20;
 let changed=false;
 while(p[idx]<total&&now>=p[start]+LIMIT){p[ms]+=LIMIT;p[idx]++;p[start]+=LIMIT;changed=true}
 if(!final&&p.index>=20)p.done=true;
 return changed
}
function roundStart(g,t){g.phase='prompt';g.clue=0;g.started=t;g.deadline=t+LIMIT;g.seq++;for(let p of Object.values(g.players)){p.attempted=false;p.solved=false;p.result=null;p.earned=0}}
function stageAdvance(e,g,t){
 const players=Object.values(g.players);
 if(g.phase==='prompt'){
  if(g.mode==='who'&&!players.every(p=>p.solved)&&g.clue<4){
   g.clue++;g.started=t;g.deadline=t+LIMIT;g.seq++;
   for(let p of players)if(!p.solved){p.attempted=false;p.result=null}
  }else{g.phase='reveal';g.seq++;g.deadline=t+REVEAL;for(let p of players)if(!p.solved)p.result='missed'}
 }else if(g.phase==='reveal'){
  if(g.index+1>=totals[g.mode])finish(e,g);
  else{g.index++;roundStart(g,t)}
 }
}
function tick(e,now){
 let g=e.games[e.active];if(!g)return false;
 let dirty=false,players=Object.values(g.players);
 if(g.phase==='countdown'&&now>=g.startAt){
  if(g.mode==='quiz')g.phase='playing';else roundStart(g,g.startAt);dirty=true;
 }
 if(g.mode==='quiz'){
  if(g.phase==='playing'){
   for(let p of players)if(expireQuiz(p,now))dirty=true;
   if(players.every(p=>p.done)){
    let leaders=players.slice().sort(baseCompare),finalists=leaders.filter(p=>p.score===leaders[0].score).slice(0,3);
    if(finalists.length<2)finish(e,g);
    else{
     let ids=shuffle(bank.filter(q=>q.difficulty==='Hard'&&type(q)==='choice'&&!g.ids.includes(q.id))).slice(0,5).map(q=>q.id);
     g.champ={ids,startAt:now+8000};g.phase='championship';for(let p of finalists){p.finalist=true;p.finalScore=0;p.finalMs=0;p.finalIndex=0;p.finalStarted=g.champ.startAt;p.finalItems=ids.map(makeItem)}
    }dirty=true;
   }
  }
  if(g.phase==='championship'){
   let finalists=players.filter(p=>p.finalist);for(let p of finalists)if(expireQuiz(p,now,true))dirty=true;
   if(finalists.every(p=>p.finalIndex>=5)){finish(e,g);dirty=true}
  }
 }else{
  // Advance from authoritative deadlines, including when everybody is disconnected.
  while(e.active===g.mode&&['prompt','reveal'].includes(g.phase)&&now>=g.deadline){stageAdvance(e,g,g.deadline);dirty=true}
 }
 return dirty;
}
function summaries(e){return modes.map(mode=>{let g=e.games[mode];return {mode,title:titles[mode],status:g?.phase==='ended'?'completed':e.active===mode?'active':'locked',max:maxScores[mode],total:totals[mode],winner:g?.results?.[0]?.name||null,results:g?.results||[]}})}
function publicStatus(e){return {open:e.open,count:Object.keys(e.players).length,active:e.active,games:summaries(e),eventId:e.id}}
function current(e,token,now){
 let p=e.players[token],meta=publicStatus(e),g=e.games[e.active];
 if(!g)return {...meta,view:'lobby',name:p.name,lastCompleted:e.lastCompleted};
 let gp=g.players[token],base={...meta,mode:g.mode,gameId:g.id,name:p.name,score:gp.score,correct:gp.correct,max:maxScores[g.mode],total:totals[g.mode]};
 if(g.phase==='countdown')return {...base,view:'countdown',key:g.id+':start',remaining:Math.max(0,g.startAt-now)};
 if(g.mode==='quiz'){
  let final=g.phase==='championship';
  if(final&&gp.finalist&&now<g.champ.startAt)return {...base,view:'countdown',championship:true,key:g.id+':final-start',remaining:g.champ.startAt-now};
  if(final&&(!gp.finalist||gp.finalIndex>=5)||!final&&gp.done)return {...base,view:'waiting',key:g.id+':wait:'+g.phase,championship:final,finalist:!!gp.finalist,finalScore:gp.finalScore||0};
  let index=final?gp.finalIndex:gp.index,item=(final?gp.finalItems:gp.items)[index],q=bank[item.id-1];
  return {...base,view:'quiz',key:g.id+':'+(final?'final':'main')+':'+index,championship:final,index,total:final?5:20,duration:LIMIT,remaining:Math.max(0,(final?gp.finalStarted:gp.started)+LIMIT-now),q:q.q,type:type(q),ref:type(q)==='blank'?q.ref:null,options:type(q)==='blank'?[]:item.order.map(i=>q.options[i])}
 }
 let item=g.mode==='who'?characters[g.ids[g.index]]:words[g.ids[g.index]];
 let v={...base,view:g.phase,key:g.id+':'+g.seq+':'+(gp.solved?'solved':gp.attempted?'attempted':'open'),seq:g.seq,index:g.index,clue:g.clue,duration:g.phase==='reveal'?REVEAL:LIMIT,remaining:Math.max(0,g.deadline-now),solved:gp.solved,attempted:gp.attempted,earned:gp.earned||0,ready:Object.values(g.players).filter(x=>x.solved||x.attempted).length};
 if(g.phase==='reveal')return {...v,answer:g.mode==='who'?item.name:item[0],ref:g.mode==='who'?item.ref:null,ranking:rank(g)};
 if(g.mode==='who')return {...v,clues:item.clues.slice(0,g.clue+1),available:100-20*g.clue};
 return {...v,letters:g.scrambled[g.index],hint:item[1],available:100};
}
function submit(e,token,b,now){
 let g=e.games[e.active];if(!g||g.id!==b.gameId)return false;
 let p=g.players[token];if(g.phase==='countdown')return false;
 if(g.mode==='quiz'){
  let final=g.phase==='championship',index=final?p.finalIndex:p.index;
  if((final&&!p.finalist)||index>=(final?5:20)||!!b.championship!==final||b.index!==index)return false;
  let start=final?p.finalStarted:p.started,elapsed=now-start;if(elapsed<0||elapsed>=LIMIT)return false;
  let item=(final?p.finalItems:p.items)[index],correct=grade(bank[item.id-1],item.order,b.answer);
  if(final){if(correct)p.finalScore+=10;p.finalMs+=elapsed;p.finalIndex++;p.finalStarted=now}
  else{if(correct){p.score+=points(index);p.correct++}p.ms+=elapsed;p.index++;p.started=now;if(p.index===20)p.done=true}
  tick(e,now);return true
 }
 if(g.phase!=='prompt'||b.seq!==g.seq||p.attempted||p.solved||now>=g.deadline||typeof b.answer!=='string'||!b.answer.trim()||b.answer.length>100)return false;
 let item=g.mode==='who'?characters[g.ids[g.index]]:words[g.ids[g.index]],correct=g.mode==='who'?[item.name,...item.aliases].some(a=>near(b.answer,a)):norm(b.answer).replace(/\s/g,'')===norm(item[0]);
 p.attempted=true;p.result=correct?'correct':'wrong';
 if(correct){p.solved=true;p.earned=g.mode==='who'?100-g.clue*20:100;p.score+=p.earned;p.correct++;p.ms+=Math.max(0,now-g.started)}
 if(Object.values(g.players).every(x=>x.solved||x.attempted))stageAdvance(e,g,now);
 return true
}
function adminView(e){let g=e.games[e.active];return {...publicStatus(e),players:Object.values(e.players).map(p=>({name:p.name})),activePlayers:g?Object.values(g.players).map(p=>({name:p.name,score:p.score,progress:g.mode==='quiz'?p.index:g.index,done:p.done,solved:p.solved,attempted:p.attempted,finalist:!!p.finalist,finalIndex:p.finalIndex||0})):[],phase:g?.phase||'lobby',progress:g?.index||0,clue:g?.clue||0,ranking:g?rank(g):[],answerKey:g?(g.mode==='quiz'?[...g.ids,...(g.champ?.ids||[])].map(id=>{let q=bank[id-1];return {prompt:q.q,answer:type(q)==='order'?q.options.join(' → '):q.options[0],ref:q.ref}}):g.mode==='who'?g.ids.map(id=>({prompt:characters[id].clues[0],answer:characters[id].name,ref:characters[id].ref})):g.ids.map(id=>({prompt:words[id][1],answer:words[id][0]}))):[],legacyAvailable:true}}
export async function handleGames(ctx,env,request){
 const path=new URL(request.url).pathname.slice('/api/v7/'.length),method=request.method;
 let b={};if(method==='POST'){try{let raw=await request.text();if(raw.length>20000)return json({error:'Request too large'},413);b=JSON.parse(raw);if(!b||typeof b!=='object'||Array.isArray(b))throw Error()}catch{return json({error:'Invalid request'},400)}}else if(method!=='GET')return json({error:'Method not allowed'},405);
 const stored=await ctx.storage.get('game-v7');let e=stored||fresh(),now=Date.now(),dirty=!stored;dirty=tick(e,now)||dirty;
 let response;
 const fail=(msg,status=409)=>json({error:msg},status);
 if(path==='status'&&method==='GET')response=json(publicStatus(e));
 else if(path==='admin'&&method==='POST'){
  if(!env.ADMIN_PASSWORD)response=fail('Host password has not been configured. Set ADMIN_PASSWORD in Cloudflare.',503);
  else if(b.password!==env.ADMIN_PASSWORD)response=fail('Incorrect password',403);
  else if(b.action==='legacy'){
   let old=await ctx.storage.get('game');response=json({ranking:old?Object.values(old.players||{}).map(p=>({name:p.name,score:p.score,correct:p.correct||0,finalScore:p.finalScore||0})).sort((a,b)=>b.score-a.score):[]})
  }else if(b.action==='reset'){
   if(e.active)response=fail('Stop the active game before resetting.');
   else{e=fresh(e.history);dirty=true;response=json(adminView(e))}
  }else if(b.action==='lobby'){
   if(e.active||Object.keys(e.games).length)response=fail('Registration is closed after the first game starts. Reset for a new event.');
   else{e.open=true;dirty=true;response=json(adminView(e))}
  }else if(b.action==='start'){
   if(e.active||!modes.includes(b.mode)||e.games[b.mode])response=fail('Choose an unplayed game when no game is running.');
   else if(!Object.keys(e.players).length)response=fail('Open registration and wait for players to join.');
   else{begin(e,b.mode,now);dirty=true;response=json(adminView(e))}
  }else if(b.action==='stop'){
   if(!e.active)response=fail('No active game.');
   else{let g=e.games[e.active];finish(e,g);dirty=true;response=json(adminView(e))}
  }else response=json(adminView(e));
 }else if(path==='join'&&method==='POST'){
  let name=typeof b.name==='string'?b.name.trim().replace(/\s+/g,' ').slice(0,40):'';
  if(!e.open||e.active)response=fail('Registration is closed. Ask the host.');
  else if(!name)response=fail('Enter your name.',400);
  else if(Object.values(e.players).some(p=>norm(p.name)===norm(name)))response=fail('This name is already registered. Reopen your original browser.');
  else if(Object.keys(e.players).length>=MAX)response=fail('The event is full.');
  else{let token=crypto.randomUUID();e.players[token]={name,joined:now};dirty=true;response=json({token,...current(e,token,now)})}
 }else if((path==='current'||path==='answer')&&method==='POST'){
  if(typeof b.token!=='string'||!Object.hasOwn(e.players,b.token))response=fail('Your session expired. Please join again.',404);
  else{if(path==='answer')dirty=submit(e,b.token,b,now)||dirty;response=json(current(e,b.token,now))}
 }else response=fail('Not found',404);
 if(dirty)await ctx.storage.put('game-v7',e);
 return response;
}
