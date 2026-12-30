const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const FILTERS = { None: '', Warm: 'sepia(35%) saturate(130%)', Cool: 'hue-rotate(15deg) saturate(110%)', Vivid: 'saturate(160%) contrast(110%)', Soft: 'brightness(108%) contrast(90%)', 'Black and white': 'grayscale(100%)', Vintage: 'sepia(60%) contrast(90%)', Invert: 'invert(100%)' };

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 4000);
}
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function go(id) {
  if (id !== 'video') window.pauseVideo?.();
  $$('.screen').forEach((s) => (s.hidden = s.id !== id));
}
$$('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));

addEventListener('beforeunload', (e) => { if (window.dirty) e.preventDefault(); });

let installEvent;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; $('#install').hidden = false; });
$('#install').onclick = async () => { await installEvent.prompt(); $('#install').hidden = true; };
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
