const call=window.__TAURI__.core.invoke;
const mix={api:(path,method)=>call('api',{path,method}),connect:token=>call('connect',{token}),hasToken:()=>call('has_token'),
  logout:()=>call('logout'),presence:a=>call('presence',{id:cfg.discordId.trim(),a}),onToggle:f=>window.__TAURI__.event.listen('toggle',f)};
let cfg={discordId:'',discord:true,button:true,tray:true,autostart:false,hidden:false,autoplay:true};
try{Object.assign(cfg,JSON.parse(localStorage.cfg))}catch{}
const apply=()=>call('options',{tray:cfg.tray,autostart:cfg.autostart,hidden:cfg.hidden});
const $=s=>document.querySelector(s);
let upNext=(()=>{try{return JSON.parse(localStorage.queue)||[]}catch{return []}})();
let me=null,widget=null,shows=[],queue=[],index=0,starting=false;

function el(tag,text,onclick){const e=document.createElement(tag);if(text)e.textContent=text;if(onclick)e.onclick=onclick;return e}

let feed={},seen=new Set();
function load(path,heading){
  feed={path,offset:0,busy:false,done:false};shows=[];seen=new Set();
  $('#heading').textContent=heading;$('#list').replaceChildren();$('#profile').replaceChildren();$('main').scrollTop=0;more();
}
async function more(){
  const f=feed;if(f.busy||f.done)return;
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
      card.append(img,el('p',s.name),link(s.user.name,()=>profile(s.user.username)),el('br'),el('button','Info',()=>info(s)),' ',
        action('Favourite','favorite',s),' ',action('Listen later','listen-later',s),' ',
        ...(f.path==='queue'?[el('button','Remove from queue',()=>{setQueue(upNext.filter(x=>x.key!==s.key));card.remove()})]
          :[el('button','Play next',()=>enqueue(s,true)),' ',el('button','Add to queue',()=>enqueue(s,false))]));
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
function action(label,verb,show){
  const later=verb==='listen-later';
  let on=later&&!!me&&saved().some(x=>x.key===show.key);
  const text=()=>on?'✓ Saved (remove)':label;
  const btn=el('button',text(),async()=>{
    if(!me)return $('#setup').showModal();
    btn.disabled=true;btn.textContent='Working…';
    try{
      const r=await mix.api(show.key+verb+'/',on?'DELETE':'POST');
      if(r.result?.success===false)throw r.result.message;
      if(later){
        const rest=saved().filter(x=>x.key!==show.key);on=!on;
        localStorage[laterKey()]=JSON.stringify(on?[show,...rest]:rest);
        toast(on?'Added to Listen Later':'Removed from Listen Later');
        btn.textContent=text();
      }else{btn.textContent='✓ Favourited';toast('Added to favourites')}
    }catch(e){btn.textContent=text();toast('Mixcloud refused: '+e)}
    btn.disabled=false;
  });
  return btn;
}

async function presence(){
  const s=queue[index],pos=await widget.getPosition(),dur=await widget.getDuration();
  const start=Date.now()-pos*1000;
  if(cfg.discord)mix.presence({button:cfg.button,title:s.name,dj:s.user.name,url:s.url,art:s.pictures.large,start:Math.round(start),end:Math.round(start+dur*1000)});
}
async function play(i){
  if(starting)return;
  index=i;const key=queue[i].key;
  setQueue(upNext.filter(x=>x.key!==key));
  localStorage.recent=JSON.stringify([queue[i],...read('recent').filter(x=>x.key!==key)].slice(0,100));$('#idle').hidden=true;
  if(widget){await widget.load(key,true);return}
  starting=true;
  const frame=$('#player');frame.hidden=false;
  frame.src='https://www.mixcloud.com/widget/iframe/?hide_cover=1&feed='+encodeURIComponent(key);
  const w=Mixcloud.PlayerWidget(frame);
  await w.ready;widget=w;starting=false;
  let last=-1,at=[0,0];
  const tip=on=>{const s=queue[index];call('np',{v:{on,title:s.name,dj:s.user.name,pos:at[0],dur:at[1]}})};
  w.events.play.on(()=>{presence();tip(true)});
  w.events.pause.on(()=>tip(false));w.events.ended.on(()=>tip(false));
  w.events.progress.on((p,d)=>{at=[p,d];if(Math.floor(p)!==last){last=Math.floor(p);tip(true)}});
  w.events.pause.on(()=>mix.presence(null));
  w.events.ended.on(()=>{mix.presence(null);if(cfg.autoplay||upNext.length)next()});
  w.play();
}
mix.onToggle(()=>widget&&widget.togglePlay());

const genres=['house','techno','drum-bass','hip-hop','jazz','funk','soul','ambient','reggae','disco'];
$('#dial').append(...genres.map(g=>{const b=el('button',g.replace('-',' & '),()=>{
  document.querySelector('#dial .on')?.classList.remove('on');b.classList.add('on');
  load(`/search/?type=cloudcast&q=${g}`,b.textContent)});return b}));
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
  load('/search/?type=cloudcast&q=mix','Home');
  if(await mix.hasToken())try{signedIn(await mix.api('/me/'))}catch(e){$('#status').textContent='Reconnect your account: '+String(e)}
})();
$('#dev').onclick=e=>{e.preventDefault();call('open_setup')};
$('#gear').onclick=()=>$('#settings').showModal();
document.querySelectorAll('[data-s]').forEach(i=>{
  const k=i.dataset.s,p=i.type==='checkbox'?'checked':'value';i[p]=cfg[k];
  i.onchange=()=>{cfg[k]=i[p];localStorage.cfg=JSON.stringify(cfg);apply();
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
    $('#profile').replaceChildren(img,el('p',`${u.follower_count??0} followers · ${u.cloudcast_count??0} shows`),follow,bio);
  }catch(e){$('#status').textContent=String(e)}
}
call('version').then(v=>$('#ver').textContent=v);
$('#check').onclick=async()=>{const t=$('#ver');t.textContent='Checking…';
  try{const n=await call('check');t.textContent=n?`Build ${n} is available`:'You’re up to date';$('#upd').hidden=!n}catch(e){t.textContent=String(e)}};
$('#upd').onclick=async()=>{$('#ver').textContent='Downloading…';try{await call('update')}catch(e){$('#ver').textContent=String(e)}};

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
