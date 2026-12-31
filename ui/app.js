const call=window.__TAURI__.core.invoke;
const mix={api:(path,method)=>call('api',{path,method}),connect:token=>call('connect',{token}),hasToken:()=>call('has_token'),
  logout:()=>call('logout'),presence:a=>call('presence',{id:cfg.discordId.trim(),a}),onToggle:f=>window.__TAURI__.event.listen('toggle',f)};
let cfg={songid:false,continuous:false,discordId:'',discord:true,button:true,tray:true,autostart:false,hidden:false,autoplay:true};
try{Object.assign(cfg,JSON.parse(localStorage.cfg))}catch{}
const apply=()=>call('options',{tray:cfg.tray,autostart:cfg.autostart,hidden:cfg.hidden});
const $=s=>document.querySelector(s);
let upNext=(()=>{try{return JSON.parse(localStorage.queue)||[]}catch{return []}})();
let me=null,widget=null,shows=[],queue=[],index=0,starting=false;

function el(tag,text,onclick){const e=document.createElement(tag);if(text)e.textContent=text;if(onclick)e.onclick=onclick;return e}

let feed={},seen=new Set();
function load(path,heading){
  document.querySelectorAll('nav .on').forEach(b=>b.classList.remove('on'));$('#dial').hidden=!path.startsWith('/discover/');
  feed={path,offset:0,busy:false,done:false};shows=[];seen=new Set();
  $('#heading').textContent=heading;$('#list').replaceChildren();$('#profile').replaceChildren();$('main').scrollTop=0;more();
}
async function more(){
  const f=feed;if(f.busy||f.done)return;
  if(f.path==='songs'){
    f.done=true;const items=read('songs');
    $('#status').textContent=items.length?'':'No songs identified yet.';
    $('#list').replaceChildren(...items.map(x=>{
      const row=el('article');row.className='row';
      row.append(el('b',x.song),el('br'),el('small','Heard on '),link(x.show.name,()=>{queue=[x.show];play(0)}),
        el('small',' by '),link(x.show.user.name,()=>profile(x.show.user.username)),el('small',' · '+new Date(x.at).toLocaleString()));
      return row;
    }));
    return;
  }
  f.busy=true;$('#status').textContent='Loading…';
  try{
    let r=f.path==='later'?{data:saved()}:f.path==='queue'?{data:upNext}:f.path==='recent'?{data:read('recent')}:await mix.api(f.next||f.path+(f.path.includes('?')?'&':'?')+'limit=40&offset=0');
    if(f!==feed)return;
    f.next=r.paging?.next?.replace('https://api.mixcloud.com','');f.done=!r.data.length||!f.next;
    const list=shows;
    for(const s of r.data){
      if(!s.pictures||seen.has(s.key))continue;
      if(!s.user){
        if(!s.username)continue;
        seen.add(s.key);
        const c=el('article'),pic=el('img',null,()=>profile(s.username));
        pic.src=s.pictures.large;pic.alt='Open '+s.name;pic.tabIndex=0;pic.onkeydown=e=>{if(e.key==='Enter')pic.click()};
        c.append(pic,link(s.name,()=>profile(s.username)));$('#list').append(c);continue;
      }
      seen.add(s.key);const i=list.push(s)-1;
      const card=el('article'),img=el('img',null,()=>{queue=list;play(i)});
      img.src=s.pictures.large;img.alt='Play '+s.name;img.tabIndex=0;
      img.onkeydown=e=>{if(e.key==='Enter')img.click()};
      card.append(img,el('p',s.name),link(s.user.name,()=>profile(s.user.username)),el('br'),icon('info','Info',()=>info(s)),' ',
        action('Favourite','favorite',s),' ',action('Listen later','listen-later',s),' ',
        ...(f.path==='queue'?[icon('remove','Remove from queue',()=>{setQueue(upNext.filter(x=>x.key!==s.key));card.remove()})]
          :[icon('next','Play next',()=>enqueue(s,true)),' ',icon('queue','Add to queue',()=>enqueue(s,false))]));
      $('#list').append(card);
    }
    $('#status').textContent=seen.size||!f.done?'':'Nothing here yet.';
    f.busy=false;watch.unobserve($('#more'));watch.observe($('#more'));
  }catch(e){f.busy=false;if(f===feed){$('#status').textContent=String(e)+' Scroll to try again.'}}
}
const watch=new IntersectionObserver(e=>{if(e[0].isIntersecting&&feed.path)more()},{root:$('main'),rootMargin:'400px'});
watch.observe($('#more'));
$('main').addEventListener('wheel',()=>{const m=$('main');if(m.scrollTop+m.clientHeight>m.scrollHeight-400)more()},{passive:true});
const laterKey=()=>'later:'+me?.username;
const saved=()=>{try{return JSON.parse(localStorage[laterKey()])}catch{return []}};
function toast(text){const t=$('#toast');t.textContent=text;t.hidden=false;clearTimeout(t.timer);t.timer=setTimeout(()=>t.hidden=true,5000)}
const ICONS={info:'M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v5M12 7.5v.5',
  heart:'M12 20S4 15 4 9.5A4 4 0 0112 7a4 4 0 018 2.500C20 15 12 20 12 20z',
  later:'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2',next:'M5 5l9 7-9 7zM18 5v14',
  follow:'M10 11a4 4 0 100-8 4 4 0 000 8zM3 21c0-4 3-6 7-6s7 2 7 6M19 7v6M16 10h6',
  link:'M10 14a4 4 0 006 0l3-3a4 4 0 00-6-6l-1 1M14 10a4 4 0 00-6 0l-3 3a4 4 0 006 6l1-1',
  history:'M4 12a8 8 0 108-8 8 8 0 00-6 3M5 3v5h5M12 8v4l3 2',
  queue:'M4 6h12M4 12h12M4 18h7M18 15v6M15 18h6',remove:'M6 6l12 12M18 6L6 18'};
