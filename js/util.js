// כלים קטנים שכל שאר הקבצים משתמשים בהם

// מחולל מספרים אקראיים עם "זרע" – כדי שהעיירה המצוירת תיראה אותו דבר בכל פעם
export function makeRng(seed = 1) {
  let a = seed >>> 0;
  const rng = () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.range = (min, max) => min + rng() * (max - min);
  rng.int = (min, max) => Math.floor(rng.range(min, max + 1));
  rng.pick = (arr) => arr[Math.floor(rng() * arr.length)];
  rng.chance = (p) => rng() < p;
  return rng;
}

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOut = (t) => 1 - Math.pow(1 - t, 3);

// טעינת תמונה. מחזיר null אם הקובץ לא קיים
export function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

// מנסה כמה סיומות לאותו שם קובץ, ומחזיר את הראשונה שקיימת
export async function loadFirstImage(base, exts) {
  for (const ext of exts) {
    const img = await loadImage(`${base}.${ext}`);
    if (img) return { img, src: `${base}.${ext}` };
  }
  return null;
}

// מחפש תמונות 1..max בתיקייה (jpg / png / jpeg / JPG), מדלג על מה שלא קיים
export async function probeFolderImages(folder, max = 15) {
  const exts = ['jpg', 'png', 'jpeg', 'JPG', 'PNG', 'webp'];
  const tasks = [];
  for (let i = 1; i <= max; i++) tasks.push(loadFirstImage(`${folder}/${i}`, exts));
  const results = await Promise.all(tasks);
  return results.filter(Boolean).map((r) => ({
    src: r.src,
    img: r.img,
    w: r.img.naturalWidth,
    h: r.img.naturalHeight,
    isPano: Math.abs(r.img.naturalWidth / r.img.naturalHeight - 2) < 0.12,
  }));
}

// טוען רשימת קבצים ידועה מתיקייה
export async function loadImageList(folder, names) {
  const res = await Promise.all(names.map((n) => loadImage(`${folder}/${encodeURIComponent(n)}`).then((img) => img && { img, src: `${folder}/${encodeURIComponent(n)}` })));
  return res.filter(Boolean).map((r) => ({
    src: r.src, img: r.img, w: r.img.naturalWidth, h: r.img.naturalHeight,
    isPano: Math.abs(r.img.naturalWidth / r.img.naturalHeight - 2) < 0.12,
  }));
}

// ניקוי טקסט לחיפוש בעברית (ניקוד, גרשיים, רווחים)
export function normalizeHe(s) {
  return (s || '')
    .toLowerCase()
    .replace(/[֑-ׇ]/g, '')
    .replace(/["'״׳`]/g, '')
    .replace(/[-_.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// הודעה קופצת קטנה
export function toast(text, ms = 3200) {
  const box = document.getElementById('toasts');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  box.appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity .5s';
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 500);
  }, ms);
}

// חלון הודעה עם HTML
export function showModal(html) {
  const modal = document.getElementById('modal');
  document.getElementById('modal-body').innerHTML = html;
  modal.hidden = false;
  return new Promise((resolve) => {
    const ok = document.getElementById('modal-ok');
    const close = () => { modal.hidden = true; ok.removeEventListener('click', close); resolve(); };
    ok.addEventListener('click', close);
  });
}

export function isMobile() {
  return matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad/i.test(navigator.userAgent);
}

// המרת צבע HSV (לזיהוי גגות בתצלום)
export function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max };
}
