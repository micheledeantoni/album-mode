use serde::Serialize;
use std::{fs, path::{Path, PathBuf}};

pub const LAUNCHER: &str = "album-mode-launcher.js";
pub const ASSETS: [&str; 3] = ["index.js", "style.css", "manifest.json"];

#[derive(Debug, Clone, Serialize)]
pub struct Inspection {
    pub config: String,
    pub spotify: String,
    pub cli_version: String,
    pub installed: bool,
    pub stock: bool,
    pub platform: String,
}

// External commands are injected in tests; no test mutates an installed Spotify.
pub trait Runner {
    fn run(&mut self, args: &[&str]) -> Result<String, String>;
}

pub fn setting(input: &str, section: &str, key: &str) -> String {
    let mut current = "";
    for line in input.lines().map(str::trim) {
        if line.starts_with('[') && line.ends_with(']') {
            current = &line[1..line.len()-1];
        } else if current == section {
            if let Some((name, value)) = line.split_once('=') {
                if name.trim() == key { return value.trim().to_owned(); }
            }
        }
    }
    String::new()
}

pub fn check_native(path: &Path) -> Result<(), String> {
    let text = path.to_string_lossy();
    if ["/flatpak/", "/snap/", "/nix/store/"].iter().any(|part| text.contains(part)) {
        return Err("This preview supports native Spotify packages only. Flatpak, Snap and Nix need separate installation support.".into());
    }
    if !path.join("Apps/xpui.spa").is_file() && !path.join("Apps/xpui/index.html").is_file() {
        return Err("Spotify's desktop resources were not found. Install and open Spotify, sign in, then try again.".into());
    }
    Ok(())
}

pub fn inspect(cli: &mut impl Runner) -> Result<Inspection, String> {
    let config_output = cli.run(&["-c"])?;
    // -c is a machine-readable path in the pinned CLI. Do not accept terminal banners as paths.
    let config = PathBuf::from(config_output.trim());
    if !config.is_absolute() { return Err("Spicetify did not return an absolute configuration path.".into()); }
    if !config.is_file() {
        // -c only returns a path. A first-time install must explicitly initialize defaults.
        cli.run(&["config"])?;
    }
    let ini = fs::read_to_string(&config).map_err(|e| format!("Cannot read Spicetify configuration: {e}"))?;
    let spotify = setting(&ini, "Setting", "spotify_path");
    let prefs = setting(&ini, "Setting", "prefs_path");
    if spotify.is_empty() || prefs.is_empty() {
        return Err("Spotify is not configured yet. Install Spotify in its standard location, open it and sign in before retrying.".into());
    }
    check_native(Path::new(&spotify))?;
    if !Path::new(&prefs).is_file() {
        return Err("Spotify's preferences are missing. Open Spotify and sign in for at least one minute, then retry.".into());
    }
    let installed = setting(&ini, "AdditionalOptions", "custom_apps").split('|').any(|s| s.trim() == "album-mode");
    let version = cli.run(&["--version"])?;
    Ok(Inspection { config: config.to_string_lossy().into(), stock: Path::new(&spotify).join("Apps/xpui.spa").is_file(),
        spotify, installed, cli_version: version.trim().into(), platform: std::env::consts::OS.into() })
}

fn copy_file(source: &Path, target: &Path) -> Result<(), String> {
    if fs::symlink_metadata(target).map(|m| m.file_type().is_symlink()).unwrap_or(false) {
        return Err(format!("Refusing a symbolic-link destination: {}", target.display()));
    }
    fs::copy(source, target).map(|_| ()).map_err(|e| format!("Cannot copy {}: {e}", target.display()))
}

