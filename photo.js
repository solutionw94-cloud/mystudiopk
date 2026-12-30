(() => {
const canvas = $('#pCanvas'), ctx = canvas.getContext('2d');
const fresh = () => ({ brightness: 100, contrast: 100, saturate: 100, blur: 0, filter: 'None' });
let base = null, adj = fresh(), items = [], history = [], future = [], tool = 'adjust', drag = null, crop = null;

const filterString = () => `brightness(${adj.brightness}%) contrast(${adj.contrast}%) saturate(${adj.saturate}%) blur(${adj.blur * base.width / 1000}px) ${FILTERS[adj.filter]}`;
const snapshot = () => ({ base, adj: { ...adj }, items: structuredClone(items) });

// Call before every change so it can be undone.
function remember() {
  history.push(snapshot());
  if (history.length > 25) history.shift();
  future = [];
  window.dirty = true;
  buttons();
}
function restore(s) {
  base = s.base; adj = { ...s.adj }; items = structuredClone(s.items);
  syncControls(); draw(); buttons();
}
function buttons() {
  $('#pUndo').disabled = !history.length;
  $('#pRedo').disabled = !future.length;
  $('#pSave').disabled = !base;
}
function syncControls() {
  $$('[data-adj]').forEach((i) => (i.value = adj[i.dataset.adj]));
  $$('#pFilters button').forEach((b) => b.classList.toggle('primary', b.textContent === adj.filter));
}
function paintItem(c, it) {
  c.save();
  if (it.type === 'stroke') {
    c.strokeStyle = c.fillStyle = it.color; c.lineWidth = it.size; c.lineCap = c.lineJoin = 'round';
    c.beginPath(); c.moveTo(it.pts[0].x, it.pts[0].y);
    it.pts.forEach((p) => c.lineTo(p.x, p.y));
    c.stroke();
  } else {
    c.font = `700 ${it.size}px "Segoe UI", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = it.color; c.shadowColor = '#0009'; c.shadowBlur = it.size / 8;
    c.fillText(it.text, it.x, it.y);
  }
  c.restore();
}
function paint(target) {
  const c = target.getContext('2d');
  target.width = base.width; target.height = base.height;
  c.filter = filterString();
  c.drawImage(base, 0, 0);
  c.filter = 'none';
  items.forEach((it) => paintItem(c, it));
}
function draw() { if (base) paint(canvas); }

function newCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

async function load(file) {
  if (!file || !file.type.startsWith('image/')) return toast('Please choose a photo.');
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 4096 / Math.max(bmp.width, bmp.height));
    base = newCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
    base.getContext('2d').drawImage(bmp, 0, 0, base.width, base.height);
    adj = fresh(); items = []; history = []; future = [];
    $('#pDrop').hidden = true; $('#pWrap').hidden = false;
    syncControls(); draw(); buttons();
    if (k < 1) toast('Large photo: resized to 4096 px on the long side.');
  } catch { toast('This photo could not be opened.'); }
}

// Draw text and strokes into the pixels before changing the photo's shape.
function flattened() {
  const c = newCanvas(base.width, base.height), x = c.getContext('2d');
  x.drawImage(base, 0, 0);
  items.forEach((it) => paintItem(x, it));
  return c;
}
function geometry(kind) {
  if (!base) return;
  remember();
  const src = flattened(), turn = kind === 'left' || kind === 'right';
  const out = newCanvas(turn ? src.height : src.width, turn ? src.width : src.height), x = out.getContext('2d');
  x.translate(out.width / 2, out.height / 2);
  if (turn) x.rotate((kind === 'right' ? 1 : -1) * Math.PI / 2);
  if (kind === 'fh') x.scale(-1, 1);
  if (kind === 'fv') x.scale(1, -1);
  x.drawImage(src, -src.width / 2, -src.height / 2);
  base = out; items = []; draw();
}

function point(e) {
  const r = canvas.getBoundingClientRect();
  return { x: Math.max(0, Math.min(canvas.width, (e.clientX - r.left) * canvas.width / r.width)), y: Math.max(0, Math.min(canvas.height, (e.clientY - r.top) * canvas.height / r.height)) };
}
function hit(p) {
  return [...items].reverse().find((it) => {
    if (it.type !== 'text') return false;
    ctx.font = `700 ${it.size}px "Segoe UI", sans-serif`;
    return Math.abs(p.x - it.x) < ctx.measureText(it.text).width / 2 + 10 && Math.abs(p.y - it.y) < it.size * 0.7;
  });
}
function showCrop() {
  const box = $('#cropBox');
  box.hidden = !crop;
  if (!crop) return;
  const k = canvas.clientWidth / canvas.width;
  Object.assign(box.style, { left: crop.x * k + 'px', top: crop.y * k + 'px', width: crop.w * k + 'px', height: crop.h * k + 'px' });
}
canvas.onpointerdown = (e) => {
  canvas.setPointerCapture(e.pointerId);
  const p = point(e);
  if (tool === 'crop') { drag = { type: 'crop', start: p }; crop = null; showCrop(); }
  else if (tool === 'draw') {
    remember();
    const s = { type: 'stroke', color: $('#dColor').value, size: $('#dSize').value * base.width / 1000, pts: [p] };
    items.push(s); drag = { type: 'draw', s }; draw();
  } else {
    const it = hit(p);
    if (it) { remember(); const target = items[items.indexOf(it)]; drag = { type: 'move', it: target, dx: p.x - it.x, dy: p.y - it.y }; }
  }
};
canvas.onpointermove = (e) => {
  if (!drag) return;
  const p = point(e);
  if (drag.type === 'draw') { drag.s.pts.push(p); draw(); }
  else if (drag.type === 'move') { drag.it.x = p.x - drag.dx; drag.it.y = p.y - drag.dy; draw(); }
  else {
    const s = drag.start, ratio = Number($('#cropRatio').value);
    let w = p.x - s.x, h = p.y - s.y;
    if (ratio) {
      const sx = Math.sign(w) || 1, sy = Math.sign(h) || 1;
      const maxW = sx > 0 ? canvas.width - s.x : s.x, maxH = sy > 0 ? canvas.height - s.y : s.y;
      const width = Math.min(Math.abs(w), maxW, maxH * ratio);
      w = width * sx; h = width / ratio * sy;
    }
    crop = { x: Math.min(s.x, s.x + w), y: Math.min(s.y, s.y + h), w: Math.abs(w), h: Math.abs(h) };
    showCrop();
  }
};
canvas.onpointerup = canvas.onpointercancel = () => (drag = null);

$('#cropApply').onclick = () => {
  if (!crop || crop.w < 10 || crop.h < 10) return toast('Drag on the photo first.');
  remember();
  const out = newCanvas(Math.round(crop.w), Math.round(crop.h));
  out.getContext('2d').drawImage(flattened(), crop.x, crop.y, crop.w, crop.h, 0, 0, out.width, out.height);
  base = out; items = []; crop = null; showCrop(); draw();
};

$$('#pTools button').forEach((b) => (b.onclick = () => {
  tool = b.dataset.tool; crop = null; showCrop();
  $$('#pTools button').forEach((x) => x.classList.toggle('on', x === b));
  $$('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== tool));
}));
$$('[data-adj]').forEach((i) => {
  let changing = false;
  i.oninput = () => { if (!base) return; if (!changing) { remember(); changing = true; } adj[i.dataset.adj] = Number(i.value); draw(); };
  i.onchange = () => (changing = false);
});
Object.keys(FILTERS).forEach((name) => {
  const b = document.createElement('button');
  b.className = 'btn'; b.textContent = name;
  b.onclick = () => { if (!base) return toast('Open a photo first.'); remember(); adj.filter = name; syncControls(); draw(); };
  $('#pFilters').append(b);
});
function addItem(text, size, color) {
  if (!base) return toast('Open a photo first.');
  if (!text.trim()) return;
  remember();
  items.push({ type: 'text', text, size, color, x: base.width / 2, y: base.height / 2 });
  draw();
}
['★', '❤', '✔', '➜', '●', '😀', '🎉', '🔥'].forEach((s) => {
  const b = document.createElement('button');
  b.className = 'btn'; b.textContent = s;
  b.onclick = () => addItem(s, Math.round(base?.width * 0.12), '#ffd166');
  $('#pStickers').append(b);
});
$('#tAdd').onclick = () => addItem($('#tText').value, Math.round($('#tSize').value / 100 * base?.width), $('#tColor').value);
$$('[data-remove]').forEach((b) => (b.onclick = () => { if (items.length) { remember(); items.pop(); draw(); } }));
$$('[data-geo]').forEach((b) => (b.onclick = () => geometry(b.dataset.geo)));
$('#pSharpen').onclick = () => {
  if (!base) return;
  remember();
  const w = base.width, h = base.height, out = newCanvas(w, h), x = out.getContext('2d');
  x.drawImage(base, 0, 0);
  const img = x.getImageData(0, 0, w, h), d = img.data, s = new Uint8ClampedArray(d), a = 0.5;
  for (let y = 1; y < h - 1; y++) for (let i = (y * w + 1) * 4, end = (y * w + w - 1) * 4; i < end; i += 4)
    for (let c = 0; c < 3; c++) d[i + c] = s[i + c] * (1 + 4 * a) - a * (s[i + c - 4] + s[i + c + 4] + s[i + c - w * 4] + s[i + c + w * 4]);
  x.putImageData(img, 0, 0);
  base = out; draw();
};
$('#pReset').onclick = () => { if (!base) return; remember(); adj = fresh(); syncControls(); draw(); };
$('#pUndo').onclick = () => { if (history.length) { future.push(snapshot()); restore(history.pop()); } };
$('#pRedo').onclick = () => { if (future.length) { history.push(snapshot()); restore(future.pop()); } };
$('#pSave').onclick = () => {
  const type = $('#pFormat').value, out = newCanvas(base.width, base.height);
  paint(out);
  if (type === 'image/jpeg') { const x = out.getContext('2d'); x.globalCompositeOperation = 'destination-over'; x.fillStyle = '#fff'; x.fillRect(0, 0, out.width, out.height); }
  out.toBlob((blob) => { download(blob, 'photo.' + ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' })[blob.type]); window.dirty = false; }, type, 0.92);
};
$('#pOpen').onclick = $('#pDrop').onclick = () => $('#pFile').click();
$('#pFile').onchange = (e) => { load(e.target.files[0]); e.target.value = ''; };
$('#pStage').ondragover = (e) => e.preventDefault();
$('#pStage').ondrop = (e) => { e.preventDefault(); load(e.dataTransfer.files[0]); };
syncControls();
})();