function icon(name,label,fn){
  const b=el('button',null,fn);b.className='ico';b.title=label;b.setAttribute('aria-label',label);
  b.innerHTML=`<svg viewBox="0 0 24 24"><path d="${ICONS[name]}"/></svg>`;return b;
}
function action(label,verb,show){
  const later=verb==='listen-later';
  let on=later&&!!me&&saved().some(x=>x.key===show.key);
  const paint=()=>{btn.classList.toggle('on',on);btn.title=on?(later?'Remove from Listen Later':'Favourited'):label;btn.setAttribute('aria-label',btn.title)};
  const btn=icon(later?'later':'heart',label,async()=>{
    if(!me)return $('#setup').showModal();
    btn.disabled=true;
    try{
      const r=await mix.api(show.key+verb+'/',later&&on?'DELETE':'POST');
      if(r.result?.success===false)throw r.result.message;
      if(later){
        const rest=saved().filter(x=>x.key!==show.key);on=!on;
        localStorage[laterKey()]=JSON.stringify(on?[show,...rest]:rest);
        toast(on?'Added to Listen Later':'Removed from Listen Later');
      }else{on=true;toast('Added to favourites')}
      paint();
    }catch(e){toast('Mixcloud refused: '+e)}
    btn.disabled=false;
  });
  paint();return btn;
}

