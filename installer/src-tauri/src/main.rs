#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use album_mode_installer_core::{self as core, Runner};
use std::{io::Read, path::{Path, PathBuf}, process::{Command, Stdio}, sync::{Mutex, atomic::{AtomicBool, Ordering}}, thread, time::{Duration, Instant}};
use tauri::{Emitter, Manager};

struct State { busy: AtomicBool, cli: Mutex<Option<PathBuf>> }
struct Cli { binary: PathBuf }
impl Runner for Cli {
    fn run(&mut self, args: &[&str]) -> Result<String, String> {
        // Hosted Windows smoke tests run elevated. The diagnostic-only path may
        // read/init a fixture, but can never bypass the check for apply or restart.
        if cfg!(target_os = "windows") && std::env::args().nth(1).as_deref() == Some("--diagnose") {
            if args != ["-c"] && args != ["--version"] && args != ["config"] {
                return Err("Diagnostic mode cannot patch or launch Spotify.".into());
            }
            let mut diagnostic_args = vec!["--bypass-admin"];
            diagnostic_args.extend_from_slice(args);
            return run_process(&self.binary, &diagnostic_args);
        }
        run_process(&self.binary, args)
    }
}
fn run_process(binary: &Path, args: &[&str]) -> Result<String, String> {
    let mut command = Command::new(binary);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW: no terminal window for the bundled CLI.
    }
    let mut child = command.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped())
        .spawn().map_err(|e| format!("Cannot start {}: {e}", binary.display()))?;
    let mut stdout = child.stdout.take().ok_or("Missing process output")?;
    let mut stderr = child.stderr.take().ok_or("Missing process error output")?;
    let out = thread::spawn(move || { let mut s = String::new(); let _ = stdout.read_to_string(&mut s); s });
    let err = thread::spawn(move || { let mut s = String::new(); let _ = stderr.read_to_string(&mut s); s });
    let start = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? { break status; }
        if start.elapsed() > Duration::from_secs(300) {
            let _ = child.kill(); let _ = child.wait();
            return Err("The operation timed out. No success has been confirmed. Check Spotify and retry Repair.".into());
        }
        thread::sleep(Duration::from_millis(100));
    };
    let output = out.join().unwrap_or_default();
    let errors = err.join().unwrap_or_default();
    if !status.success() { return Err(format!("{}\n{}", output, errors)); }
    Ok(output)
}
fn find_cli() -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH").map(|v| std::env::split_paths(&v).collect()).unwrap_or_default();
    dirs.extend([PathBuf::from("/opt/homebrew/bin"), PathBuf::from("/usr/local/bin")]);
    if let Some(home) = std::env::var_os("HOME") {
        dirs.push(PathBuf::from(&home).join(".spicetify"));
        dirs.push(PathBuf::from(home).join(".local/bin"));
    }
    for key in ["LOCALAPPDATA", "APPDATA"] {
        if let Some(base) = std::env::var_os(key) { dirs.push(PathBuf::from(base).join("spicetify")); }
    }
    dirs.into_iter().map(|dir| dir.join(core::cli_filename(std::env::consts::OS))).find(|p| p.is_file())
}
fn cli(app: &tauri::AppHandle) -> Result<Cli, String> {
    let state = app.state::<State>();
    let mut known = state.cli.lock().map_err(|e| e.to_string())?;
    if let Some(binary) = known.as_ref() { return Ok(Cli { binary: binary.clone() }); }
    let binary = if let Some(existing) = find_cli() { existing } else {
        let source = app.path().resource_dir().map_err(|e| e.to_string())?.join("resources/spicetify");
        let target = app.path().app_data_dir().map_err(|e| e.to_string())?.join("spicetify-2.46.7");
        core::copy_tree(&source, &target)?;
        target.join(core::cli_filename(std::env::consts::OS))
    };
    *known = Some(binary.clone());
    Ok(Cli { binary })
}
fn prepared_cli(app: &tauri::AppHandle) -> Result<Cli, String> {
    let mut runner = cli(app)?;
    #[cfg(target_os = "windows")]
    {
        let mut candidates = Vec::new();
        for key in ["APPDATA", "LOCALAPPDATA", "ProgramFiles", "ProgramFiles(x86)"] {
            if let Some(base) = std::env::var_os(key) { candidates.push(PathBuf::from(base).join("Spotify")); }
        }
        if let Some(roaming) = std::env::var_os("APPDATA") {
            core::prefer_native_desktop(&mut runner, &candidates, &PathBuf::from(roaming).join("Spotify/prefs"))?;
        }
    }
    Ok(runner)
}
// All mutating and inspecting commands share a lock: a second window/click cannot race an apply.
fn guarded<T>(app: &tauri::AppHandle, task: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    let state = app.state::<State>();
    if state.busy.swap(true, Ordering::SeqCst) { return Err("Another operation is running. Please wait.".into()); }
    struct Reset<'a>(&'a AtomicBool);
    impl Drop for Reset<'_> { fn drop(&mut self) { self.0.store(false, Ordering::SeqCst); } }
    let _reset = Reset(&state.busy);
    task()
}
#[tauri::command]
async fn inspect(app: tauri::AppHandle) -> Result<core::Inspection, String> {
    tauri::async_runtime::spawn_blocking(move || guarded(&app, || core::inspect(&mut prepared_cli(&app)?)))
        .await.map_err(|e| e.to_string())?
}
#[tauri::command]
async fn perform(app: tauri::AppHandle, action: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || guarded(&app, || {
        let mut runner = prepared_cli(&app)?;
        let mut progress = |text: &str| { let _ = app.emit("progress", text); };
        match action.as_str() {
            "install" | "repair" => {
                let resources = app.path().resource_dir().map_err(|e| e.to_string())?.join("resources/app");
                core::install(&mut runner, &resources, &mut progress)
            }
            "remove" => core::remove(&mut runner, &mut progress),
            _ => Err("Unknown operation".into()),
        }
    })).await.map_err(|e| e.to_string())?
}
#[tauri::command]
fn open_help(topic: String) -> Result<(), String> {
    let url = match topic.as_str() {
        "permissions" if cfg!(target_os = "macos") => "x-apple.systempreferences:com.apple.preference.security?Privacy_AppBundles",
        "setup" | "permissions" => "https://spicetify.app/docs/getting-started",
        "spotify-download" => "https://www.spotify.com/download/windows/",
        "issues" => "https://github.com/micheledeantoni/album-mode/issues",
        _ => return Err("Unknown help page".into()),
    };
    #[cfg(target_os = "windows")]
    return Command::new("rundll32.exe").args(["url.dll,FileProtocolHandler", url]).spawn().map(|_| ()).map_err(|e| e.to_string());
    #[cfg(not(target_os = "windows"))]
    let opener = if cfg!(target_os = "macos") { "/usr/bin/open" } else { "xdg-open" };
    #[cfg(not(target_os = "windows"))]
    return Command::new(opener).arg(url).spawn().map(|_| ()).map_err(|e| e.to_string())
}
#[tauri::command]
async fn grant_linux_access(app: tauri::AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || guarded(&app, || {
        if !cfg!(target_os = "linux") { return Err("This action is only available on Linux.".into()); }
        let info = core::inspect(&mut prepared_cli(&app)?)?;
        let target = std::fs::canonicalize(&info.spotify).map_err(|e| e.to_string())?;
        if !["/usr/share/spotify", "/opt/spotify", "/usr/lib/spotify"].iter().any(|p| target == Path::new(p)) {
            return Err("Automatic folder access is limited to the supported native Spotify locations. See the setup guide for this package.".into());
        }
        let uid = run_process(Path::new("/usr/bin/id"), &["-u"])?;
        let uid = uid.trim();
        if uid == "0" || !uid.chars().all(|c| c.is_ascii_digit()) { return Err("Run the installer as your normal desktop user.".into()); }
        if !Path::new("/usr/bin/setfacl").is_file() || !Path::new("/usr/bin/pkexec").is_file() {
            return Err("Your Linux system needs the acl and polkit packages for this permission prompt. See the setup guide.".into());
        }
        let rule = format!("u:{uid}:rwX");
        run_process(Path::new("/usr/bin/pkexec"), &["/usr/bin/setfacl", "-R", "-m", &rule, target.to_str().ok_or("Invalid Spotify path")?])?;
        Ok("Access granted to your user for this Spotify folder. Retry Install / update or Repair.".into())
    })).await.map_err(|e| e.to_string())?
}
fn main() {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let diagnostic = if arguments.first().map(String::as_str) == Some("--diagnose") { arguments.get(1).map(PathBuf::from) } else { None };
    tauri::Builder::default()
        .setup(move |app| {
            if let Some(report) = diagnostic.as_ref() {
                // A packaged-binary smoke test: no patch, restart, Node.js or Git required.
                let resources = app.path().resource_dir()?.join("resources/app");
                let (binary, result) = match cli(app.handle()) {
                    Ok(mut runner) => (runner.binary.clone(), core::inspect(&mut runner)),
                    Err(error) => (PathBuf::new(), Err(error)),
                };
                let managed = app.path().app_data_dir()?.join("spicetify-2.46.7");
                let bundled = binary.starts_with(&managed);
                let report_data = serde_json::json!({
                    "ok": result.is_ok(), "inspection": result.as_ref().ok(), "error": result.as_ref().err(),
                    "cli": binary, "bundled": bundled,
                    "resources": core::ASSETS.iter().all(|name| resources.join(name).is_file()) && resources.join(core::LAUNCHER).is_file()
                });
                std::fs::write(report, serde_json::to_vec_pretty(&report_data)?)?;
                app.handle().exit(if result.is_ok() { 0 } else { 1 });
            } else {
                let window = app.config().app.windows[0].clone();
                tauri::WebviewWindowBuilder::from_config(app, &window)?.build()?;
            }
            Ok(())
        })
        .manage(State { busy: AtomicBool::new(false), cli: Mutex::new(None) })
        .invoke_handler(tauri::generate_handler![inspect, perform, open_help, grant_linux_access])
        .run(tauri::generate_context!())
        .expect("Cannot start Album Mode installer");
}
