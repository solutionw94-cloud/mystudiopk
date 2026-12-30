(() => {
const canvas = $('#vCanvas'), ctx = canvas.getContext('2d');
let clips = [], selected = null, music = null, time = 0, playing = false, exporting = null, last = 0, audio = null, active = null;

const length = (c) => (c.type === 'image' ? c.dur : (c.out - c.in) / c.speed);
const total = () => clips.reduce((n, c) => n + length(c), 0);
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function at(t) {
  let start = 0;
  for (const c of clips) {
    if (t < start + length(c)) return { c, local: t - start };
    start += length(c);
  }
  const c = clips.at(-1);
  return c ? { c, local: length(c) } : null;
}
const startOf = (clip) => clips.slice(0, clips.indexOf(clip)).reduce((n, c) => n + length(c), 0);

// Sound goes through Web Audio so it reaches both the speakers and the export.
function audioSetup() {
  if (!audio) { const ac = new AudioContext(); audio = { ac, out: ac.createMediaStreamDestination() }; }
  audio.ac.resume();
  [...clips.filter((c) => c.type === 'video'), ...(music ? [music] : [])].forEach((c) => {
    if (c.gain) return;
    const src = audio.ac.createMediaElementSource(c.el);
    c.gain = audio.ac.createGain();
    src.connect(c.gain);
    c.gain.connect(audio.ac.destination);
    c.gain.connect(audio.out);
    c.gain.gain.value = c.volume;
  });
}

function render() {
  const hit = at(time);
  if (!hit) { ctx.clearRect(0, 0, canvas.width, canvas.height); return; }
  const { c } = hit;
  const w = c.type === 'video' ? c.el.videoWidth : c.el.width, h = c.type === 'video' ? c.el.videoHeight : c.el.height;
  if (c.type === 'video' && c.el.readyState < 2) return;
  const k = Math.min(canvas.width / w, canvas.height / h);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.filter = FILTERS[c.filter] || 'none';
  ctx.drawImage(c.el, (canvas.width - w * k) / 2, (canvas.height - h * k) / 2, w * k, h * k);
  ctx.filter = 'none';
  if (c.caption) {
    const size = Math.round(canvas.width * 0.045);
    ctx.font = `700 ${size}px "Segoe UI", sans-serif`;
    ctx.textAlign = 'center'; ctx.lineJoin = 'round'; ctx.lineWidth = size / 5;
    ctx.strokeStyle = '#000c'; ctx.fillStyle = '#fff';
    const y = canvas.height - size * 1.4;
    ctx.strokeText(c.caption, canvas.width / 2, y, canvas.width * 0.92);
    ctx.fillText(c.caption, canvas.width / 2, y, canvas.width * 0.92);
  }
}

// Bring the media elements in line with the playhead.
function sync(force) {
  const hit = at(time);
  if (active && active !== hit?.c && active.type === 'video') active.el.pause();
  active = hit?.c || null;
  if (hit && hit.c.type === 'video') {
    const { c, local } = hit, want = Math.min(c.in + local * c.speed, c.out - 0.03);
    c.el.playbackRate = c.speed;
    if (force || Math.abs(c.el.currentTime - want) > 0.35) c.el.currentTime = want;
    if (playing && c.el.paused) c.el.play().catch(() => {});
    if (!playing) c.el.pause();
  }
  if (music) {
    if (playing && time < music.el.duration) {
      if (force || Math.abs(music.el.currentTime - time) > 0.35) music.el.currentTime = time;
      if (music.el.paused) music.el.play().catch(() => {});
    } else music.el.pause();
  }
}
function position() {
  const t = total();
  $('#vSeek').value = t ? (time / t) * 1000 : 0;
  $('#vTime').textContent = `${fmt(time)} / ${fmt(t)}`;
}
function tick(now) {
  if (!playing) return;
  const hit = at(time);
  // Wait while a video is still seeking, so no part is skipped.
  const waiting = hit?.c.type === 'video' && (hit.c.el.seeking || hit.c.el.readyState < 2);
  if (!waiting) time += Math.min((now - last) / 1000, 0.1);
  last = now;
  if (time >= total()) { time = total(); position(); pause(); exporting?.finish(); return; }
  sync(false); render(); position();
  if (exporting) $('#exportBar').value = time / total();
  requestAnimationFrame(tick);
}
function play() {
  if (!clips.length) return;
  audioSetup();
  if (time >= total() - 0.05) time = 0;
  playing = true; $('#vPlay').textContent = 'Pause';
  sync(true);
  last = performance.now();
  requestAnimationFrame(tick);
}
function pause() {
  playing = false; $('#vPlay').textContent = 'Play';
  clips.forEach((c) => c.type === 'video' && c.el.pause());
  music?.el.pause();
}
window.pauseVideo = pause;
function seek(t) {
  time = Math.max(0, Math.min(t, total()));
  sync(true); render(); position();
}

function refresh() {
  if (!clips.includes(selected)) selected = clips[0] || null;
  const list = $('#vList'), line = $('#vTimeline');
  list.textContent = ''; line.textContent = '';
  clips.forEach((c, i) => {
    const label = `${i + 1}. ${c.name} · ${length(c).toFixed(1)}s`;
    const pick = () => { selected = c; pause(); refresh(); seek(startOf(c) + 0.01); };
    const li = document.createElement('li'), a = document.createElement('button'), b = document.createElement('button');
    a.textContent = b.textContent = label;
    a.onclick = b.onclick = pick;
    a.className = b.className = c === selected ? 'on' : '';
    b.style.flex = `${length(c)} 0 0`;
    li.append(a); list.append(li); line.append(b);
  });
  $('#vPlay').disabled = $('#vExport').disabled = !clips.length;
  $('#clipBox').hidden = !selected;
  $('#noClip').hidden = !!selected;
  if (selected) {
    const video = selected.type === 'video';
    $('#trimBox').hidden = $('#avBox').hidden = $('#cSplit').hidden = !video;
    $('#durBox').hidden = video;
    if (video) { $('#cIn').value = selected.in.toFixed(1); $('#cOut').value = selected.out.toFixed(1); $('#cSpeed').value = selected.speed; $('#cVol').value = selected.volume * 100; }
    else $('#cDur').value = selected.dur;
    $('#cFilter').value = selected.filter;
    $('#cCap').value = selected.caption;
  }
  time = Math.min(time, total());
  position();
  window.dirty = window.dirty || clips.length > 0;
}

// Resolve once the file's length is known (some recordings report Infinity at first).
function media(tag, url) {
  return new Promise((resolve, reject) => {
    const el = document.createElement(tag);
    el.preload = 'auto'; el.playsInline = true;
    el.onerror = () => reject(new Error('unreadable'));
    el.onloadedmetadata = () => {
      if (Number.isFinite(el.duration)) return resolve(el);
      el.ondurationchange = () => { if (Number.isFinite(el.duration)) { el.ondurationchange = null; el.currentTime = 0; resolve(el); } };
      el.currentTime = 1e9;
    };
    el.src = url;
  });
}
function watch(el) { el.onseeked = el.onloadeddata = () => { if (!playing) render(); }; }
const base = { filter: 'None', caption: '', speed: 1, volume: 1 };

async function addFiles(files) {
  for (const f of files) {
    const url = URL.createObjectURL(f);
    try {
      if (f.type.startsWith('image/')) {
        const el = await createImageBitmap(f);
        clips.push({ ...base, type: 'image', name: f.name, el, dur: 3 });
      } else {
        const el = await media('video', url);
        watch(el);
        clips.push({ ...base, type: 'video', name: f.name, url, el, in: 0, out: el.duration, max: el.duration });
      }
    } catch { toast(`${f.name} could not be opened. Try an MP4 or WebM file.`); }
  }
  refresh(); seek(time);
}
function change(fn) { if (!selected) return; pause(); fn(selected); refresh(); seek(time); }

$('#cIn').onchange = (e) => change((c) => (c.in = Math.max(0, Math.min(Number(e.target.value) || 0, c.out - 0.2))));
$('#cOut').onchange = (e) => change((c) => (c.out = Math.min(c.max, Math.max(Number(e.target.value) || c.max, c.in + 0.2))));
$('#cDur').onchange = (e) => change((c) => (c.dur = Math.max(0.5, Math.min(60, Number(e.target.value) || 3))));
$('#cSpeed').onchange = (e) => change((c) => (c.speed = Number(e.target.value)));
$('#cVol').oninput = (e) => { if (!selected) return; selected.volume = e.target.value / 100; if (selected.gain) selected.gain.gain.value = selected.volume; };
$('#cFilter').onchange = (e) => change((c) => (c.filter = e.target.value));
$('#cCap').oninput = (e) => { if (selected) { selected.caption = e.target.value; render(); } };
$('#cDel').onclick = () => change((c) => { clips.splice(clips.indexOf(c), 1); if (active === c) active = null; selected = null; });
const move = (step) => change((c) => {
  const i = clips.indexOf(c), j = i + step;
  if (j < 0 || j >= clips.length) return;
  [clips[i], clips[j]] = [clips[j], clips[i]];
  time = startOf(c);
});
$('#cLeft').onclick = () => move(-1);
$('#cRight').onclick = () => move(1);
$('#cSplit').onclick = async () => {
  const c = selected;
  pause();
  const cut = c.in + (time - startOf(c)) * c.speed;
  if (!(cut > c.in + 0.2 && cut < c.out - 0.2)) return toast('Move the position slider inside this clip first.');
  const el = await media('video', c.url);
  watch(el);
  clips.splice(clips.indexOf(c) + 1, 0, { ...c, el, gain: null, in: cut });
  c.out = cut;
  refresh(); seek(time);
};

Object.keys(FILTERS).forEach((n) => $('#cFilter').add(new Option(n, n)));
$('#vAdd').onclick = () => $('#vFile').click();
$('#vFile').onchange = async (e) => { await addFiles([...e.target.files]); e.target.value = ''; };
$('#vMusicBtn').onclick = () => $('#mFile').click();
$('#mFile').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const el = await media('audio', URL.createObjectURL(f));
    music?.el.pause(); music?.gain?.disconnect();
    music = { el, volume: $('#musicVol').value / 100 };
    $('#musicName').textContent = f.name; $('#musicBox').hidden = false;
  } catch { toast('This music file could not be opened.'); }
};
$('#musicVol').oninput = (e) => { if (!music) return; music.volume = e.target.value / 100; if (music.gain) music.gain.gain.value = music.volume; };
$('#musicDel').onclick = () => { music?.el.pause(); music?.gain?.disconnect(); music = null; $('#musicBox').hidden = true; };
$('#vPlay').onclick = () => (playing ? pause() : play());
$('#vSeek').oninput = (e) => { pause(); seek((e.target.value / 1000) * total()); };
$('#vRatio').onchange = (e) => { [canvas.width, canvas.height] = e.target.value.split('x').map(Number); render(); };