async function presence(){
  const s=queue[index],pos=await widget.getPosition(),dur=await widget.getDuration();
  const start=Date.now()-pos*1000;
  if(cfg.discord)mix.presence({song,button:cfg.button,title:s.name,dj:s.user.name,url:s.url,art:s.pictures.large,start:Math.round(start),end:Math.round(start+dur*1000)});
}
async function play(i,hold){
  localStorage.last=JSON.stringify(queue[i]);
  if(starting)return;
  index=i;const key=queue[i].key;
  playerButtons(queue[i]);showSong('');
  setQueue(upNext.filter(x=>x.key!==key));
  localStorage.recent=JSON.stringify([queue[i],...read('recent').filter(x=>x.key!==key)].slice(0,100));$('#idle').hidden=true;
  if(widget){await widget.load(key,true);return}
  starting=true;
  const frame=$('#player');frame.hidden=false;
  frame.src='https://www.mixcloud.com/widget/iframe/?hide_cover=1&feed='+encodeURIComponent(key);
  const w=Mixcloud.PlayerWidget(frame);
  await w.ready;widget=w;starting=false;
  let last=-1,at=[0,0];
  const tip=on=>{const s=queue[index];call('np',{v:{on,title:s.name,dj:s.user.name,song,pos:at[0],dur:at[1]}})};
  w.events.play.on(()=>{playing=true;listenFor(15);presence();tip(true)});
  w.events.pause.on(()=>playing=false);
  w.events.ended.on(()=>playing=false);
  w.events.pause.on(()=>tip(false));w.events.ended.on(()=>tip(false));
  w.events.progress.on((p,d)=>{at=[p,d];if(Math.floor(p)!==last){last=Math.floor(p);tip(playing)}});
  w.events.pause.on(()=>mix.presence(null));
  w.events.ended.on(()=>{mix.presence(null);if(cfg.autoplay||upNext.length)next()});
  if(!hold)w.play();
}
mix.onToggle(()=>widget&&widget.togglePlay());

const genres=['afrobeats','ambient','bass:bass & club music','blues','chillout','classical','country','dancehall','disco','drum-and-bass:drum and bass',
  'dub','dubstep','edm','folk','funk','uk-garage:garage (ukg)','hardcore','hip-hop:hip hop','house','jazz','jungle','metal','pop','punk','rnb:r&b',
  'reggae','reggaeton','rock','soul','techno','trance'];
let genre='house',sort='popular';
function openGenre(g){
  genre=g;
  document.querySelectorAll('#dial [data-g]').forEach(b=>b.classList.toggle('on',b.dataset.g===g));
  load(`/discover/${g}/${sort}/`,g.replaceAll('-',' ')+' · '+sort);
}
$('#dial').append(...['popular','latest'].map(v=>{const b=el('button',v,()=>{sort=v;
  document.querySelectorAll('.sort').forEach(x=>x.classList.toggle('on',x===b));openGenre(genre)});
  b.className='sort'+(v===sort?' on':'');return b}),
  ...genres.map(x=>{const [g,label=x.split(':')[0]]=x.split(':');const b=el('button',label,()=>openGenre(g));b.dataset.g=g;return b}));
const other=el('input');other.placeholder='Other genre…';other.setAttribute('aria-label','Other genre');
other.onkeydown=e=>{const g=other.value.trim().toLowerCase().replace(/[^a-z0-9]+/g,'-');if(e.key==='Enter'&&g)openGenre(g)};
$('#dial').append(other);
$('#genres').onclick=()=>openGenre(genre);
const mark=b=>{if(b&&!$('#setup').open)b.classList.add('on')};
$('nav').addEventListener('click',e=>mark(e.target.closest('button')));
document.querySelectorAll('[data-p]').forEach(b=>b.onclick=()=>load(b.dataset.p,b.textContent));
document.querySelectorAll('[data-me]').forEach(b=>b.onclick=()=>
  me?load(b.dataset.me==='listen-later'?'later':`/${me.username}/${b.dataset.me}/`,b.textContent):$('#setup').showModal());
$('#search').onsubmit=e=>{e.preventDefault();load('/search/?type=cloudcast&q='+encodeURIComponent($('#q').value),'Results')};

