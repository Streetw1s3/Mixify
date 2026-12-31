#![windows_subsystem="windows"]
mod songrec;
mod identify;
use discord_rich_presence::{activity::*,DiscordIpc,DiscordIpcClient};
use serde_json::Value;
use std::io::Read;
use std::sync::{Mutex,atomic::{AtomicBool,Ordering::SeqCst}};
use tauri::{Manager,State,AppHandle,Emitter,menu::{Menu,MenuItem},tray::*};
use tauri_plugin_autostart::ManagerExt;

struct App{tray_close:AtomicBool,discord:Mutex<Option<(String,DiscordIpcClient)>>}

fn entry()->Result<keyring::Entry,String>{keyring::Entry::new("Mixify","token").map_err(|e|e.to_string())}
fn call(path:&str,method:&str,token:Option<String>)->Result<Value,String>{
    if !path.starts_with('/'){return Err("Blocked address".into())}
    let mut r=ureq::request(method,&format!("https://api.mixcloud.com{path}"));
    if let Some(t)=token{r=r.set("Authorization",&format!("Bearer {t}"))}
    let sent=if method=="POST"{r.send_bytes(&[])}else{r.call()};
    match sent{
        Ok(x)=>x.into_json().map_err(|e|e.to_string()),
        Err(ureq::Error::Status(c,x))=>Err(x.into_json::<Value>().ok().and_then(|v|v["error"]["message"].as_str().map(String::from)).unwrap_or(format!("Mixcloud error {c}"))),
        Err(e)=>Err(e.to_string())
    }
}
#[tauri::command(async)]
fn api(path:String,method:Option<String>)->Result<Value,String>{
    call(&path,method.as_deref().unwrap_or("GET"),entry()?.get_password().ok())
}
#[tauri::command(async)]
fn connect(token:String)->Result<Value,String>{
    let t=token.trim().to_string();
    let me=call("/me/","GET",Some(t.clone()))?;
    entry()?.set_password(&t).map_err(|e|e.to_string())?;Ok(me)
}
const REPO:Option<&str>=option_env!("GITHUB_REPOSITORY");
fn build()->u64{option_env!("GITHUB_RUN_NUMBER").and_then(|n|n.parse().ok()).unwrap_or(0)}
// Version counts up in tenths from 0.4.0: run 9 is 0.4.9, run 10 is 0.5.0
fn name(n:u64)->String{format!("{}.{}.{}",n/100,n/10%10,n%10)}
fn latest()->Result<(u64,String),String>{
    let repo=REPO.ok_or("Updates only work in GitHub builds")?;
    let v:Value=ureq::get(&format!("https://api.github.com/repos/{repo}/releases/latest")).set("User-Agent","Mixify")
        .call().map_err(|e|e.to_string())?.into_json().map_err(|e|e.to_string())?;
    let n=v["tag_name"].as_str().and_then(|t|t.trim_start_matches('v').split('.').try_fold(0u64,|a,p|p.parse::<u64>().ok().map(|d|a*10+d))).ok_or("No release found")?;
    let url=v["assets"].as_array().and_then(|a|a.iter().find(|x|x["name"]=="mixify.exe"))
        .and_then(|x|x["browser_download_url"].as_str()).ok_or("The release has no mixify.exe")?;
    Ok((n,url.into()))
}
#[tauri::command]
fn version()->String{name(40+build())}
#[tauri::command(async)]
fn check()->Result<Option<String>,String>{let (n,_)=latest()?;Ok((n>40+build()).then(||name(n)))}
#[tauri::command(async)]
fn update(app:AppHandle)->Result<(),String>{
    let (_,url)=latest()?;
    let mut data=Vec::new();
    ureq::get(&url).set("User-Agent","Mixify").call().map_err(|e|e.to_string())?.into_reader().read_to_end(&mut data).map_err(|e|e.to_string())?;
    if !data.starts_with(b"MZ"){return Err("Download was not a Windows program".into())}
    let exe=std::env::current_exe().map_err(|e|e.to_string())?;
    let (new,old)=(exe.with_extension("new"),exe.with_extension("old"));
    std::fs::write(&new,data).map_err(|e|e.to_string())?;
    let _=std::fs::remove_file(&old);
    std::fs::rename(&exe,&old).map_err(|e|e.to_string())?;
    if let Err(e)=std::fs::rename(&new,&exe){let _=std::fs::rename(&old,&exe);return Err(e.to_string())}
    app.request_restart();Ok(())
}
#[tauri::command]
fn np(app:AppHandle,v:Value){if let Some(w)=app.get_webview_window("tip"){let _=w.eval(&format!("u({v})"));}}
#[tauri::command]
fn has_token()->bool{entry().map(|e|e.get_password().is_ok()).unwrap_or(false)}
#[tauri::command]
fn logout(){if let Ok(e)=entry(){let _=e.delete_credential();}}
#[tauri::command]
fn open_setup(){let _=tauri_plugin_opener::open_url("https://www.mixcloud.com/developers/",None::<&str>);}
#[tauri::command]
fn options(app:AppHandle,s:State<App>,tray:bool,autostart:bool,hidden:bool){
    if let Ok(d)=app.path().app_config_dir(){let f=d.join("start-hidden");let _=std::fs::create_dir_all(&d);let _=if hidden{std::fs::write(f,"")}else{std::fs::remove_file(f)};}
    s.tray_close.store(tray,SeqCst);
    let a=app.autolaunch();
    let _=if autostart{a.enable()}else{a.disable()};
}
#[tauri::command(async)]
fn presence(s:State<App>,id:String,a:Option<Value>){
    if id.is_empty()||!id.chars().all(|c|c.is_ascii_digit()){return}
    let mut slot=s.discord.lock().unwrap();
    if slot.as_ref().map(|x|x.0!=id).unwrap_or(true){
        if let Some((_,mut old))=slot.take(){let _=old.close();}
        if a.is_none(){return}
        let mut c=DiscordIpcClient::new(&id);
        if c.connect().is_err(){return}
        *slot=Some((id,c));
    }
    let c=&mut slot.as_mut().unwrap().1;
    let ok=match &a{
        None=>c.clear_activity(),
        Some(v)=>{
            let get=|k:&str|v[k].as_str().unwrap_or("").chars().take(128).collect::<String>();
            let (title,dj,art,url)=(get("title"),format!("by {}",get("dj")),get("art"),get("url"));
            let song=get("song");
            let mut assets=Assets::new().large_image(&art);
            if !song.is_empty(){assets=assets.large_text(&song);}
            let mut x=Activity::new().activity_type(ActivityType::Listening).details(&title).state(&dj)
                .assets(assets)
                .timestamps(Timestamps::new().start(v["start"].as_i64().unwrap_or(0)).end(v["end"].as_i64().unwrap_or(0)));
            if v["button"].as_bool()==Some(true){x=x.buttons(vec![Button::new("Listen on Mixcloud",&url)])}
            c.set_activity(x)
        }
    };
    if ok.is_err(){*slot=None}
}
fn show(app:&AppHandle){if let Some(w)=app.get_webview_window("main"){let _=w.unminimize();let _=w.show();let _=w.set_focus();}}
fn main(){
    std::panic::set_hook(Box::new(|p|{let _=std::fs::write(std::env::temp_dir().join("mixify-error.log"),p.to_string());}));
    tauri::Builder::default()
    .plugin(tauri_plugin_single_instance::init(|a,_,_|show(a)))
    .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent,None))
    .manage(App{tray_close:AtomicBool::new(true),discord:Mutex::new(None)})
    .invoke_handler(tauri::generate_handler![api,connect,has_token,logout,open_setup,options,presence,version,check,update,np,identify::identify])
    .setup(|app|{
        if let Ok(e)=std::env::current_exe(){let _=std::fs::remove_file(e.with_extension("old"));}
        if !app.path().app_config_dir().map(|d|d.join("start-hidden").exists()).unwrap_or(false){show(app.handle())}
        let m=Menu::with_items(app,&[&MenuItem::with_id(app,"open","Open Mixify",true,None::<&str>)?,
            &MenuItem::with_id(app,"toggle","Play / pause",true,None::<&str>)?,
            &MenuItem::with_id(app,"prev","Previous",true,None::<&str>)?,
            &MenuItem::with_id(app,"next","Next",true,None::<&str>)?,
            &MenuItem::with_id(app,"quit","Quit",true,None::<&str>)?])?;
        TrayIconBuilder::new().icon(tauri::include_image!("icons/tray.png")).menu(&m)
            .show_menu_on_left_click(false)
            .on_menu_event(|a,e|match e.id.as_ref(){"open"=>show(a),id@("toggle"|"prev"|"next")=>{let _=a.emit(id,());},_=>a.exit(0)})
            .on_tray_icon_event(|t,e|{
                let tip=t.app_handle().get_webview_window("tip");
                match e{
                    TrayIconEvent::Click{button,..}=>{if let Some(w)=&tip{let _=w.hide();}if button==MouseButton::Left{show(t.app_handle())}}
                    TrayIconEvent::Enter{position,..}=>if let Some(w)=tip{
                        if let Ok(s)=w.outer_size(){let _=w.set_position(tauri::PhysicalPosition::new(position.x as i32-s.width as i32/2,position.y as i32-s.height as i32-24));}
                        let _=w.show();
                    },
                    TrayIconEvent::Leave{..}=>if let Some(w)=tip{let _=w.hide();},
                    _=>{}
                }
            })
            .build(app)?;
        Ok(())
    })
    .on_window_event(|w,e|if let tauri::WindowEvent::CloseRequested{api,..}=e{
        if w.state::<App>().tray_close.load(SeqCst){api.prevent_close();let _=w.hide();}else{w.app_handle().exit(0)}
    })
    .run(tauri::generate_context!()).expect("failed to start");
}
