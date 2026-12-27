const $=id=>document.getElementById(id), alphabet=[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const defaultCategories=["Boy","Girl","Animal","Place","Food","TV Show/Movie","Thing"];
const legacyCategories=['Name','Place','Animal','Thing','Food','Occupation'];
const defaults={used:[],excluded:[],phase:'ready',letter:'',duration:60,left:60,roundTotal:60,deadline:0,pausedMs:60000,muted:false,voiceVolume:100,voiceChoice:'auto',voiceRate:0.95,effectsVolume:85,warnings:true,beeps:true,celebrate:true,awake:true,scoring:false,scoreMode:'Players',names:['Player 1','Player 2'],scores:{},categoriesOn:true,categories:defaultCategories,scoreRound:'',mode:'group',botDifficulty:'normal',soloLimit:5,soloRounds:{},groupSheetOn:true,groupRounds:{}};
let s={...defaults},angle=0,frame=0,token=0,installEvent,highlight='',shownLetters=null,scoreKey='',lastBeep=0,warned=false,wakeLock=null,wakePending=false,confettiTimer;
const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
const busy=()=>['spinning','announcing','running','paused'].includes(s.phase);
const locked=()=>s.used.length>0||busy()||s.phase==='ended';
function remaining(){return alphabet.filter(l=>!s.used.includes(l)&&!s.excluded.includes(l))}
// The same completion rule must apply when restoring and finishing a round.
function gameLimitReached(){return !remaining().length||(isSolo()&&s.used.length>=soloLimit())}
try{const old=JSON.parse(localStorage.getItem('abs-game'));if(old&&Array.isArray(old.used)){
 s={...defaults,...old};s.used=[...new Set(s.used.filter(l=>alphabet.includes(l)))];s.excluded=Array.isArray(s.excluded)?[...new Set(s.excluded.filter(l=>alphabet.includes(l)&&!s.used.includes(l)))]:[];if(s.excluded.length===26)s.excluded=[];
 s.names=Array.isArray(s.names)&&s.names.length?s.names:defaults.names;s.categories=Array.isArray(s.categories)?s.categories:defaultCategories;if(JSON.stringify(s.categories)===JSON.stringify(legacyCategories)){s.categories=[...defaultCategories];s.categoriesOn=true;}s.scores=s.scores&&typeof s.scores==='object'?s.scores:{};
 if(s.phase==='spinning')s.phase=s.used.length?'done':'ready';
 if(s.phase==='announcing'){s.phase='paused';s.left=s.duration;s.pausedMs=s.duration*1000}
 if(s.phase==='running'){s.left=Math.max(0,Math.ceil((s.deadline-Date.now())/1000));if(!s.left){s.phase=gameLimitReached()?'ended':'done';s.deadline=0;s.pausedMs=0}}
 // Repair a previously saved, incomplete game-over transition from older releases.
 // Do not end a final round that is still running, announcing or paused.
 if(!busy()&&gameLimitReached()){s.phase='ended';s.left=0;s.deadline=0;s.pausedMs=0}
 if(s.phase==='paused'&&!old.pausedMs)s.pausedMs=s.left*1000;
 if(!old.roundTotal)s.roundTotal=Math.max(s.duration,s.left);
}}catch(e){}
function save(){try{localStorage.setItem('abs-game',JSON.stringify(s))}catch(e){}}
function draw(a=angle,ls=shownLetters||remaining(),winner=highlight){
 const c=$('wheel').getContext('2d'),n=ls.length;c.clearRect(0,0,600,600);
 if(!n){c.fillStyle='#294b7c';c.beginPath();c.arc(300,300,285,0,Math.PI*2);c.fill();c.fillStyle='#fff';c.font='bold 38px system-ui';c.textAlign='center';c.fillText('Game complete',300,312);return}
 const step=2*Math.PI/n;
 ls.forEach((l,i)=>{let start=a+i*step,selected=l===winner;c.beginPath();c.moveTo(300,300);c.arc(300,300,285,start,start+step);c.closePath();c.fillStyle=selected?'#ffd166':['#2365a8','#427fc4','#684db1','#167e83','#a34d79'][i%5];c.fill();c.strokeStyle=selected?'#fff4cf':'#15284b';c.lineWidth=selected?6:2;c.stroke();c.save();c.translate(300,300);c.rotate(start+step/2);c.fillStyle=selected?'#14213b':'white';c.font='bold '+(selected?40:32)+'px system-ui';c.textAlign='center';c.textBaseline='middle';c.fillText(l,240,0);c.restore()});
 c.beginPath();c.arc(300,300,40,0,Math.PI*2);c.fillStyle='#ffd166';c.fill();
}
function clearWheel(){highlight='';shownLetters=null;angle=0;draw()}
let voiceGain,fxGain;
let audioContext, activeRun=0, pendingDone=null, sources=[], audioBuffers=new Map();

// The ratchet click is synthesized locally: no audio downloads or speech engine needed.
let wheelClickBuffer, wheelClackBuffer, wheelNodes=new Set(), lastWheelClick=-Infinity;
function makeWheelClick(settle=false){
  const sr=audioContext.sampleRate, duration=settle?0.045:0.024;
  const buffer=audioContext.createBuffer(1,Math.ceil(sr*duration),sr), data=buffer.getChannelData(0);
  let previous=0, seed=743;
  for(let i=0;i<data.length;i++){
    const t=i/sr;
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const noise=(seed/4294967296)*2-1, sharp=noise-previous*.7;previous=noise;
    const attack=Math.min(1,t/.0008), decay=Math.exp(-t/(settle?.009:.0038));
    const body=Math.sin(2*Math.PI*(settle?740:1250)*t)*Math.exp(-t/(settle?.014:.004));
    data[i]=attack*(sharp*.20*decay+body*.18);
  }
  return buffer
}
function stopWheelAudio(){
  for(const node of wheelNodes){try{node.stop()}catch(e){}}
  wheelNodes.clear();lastWheelClick=-Infinity;
}
function wheelClick(settle=false){
  if(s.muted||s.effectsVolume===0||!audioContext||audioContext.state!=='running')return;
  const now=audioContext.currentTime;
  if(!settle&&now-lastWheelClick<.024)return;
  try{
    const node=audioContext.createBufferSource();
    if(settle){wheelClackBuffer??=makeWheelClick(true);node.buffer=wheelClackBuffer}
    else{wheelClickBuffer??=makeWheelClick();node.buffer=wheelClickBuffer}
    node.connect(fxGain||audioContext.destination);wheelNodes.add(node);
    node.onended=()=>{wheelNodes.delete(node);try{node.disconnect()}catch(e){}};
    node.start();lastWheelClick=now;
  }catch(e){}
}

function audioStatus(text){const el=$('soundStatus');if(el)el.textContent=text}
function unlockAudio(){
  if(s.muted)return;
  try{
    const Context=window.AudioContext||window.webkitAudioContext;
    if(!Context)return;
    if(!audioContext){audioContext=new Context();voiceGain=audioContext.createGain();fxGain=audioContext.createGain();voiceGain.connect(audioContext.destination);fxGain.connect(audioContext.destination)}
    updateVolumes();
    if(audioContext.state!=='running')audioContext.resume().catch(()=>{});
    // A silent buffer started within the tap unlocks iOS Web Audio.
    const node=audioContext.createBufferSource();
    node.buffer=audioContext.createBuffer(1,1,audioContext.sampleRate);
    node.connect(audioContext.destination);node.start();
  }catch(e){}
}
function stopSources(){for(const node of sources){try{node.stop()}catch(e){} }sources=[]}
function cancelSound(){
  activeRun++;stopSources();stopWheelAudio();
  if('speechSynthesis' in window)try{speechSynthesis.cancel()}catch(e){}
  if(pendingDone){const done=pendingDone;pendingDone=null;done()}
}
function deadline(p,ms){let timer;return Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Audio timed out')),ms)})]).finally(()=>clearTimeout(timer))}
function getClip(key){
  if(audioBuffers.has(key))return audioBuffers.get(key);
  const data=window.ABS_VOICE&&window.ABS_VOICE[key];if(!data)throw Error('Missing voice clip');
  const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
  const promise=audioContext.decodeAudioData(bytes.buffer).catch(e=>{audioBuffers.delete(key);throw e});
  audioBuffers.set(key,promise);return promise
}
function keysFor(t){
  const letter=t.match(/^Your letter is ([A-Z])/);
  if(letter)return ['prefix',letter[1],...(t.includes('Start writing')?['start']:[])];
  if(t.includes('Stop writing'))return ['stop',...(t.includes('Game over')?['end']:[])];
  if(t.includes('Ten seconds'))return ['ten'];
  if(t.includes('Game over'))return ['end'];
  if(t==='Sound is working!')return ['test'];
  return []
}
async function playRecorded(t,run,delay=0){
  if(!audioContext)throw Error('Tap Test sound first');
  if(audioContext.state!=='running')await deadline(audioContext.resume(),1200);
  const keys=keysFor(t);if(!keys.length)throw Error('Missing announcement');
  const buffers=await deadline(Promise.all(keys.map(getClip)),3000);
  if(run!==activeRun)return;
  if(audioContext.state!=='running')throw Error('Audio is suspended');
  let when=audioContext.currentTime+0.04+delay;
  await new Promise((resolve,reject)=>{
    try{
      buffers.forEach((buffer,i)=>{
        const node=audioContext.createBufferSource();node.buffer=buffer;node.connect(voiceGain||audioContext.destination);sources.push(node);
        if(i===buffers.length-1)node.onended=resolve;
        node.start(when);when+=buffer.duration+0.04
      })
    }catch(e){reject(e)}
  })
}
// Prefer complete, conversational device utterances; preserve offline recordings
// whenever speech is unavailable or fails to start.
let nativeFailed=false,nativePrimed=false,activeUtterance=null;
function englishVoices(){
  if(!('speechSynthesis' in window))return [];
  try{return speechSynthesis.getVoices().filter(v=>/^en(?:[-_]|$)/i.test(v.lang))}catch(e){return []}
}
function voiceRank(v){
  const name=v.name.toLowerCase();
  return (/(natural|neural|premium|enhanced|online)/.test(name)?80:0)+(v.localService?20:0)+(/samantha|daniel|karen|moira|serena|ava|allison|kate|google uk english|google us english/.test(name)?12:0)+(/en[-_]gb|en[-_]jm/i.test(v.lang)?3:0)+(v.default?2:0);
}
function chooseVoice(){
  const voices=englishVoices();
  const available=navigator.onLine===false?voices.filter(v=>v.localService):voices;
  return available.find(v=>s.voiceChoice===v.voiceURI)||available.slice().sort((a,b)=>voiceRank(b)-voiceRank(a))[0]||null
}
function refreshVoiceOptions(){
  const select=$('voiceChoice');if(!select)return;
  const options=[['auto','Automatic — best available voice'],['offline','Offline recordings']];
  const voices=englishVoices().sort((a,b)=>voiceRank(b)-voiceRank(a));
  for(const v of voices)options.push([v.voiceURI,v.name+' ('+v.lang+(v.localService?', on device':'')+')']);
  if(s.voiceChoice!=='auto'&&s.voiceChoice!=='offline'&&!voices.some(v=>v.voiceURI===s.voiceChoice))options.push([s.voiceChoice,'Previously selected voice (unavailable)']);
  select.replaceChildren(...options.map(([value,label])=>{const o=document.createElement('option');o.value=value;o.textContent=label;return o}));
  select.value=s.voiceChoice;
}
function speechText(t){
  return t.replace(/^Your letter is Z(?=\.|!|$)/,'Your letter is Zed')
}
function playNative(t,run){
  return new Promise((resolve,reject)=>{
    if(run!==activeRun){resolve();return}
    if(!('speechSynthesis' in window))return reject(Error('Speech not supported'));
    let startTimer,endTimer,settled=false;
    const finish=(err)=>{if(settled)return;settled=true;clearTimeout(startTimer);clearTimeout(endTimer);if(activeUtterance===u)activeUtterance=null;err?reject(err):resolve()};
    let u;
    try{
      u=new SpeechSynthesisUtterance(speechText(t));const voice=chooseVoice();
      if(voice)u.voice=voice;u.lang=voice?.lang||'en-GB';u.volume=s.voiceVolume/100;u.rate=clamp(Number(s.voiceRate)||.95,.8,1.15);u.pitch=1;
      activeUtterance=u;u.onstart=()=>{clearTimeout(startTimer);endTimer=setTimeout(()=>finish(Error('Voice did not finish')),11000)};
      u.onend=()=>finish();u.onerror=e=>finish(Error(e.error||'Voice unavailable'));
      startTimer=setTimeout(()=>finish(Error('Voice did not start')),2200);
      speechSynthesis.resume();speechSynthesis.speak(u);
    }catch(e){finish(e)}
  })
}
function stopNative(){if('speechSynthesis' in window)try{speechSynthesis.cancel()}catch(e){}}
function primeNaturalVoice(){
  if(s.muted||s.voiceVolume===0||s.voiceChoice==='offline'||nativeFailed||nativePrimed||!('speechSynthesis' in window))return;
  // Start a short natural phrase directly inside the user's Spin tap.
  // This allows browsers that require user activation to enable speech.
  nativePrimed=true;const run=activeRun;
  playNative('Get ready!',run).then(()=>{if(run===activeRun)nativeFailed=false}).catch(()=>{if(run===activeRun){nativeFailed=true;stopNative()}})
}
function say(t,cb=()=>{},delay=0){
  cancelSound();
  if(s.muted||s.voiceVolume===0){cb();return}
  const run=activeRun;let finished=false;
  const done=()=>{if(finished)return;finished=true;if(pendingDone===done)pendingDone=null;cb()};
  pendingDone=done;
  (async()=>{
    const tryNatural=s.voiceChoice!=='offline'&&!nativeFailed&&'speechSynthesis' in window;
    if(tryNatural){
      try{
        if(delay)await new Promise(r=>setTimeout(r,delay*1000));
        if(run!==activeRun)return;
        await playNative(t,run);
        if(run!==activeRun)return;
        nativeFailed=false;nativePrimed=true;
        const voice=chooseVoice();
        audioStatus(t==='Sound is working!'?'Voice test played: '+(voice?.name||'device voice')+'.':'Natural voice: '+(voice?.name||'device voice'));
        done();return;
      }catch(e){if(run!==activeRun)return;nativeFailed=true;stopNative()}
    }
    try{
      await deadline(playRecorded(t,run,tryNatural?0:delay),9000);
      if(run===activeRun)audioStatus(s.voiceChoice==='offline'?'Offline voice enabled.':'Offline voice backup active. Tap Test sound to retry the device voice.');
    }catch(e){
      if(run!==activeRun)return;stopSources();
      // A deliberate offline selection can still use device speech if the recordings cannot play.
      if(!tryNatural&&'speechSynthesis' in window){
        try{await playNative(t,run);if(run===activeRun)audioStatus('Using device voice because offline audio was unavailable.')}catch(e){if(run===activeRun){stopNative();audioStatus('Audio unavailable. Tap Test sound and raise media volume.')}}
      }else audioStatus('Audio unavailable. Tap Test sound and raise media volume.')
    }finally{if(run===activeRun){stopSources();done()}}
  })()
}
function updateVolumes(){if(voiceGain)voiceGain.gain.value=s.voiceVolume/100;if(fxGain)fxGain.gain.value=s.effectsVolume/100}
function tone(freq,duration,delay=0,type='sine',volume=.28){
 if(s.muted||!s.effectsVolume||!audioContext||audioContext.state!=='running')return;
 try{const at=audioContext.currentTime+delay,osc=audioContext.createOscillator(),gain=audioContext.createGain();osc.type=type;osc.frequency.value=freq;gain.gain.setValueAtTime(.001,at);gain.gain.linearRampToValueAtTime(volume,at+.008);gain.gain.exponentialRampToValueAtTime(.001,at+duration);osc.connect(gain);gain.connect(fxGain||audioContext.destination);wheelNodes.add(osc);osc.onended=()=>{wheelNodes.delete(osc);osc.disconnect();gain.disconnect()};osc.start(at);osc.stop(at+duration+.01)}catch(e){}
}
function buzzer(){tone(220,.3,0,'triangle',.37);tone(165,.3,0,'triangle',.19)}
function celebrationSound(){[523,659,784,1047].forEach((f,i)=>tone(f,.18,i*.11,'sine',.26))}
function celebrate(){if(!s.celebrate)return;const el=$('confetti');clearTimeout(confettiTimer);el.replaceChildren();if(!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){for(let i=0;i<55;i++){const p=document.createElement('i');p.style.left=(Math.random()*100)+'%';p.style.background=['#ffd166','#72b8ff','#8ce0c4','#e99df1','#fff'][i%5];p.style.animationDelay=(Math.random()*.45)+'s';p.style.setProperty('--dx',(Math.random()*160-80)+'px');el.append(p)}confettiTimer=setTimeout(()=>el.replaceChildren(),2800)}}
function chip(text){const el=document.createElement('span');el.className='chip';el.textContent=text;return el}
function text(id,value){$(id).textContent=value}
function scoreFor(letter,i){return Math.max(0,Number(s.scores[letter]?.[i])||0)}
function total(i){return s.used.reduce((sum,l)=>sum+scoreFor(l,i),0)}
// Solo challenge: independently scheduled computer answers, local word bank, no server.
const soloCategories=[...defaultCategories];
function roundCategories(r){return Array.isArray(r?.categories)?r.categories:r?.plan?.Name||r?.plan?.Occupation?legacyCategories:soloCategories}
let soloRenderKey='',soloReviewLetter='';
function isSolo(){return s.mode==='solo'}
function soloLimit(){return Math.min(26-s.excluded.length,clamp(Number(s.soloLimit)||5,1,26))}
function soloRound(l=s.letter){return s.soloRounds?.[l]}
function normalizeAnswer(value){return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'')}
function bankFor(letter,category){return window.ABC_BOT_BANK?.[letter]?.[category]||window.ABC_BOT_LEGACY?.[letter]?.[category]||[]}
function answerStatus(letter,cat,answer,approved){
 const n=normalizeAnswer(answer);
 if(!n)return 'blank';
 if(n[0]!==letter.toLowerCase())return 'wrong letter';
 if(bankFor(letter,cat).some(value=>normalizeAnswer(value)===n)||approved===true)return 'valid';
 return 'review'
}
function createSoloRound(letter){
 if(!isSolo()||!letter||soloRound(letter))return;
 const settings={easy:{min:5,max:13,skip:.25},normal:{min:2.7,max:7,skip:.1},hard:{min:1.1,max:3.8,skip:.025}}[s.botDifficulty]||{min:2.7,max:7,skip:.1};
 let elapsed=0;const plan={};
 // Each response and its time are chosen before the player can type.
 for(const category of soloCategories.slice().sort(()=>Math.random()-.5)){
   elapsed+=settings.min+Math.random()*(settings.max-settings.min);
   const choices=bankFor(letter,category);const value=choices.length&&Math.random()>=settings.skip?choices[Math.floor(Math.random()*choices.length)]:'';
   plan[category]={value,at:elapsed}
 }
 s.soloRounds[letter]={categories:[...soloCategories],draft:{},approved:{},plan,settled:false,elapsed:0};
 soloReviewLetter=letter;soloRenderKey='';
}
function elapsedSolo(){
 if(s.phase==='announcing'||s.phase==='spinning')return 0;
 if(s.phase==='running')return clamp(s.roundTotal-Math.max(0,s.deadline-Date.now())/1000,0,s.roundTotal);
 if(s.phase==='paused')return clamp(s.roundTotal-s.pausedMs/1000,0,s.roundTotal);
 return Math.max(0,Number(s.roundTotal)||0)
}
function settleSolo(elapsed=elapsedSolo()){
 if(!isSolo()||!s.letter)return;const r=soloRound();if(!r||r.settled)return;
 r.elapsed=Math.max(0,elapsed);r.settled=true;soloReviewLetter=s.letter;soloRenderKey='';
}
function botAnswer(r,cat){const p=r.plan?.[cat];return p&&p.at<=r.elapsed?p.value:''}
function scoreSoloCategory(letter,cat,r){
 const player=String(r.draft?.[cat]||'').trim(),bot=botAnswer(r,cat);
 const status=answerStatus(letter,cat,player,r.approved?.[cat]);const valid=status==='valid',match=valid&&bot&&normalizeAnswer(player)===normalizeAnswer(bot);
 return {player,bot,status,you:valid?(match?50:100):0,computer:bot?(match?50:100):0}
}
function soloTotals(){
 const totals={you:0,computer:0,pending:0,rounds:0};
 for(const letter of s.used){const r=soloRound(letter);if(!r?.settled)continue;totals.rounds++;for(const cat of roundCategories(r)){const m=scoreSoloCategory(letter,cat,r);totals.you+=m.you;totals.computer+=m.computer;if(m.status==='review')totals.pending++}}
 return totals
}
function soloResultCell(value){const e=document.createElement('div');e.textContent=value;return e}
function renderSolo(force=false){
 const on=isSolo();document.body.classList.toggle('solo-mode',on);
 $('modeGroup').setAttribute('aria-pressed',String(!on));$('modeSolo').setAttribute('aria-pressed',String(on));$('soloPanel').hidden=!on;$('soloOptions').hidden=!on;
 $('botDifficulty').disabled=locked();$('soloLimit').disabled=locked();$('botDifficulty').value=s.botDifficulty;$('soloLimit').value=String(s.soloLimit);
 if(!on){soloRenderKey='';return}
 const totals=soloTotals();text('yourTotal',totals.you);text('botTotal',totals.computer);
 text('soloTimer',s.phase==='running'||s.phase==='paused'?(s.letter||'')+' · '+String(Math.floor(s.left/60)).padStart(2,'0')+':'+String(s.left%60).padStart(2,'0'):(s.letter?'Letter '+s.letter:'Ready'));
 const playing=s.phase==='running',active=busy(),selected=s.letter||s.used.at(-1)||'',r=soloRound(selected),showResults=!active&&totals.rounds>0;
 if(!s.used.includes(soloReviewLetter))soloReviewLetter=selected;
 const review=soloRound(soloReviewLetter)?.settled?soloReviewLetter:[...s.used].reverse().find(l=>soloRound(l)?.settled)||'';
 const key=JSON.stringify([s.phase,selected,review,totals.rounds,totals.pending,s.mode]);
 $('soloSubmit').disabled=!playing;$('soloSubmit').hidden=!active;
 text('soloRoundInfo',playing?'Type words starting with '+s.letter+'. The computer is answering independently.':s.phase==='paused'?'Round paused. Resume to continue typing.':active?'Get ready to type your answers.':showResults?'Compare answers below. Review unfamiliar real words honestly.':'Spin to begin. '+soloLimit()+' rounds · 100 unique / 50 matching / 0 blank or invalid.');
 if(!force&&key===soloRenderKey)return;soloRenderKey=key;
 $('soloFields').hidden=showResults;$('soloResults').hidden=!showResults;$('soloReviewLabel').hidden=!showResults;
 if(!showResults){
   const fields=roundCategories(r).map(cat=>{
     const label=document.createElement('label');label.textContent=cat;const input=document.createElement('input');input.type='text';input.maxLength=80;input.autocomplete='off';input.spellcheck=false;input.setAttribute('aria-label',cat+' answer');input.placeholder=playing?s.letter+'…':'Your answer';input.disabled=!playing;input.value=r?.draft?.[cat]||'';
     input.addEventListener('input',()=>{if(s.phase!=='running'||Date.now()>=s.deadline||!soloRound())return;soloRound().draft[cat]=input.value;save()});label.append(input);return label
   });$('soloFields').replaceChildren(...fields);return
 }
 const sel=$('soloReviewRound');
 sel.replaceChildren(...s.used.filter(l=>soloRound(l)?.settled).map(l=>{const o=document.createElement('option');o.value=l;o.textContent='Round '+(s.used.indexOf(l)+1)+' · '+l;return o}));sel.value=review;
 const result=soloRound(review),container=$('soloResults');
 if(!result){container.replaceChildren();return}
 const header=document.createElement('div');header.className='solo-result header';header.append(...['Category','Your answer','Bot answer','You / Bot'].map(soloResultCell));
 let your=0,computer=0;const rows=roundCategories(result).map(cat=>{
   const m=scoreSoloCategory(review,cat,result);your+=m.you;computer+=m.computer;
   const row=document.createElement('div');row.className='solo-result';
   const user=soloResultCell(m.player||'—');
   if(m.status==='wrong letter'||m.status==='review'||result.approved?.[cat]){
     const small=document.createElement('small');small.textContent=m.status==='wrong letter'?'Wrong letter':m.status==='review'?'Not in word bank':'Manually approved';user.append(small);
   }
   if(m.status==='review'||result.approved?.[cat]){
     const button=document.createElement('button');button.className='quiet';button.textContent=result.approved?.[cat]?'Undo approval':'Accept valid word';button.onclick=()=>{if(result.approved?.[cat])delete result.approved[cat];else result.approved[cat]=true;save();renderSolo(true);renderSummary()};user.append(button)
   }
   row.append(soloResultCell(cat),user,soloResultCell(m.bot||'—'),soloResultCell(m.you+' / '+m.computer));return row
 });
 const footer=document.createElement('p');footer.className='muted';footer.textContent='Round score: You '+your+' · Bot '+computer+' | '+(result.elapsed.toFixed(1))+' seconds played.';
 container.replaceChildren(header,...rows,footer)
}
function changeMode(mode){
 if(s.mode===mode)return;
 if((s.used.length||busy()||s.phase==='ended')&&!confirm('Switching game modes starts a new game and clears the current round results and answer sheets. Continue?'))return;
 s.mode=mode;document.body.classList.remove('presentation');$('presentation').setAttribute('aria-pressed','false');text('presentation','Presentation');reset()
}

// Personal digital answer sheet and per-category scoring; stored locally.
let groupSheetKey='',groupReviewLetter='';
function groupRound(letter=s.letter){return s.groupRounds?.[letter]}
function groupCategories(){return Array.isArray(s.categories)&&s.categories.length?s.categories:defaultCategories}
function createGroupRound(letter){
 if(isSolo()||!s.groupSheetOn||!letter||groupRound(letter))return;
 s.groupRounds[letter]={categories:[...groupCategories()],answers:[],points:[],settled:false};groupSheetKey='';groupReviewLetter='';
}
function settleGroupRound(){
 if(isSolo())return;const r=groupRound();if(r){r.settled=true;groupSheetKey='';groupReviewLetter=''}
}
const groupPointOptions=[...new Set([0,...Array.from({length:100},(_,i)=>Math.round(100/(i+1))),...Array.from({length:100},(_,i)=>Math.floor(100/(i+1)))])].sort((a,b)=>b-a);
function groupScoreValue(r,i){
 if(!String(r?.answers?.[i]||'').trim())return 0;
 const n=r?.points?.[i];return Number.isInteger(n)&&n>=0&&n<=100?n:null
}
function groupRoundPoints(r){return r?.settled?r.categories.reduce((t,_,i)=>t+(groupScoreValue(r,i)??0),0):0}
function groupGamePoints(){return s.used.reduce((t,l)=>t+groupRoundPoints(groupRound(l)),0)}
function updateSheetTotals(r){
 text('sheetRoundPoints',groupRoundPoints(r));text('sheetGamePoints',groupGamePoints());
 const pending=r?.settled?r.categories.filter((_,i)=>groupScoreValue(r,i)===null).length:0;
 text('sheetScoreStatus',r?.settled?(pending?pending+' answer'+(pending===1?'':'s')+' still need a score.':'All category scores recorded.'):'Scores unlock at the end of the round.')
}
function renderSheetHistory(){
 const container=$('sheetHistoryTable'),rounds=s.used.map(l=>[l,groupRound(l)]).filter(([,r])=>r?.settled);
 if(!rounds.length){const p=document.createElement('p');p.className='muted';p.style.padding='10px';p.textContent='Completed rounds will appear here.';container.replaceChildren(p);return}
 const categories=[...new Set(rounds.flatMap(([,r])=>r.categories))];
 const table=document.createElement('table');table.className='sheet-table';
 const thead=document.createElement('thead'),tr=document.createElement('tr');for(const label of ['Round / Letter',...categories,'Round points','Running total']){const th=document.createElement('th');th.scope='col';th.textContent=label;tr.append(th)}thead.append(tr);table.append(thead);
 const body=document.createElement('tbody');let running=0;
 for(const [letter,r] of rounds){const row=document.createElement('tr'),head=document.createElement('th');head.scope='row';head.textContent='Round '+(s.used.indexOf(letter)+1)+' · '+letter;row.append(head);for(const c of categories){const td=document.createElement('td');const i=r.categories.indexOf(c),p=groupScoreValue(r,i);td.textContent=i<0?'—':(String(r.answers?.[i]||'').trim()||'—')+' · '+(p===null?'Unscored':p+' pts');row.append(td)}const points=groupRoundPoints(r);running+=points;for(const n of [points,running]){const td=document.createElement('td');td.textContent=String(n);row.append(td)}body.append(row)}table.append(body);container.replaceChildren(table)
}
function renderGroupSheet(){
 const on=!isSolo()&&s.groupSheetOn;
 $('digitalSheet').checked=!!s.groupSheetOn;$('groupSheetToggle').hidden=isSolo();$('groupSheet').hidden=!on;$('openSheet').hidden=!on;
 if(!on){groupSheetKey='';return}
 const running=s.phase==='running',active=busy(),canStart=!active&&s.phase!=='ended'&&!gameLimitReached();
 const completed=s.used.filter(l=>groupRound(l)?.settled);
 if(!completed.includes(groupReviewLetter))groupReviewLetter='';
 const review=!active?(groupReviewLetter||completed.at(-1)||''):'';
 const current=active?s.letter:(review||s.letter||''),r=groupRound(current);
 $('sheetRoundControls').hidden=!running;
 $('wrongHostLetter').hidden=!(groupRound()?.manualHost&&['running','paused'].includes(s.phase));
 text('sheetTimer',active&&current?current+' · '+String(Math.floor(s.left/60)).padStart(2,'0')+':'+String(s.left%60).padStart(2,'0'):current?'Round '+(s.used.indexOf(current)+1)+' · '+current:'Ready');
 text('sheetStatus',running?'Type an answer starting with '+current+' for each category. Your answers save as you type.':s.phase==='paused'?'Paused — resume to continue typing.':s.phase==='announcing'||s.phase==='spinning'?'Get ready — answers unlock when the timer starts.':r?.settled?'Compare your answers, then select points for each category.':'Spin the wheel or select the letter your host calls.');
 updateSheetTotals(r);
 const cats=r?.categories||groupCategories();
 const key=JSON.stringify([s.phase,current,s.used,s.excluded,cats,canStart,r?.settled,completed]);
 if(key===groupSheetKey)return;groupSheetKey=key;
 $('hostLetterControls').hidden=!canStart;
 const sel=$('hostLetter'),options=remaining();
 const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Choose a letter…';placeholder.disabled=true;
 sel.replaceChildren(placeholder,...options.map(l=>{const o=document.createElement('option');o.value=l;o.textContent=l;return o}));sel.value='';sel.disabled=!canStart||!options.length;
 $('sheetReviewLabel').hidden=active||!completed.length;
 $('sheetReviewRound').replaceChildren(...completed.map(l=>{const o=document.createElement('option');o.value=l;o.textContent='Round '+(s.used.indexOf(l)+1)+' · '+l;return o}));$('sheetReviewRound').value=review;
 const fields=cats.map((cat,i)=>{
   const label=document.createElement('label');label.textContent=cat;
   const input=document.createElement('input');input.type='text';input.maxLength=120;input.autocomplete='off';input.spellcheck=false;input.setAttribute('aria-label',cat+' answer');input.placeholder=current?current+'…':'Your answer';input.disabled=!running;input.value=r?.answers?.[i]||'';
   input.addEventListener('input',()=>{
     const rr=groupRound();if(s.phase!=='running'||!rr||rr.settled||Date.now()>=s.deadline){input.value=rr?.answers?.[i]||'';if(s.phase==='running'&&Date.now()>=s.deadline)finish();return}
     rr.answers[i]=input.value;save()
   });
   label.append(input);
   if(r?.settled){
     const score=document.createElement('select');score.setAttribute('aria-label',cat+' points');
     const blank=document.createElement('option');blank.value='';blank.textContent='Select points…';score.append(blank);
     for(const p of groupPointOptions){const o=document.createElement('option');o.value=String(p);o.textContent=p+' points';score.append(o)}
     const p=groupScoreValue(r,i);score.value=p===null?'':String(p);score.disabled=!String(r.answers?.[i]||'').trim();
     score.addEventListener('change',()=>{if(busy()||!r.settled||score.disabled)return;if(!Array.isArray(r.points))r.points=[];r.points[i]=score.value===''?null:Number(score.value);save();updateSheetTotals(r);renderSheetHistory();renderSummary()});
     label.append(score)
   }
   return label
 });
 $('groupAnswerFields').replaceChildren(...fields);renderSheetHistory();
}
function openAnswerSheet(){
 if(isSolo()||!s.groupSheetOn)return;
 try{$('groupSheet').scrollIntoView({block:'start',behavior:'instant'})}catch(e){}
}
function startHostLetter(){
 if(isSolo()||!s.groupSheetOn||busy()||s.phase==='ended'||gameLimitReached())return;
 const letter=$('hostLetter').value;if(!remaining().includes(letter))return;
 cancelSound();unlockAudio();roundDuration($('duration').value);token++;s.letter=letter;s.used.push(letter);s.scoreRound=letter;createGroupRound(letter);groupRound().manualHost=true;clearWheel();beginRound();say('Your letter is '+letter);openAnswerSheet()
}
function undoHostLetter(){
 const r=groupRound();if(isSolo()||!r?.manualHost||!['running','paused'].includes(s.phase))return;
 if(r.answers.some(x=>String(x||'').trim())&&!confirm('Wrong letter? This will discard only this round’s typed answers and return the letter to the wheel.'))return;
 token++;cancelSound();const letter=s.used.pop();delete s.groupRounds[letter];delete s.scores[letter];groupSheetKey='';groupReviewLetter='';s.letter=s.used.at(-1)||'';s.scoreRound=s.letter;s.phase=s.used.length?'done':'ready';s.left=s.duration;s.roundTotal=s.duration;s.deadline=0;s.pausedMs=s.duration*1000;clearWheel();render(true)
}
function renderSummary(){
 $('summaryPanel').hidden=s.phase!=='ended';if(s.phase!=='ended')return;
 const el=$('summary'),lines=[s.used.length+' rounds / letters used · '+remaining().length+' letters remaining',s.used.length?'Letters: '+s.used.join(', '):'No letters selected.'];
 if(isSolo()){const t=soloTotals();lines.push('You — '+t.you+' points','Computer — '+t.computer+' points');if(t.pending)lines.push(t.pending+' answers awaiting your review.');if(t.rounds)lines.push(t.you===t.computer?'Tie game!':t.you>t.computer?'You win!':'Computer wins!')}else if(s.scoring&&s.names.length){const ranked=s.names.map((name,i)=>({name,points:total(i)})).sort((a,b)=>b.points-a.points);if(s.used.length){const best=ranked[0].points,winners=ranked.filter(x=>x.points===best).map(x=>x.name);lines.push((winners.length>1?'Tie: ':'Winner: ')+winners.join(', ')+' ('+best+' points)')}lines.push(...ranked.map(x=>x.name+' — '+x.points+' points'))}
 if(!isSolo()&&s.groupSheetOn)lines.push('My answer sheet — '+groupGamePoints()+' points');
 el.replaceChildren(...lines.map(line=>{const p=document.createElement('p');p.textContent=line;return p}))
}
function renderScores(force=false){
 $('scorePanel').hidden=!s.scoring||isSolo();if(!s.scoring||isSolo())return;text('scoreTitle',s.scoreMode==='Teams'?'Team scoreboard':'Player scoreboard');
 if(!s.used.includes(s.scoreRound))s.scoreRound=s.used.at(-1)||'';
 const key=JSON.stringify([s.used,s.scoreRound,s.names,s.scoreMode,s.phase,s.scoring]);if(!force&&key===scoreKey)return;scoreKey=key;
 const canEdit=!!s.scoreRound&&(!busy()||s.scoreRound!==s.letter);
 $('scoreRound').replaceChildren(...s.used.map((l,i)=>{const o=document.createElement('option');o.value=l;o.textContent='Round '+(i+1)+' · '+l;return o}));$('scoreRound').value=s.scoreRound;$('scoreRoundLabel').hidden=!s.used.length;
 text('scoreHint',s.used.length?(canEdit?'Enter points for this round. Scores are saved automatically.':'Finish the current round to enter its points.'):'Scores will appear after your first round.');
 const rows=s.names.map((name,i)=>{const row=document.createElement('div');row.className='score-row';const who=document.createElement('strong');who.textContent=name;const field=document.createElement('label');field.className='score-label';field.textContent='Round points';const input=document.createElement('input');input.type='number';input.min='0';input.max='9999';input.step='1';input.value=scoreFor(s.scoreRound,i);input.disabled=!canEdit;input.setAttribute('aria-label',name+' round points');field.append(input);const totalCell=document.createElement('div');totalCell.className='score-label';const amount=document.createElement('strong');amount.style.display='block';amount.style.fontSize='20px';amount.textContent=total(i);totalCell.append('Total',amount);input.addEventListener('change',()=>{if(!canEdit)return;const val=clamp(Math.floor(Number(input.value)||0),0,9999);const arr=s.scores[s.scoreRound]||[];arr[i]=val;s.scores[s.scoreRound]=arr;input.value=val;amount.textContent=total(i);save();renderSummary()});row.append(who,field,totalCell);return row});$('scoreRows').replaceChildren(...rows)
}
function renderSetup(){
 const lock=locked();for(const id of ['allLetters','scoring','scoreMode','names','applyNames','categoriesOn','categories','applyCats','resetCats'])$(id).disabled=lock;
 $('alphabet').replaceChildren(...alphabet.map(l=>{const b=document.createElement('button');b.textContent=l;b.setAttribute('aria-pressed',String(!s.excluded.includes(l)));b.setAttribute('aria-label',l+(s.excluded.includes(l)?' excluded':' included'));b.disabled=lock;b.onclick=()=>{if(locked())return;if(s.excluded.includes(l))s.excluded=s.excluded.filter(x=>x!==l);else{if(remaining().length<=1){alert('Keep at least one letter included.');return}s.excluded.push(l)}draw();render(true)};return b}));
 text('setupHint',lock?'Start a new game to change the alphabet, players or categories.':'Settings apply to this game.');
}
function render(full=false){
 const active=busy(),remain=remaining().length;
 text('remaining',remain+' of '+(26-s.excluded.length)+' letters remaining'+(isSolo()?' · '+Math.min(s.used.length,soloLimit())+'/'+soloLimit()+' rounds':''));
 text('round','Round '+(s.phase==='ready'||s.phase==='spinning'?(s.used.length+1):Math.max(1,s.used.length)));
 text('letter',s.letter||'–');text('clock',String(Math.floor(s.left/60)).padStart(2,'0')+':'+String(s.left%60).padStart(2,'0'));$('clock').classList.toggle('urgent',s.phase==='running'&&s.left<=5);$('progress').max=Math.max(1,s.roundTotal);$('progress').value=s.left;
 text('status',({ready:'Choose a time and spin.',spinning:'Selecting your letter…',announcing:'Your letter is '+s.letter+'! Get ready.',running:'Start writing!',paused:'Round paused',done:'Stop writing now! Review your answers.',ended:'Game over! '+s.used.length+' letters used.'})[s.phase]);
 $('spin').disabled=active||s.phase==='ended'||gameLimitReached();$('duration').disabled=active||s.phase==='ended';document.querySelectorAll('[data-time]').forEach(b=>b.disabled=$('duration').disabled);
 $('pause').disabled=!['running','paused'].includes(s.phase);text('pause',s.phase==='paused'?'Resume':'Pause');$('extra').disabled=!['running','paused'].includes(s.phase)||s.left>=3600;$('replay').disabled=!s.letter||['spinning','announcing'].includes(s.phase);$('endround').disabled=!['running','paused','announcing'].includes(s.phase);$('endgame').disabled=s.phase==='ended';$('undo').disabled=active||!s.used.length;$('testSound').disabled=active;text('mute','Sound: '+(s.muted?'off':'on'));
 if(full){$('history').replaceChildren(...(s.used.length?s.used.map(chip):[chip('No letters used yet')]));text('excludedList',s.excluded.length?'Excluded: '+s.excluded.slice().sort().join(', '):'');$('categoryPanel').hidden=!s.categoriesOn;$('categoryList').replaceChildren(...s.categories.map(chip));renderSetup()}
 renderScores();renderSolo(full);renderGroupSheet();renderSummary();save();updateWake()
}
function roundDuration(v){s.duration=clamp(Math.floor(Number(v)||60),1,3600);s.left=s.duration;s.roundTotal=s.duration;s.pausedMs=s.duration*1000;$('duration').value=s.duration;render()}
async function updateWake(){
 const need=s.awake&&busy()&&document.visibilityState!=='hidden';
 if(!need){if(wakeLock){const lock=wakeLock;wakeLock=null;try{await lock.release()}catch(e){}}text('awakeStatus',s.awake?'Screen stays awake during active rounds when supported.':'Screen wake lock off.');return}
 if(wakeLock||wakePending)return;if(!navigator.wakeLock){text('awakeStatus','Screen wake lock unavailable on this device.');return}
 wakePending=true;try{const lock=await navigator.wakeLock.request('screen');if(!s.awake||!busy()||document.visibilityState==='hidden'){await lock.release();return}wakeLock=lock;text('awakeStatus','Screen wake lock active.');lock.addEventListener('release',()=>{if(wakeLock===lock)wakeLock=null})}catch(e){text('awakeStatus','Screen wake lock could not be activated.')}finally{wakePending=false}
}
function beginRound(resume=false){s.phase='running';if(!resume){s.pausedMs=s.duration*1000;s.left=s.duration;s.roundTotal=s.duration;warned=false;lastBeep=0}
 s.deadline=Date.now()+s.pausedMs;render(true);if(isSolo()&&!resume){try{$('soloPanel').scrollIntoView({block:'start',behavior:'instant'})}catch(e){}}if(!resume&&s.left<=5&&s.beeps){tone(700,.085);lastBeep=s.left}}
function finish(manualGame=false){
 const wasActive=busy(),wasSpinning=s.phase==='spinning';settleSolo();settleGroupRound();token++;cancelAnimationFrame(frame);clearWheel();s.deadline=0;s.pausedMs=0;s.left=0;s.phase=manualGame||gameLimitReached()?'ended':'done';render(true);
 const gameOver=s.phase==='ended',stopped=wasActive&&!wasSpinning;const message=gameOver?(stopped?'Stop writing now! Game over! Thank you for playing.':'Game over! Thank you for playing.'):'Stop writing now!';
 const id=token;say(message,()=>{if(gameOver&&s.celebrate&&id===token)setTimeout(()=>{if(id===token&&s.phase==='ended')celebrationSound()},350)},stopped?.34:0);
 if(stopped)buzzer();if(gameOver&&s.celebrate)celebrate();
}
$('spin').onclick=()=>{
 if(busy()||s.phase==='ended'||gameLimitReached())return;cancelSound();unlockAudio();primeNaturalVoice();roundDuration($('duration').value);const ls=remaining(),i=Math.floor(Math.random()*ls.length),step=2*Math.PI/ls.length,target=-Math.PI/2-(i+.5)*step,from=angle,delta=((target-from)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)+8*Math.PI,t0=performance.now(),id=++token,ratchetStep=2*Math.PI/Math.max(12,ls.length);let lastTooth=Math.floor((from+Math.PI/2)/ratchetStep);
 s.phase='spinning';s.letter='';render(true);
 function animate(t){if(id!==token)return;const p=Math.min(1,Math.max(0,(t-t0)/3500));angle=from+delta*(1-Math.pow(1-p,3));const tooth=Math.floor((angle+Math.PI/2)/ratchetStep);if(tooth>lastTooth){wheelClick();lastTooth=tooth}draw();if(p<1){frame=requestAnimationFrame(animate);return}
 s.letter=ls[i];s.used.push(s.letter);s.scoreRound=s.letter;createSoloRound(s.letter);createGroupRound(s.letter);s.phase='announcing';shownLetters=ls;highlight=s.letter;draw();render(true);wheelClick(true);
 setTimeout(()=>{if(id!==token)return;clearWheel();say('Your letter is '+s.letter+'. Start writing now!',()=>{if(id===token)beginRound()})},850)}
 frame=requestAnimationFrame(animate)
};
setInterval(()=>{if(s.phase!=='running')return;const old=s.left;s.left=Math.max(0,Math.ceil((s.deadline-Date.now())/1000));if(!s.left){finish();return}if(old!==s.left){
 if(!warned&&old>10&&s.left<=10&&s.left>5){warned=true;if(s.warnings)say('Ten seconds remaining')}
 if(s.left<=5&&lastBeep!==s.left){lastBeep=s.left;if(s.beeps)tone(s.left===1?1000:700,.095)}
 render()
}},100);
$('duration').onchange=e=>roundDuration(e.target.value);document.querySelectorAll('[data-time]').forEach(b=>b.onclick=()=>roundDuration(b.dataset.time));
$('pause').onclick=()=>{unlockAudio();if(s.phase==='paused'){beginRound(true)}else if(s.phase==='running'){s.pausedMs=Math.max(0,s.deadline-Date.now());if(!s.pausedMs){finish();return}s.left=Math.ceil(s.pausedMs/1000);s.phase='paused';cancelSound();render(true)}};
$('extra').onclick=()=>{if(!['running','paused'].includes(s.phase))return;let ms=s.phase==='running'?Math.max(0,s.deadline-Date.now()):s.pausedMs;if(!ms){finish();return}const add=Math.min(15000,3600000-ms);s.roundTotal+=add/1000;ms+=add;if(s.phase==='running')s.deadline=Date.now()+ms;else s.pausedMs=ms;s.left=Math.ceil(ms/1000);if(s.left>10)warned=false;if(s.left>5)lastBeep=0;render()};
$('endround').onclick=()=>{unlockAudio();if(confirm('End this round?'))finish()};$('endgame').onclick=()=>{unlockAudio();if(confirm('End the entire game?'))finish(true)};
function reset(){token++;cancelAnimationFrame(frame);cancelSound();s={...s,used:[],scores:{},soloRounds:{},groupRounds:{},scoreRound:'',phase:'ready',letter:'',left:s.duration,roundTotal:s.duration,deadline:0,pausedMs:s.duration*1000};scoreKey='';soloRenderKey='';soloReviewLetter='';groupSheetKey='';groupReviewLetter='';clearWheel();render(true)}
$('newgame').onclick=()=>{if(s.phase!=='ended'&&(s.used.length||busy())&&!confirm('Start a new game and clear scores, letters and answer sheets?'))return;reset()};$('playAgain').onclick=reset;
$('undo').onclick=()=>{if(busy()||!s.used.length||!confirm('Restore the last letter and remove its round points and typed answers?'))return;token++;cancelSound();const l=s.used.pop();delete s.scores[l];delete s.soloRounds[l];delete s.groupRounds[l];groupSheetKey='';soloRenderKey='';soloReviewLetter='';s.letter=s.used.at(-1)||'';s.scoreRound=s.letter;s.phase=s.used.length?'done':'ready';s.left=s.duration;s.roundTotal=s.duration;s.deadline=0;s.pausedMs=s.duration*1000;clearWheel();render(true)};
$('replay').onclick=()=>{unlockAudio();say('Your letter is '+s.letter)};
$('mute').onclick=()=>{s.muted=!s.muted;if(s.muted){cancelSound();text('soundStatus','Sound muted.')}else{unlockAudio();text('soundStatus','Sound enabled.')}render()};
$('testSound').onclick=()=>{s.muted=false;nativeFailed=false;nativePrimed=false;unlockAudio();render();text('soundStatus','Playing sound test…');say('Sound is working!');wheelClick(true);tone(700,.1,.06);if(!s.voiceVolume)text('soundStatus','Voice volume is zero. Turn it up in settings to hear announcements.')};
$('full').onclick=()=>{if(document.fullscreenElement)document.exitFullscreen();else if(document.documentElement.requestFullscreen)document.documentElement.requestFullscreen().catch(()=>{});else{text('soundStatus','Full screen is not supported. Use Presentation mode or the installed app.')}};
$('presentation').onclick=()=>{const on=document.body.classList.toggle('presentation');$('presentation').setAttribute('aria-pressed',String(on));text('presentation',on?'Exit presentation':'Presentation')};
$('scoreRound').onchange=e=>{s.scoreRound=e.target.value;renderScores(true);save()};
$('allLetters').onclick=()=>{if(!locked()){s.excluded=[];draw();render(true)}};
$('scoring').onchange=e=>{if(locked())return;s.scoring=e.target.checked;render(true)};
$('scoreMode').onchange=e=>{if(locked())return;s.scoreMode=e.target.value;render(true)};
function parseLines(value,max){return [...new Map(value.split(/[\n,]+/).map(x=>x.trim().slice(0,60)).filter(Boolean).map(x=>[x.toLowerCase(),x])).values()].slice(0,max)}
$('applyNames').onclick=()=>{if(locked())return;const names=parseLines($('names').value,20);if(!names.length){alert('Enter at least one name.');return}s.names=names;s.scores={};$('names').value=names.join('\n');render(true)};
$('categoriesOn').onchange=e=>{if(locked())return;s.categoriesOn=e.target.checked;render(true)};
$('applyCats').onclick=()=>{if(locked())return;const list=parseLines($('categories').value,20);if(!list.length){alert('Enter at least one category.');return}s.categories=list;$('categories').value=list.join('\n');render(true)};
$('resetCats').onclick=()=>{if(locked())return;s.categories=[...defaultCategories];$('categories').value=s.categories.join('\n');render(true)};
$('modeGroup').onclick=()=>changeMode('group');$('modeSolo').onclick=()=>changeMode('solo');
$('botDifficulty').onchange=e=>{if(!locked()){s.botDifficulty=e.target.value;save();renderSolo(true)}};
$('soloLimit').onchange=e=>{if(!locked()){s.soloLimit=Number(e.target.value);save();render(true)}};
$('soloSubmit').onclick=()=>{if(s.phase==='running'){unlockAudio();finish()}};
$('soloReviewRound').onchange=e=>{soloReviewLetter=e.target.value;renderSolo(true)};
if(!s.groupRounds||typeof s.groupRounds!=='object'||Array.isArray(s.groupRounds))s.groupRounds={};
if(!isSolo()&&s.letter&&s.used.includes(s.letter)){
 if(busy()&&s.groupSheetOn&&!groupRound())createGroupRound(s.letter);
 if(['done','ended'].includes(s.phase))settleGroupRound()
}
$('digitalSheet').onchange=e=>{s.groupSheetOn=e.target.checked;if(s.groupSheetOn&&busy()&&s.letter)createGroupRound(s.letter);groupSheetKey='';render(true)};
$('openSheet').onclick=openAnswerSheet;
$('hostLetter').onchange=startHostLetter;
$('wrongHostLetter').onclick=undoHostLetter;
$('sheetReviewRound').onchange=e=>{groupReviewLetter=e.target.value;groupSheetKey='';renderGroupSheet()};
$('sheetStop').onclick=()=>{if(s.phase==='running'){unlockAudio();finish()}};
if(!s.soloRounds||typeof s.soloRounds!=='object')s.soloRounds={};
if(isSolo()&&s.letter&&s.used.includes(s.letter)){if(!soloRound())createSoloRound(s.letter);if(['done','ended'].includes(s.phase)&&!soloRound()?.settled)settleSolo(s.roundTotal)}
refreshVoiceOptions();
if('speechSynthesis' in window){try{speechSynthesis.addEventListener('voiceschanged',refreshVoiceOptions)}catch(e){}}
$('voiceChoice').onchange=e=>{s.voiceChoice=e.target.value;nativeFailed=false;nativePrimed=false;save();audioStatus('Voice selection saved. Tap Test sound to preview.')};
$('voiceRate').value=s.voiceRate;text('voiceRateLabel',Number(s.voiceRate).toFixed(2)+'×');
$('voiceRate').oninput=e=>{s.voiceRate=Number(e.target.value);text('voiceRateLabel',s.voiceRate.toFixed(2)+'×');save()};
for(const id of ['voiceVolume','effectsVolume']){$(id).value=s[id];text(id==='voiceVolume'?'voicePct':'effectsPct',s[id]+'%');$(id).oninput=e=>{s[id]=Number(e.target.value);updateVolumes();text(id==='voiceVolume'?'voicePct':'effectsPct',s[id]+'%');save()}}
for(const id of ['warnings','beeps','celebrate','awake','scoring','categoriesOn'])$(id).checked=s[id];
for(const id of ['warnings','beeps','celebrate','awake'])$(id).onchange=e=>{s[id]=e.target.checked;save();updateWake()};
$('scoreMode').value=s.scoreMode;$('names').value=s.names.join('\n');$('categories').value=s.categories.join('\n');$('duration').value=s.duration;
document.addEventListener('visibilitychange',()=>{updateWake();if(document.visibilityState==='visible'&&s.phase==='running'&&Date.now()>=s.deadline)finish()});
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;$('install').hidden=false});$('install').onclick=async()=>{if(installEvent){await installEvent.prompt();installEvent=null;$('install').hidden=true}};
draw();render(true);if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js').then(r=>r.update()).catch(()=>{});