function signedIn(user){me=user;$('#account').textContent=user?'Log out '+user.name:'Connect account'}
$('#account').onclick=async()=>{if(me){await mix.logout();signedIn(null)}else $('#setup').showModal()};
$('#close').onclick=()=>$('#setup').close();
$('#save').onclick=async()=>{
  try{signedIn(await mix.connect($('#token').value));$('#token').value='';$('#setup').close()}
  catch(e){$('#err').textContent='Could not connect. Check the token and try again. '+String(e)}
};
(async()=>{
  apply();
  load('/search/?type=cloudcast&q=mix','Home');mark($('nav button'));
  if(await mix.hasToken())try{signedIn(await mix.api('/me/'))}catch(e){$('#status').textContent='Reconnect your account: '+String(e)}
})();
$('#dev').onclick=e=>{e.preventDefault();call('open_setup')};
$('#gear').onclick=()=>$('#settings').showModal();
document.querySelectorAll('[data-s]').forEach(i=>{
  const k=i.dataset.s,p=i.type==='checkbox'?'checked':'value';i[p]=cfg[k];
  i.onchange=()=>{cfg[k]=i[p];localStorage.cfg=JSON.stringify(cfg);apply();
    if(k==='songid'||k==='continuous'){showSong('');listenFor(10)}
    if(k==='discord'&&!cfg.discord)mix.presence(null)}});

