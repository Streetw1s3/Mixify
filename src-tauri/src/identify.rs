// Records only Mixify's own audio and asks Shazam what it is
use crate::songrec::algorithm::SignatureGenerator;
use serde_json::{json,Value};
use std::{collections::VecDeque,time::{Instant,Duration,SystemTime,UNIX_EPOCH}};

#[cfg(windows)]
fn record()->Result<Vec<f32>,Box<dyn std::error::Error>>{
    use wasapi::*;
    let _=initialize_mta();
    let mut client=AudioClient::new_application_loopback_client(std::process::id(),true)?;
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

#[tauri::command(async)]
pub fn identify()->Result<Option<String>,String>{
    let audio=record().map_err(|e|format!("Audio capture failed: {e}"))?;
    if audio.iter().all(|x|x.abs()<0.001){return Err("No audio captured".into())}
    let sig=SignatureGenerator::make_signature_from_buffer(&audio);
    let now=SystemTime::now().duration_since(UNIX_EPOCH).map_err(|e|e.to_string())?.as_millis() as u64;
    let ms=(sig.number_samples as f32/sig.sample_rate_hz as f32*1000.) as u32;
    let body=json!({"geolocation":{"altitude":300,"latitude":45,"longitude":2},
        "signature":{"samplems":ms,"timestamp":now,"uri":sig.encode_to_uri().map_err(|e|e.to_string())?},
        "timestamp":now,"timezone":"Europe/Paris"});
    let url=format!("https://amp.shazam.com/discovery/v5/en/US/android/-/tag/{:08X}-0000-4000-8000-{now:012X}/{now:08x}-0000-4000-8000-{:012x}?sync=true&webv3=true&sampling=true&connected=&shazamapiversion=v3&sharehub=true&video=v3",std::process::id(),now^0x5a5a5a);
    let v:Value=ureq::post(&url).set("User-Agent","Dalvik/2.1.0 (Linux; U; Android 10)").set("Content-Language","en_US")
        .send_json(body).map_err(|e|e.to_string())?.into_json().map_err(|e|e.to_string())?;
    Ok(v["track"]["title"].as_str().map(|t|format!("{} – {t}",v["track"]["subtitle"].as_str().unwrap_or("Unknown"))))
}