$('#vExport').onclick = () => {
  if (!window.MediaRecorder) return toast('This browser cannot export video. Use Chrome or Edge.');
  pause(); audioSetup();
  const type = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
  const stream = canvas.captureStream(30);
  audio.out.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6 }), parts = [];
  let keep = false;
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  rec.onstop = () => {
    stream.getVideoTracks().forEach((t) => t.stop());
    $('#exportBox').close(); exporting = null;
    if (!keep) return toast('Export cancelled.');
    download(new Blob(parts, { type }), 'video.' + (type.includes('mp4') ? 'mp4' : 'webm'));
    window.dirty = false;
  };
  exporting = {
    finish() { keep = true; if (rec.state !== 'inactive') rec.stop(); },
    cancel() { pause(); if (rec.state !== 'inactive') rec.stop(); },
  };
  $('#exportBar').value = 0;
  $('#exportBox').showModal();
  time = 0; sync(true);
  // Give the first video a moment to seek before recording starts.
  setTimeout(() => { if (!exporting) return; render(); rec.start(500); play(); }, 400);
};
$('#exportCancel').onclick = () => exporting?.cancel();
$('#exportBox').oncancel = (e) => { e.preventDefault(); exporting?.cancel(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (exporting) exporting.cancel(); else pause(); } });
})();