function link(text,fn){const b=el('button',text,fn);b.className='link';return b}
function clock(s){s=Math.max(0,Math.floor(s));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')}
async function info(s){
  const box=$('#body');box.replaceChildren(el('h2',s.name),link(s.user.name,()=>{$('#info').close();profile(s.user.username)}));
  $('#info').showModal();const wait=el('p','Loading…');box.append(wait);
  const [d,c]=await Promise.allSettled([mix.api(s.key),mix.api(s.key+'comments/')]);
  if(!wait.isConnected)return;wait.remove();
  const add=(title,lines,empty)=>{box.append(el('h3',title));for(const t of lines.length?lines:[empty]){const p=el('p',t);p.className='pre';box.append(p)}};
  const show=d.value||{};
  if(show.created_time){const up=el('small','Uploaded '+new Date(show.created_time).toLocaleDateString(undefined,{day:'numeric',month:'long',year:'numeric'}));up.style.display='block';box.append(up)}
  add('Description',show.description?[show.description]:[],'No description.');
  add('Tracklist',(show.sections||[]).map(x=>x.track?`${x.track.artist?.name||''} – ${x.track.name}`:x.chapter).filter(Boolean),'Mixcloud didn’t share a tracklist for this show.');
  add('Comments',(c.value?.data||[]).map(x=>`${x.user?.name||'Someone'}: ${x.comment}`),c.status==='rejected'?'Comments couldn’t be loaded.':'No comments yet.');
}
async function profile(name){
  load(`/${name}/cloudcasts/`,name);const f=feed;
  try{
    const u=await mix.api(`/${name}/`);if(f!==feed)return;
    $('#heading').textContent=u.name;
    const img=el('img');img.src=u.pictures.large;img.alt='';
    const follow=el('button','Follow',async()=>{if(!me)return $('#setup').showModal();
      try{await mix.api(u.key+'follow/','POST');follow.textContent='Following'}catch(e){$('#status').textContent=String(e)}});
    const bio=el('p',u.biog);bio.className='pre';
    if(u.following)follow.textContent='Following';
    $('#profile').replaceChildren(img,el('p',`${u.follower_count??0} followers · ${u.cloudcast_count??0} uploads`),follow,bio);
  }catch(e){$('#status').textContent=String(e)}
}
call('version').then(v=>$('#ver').textContent=v);
$('#check').onclick=async()=>{const t=$('#upstat');t.textContent='Checking…';
  try{const n=await call('check');t.textContent=n?`Version ${n} is available`:'You’re up to date';$('#upd').hidden=!n}catch(e){t.textContent=String(e)}};
$('#upd').onclick=async()=>{$('#upstat').textContent='Downloading…';try{await call('update')}catch(e){$('#upstat').textContent=String(e)}};

function read(k){try{return JSON.parse(localStorage[k])||[]}catch{return []}}
function setQueue(list){upNext=list;localStorage.queue=JSON.stringify(list)}
function enqueue(s,first){
  if(!queue.length){queue=[s];return play(0)}
  const rest=upNext.filter(x=>x.key!==s.key);setQueue(first?[s,...rest]:[...rest,s]);
  toast(first?'Playing next':'Added to queue');
}
function next(){
  if(upNext.length){queue=[...queue.slice(0,index+1),upNext[0],...queue.slice(index+1)];play(index+1)}
  else if(index+1<queue.length)play(index+1);
}
window.__TAURI__.event.listen('next',next);
window.__TAURI__.event.listen('prev',()=>{if(index>0)play(index-1)});

function playerButtons(s){
  const follow=icon('follow','Follow '+s.user.name,async()=>{
    if(!me)return $('#setup').showModal();
    try{const r=await mix.api(`/${s.user.username}/follow/`,'POST');if(r.result?.success===false)throw r.result.message;
      follow.classList.add('on');toast('Following '+s.user.name)}catch(e){toast('Mixcloud refused: '+e)}
  });
  const copy=icon('link','Copy link',async()=>{try{await navigator.clipboard.writeText(s.url);toast('Link copied')}catch{toast('Couldn’t copy the link')}});
  $('#np').replaceChildren(action('Favourite','favorite',s),follow,copy);
}

var song='',playing=false,idTimer,idBusy=false;
function showSong(name,note){
  song=name;const s=queue[index];
  if(name&&s){
    const show={key:s.key,name:s.name,url:s.url,user:s.user,pictures:s.pictures};
    localStorage.songs=JSON.stringify([{song:name,show,at:Date.now()},...read('songs').filter(x=>x.song!==name||x.show.key!==s.key)].slice(0,500));
  }$('#lcd').hidden=!cfg.songid;
  $('#lmix').textContent=s?s.name:'NO DISC';
  roll($('#lsong'),name||note||(s?(cfg.continuous?'Listening…':'Press ID to identify'):'Pick a show'));
}
async function runId(manual){
  if(!playing||idBusy){if(manual&&!playing)showSong(song,'Play a show first');return listenFor(10)}
  clearTimeout(idTimer);idBusy=true;$('#idnow').disabled=true;$('#idnow').textContent='…';
  if(manual)showSong('','Listening…');
  const key=queue[index].key;let wait=20;
  try{const found=await call('identify');
    if(cfg.songid&&queue[index].key===key){
      if(found){if(found!==song){showSong(found);presence()}}else if(manual||!song)showSong('','No match yet')}
  }catch(e){const limited=String(e).includes('429');if(limited)wait=300;
    showSong(song,limited?'Shazam is rate-limiting. Pausing for 5 minutes.':String(e))}
  idBusy=false;$('#idnow').disabled=false;$('#idnow').textContent='ID';listenFor(wait);
}
function listenFor(seconds){
  clearTimeout(idTimer);if(cfg.songid&&cfg.continuous)idTimer=setTimeout(()=>runId(false),seconds*1000);
}
$('#idnow').onclick=()=>runId(true);
showSong('');

// Reload the last mix, paused
try{queue=[JSON.parse(localStorage.last)];play(0,true)}catch{}

$('#lcd').append(icon('history','Song history',()=>load('songs','Song history')));

function roll(box,text){
  if(box.dataset.text!==text){box.dataset.text=text;const i=document.createElement('i');i.textContent=text;box.replaceChildren(i)}
  const i=box.firstChild,over=i.scrollWidth-box.clientWidth;
  if(over>0){box.style.setProperty('--over',-over+'px');box.style.setProperty('--time',4+over/25+'s')}
  i.classList.toggle('roll',over>0);
}
