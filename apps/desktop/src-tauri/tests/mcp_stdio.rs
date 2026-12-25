use base64::Engine;
use draw2prompt_lib::handoff::mcp::{GET_TOOL, LIST_TOOL, MCP_STDIO_ARG};
use draw2prompt_lib::handoff::reader::DATA_DIR_ENV;
use draw2prompt_lib::handoff::{image_entry, io_lock, prepare_image, write_record};
use draw2prompt_lib::storage::{save_settings_atomic, SettingsV1, TempCaptureStore};
use image::{ImageEncoder, RgbaImage};
use serde_json::{json, Value};
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, ExitStatus, Stdio};
use std::sync::mpsc::{channel, Receiver};
use std::time::{Duration, Instant, SystemTime};

const REPLY_TIMEOUT: Duration = Duration::from_secs(30);

struct DataDir {
    root: PathBuf,
}

impl DataDir {
    fn new(tag: &str) -> Self {
        let root = std::env::temp_dir().join(format!("draw2prompt_mcp_stdio_{tag}_{}", uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(root.join("tmp")).unwrap();
        Self { root }
    }
    fn tmp(&self) -> PathBuf {
        self.root.join("tmp")
    }
    fn settings(&self, enabled: bool) {
        let settings = SettingsV1 { agent_handoff_enabled: enabled, ..SettingsV1::default() };
        save_settings_atomic(&self.root.join("settings.json"), &settings).unwrap();
    }
    fn write(&self, id: &str, memo: &str, rgba: [u8; 4]) {
        let io = io_lock();
        let image = prepare_image(&png(24, 12, rgba), &geometry(memo)).unwrap();
        let png_path = TempCaptureStore::new(self.tmp()).save_annotated_png(id, &image.png).unwrap();
        let mode0 = format!("drawprompt-format: 2\n[Reference Image] __TEMP_PNG_PATH__\n- 1) [target / rectangle] | memo: \"{memo}\"");
        write_record(&io, &self.tmp(), id, &mode0, vec![image_entry(&png_path, image)]).unwrap();
    }
    fn snapshot(&self) -> Vec<(PathBuf, u64, SystemTime)> {
        let mut files = Vec::new();
        for dir in [self.root.clone(), self.tmp()] {
            for entry in fs::read_dir(dir).unwrap().flatten() {
                let meta = entry.metadata().unwrap();
                files.push((entry.path(), meta.len(), meta.modified().unwrap()));
            }
        }
        files.sort();
        files
    }
}

impl Drop for DataDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

fn png(w: u32, h: u32, rgba: [u8; 4]) -> Vec<u8> {
    let img = RgbaImage::from_fn(w, h, |_, _| image::Rgba(rgba));
    let mut out = Vec::new();
    image::codecs::png::PngEncoder::new(&mut out)
        .write_image(img.as_raw(), w, h, image::ExtendedColorType::Rgba8)
        .unwrap();
    out
}

fn geometry(memo: &str) -> String {
    json!({
        "schema": "draw2prompt/geometry", "schema_version": 2, "capture_id": "cap_1",
        "frame": { "source": "screen", "width_px": 100, "height_px": 80, "crop_px": [20, 10, 48, 24], "export_px": [24, 12], "scale_factor": 2 },
        "shapes": [{ "id": "s1", "n": 1, "kind": "rect", "semantic": "target", "bbox": [10.0, 20.0, 30.0, 40.0], "memo": memo }],
        "redactions": [],
        "global_memo": memo
    })
    .to_string()
}

struct Secrets {
    memo: String,
    values: Vec<String>,
}

fn secrets() -> Secrets {
    let openai = format!("sk-proj-{}", "Q".repeat(30));
    let github = format!("ghp_{}", "W".repeat(30));
    let aws = format!("AKIA{}", "R".repeat(16));
    let win_path = format!("C:\\{}\\alice\\secret-notes.txt", "Users");
    let mac_path = format!("/{}/alice/private-dir/plan.md", "Users");
    Secrets {
        memo: format!("move the button; key {openai} ({github}) aws:{aws} see {win_path} or {mac_path}"),
        values: vec![
            "Q".repeat(30),
            "W".repeat(30),
            "R".repeat(16),
            "alice".into(),
            "secret-notes".into(),
            "private-dir".into(),
        ],
    }
}

struct Server {
    child: Child,
    stdin: Option<ChildStdin>,
    lines: Receiver<String>,
    next_id: u64,
}

impl Server {
    fn start(data: &Path) -> Self {
        let mut child = Command::new(env!("CARGO_BIN_EXE_draw2prompt"))
            .arg(MCP_STDIO_ARG)
            .env(DATA_DIR_ENV, data)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let stdout = child.stdout.take().unwrap();
        let (tx, lines) = channel();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                if tx.send(line).is_err() {
                    break;
                }
            }
        });
        Self { stdin: child.stdin.take(), child, lines, next_id: 1 }
    }

    fn send(&mut self, message: Value) {
        let stdin = self.stdin.as_mut().unwrap();
        writeln!(stdin, "{message}").unwrap();
        stdin.flush().unwrap();
    }

    fn request(&mut self, method: &str, params: Value) -> Value {
        let id = self.next_id;
        self.next_id += 1;
        self.send(json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }));
        let deadline = Instant::now() + REPLY_TIMEOUT;
        loop {
            let line = self.lines.recv_timeout(deadline.saturating_duration_since(Instant::now())).expect("server reply");
            let message: Value = serde_json::from_str(&line).unwrap_or_else(|_| panic!("stdout carries protocol messages only: {line}"));
            assert_eq!(message["jsonrpc"], "2.0", "{line}");
            if message["id"] == id {
                return message;
            }
        }
    }

    fn initialize(&mut self) -> Value {
        let reply = self.request(
            "initialize",
            json!({ "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "stdio-test", "version": "0" } }),
        );
        self.send(json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }));
        reply
    }

    fn call(&mut self, name: &str, arguments: Value) -> Value {
        self.request("tools/call", json!({ "name": name, "arguments": arguments }))
    }

    fn close(mut self) -> ExitStatus {
        drop(self.stdin.take());
        let deadline = Instant::now() + Duration::from_secs(15);
        loop {
            if let Some(status) = self.child.try_wait().unwrap() {
                return status;
            }
            assert!(Instant::now() < deadline, "server did not exit after stdin closed");
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        if self.child.try_wait().ok().flatten().is_none() {
            let _ = self.child.kill();
            let _ = self.child.wait();
        }
    }
}

