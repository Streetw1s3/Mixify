// Records only Mixify's own audio and asks Shazam what it is
use crate::songrec::algorithm::SignatureGenerator;
use serde_json::{json,Value};
use std::{collections::VecDeque,time::{Instant,Duration,SystemTime,UNIX_EPOCH}};

#[cfg(windows)]
fn record(pid:u32)->Result<Vec<f32>,Box<dyn std::error::Error>>{
    use wasapi::*;
    let _=initialize_mta();
    let mut client=AudioClient::new_application_loopback_client(pid,true)?;
    let format=WaveFormat::new(32,32,&SampleType::Float,16000,1,None);
    client.initialize_client(&format,&Direction::Capture,&StreamMode::EventsShared{autoconvert:true,buffer_duration_hns:0})?;
    let event=client.set_get_eventhandle()?;
    let capture=client.get_audiocaptureclient()?;
    let mut bytes=VecDeque::new();
    client.start_stream()?;
    let start=Instant::now();
    while start.elapsed()<Duration::from_secs(10){
        while capture.get_next_packet_size()?.unwrap_or(0)>0{capture.read_from_device_to_deque(&mut bytes)?;}
        let _=event.wait_for_event(200);
    }
    client.stop_stream()?;
    Ok(bytes.make_contiguous().chunks_exact(4).map(|b|f32::from_le_bytes([b[0],b[1],b[2],b[3]])).collect())
}

// The player's sound comes from WebView2's browser process, not from mixify.exe
#[cfg(windows)]
fn browser_pid(app:&tauri::AppHandle)->Option<u32>{
    use tauri::Manager;
    let (tx,rx)=std::sync::mpsc::channel();
    app.get_webview_window("main")?.with_webview(move|w|unsafe{
        let mut pid=0u32;
        if let Ok(core)=w.controller().CoreWebView2(){let _=core.BrowserProcessId(&mut pid);}
        let _=tx.send(pid);
    }).ok()?;
    rx.recv_timeout(Duration::from_secs(3)).ok().filter(|p|*p!=0)
}

#[tauri::command(async)]
pub fn identify(app:tauri::AppHandle)->Result<Option<String>,String>{
    let pid=browser_pid(&app).ok_or("Couldn’t find the player’s audio process")?;
    let audio=record(pid).map_err(|e|format!("Audio capture failed: {e}"))?;
    let peak=audio.iter().fold(0f32,|m,x|m.max(x.abs()));
    if peak<0.001{return Err(format!("No audio captured (process {pid}, {} samples)",audio.len()))}
    let sig=SignatureGenerator::make_signature_from_buffer(&audio);
    let now=SystemTime::now().duration_since(UNIX_EPOCH).map_err(|e|e.to_string())?.as_millis() as u64;
    let ms=(sig.number_samples as f32/sig.sample_rate_hz as f32*1000.) as u32;
    let body=json!({"geolocation":{"altitude":300,"latitude":45,"longitude":2},
        "signature":{"samplems":ms,"timestamp":now,"uri":sig.encode_to_uri().map_err(|e|e.to_string())?},
        "timestamp":now,"timezone":"Europe/Paris"});
    let url=format!("https://amp.shazam.com/discovery/v5/en/US/android/-/tag/{:08X}-0000-4000-8000-{now:012X}/{:08x}-0000-4000-8000-{:012x}?sync=true&webv3=true&sampling=true&connected=&shazamapiversion=v3&sharehub=true&video=v3",std::process::id(),now as u32,now^0x5a5a5a);
    let v:Value=ureq::post(&url).set("User-Agent","Dalvik/2.1.0 (Linux; U; Android 10)").set("Content-Language","en_US")
        .send_json(body).map_err(|e|match e{ureq::Error::Status(c,_)=>format!("Shazam error {c}"),e=>e.to_string()})?.into_json().map_err(|e|e.to_string())?;
    Ok(v["track"]["title"].as_str().map(|t|format!("{} – {t}",v["track"]["subtitle"].as_str().unwrap_or("Unknown"))))
}
