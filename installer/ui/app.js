/* No shell, filesystem or arbitrary-URL API is exposed to this UI. */
const { invoke } = window.__TAURI__.core;
const $ = id => document.getElementById(id);
let ready = false, busy = false, platform = '';
function controls() {
    ['install', 'repair', 'remove'].forEach(id => { $(id).disabled = busy || !ready; });
    ['check', 'confirm-remove', 'grant-linux'].forEach(id => { $(id).disabled = busy; });
    $('progress').hidden = !busy;
}
function showError(error) {
    $('status').textContent = 'The operation did not complete. Resolve the issue and retry.';
    $('error').textContent = String(error).replace(/\u001b\[[0-9;]*m/g, '');
    $('details').hidden = false;
    $('details').open = true;
    $('help').hidden = false;
    $('grant-linux').hidden = platform !== 'linux';
    $('linux-note').hidden = platform !== 'linux';
    if (platform === 'macos') $('permission-copy').textContent = 'In System Settings → Privacy & Security → App Management, allow Album Mode Installer. Quit and reopen this installer, then retry.';
}
async function check() {
    busy = true; ready = false; controls();
    $('status').textContent = 'Checking your setup…';
    try {
        const info = await invoke('inspect');
        platform = info.platform;
        $('setup').textContent = `Spotify found · Spicetify ${info.cli_version} · ${info.installed ? 'Album Mode registered' : 'Ready to install'}`;
        $('status').textContent = 'Ready. Choose Install / update, Repair, or Remove.';
        ready = true;
    } catch (error) { $('setup').textContent = 'Setup needs attention. Open the guide or retry after opening Spotify and signing in.'; showError(error); }
    finally { busy = false; controls(); }
}
async function perform(action) {
    busy = true; controls();
    $('removal').hidden = true; $('open').hidden = true; $('details').hidden = true; $('help').hidden = true;
    try {
        $('status').textContent = await invoke('perform', { action });
        $('open').hidden = false;
        $('setup').textContent = action === 'remove' ? 'Album Mode disabled. Other customizations were kept.' : 'Album Mode installed and applied files verified.';
    } catch (error) { showError(error); }
    finally { busy = false; controls(); }
}
$('check').onclick = check;
$('install').onclick = () => perform('install');
$('repair').onclick = () => perform('repair');
$('remove').onclick = () => { $('removal').hidden = false; };
$('cancel-remove').onclick = () => { $('removal').hidden = true; };
$('confirm-remove').onclick = () => perform('remove');
$('open').onclick = () => invoke('open_spotify').catch(showError);
$('permissions').onclick = () => invoke('open_help', { topic: 'permissions' }).catch(showError);
$('setup-help').onclick = () => invoke('open_help', { topic: 'setup' }).catch(showError);
$('issues').onclick = () => invoke('open_help', { topic: 'issues' }).catch(showError);
$('grant-linux').onclick = async () => {
    busy = true; controls();
    try { $('status').textContent = await invoke('grant_linux_access'); }
    catch (error) { showError(error); }
    finally { busy = false; controls(); }
};
async function start() {
    await window.__TAURI__.event.listen('progress', event => { $('status').textContent = event.payload; });
    await check();
}
start().catch(showError);