pub fn copy_tree(source: &Path, target: &Path) -> Result<(), String> {
    if fs::symlink_metadata(target).map(|m| m.file_type().is_symlink()).unwrap_or(false) {
        return Err("The destination directory is a symbolic link.".into());
    }
    fs::create_dir_all(target).map_err(|e| e.to_string())?;
    for item in fs::read_dir(source).map_err(|e| e.to_string())? {
        let item = item.map_err(|e| e.to_string())?;
        let ty = item.file_type().map_err(|e| e.to_string())?;
        if ty.is_symlink() { return Err("Bundled resources contain a symbolic link.".into()); }
        if ty.is_dir() { copy_tree(&item.path(), &target.join(item.file_name()))?; }
        else if ty.is_file() { copy_file(&item.path(), &target.join(item.file_name()))?; }
    }
    Ok(())
}

pub fn install(cli: &mut impl Runner, app: &Path, progress: &mut impl FnMut(&str)) -> Result<String, String> {
    progress("Checking Spotify and Spicetify…");
    let state = inspect(cli)?;
    let root = Path::new(&state.config).parent().ok_or("Invalid config directory")?;
    let target = root.join("CustomApps/album-mode/00-runtime");
    let extensions = root.join("Extensions");
    for name in ASSETS.iter().copied().chain(std::iter::once(LAUNCHER)) {
        if !app.join(name).is_file() { return Err(format!("The installer is missing {name}. Download it again.")); }
    }
    for dir in [&target, &extensions] {
        if fs::symlink_metadata(dir).map(|m| m.file_type().is_symlink()).unwrap_or(false) {
            return Err("The destination directory is a symbolic link.".into());
        }
    }
    progress("Copying Album Mode and its Spotify navigation button…");
    fs::create_dir_all(&target).map_err(|e| e.to_string())?;
    fs::create_dir_all(&extensions).map_err(|e| e.to_string())?;
    for name in ASSETS { copy_file(&app.join(name), &target.join(name))?; }
    copy_file(&app.join(LAUNCHER), &extensions.join(LAUNCHER))?;
    progress("Registering Album Mode; keeping other customizations…");
    cli.run(&["config", "custom_apps", "album-mode"])?;
    cli.run(&["config", "extensions", LAUNCHER])?;
    let resolved = cli.run(&["path", "-a", "album-mode"])?;
    if fs::canonicalize(resolved.trim()).map_err(|e| e.to_string())? != fs::canonicalize(&target).map_err(|e| e.to_string())? {
        return Err("Spicetify selected a different app folder. Installation has not been applied; check nested index.js files in the Album Mode folder.".into());
    }
    // Wrapper APIs must be enabled. Re-preprocessing is handled explicitly below, never via restore.
    let ini = fs::read_to_string(&state.config).map_err(|e| e.to_string())?;
    if setting(&ini, "Preprocesses", "expose_apis") != "1" {
        if !state.stock { return Err("Spicetify's wrapper APIs are disabled. Restore Spotify with your existing Spicetify setup before enabling Album Mode.".into()); }
        cli.run(&["config", "expose_apis", "1"])?;
    }
    progress(if state.stock { "Preparing the Spotify backup and applying…" } else { "Applying Album Mode…" });
    if state.stock { cli.run(&["backup", "apply"])?; } else { cli.run(&["apply"])?; }
    // CLI can report success while skipping a missing app/extension. Check the installed files ourselves.
    progress("Verifying the files Spotify will load…");
    let applied = Path::new(&state.spotify).join("Apps/xpui");
    for (installed, source) in [(applied.join("spicetify-routes-album-mode.js"), app.join("index.js")),
        (applied.join("spicetify-routes-album-mode.css"), app.join("style.css")),
        (applied.join("extensions").join(LAUNCHER), app.join(LAUNCHER))] {
        let bytes = fs::read(&source).map_err(|e| e.to_string())?;
        let loaded = fs::read(&installed).map_err(|e| format!("Spotify is missing {}: {e}", installed.display()))?;
        if !loaded.windows(bytes.len().max(1)).any(|w| w == bytes) {
            return Err("Spotify still contains an older copy of Album Mode. Choose Repair and retry; installation has not been verified.".into());
        }
    }
    Ok("Album Mode is installed. In Spotify, use the record icon in the top bar or Album Mode in navigation.".into())
}

