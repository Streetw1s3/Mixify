#![windows_subsystem="windows"]
use discord_rich_presence::{activity::*,DiscordIpc,DiscordIpcClient};
use serde_json::Value;
use std::sync::{Mutex,atomic::{AtomicBool,Ordering::SeqCst}};
use tauri::{Manager,State,AppHandle,Emitter,menu::{Menu,MenuItem},tray::*};
use tauri_plugin_autostart::ManagerExt;

struct App{tray_close:AtomicBool,discord:Mutex<Option<(String,DiscordIpcClient)>>}

fn entry()->Result<keyring::Entry,String>{keyring::Entry::new("Mixify","token").map_err(|e|e.to_string())}
fn call(path:&str,method:&str,token:Option<String>)->Result<Value,String>{
    if !path.starts_with('/'){return Err("Blocked address".into())}
    let mut r=ureq::request(method,&format!("https://api.mixcloud.com{path}"));
    if let Some(t)=token{r=r.set("Authorization",&format!("Bearer {t}"))}
    match r.call(){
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
            let mut x=Activity::new().activity_type(ActivityType::Listening).details(&title).state(&dj)
                .assets(Assets::new().large_image(&art))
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
    .invoke_handler(tauri::generate_handler![api,connect,has_token,logout,open_setup,options,presence])
    .setup(|app|{
        if !app.path().app_config_dir().map(|d|d.join("start-hidden").exists()).unwrap_or(false){show(app.handle())}
        let m=Menu::with_items(app,&[&MenuItem::with_id(app,"open","Open Mixify",true,None::<&str>)?,
            &MenuItem::with_id(app,"toggle","Play / pause",true,None::<&str>)?,
            &MenuItem::with_id(app,"quit","Quit",true,None::<&str>)?])?;
        TrayIconBuilder::new().icon(app.default_window_icon().unwrap().clone()).tooltip("Mixify").menu(&m)
            .show_menu_on_left_click(false)
            .on_menu_event(|a,e|match e.id.as_ref(){"open"=>show(a),"toggle"=>{let _=a.emit("toggle",());},_=>a.exit(0)})
            .on_tray_icon_event(|t,e|if let TrayIconEvent::Click{button:MouseButton::Left,..}=e{show(t.app_handle())})
            .build(app)?;
        Ok(())
    })
    .on_window_event(|w,e|if let tauri::WindowEvent::CloseRequested{api,..}=e{
        if w.state::<App>().tray_close.load(SeqCst){api.prevent_close();let _=w.hide();}else{w.app_handle().exit(0)}
    })
    .run(tauri::generate_context!()).expect("failed to start");
}
