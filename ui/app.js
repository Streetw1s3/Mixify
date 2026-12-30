const call=window.__TAURI__.core.invoke;
const mix={api:(path,method)=>call('api',{path,method}),connect:token=>call('connect',{token}),hasToken:()=>call('has_token'),
  logout:()=>call('logout'),presence:a=>call('presence',{a}),onToggle:f=>window.__TAURI__.event.listen('toggle',f)};
let cfg={discord:true,button:true,tray:true,autostart:false,hidden:false,autoplay:true,home:'/popular/hot/'};
try{Object.assign(cfg,JSON.parse(localStorage.cfg))}catch{}
const apply=()=>call('options',{tray:cfg.tray,autostart:cfg.autostart,hidden:cfg.hidden});
const $=s=>document.querySelector(s);
let me=null,widget=null,shows=[],queue=[],index=0,starting=false;

function el(tag,text,onclick){const e=document.createElement(tag);if(text)e.textContent=text;if(onclick)e.onclick=onclick;return e}

let feed={},seen=new Set();
function load(path,heading){
  feed={path,offset:0,busy:false,done:false};shows=[];seen=new Set();
  $('#heading').textContent=heading;$('#list').replaceChildren();$('main').scrollTop=0;more();
}
async function more(){
  const f=feed;if(f.busy||f.done)return;
  f.busy=true;$('#status').textContent='Tuning in…';
  try{
    const r=await mix.api(f.path+(f.path.includes('?')?'&':'?')+'limit=40&offset='+f.offset);
    if(f!==feed)return;
    f.offset+=40;f.done=!r.data.length||!r.paging?.next;
    const list=shows;
    for(const s of r.data){
      if(!s.user||!s.pictures||seen.has(s.key))continue;
      seen.add(s.key);const i=list.push(s)-1;
      const card=el('article'),img=el('img',null,()=>{queue=list;play(i)});
      img.src=s.pictures.large;img.alt='Play '+s.name;img.tabIndex=0;
      img.onkeydown=e=>{if(e.key==='Enter')img.click()};
      card.append(img,el('p',s.name),el('small',s.user.name),el('br'),
        action('Favourite','favorite',s),' ',action('Listen later','listen-later',s));
      $('#list').append(card);
    }
    $('#status').textContent=list.length||!f.done?'':'Nothing here yet. Try another station.';
    f.busy=false;watch.unobserve($('#more'));watch.observe($('#more'));
  }catch(e){f.busy=false;if(f===feed){$('#status').textContent=String(e)+' Scroll to try again.'}}
}
const watch=new IntersectionObserver(e=>{if(e[0].isIntersecting&&feed.path)more()},{root:$('main'),rootMargin:'400px'});
watch.observe($('#more'));
$('main').addEventListener('wheel',()=>{const m=$('main');if(m.scrollTop+m.clientHeight>m.scrollHeight-400)more()},{passive:true});
function action(label,verb,show){
  const b=el('button',label,async()=>{
    if(!me)return $('#setup').showModal();
    try{await mix.api(show.key+verb+'/','POST');b.textContent='Added'}catch(e){$('#status').textContent=String(e)}
  });
  return b;
}

async function presence(){
  const s=queue[index],pos=await widget.getPosition(),dur=await widget.getDuration();
  const start=Date.now()-pos*1000;
  if(cfg.discord)mix.presence({button:cfg.button,title:s.name,dj:s.user.name,url:s.url,art:s.pictures.large,start:Math.round(start),end:Math.round(start+dur*1000)});
}
async function play(i){
  if(starting)return;
  index=i;const key=queue[i].key;$('#idle').hidden=true;
  if(widget){await widget.load(key,true);return}
  starting=true;
  const frame=$('#player');frame.hidden=false;
  frame.src='https://www.mixcloud.com/widget/iframe/?hide_cover=1&feed='+encodeURIComponent(key);
  const w=Mixcloud.PlayerWidget(frame);
  await w.ready;widget=w;starting=false;
  w.events.play.on(presence);
  w.events.pause.on(()=>mix.presence(null));
  w.events.ended.on(()=>{mix.presence(null);if(cfg.autoplay&&index+1<queue.length)play(index+1)});
  w.play();
}
mix.onToggle(()=>widget&&widget.togglePlay());

const genres=['house','techno','drum-bass','hip-hop','jazz','funk','soul','ambient','reggae','disco'];
$('#dial').append(...genres.map(g=>{const b=el('button',g.replace('-',' & '),()=>{
  document.querySelector('#dial .on')?.classList.remove('on');b.classList.add('on');
  load(`/search/?type=cloudcast&q=${g}`,b.textContent)});return b}));
document.querySelectorAll('[data-p]').forEach(b=>b.onclick=()=>load(b.dataset.p,b.textContent));
document.querySelectorAll('[data-me]').forEach(b=>b.onclick=()=>
  me?load(`/${me.username}/${b.dataset.me}/`,b.textContent):$('#setup').showModal());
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
  load(cfg.home,$(`[data-p="${cfg.home}"]`)?.textContent||'Popular');
  if(await mix.hasToken())try{signedIn(await mix.api('/me/'))}catch(e){$('#status').textContent='Reconnect your account: '+String(e)}
})();
$('#dev').onclick=e=>{e.preventDefault();call('open_setup')};
$('#gear').onclick=()=>$('#settings').showModal();
document.querySelectorAll('[data-s]').forEach(i=>{
  const k=i.dataset.s,p=i.type==='checkbox'?'checked':'value';i[p]=cfg[k];
  i.onchange=()=>{cfg[k]=i[p];localStorage.cfg=JSON.stringify(cfg);apply();
    if(k==='discord'&&!cfg.discord)mix.presence(null)}});