pub fn remove(cli: &mut impl Runner, progress: &mut impl FnMut(&str)) -> Result<String, String> {
    inspect(cli)?;
    progress("Removing Album Mode from Spotify navigation…");
    cli.run(&["config", "custom_apps", "album-mode-"])?;
    cli.run(&["config", "extensions", "album-mode-launcher.js-"])?;
    cli.run(&["apply"])?;
    let state = inspect(cli)?;
    let ini = fs::read_to_string(state.config).map_err(|e| e.to_string())?;
    if state.installed || setting(&ini, "AdditionalOptions", "extensions").split('|').any(|s| s.trim() == LAUNCHER) {
        return Err("The Spicetify registrations were not removed. Please retry.".into());
    }
    Ok("Album Mode and its button are disabled. Spotify and other customizations remain. Source files and backups have been kept.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;
    struct Fake { config: PathBuf, calls: Vec<Vec<String>>, fail: Option<String>, initial_config: String }
    impl Runner for Fake {
        fn run(&mut self, args: &[&str]) -> Result<String, String> {
            self.calls.push(args.iter().map(|s| s.to_string()).collect());
            if self.fail.as_ref().map(|s| args.contains(&s.as_str())).unwrap_or(false) { return Err("permission denied".into()); }
            if args == ["-c"] { return Ok(self.config.to_string_lossy().into()); }
            if args == ["path", "-a", "album-mode"] {
                return Ok(self.config.parent().unwrap().join("CustomApps/album-mode/00-runtime").to_string_lossy().into());
            }
            if args == ["--version"] { return Ok("2.46.7".into()); }
            if args == ["config"] {
                if !self.config.is_file() { fs::write(&self.config, &self.initial_config).unwrap(); }
                return Ok(String::new());
            }
            if args.first() == Some(&"config") {
                let mut ini = fs::read_to_string(&self.config).unwrap();
                let key = args[1]; let val = args[2];
                let old = setting(&ini, "AdditionalOptions", key);
                let mut values: Vec<&str> = old.split('|').filter(|s| !s.is_empty()).collect();
                if let Some(remove) = val.strip_suffix('-') { values.retain(|v| *v != remove); }
                else if !values.contains(&val) { values.push(val); }
                ini = ini.replace(&format!("{key} = {old}"), &format!("{key} = {}", values.join("|")));
                fs::write(&self.config, ini).unwrap();
            }
            Ok(String::new())
        }
    }
    fn fixture(stock: bool) -> (TempDir, Fake, PathBuf, PathBuf) {
        let tmp = tempfile::tempdir().unwrap();
        let spotify = tmp.path().join("Spotify with spaces"); let app = tmp.path().join("resources");
        fs::create_dir_all(spotify.join("Apps/xpui/extensions")).unwrap(); fs::create_dir_all(&app).unwrap();
        fs::write(spotify.join(if stock { "Apps/xpui.spa" } else { "Apps/xpui/index.html" }), "spotify").unwrap();
        let prefs = tmp.path().join("prefs"); fs::write(&prefs, "private settings").unwrap();
        let config = tmp.path().join("config-xpui.ini");
        fs::write(&config, format!("[Setting]\nspotify_path = {}\nprefs_path = {}\n[AdditionalOptions]\ncustom_apps = other-app\nextensions = other.js\n[Preprocesses]\nexpose_apis = 1\n", spotify.display(), prefs.display())).unwrap();
        for name in ASSETS.iter().copied().chain(std::iter::once(LAUNCHER)) { fs::write(app.join(name), format!("content of {name}")).unwrap(); }
        let initial_config = fs::read_to_string(&config).unwrap();
        (tmp, Fake { config, calls: vec![], fail: None, initial_config }, app, spotify)
    }
    fn emulate_applied(app: &Path, spotify: &Path) {
        fs::copy(app.join("index.js"), spotify.join("Apps/xpui/spicetify-routes-album-mode.js")).unwrap();
        fs::copy(app.join("style.css"), spotify.join("Apps/xpui/spicetify-routes-album-mode.css")).unwrap();
        fs::copy(app.join(LAUNCHER), spotify.join("Apps/xpui/extensions").join(LAUNCHER)).unwrap();
    }
    #[test] fn first_launch_bootstraps_a_missing_cli_config() {
        let (_tmp, mut cli, _, _) = fixture(true);
        fs::remove_file(&cli.config).unwrap();
        assert!(inspect(&mut cli).is_ok());
        assert!(cli.calls.contains(&vec!["config".into()]));
    }
    #[test] fn ini_sections_do_not_confuse_other_keys() {
        assert_eq!(setting("[Other]\nkey = wrong\n[Setting]\nkey = a=b\n", "Setting", "key"), "a=b");
    }
    #[test] fn fresh_install_creates_backup_and_preserves_other_apps() {
        let (_tmp, mut cli, app, spotify) = fixture(true); emulate_applied(&app, &spotify);
        assert!(install(&mut cli, &app, &mut |_| {}).is_ok());
        assert!(cli.calls.contains(&vec!["backup".into(), "apply".into()]));
        assert!(fs::read_to_string(&cli.config).unwrap().contains("other-app|album-mode"));
        assert!(fs::read_to_string(&cli.config).unwrap().contains("other.js|album-mode-launcher.js"));
    }
    #[test] fn repair_of_modified_spotify_never_clears_backup_or_restores() {
        let (_tmp, mut cli, app, spotify) = fixture(false); emulate_applied(&app, &spotify);
        install(&mut cli, &app, &mut |_| {}).unwrap();
        assert!(!cli.calls.iter().flatten().any(|a| ["restore", "clear", "backup"].contains(&a.as_str())));
    }
    #[test] fn missing_resources_fail_before_registration() {
        let (_tmp, mut cli, app, _) = fixture(false); fs::remove_file(app.join(LAUNCHER)).unwrap();
        assert!(install(&mut cli, &app, &mut |_| {}).is_err());
        assert!(!cli.calls.iter().any(|a| a[0] == "config"));
    }
    #[test] fn apply_failure_never_reports_success() {
        let (_tmp, mut cli, app, _) = fixture(false); cli.fail = Some("apply".into());
        assert_eq!(install(&mut cli, &app, &mut |_| {}).unwrap_err(), "permission denied");
    }
    #[test] fn stale_applied_files_are_not_success_even_if_cli_exits_zero() {
        let (_tmp, mut cli, app, _) = fixture(false);
        assert!(install(&mut cli, &app, &mut |_| {}).unwrap_err().contains("missing"));
    }
    #[test] fn removal_keeps_other_apps_and_does_not_restore_spotify() {
        let (_tmp, mut cli, _, _) = fixture(false);
        cli.run(&["config", "custom_apps", "album-mode"]).unwrap();
        cli.run(&["config", "extensions", LAUNCHER]).unwrap();
        remove(&mut cli, &mut |_| {}).unwrap();
        let ini = fs::read_to_string(&cli.config).unwrap();
        assert!(ini.contains("custom_apps = other-app\n")); assert!(ini.contains("extensions = other.js\n"));
        assert!(!cli.calls.iter().flatten().any(|s| s == "restore"));
    }
    #[test] fn stale_styles_are_not_reported_as_a_successful_update() {
        let (_tmp, mut cli, app, spotify) = fixture(false); emulate_applied(&app, &spotify);
        fs::write(spotify.join("Apps/xpui/spicetify-routes-album-mode.css"), "outdated").unwrap();
        assert!(install(&mut cli, &app, &mut |_| {}).unwrap_err().contains("older copy"));
    }
    #[test] fn unsupported_packages_are_explicit() { assert!(check_native(Path::new("/var/lib/flatpak/app/spotify")).unwrap_err().contains("native")); }
}