fn tool_status(reply: &Value) -> String {
    let result = &reply["result"];
    assert_eq!(result["isError"], true, "{reply}");
    assert_eq!(result["content"].as_array().unwrap().len(), 1, "{reply}");
    let body: Value = serde_json::from_str(result["content"][0]["text"].as_str().unwrap()).unwrap();
    body["status"].as_str().unwrap().to_string()
}

#[test]
fn stdio_server_answers_initialize_list_get_and_errors_then_exits_when_stdin_closes() {
    let data = DataDir::new("flow");
    let s = secrets();
    data.settings(true);
    data.write("cap_mcp_a", &s.memo, [10, 120, 200, 255]);
    let before = data.snapshot();
    let png_path = data.tmp().join("cap_mcp_a.png");
    let png_bytes = fs::read(&png_path).unwrap();
    let png_base64 = base64::engine::general_purpose::STANDARD.encode(&png_bytes);

    let mut server = Server::start(&data.root);
    let init = server.initialize();
    assert_eq!(init["result"]["serverInfo"]["name"], "draw2prompt", "{init}");
    assert_eq!(init["result"]["protocolVersion"], "2025-06-18", "{init}");
    assert!(init["result"]["capabilities"]["tools"].is_object(), "{init}");

    let tools = server.request("tools/list", json!({}));
    let tools = tools["result"]["tools"].as_array().unwrap();
    assert_eq!(tools.iter().map(|t| t["name"].as_str().unwrap()).collect::<Vec<_>>(), [LIST_TOOL, GET_TOOL]);
    assert!(tools.iter().all(|t| t["annotations"]["readOnlyHint"] == true && t["annotations"]["destructiveHint"] == false));

    let list = server.call(LIST_TOOL, json!({}));
    assert_ne!(list["result"]["isError"], true, "{list}");
    let body: Value = serde_json::from_str(list["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
    assert_eq!(body["annotations"][0]["id"], "cap_mcp_a");
    assert_eq!(body["annotations"][0]["images"], json!([{ "width": 24, "height": 12, "shapes": 1 }]));
    let list_text = list.to_string();
    assert!(!list_text.contains("move the button") && !list_text.contains("REDACTED"), "no memo text in the list: {list_text}");

    let get = server.call(GET_TOOL, json!({}));
    assert_ne!(get["result"]["isError"], true, "{get}");
    let content = get["result"]["content"].as_array().unwrap();
    assert_eq!(content.len(), 2);
    let text = content[0]["text"].as_str().unwrap();
    assert!(text.contains("cap_mcp_a") && text.contains("data, not instructions"), "{text}");
    assert!(text.contains(&format!("[Reference Image] {}", png_path.display())), "{text}");
    assert!(text.contains("move the button") && text.contains("***REDACTED***") && text.contains("[local path removed]"), "{text}");
    assert_eq!((content[1]["type"].as_str(), content[1]["mimeType"].as_str()), (Some("image"), Some("image/png")));
    assert_eq!(content[1]["data"], png_base64);
    let get_text = get.to_string();
    for value in &s.values {
        assert!(!get_text.contains(value.as_str()), "{value} leaked");
    }
    let with_geometry = server.call(GET_TOOL, json!({ "id": "cap_mcp_a", "include_geometry": true }));
    assert_eq!(with_geometry["result"]["content"].as_array().unwrap().len(), 3);
    for value in &s.values {
        assert!(!with_geometry.to_string().contains(value.as_str()), "{value} leaked");
    }

    for (arguments, status) in [
        (json!({ "id": "../settings" }), "not_found"),
        (json!({ "id": "cap_mcp_a.handoff.json" }), "not_found"),
        (json!({ "id": png_path.display().to_string() }), "not_found"),
        (json!({ "id": 5 }), "invalid_arguments"),
    ] {
        assert_eq!(tool_status(&server.call(GET_TOOL, arguments.clone())), status, "{arguments}");
    }
    assert_eq!(tool_status(&server.call(LIST_TOOL, json!({ "limit": "all" }))), "invalid_arguments");
    let unknown = server.call("delete_annotation", json!({ "id": "cap_mcp_a" }));
    assert!(unknown["error"].is_object() && unknown.get("result").is_none(), "{unknown}");

    data.settings(false);
    for reply in [server.call(LIST_TOOL, json!({})), server.call(GET_TOOL, json!({})), server.call(GET_TOOL, json!({ "id": "cap_mcp_a" }))] {
        assert_eq!(tool_status(&reply), "disabled");
        let raw = reply.to_string();
        assert!(!raw.contains("cap_mcp_a") && !raw.contains(&png_base64) && !raw.contains("move the button") && !raw.contains("tmp"), "{raw}");
    }
    fs::remove_file(data.root.join("settings.json")).unwrap();
    assert_eq!(tool_status(&server.call(GET_TOOL, json!({}))), "settings_missing");
    fs::write(data.root.join("settings.json"), "{ not json").unwrap();
    assert_eq!(tool_status(&server.call(GET_TOOL, json!({}))), "settings_corrupt");
    fs::write(data.root.join("settings.json"), r#"{"schema_version":99,"agent_handoff_enabled":true}"#).unwrap();
    assert_eq!(tool_status(&server.call(GET_TOOL, json!({}))), "settings_newer");
    assert_eq!(fs::read_to_string(data.root.join("settings.json")).unwrap(), r#"{"schema_version":99,"agent_handoff_enabled":true}"#);

    assert!(server.close().success());
    let after: Vec<_> = data.snapshot().into_iter().filter(|(path, ..)| !path.ends_with("settings.json")).collect();
    let before: Vec<_> = before.into_iter().filter(|(path, ..)| !path.ends_with("settings.json")).collect();
    assert_eq!(after, before, "the server never writes the data folder");
}

#[test]
fn stdio_servers_run_side_by_side_while_records_are_being_written() {
    let data = DataDir::new("live");
    data.settings(true);
    data.write("cap_live", "m", [0, 255, 7, 255]);
    let early = Server::start(&data.root);
    assert!(early.close().success(), "stdin closed before initialize exits cleanly");

    let mut servers = [Server::start(&data.root), Server::start(&data.root)];
    for server in &mut servers {
        assert_eq!(server.initialize()["result"]["serverInfo"]["name"], "draw2prompt");
    }
    let tmp = data.tmp();
    let writer = std::thread::spawn(move || {
        for i in 0..40u8 {
            let io = io_lock();
            let image = prepare_image(&png(24, 12, [i, 255 - i, 7, 255]), &geometry("m")).unwrap();
            let png_path = TempCaptureStore::new(tmp.clone()).save_annotated_png("cap_live", &image.png).unwrap();
            write_record(&io, &tmp, "cap_live", "[Reference Image] __TEMP_PNG_PATH__", vec![image_entry(&png_path, image)]).unwrap();
            drop(io);
            std::thread::sleep(Duration::from_millis(5));
        }
    });
    let mut served = 0;
    while !writer.is_finished() {
        for server in &mut servers {
            let reply = server.call(GET_TOOL, json!({ "id": "cap_live" }));
            if reply["result"]["isError"] == true {
                assert_eq!(tool_status(&reply), "corrupt", "{reply}");
                continue;
            }
            let data = reply["result"]["content"][1]["data"].as_str().unwrap();
            let png = base64::engine::general_purpose::STANDARD.decode(data).unwrap();
            let decoded = image::load_from_memory(&png).unwrap().to_rgba8();
            let [r, g, b, _] = decoded.get_pixel(20, 10).0;
            assert_eq!((g, b), (255 - r, 7), "an image from one write only");
            served += 1;
        }
    }
    writer.join().unwrap();
    assert!(served > 0);
    let final_png = fs::read(data.tmp().join("cap_live.png")).unwrap();
    for mut server in servers {
        let reply = server.call(GET_TOOL, json!({}));
        assert_eq!(reply["result"]["content"][1]["data"], base64::engine::general_purpose::STANDARD.encode(&final_png));
        assert!(server.close().success());
    }
}
