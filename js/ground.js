// הקרקע: תצלום לווין אמיתי, או עיירה מצוירת (דשא, כבישים, נהר, פארקים)
import { makeRng, rgbToHsv, clamp } from './util.js';
import { WALL_COLORS, ROOF_COLORS } from './town.js';

const STREET_NAMES = [
  'הרצל', 'ויצמן', 'בן גוריון', "ז'בוטינסקי", 'רוטשילד', 'ביאליק', 'הנרקיסים', 'הורדים',
  'הדקל', 'האלון', 'הזית', 'התמר', 'השקד', 'הגפן', 'ההגנה', 'הפלמ"ח', 'סוקולוב', 'אחד העם',
  'הרימון', 'החרוב', 'הברוש', 'הגליל', 'הנגב', 'הכרמל', 'התבור', 'יהודה הלוי', 'רש"י',
  'אנה פרנק', "יאנוש קורצ'אק", 'הכלניות', 'הרקפות', 'החצב', 'הדובדבן', 'התאנה', 'האורן',
];

// ---------- גאומטריה קטנה ----------
function distToSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const L = dx * dx + dz * dz || 1;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / L, 0, 1);
  const x = ax + t * dx - px, z = az + t * dz - pz;
  return Math.sqrt(x * x + z * z);
}
export function distToPolyline(px, pz, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = distToSeg(px, pz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (d < best) best = d;
  }
  return best;
}

// ---------- תכנון העיירה המצוירת ----------
export function generateLayout(W, H, seed, specials) {
  const rng = makeRng(seed * 9973 + 17);
  const names = [...STREET_NAMES].sort(() => rng() - 0.5);
  let nameIdx = 0;
  const nextName = () => names[nameIdx++ % names.length];

  // נהר מתפתל
  const riverW = 26;
  const river = [];
  const rz0 = -0.12 * H, rz1 = 0.28 * H, ph = rng.range(0, 6);
  for (let i = 0; i <= 80; i++) {
    const t = i / 80;
    river.push([
      -W / 2 - 30 + t * (W + 60),
      rz0 + (rz1 - rz0) * t + Math.sin(t * Math.PI * 2.3 + ph) * 0.07 * H,
    ]);
  }
  const inRiver = (x, z, pad = 0) => distToPolyline(x, z, river) < riverW / 2 + pad;

  // רשת רחובות
  const xs = [], zs = [];
  for (let x = -W / 2 + 18; x < W / 2 - 10; x += rng.range(52, 68)) xs.push(x);
  for (let z = -H / 2 + 18; z < H / 2 - 10; z += rng.range(52, 68)) zs.push(z);

  const roads = [];
  const addRoad = (x1, z1, x2, z2, main, name) => {
    const w = main ? 10 : 7;
    // מחלקים את הכביש לקטעים כדי לדעת איפה הוא חוצה את הנהר (גשר) או נעצר
    const len = Math.hypot(x2 - x1, z2 - z1);
    const n = Math.max(2, Math.ceil(len / 2));
    let segStart = null;
    const bridges = [];
    let bStart = null;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = x1 + (x2 - x1) * t, z = z1 + (z2 - z1) * t;
      const wet = inRiver(x, z, 4);
      if (main) {
        if (wet && bStart === null) bStart = t;
        if (!wet && bStart !== null) { bridges.push([bStart, t]); bStart = null; }
      } else {
        if (!wet && segStart === null) segStart = t;
        if ((wet || i === n) && segStart !== null) {
          const tt = wet ? t - 1 / n : t;
          if (tt - segStart > 0.02) {
            roads.push({
              x1: x1 + (x2 - x1) * segStart, z1: z1 + (z2 - z1) * segStart,
              x2: x1 + (x2 - x1) * tt, z2: z1 + (z2 - z1) * tt, w, main, name,
            });
          }
          segStart = null;
        }
      }
    }
    if (main) roads.push({ x1, z1, x2, z2, w, main, name, bridges });
  };
  xs.forEach((x, i) => addRoad(x, -H / 2, x, H / 2, i % 3 === 1, nextName()));
  zs.forEach((z, i) => addRoad(-W / 2, z, W / 2, z, i % 3 === 1, nextName()));
  // שדרה אלכסונית
  const diag = { x1: -W / 2, z1: H / 2 - 70, x2: W / 2 - 60, z2: -H / 2, name: 'שדרות הנשיא' };
  addRoad(diag.x1, diag.z1, diag.x2, diag.z2, true, diag.name);
  const diagRoad = roads[roads.length - 1];

  // אזורים שמורים למבנים המיוחדים
  const reserved = specials.map((s) => ({
    x: (s.u - 0.5) * W, z: (s.v - 0.5) * H, r: s.type === 'school' ? 34 : 22,
  }));
  const inReserved = (x, z, pad = 0) => reserved.some((r) => Math.hypot(x - r.x, z - r.z) < r.r + pad);

  const houses = [];
  const trees = [];
  const blocks = [];

  const okSpot = (x, z, r) =>
    Math.abs(x) < W / 2 - r - 2 && Math.abs(z) < H / 2 - r - 2 &&
    !inRiver(x, z, r + 2) &&
    distToSeg(x, z, diagRoad.x1, diagRoad.z1, diagRoad.x2, diagRoad.z2) > diagRoad.w / 2 + r + 1.5 &&
    !inReserved(x, z, r);

  const addHouse = (x, z, rot, w, d, h, t) => {
    if (!okSpot(x, z, Math.max(w, d) * 0.55)) return false;
    houses.push({
      x, z, rot, w, d, h, t,
      c: rng.int(0, WALL_COLORS.length - 1),
      r: rng.int(0, ROOF_COLORS.length - 1),
    });
    return true;
  };
  const addTree = (x, z, kind) => {
    if (!okSpot(x, z, 1.5)) return;
    trees.push({ x, z, s: rng.range(0.8, 1.35), k: kind ?? (rng() < 0.6 ? 0 : rng() < 0.6 ? 1 : 2), c: rng.int(0, 4) });
  };

  // רחובות ראשיים רחבים יותר – צריך לדעת את רוחב הכביש בכל קו
  const xW = xs.map((_, i) => (i % 3 === 1 ? 10 : 7));
  const zW = zs.map((_, i) => (i % 3 === 1 ? 10 : 7));
  const cx = 0, cz = 0;

  for (let i = -1; i < xs.length; i++) {
    for (let j = -1; j < zs.length; j++) {
      const bx0 = (i < 0 ? -W / 2 : xs[i] + xW[i] / 2) + 2;
      const bx1 = (i + 1 >= xs.length ? W / 2 : xs[i + 1] - xW[i + 1] / 2) - 2;
      const bz0 = (j < 0 ? -H / 2 : zs[j] + zW[j] / 2) + 2;
      const bz1 = (j + 1 >= zs.length ? H / 2 : zs[j + 1] - zW[j + 1] / 2) - 2;
      if (bx1 - bx0 < 12 || bz1 - bz0 < 12) continue;
      const mx = (bx0 + bx1) / 2, mz = (bz0 + bz1) / 2;
      const centerDist = Math.hypot(mx - cx, mz - cz) / (W / 2);
      let type = 'houses';
      const roll = rng();
      if (roll < 0.09) type = 'park';
      else if (roll < 0.09 + 0.2 * (1 - centerDist)) type = 'apartments';
      const block = { x0: bx0, x1: bx1, z0: bz0, z1: bz1, type, seed: rng.int(0, 1e6) };
      blocks.push(block);

      if (type === 'park') {
        const n = Math.floor(((bx1 - bx0) * (bz1 - bz0)) / 45);
        for (let k = 0; k < n; k++) {
          const x = rng.range(bx0 + 2, bx1 - 2), z = rng.range(bz0 + 2, bz1 - 2);
          // לא על השבילים באמצע
          if (Math.abs(x - mx) < 3 || Math.abs(z - mz) < 3) continue;
          if (Math.hypot(x - (mx + (bx1 - bx0) * 0.22), z - (mz - (bz1 - bz0) * 0.22)) < (bx1 - bx0) * 0.15) continue;
          addTree(x, z);
        }
        continue;
      }

      const apt = type === 'apartments';
      const rowD = apt ? 11 : 7.5;
      // שורות בתים לאורך ארבע הצלעות של הבלוק
      const fillEdge = (ax, az, bx, bz, nx, nz, rot, inset = 0) => {
        const len = Math.hypot(bx - ax, bz - az);
        const ux = (bx - ax) / len, uz = (bz - az) / len;
        let s = 2.5;
        while (s < len - 3) {
          const w = apt ? rng.range(9, 14) : rng.range(3.4, 5.4);
          const d = apt ? rng.range(7, 9.5) : rng.range(3.6, 5.5);
          const h = apt ? rng.range(8, 17) : rng.range(2.8, 4.4);
          if (s + w > len - 1.5) break;
          const off = d / 2 + 1.5 + inset;
          const x = ax + ux * (s + w / 2) + nx * off;
          const z = az + uz * (s + w / 2) + nz * off;
          if (rng() > 0.06) {
            const t = apt ? 1 : rng() < 0.22 ? 1 : 0;
            addHouse(x, z, rot + rng.range(-2, 2), w, d, t === 1 && !apt ? rng.range(3.5, 7) : h, t);
          } else {
            addTree(x, z);
          }
          s += w + (apt ? rng.range(3, 6) : rng.range(0.8, 2.2));
        }
      };
      const bw = bx1 - bx0, bd = bz1 - bz0;
      fillEdge(bx0, bz0, bx1, bz0, 0, 1, 0);           // צפון
      fillEdge(bx0, bz1, bx1, bz1, 0, -1, 0);          // דרום
      if (bd > rowD * 2 + 6) {
        fillEdge(bx0, bz0 + rowD + 1, bx0, bz1 - rowD - 1, 1, 0, 90);  // מערב
        fillEdge(bx1, bz0 + rowD + 1, bx1, bz1 - rowD - 1, -1, 0, 90); // מזרח
      }
      // שורה פנימית שנייה בבלוקים עמוקים (בתים צפופים כמו בשכונה אמיתית)
      let inner = rowD;
      if (!apt && bw > 34 && bd > 34 && rng() < 0.85) {
        const i2 = rowD + 1;
        fillEdge(bx0 + i2, bz0, bx1 - i2, bz0, 0, 1, 0, i2);
        fillEdge(bx0 + i2, bz1, bx1 - i2, bz1, 0, -1, 0, i2);
        if (bd > rowD * 4 + 8) {
          fillEdge(bx0, bz0 + rowD * 2 + 3, bx0, bz1 - rowD * 2 - 3, 1, 0, 90, i2);
          fillEdge(bx1, bz0 + rowD * 2 + 3, bx1, bz1 - rowD * 2 - 3, -1, 0, 90, i2);
        }
        inner = rowD * 2 + 1;
      }
      // חצרות פנימיות – עצים
      if (bw > inner * 2 + 4 && bd > inner * 2 + 4) {
        const n = Math.floor(((bw - inner * 2) * (bd - inner * 2)) / (apt ? 70 : 30));
        for (let k = 0; k < n; k++) {
          addTree(rng.range(bx0 + inner + 1, bx1 - inner - 1), rng.range(bz0 + inner + 1, bz1 - inner - 1));
        }
      }
    }
  }

  // עצים לאורך המדרכות
  for (const r of roads) {
    const len = Math.hypot(r.x2 - r.x1, r.z2 - r.z1);
    const ux = (r.x2 - r.x1) / len, uz = (r.z2 - r.z1) / len;
    for (let s = 6; s < len - 6; s += rng.range(8, 13)) {
      if (rng() < 0.45) continue;
      const side = rng() < 0.5 ? 1 : -1;
      const off = r.w / 2 + 1.3;
      const x = r.x1 + ux * s - uz * off * side;
      const z = r.z1 + uz * s + ux * off * side;
      addTree(x, z, rng() < 0.4 ? 2 : 0);
    }
  }
  // עצים על גדות הנהר
  for (let i = 0; i < river.length; i += 1) {
    for (const side of [-1, 1]) {
      if (rng() < 0.4) continue;
      const [x, z] = river[i];
      const p = river[Math.min(i + 1, river.length - 1)], q = river[Math.max(i - 1, 0)];
      const dx = p[0] - q[0], dz = p[1] - q[1], L = Math.hypot(dx, dz) || 1;
      const off = riverW / 2 + rng.range(5, 9);
      const tx = x - (dz / L) * off * side, tz = z + (dx / L) * off * side;
      if (!roads.some((r) => distToSeg(tx, tz, r.x1, r.z1, r.x2, r.z2) < r.w / 2 + 2)) addTree(tx, tz, 0);
    }
  }

  // שמות רחובות לחיפוש
  const streets = [];
  const seen = new Set();
  for (const r of roads) {
    if (seen.has(r.name)) continue;
    seen.add(r.name);
    streets.push({ name: 'רחוב ' + r.name, x: (r.x1 + r.x2) / 2, z: (r.z1 + r.z2) / 2 });
  }
  streets.forEach((s) => { if (s.name === 'רחוב שדרות הנשיא') s.name = 'שדרות הנשיא'; });

  return { W, H, roads, river, riverW, blocks, houses, trees, streets, xs, zs };
}

// ---------- ציור הקרקע על קנבס ----------
export function drawLayout(layout, size) {
  const { W, H } = layout;
  const cv = document.createElement('canvas');
  cv.width = size; cv.height = Math.round(size * H / W);
  const ctx = cv.getContext('2d');
  const k = cv.width / W;
  const X = (x) => (x + W / 2) * k;
  const Z = (z) => (z + H / 2) * k;
  const rng = makeRng(4242);

  // דשא בסיס עם כתמים
  ctx.fillStyle = '#8fd16a';
  ctx.fillRect(0, 0, cv.width, cv.height);
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = rng() < 0.5 ? 'rgba(120,190,85,0.25)' : 'rgba(170,225,120,0.25)';
    ctx.beginPath();
    ctx.arc(rng() * cv.width, rng() * cv.height, rng.range(4, 22) * k, 0, Math.PI * 2);
    ctx.fill();
  }

  // בלוקים
  for (const b of layout.blocks) {
    const r = makeRng(b.seed);
    const x = X(b.x0), z = Z(b.z0), w = (b.x1 - b.x0) * k, h = (b.z1 - b.z0) * k;
    if (b.type === 'park') {
      ctx.fillStyle = '#7fd36b';
      roundRect(ctx, x, z, w, h, 6 * k); ctx.fill();
      ctx.strokeStyle = '#5fb84f'; ctx.lineWidth = 1.2 * k; ctx.stroke();
      // שבילים
      ctx.strokeStyle = '#f1dca7'; ctx.lineWidth = 2.6 * k; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + w / 2, z); ctx.lineTo(x + w / 2, z + h);
      ctx.moveTo(x, z + h / 2); ctx.lineTo(x + w, z + h / 2);
      ctx.stroke();
      ctx.beginPath(); ctx.arc(x + w / 2, z + h / 2, Math.min(w, h) * 0.18, 0, Math.PI * 2); ctx.stroke();
      // אגם קטן
      ctx.fillStyle = '#5bb8ea';
      ctx.beginPath();
      ctx.ellipse(x + w * 0.72, z + h * 0.28, w * 0.13, h * 0.1, 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#e9d9a3'; ctx.lineWidth = 1.4 * k; ctx.stroke();
      // מגרש משחקים
      ctx.fillStyle = '#ffcf6b';
      roundRect(ctx, x + w * 0.15, z + h * 0.62, w * 0.22, h * 0.2, 3 * k); ctx.fill();
      ctx.fillStyle = '#ff7b7b'; ctx.fillRect(x + w * 0.19, z + h * 0.66, 2 * k, 2 * k);
      ctx.fillStyle = '#6fb6ff'; ctx.fillRect(x + w * 0.28, z + h * 0.7, 3 * k, 1.5 * k);
      // ערוגות פרחים
      for (let i = 0; i < 18; i++) {
        ctx.fillStyle = r.pick(['#ff6b9a', '#ffd23f', '#ff8a3d', '#c77dff', '#ffffff']);
        ctx.beginPath();
        ctx.arc(x + r() * w, z + r() * h, 0.7 * k, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (b.type === 'apartments') {
      ctx.fillStyle = '#a6d98a';
      ctx.fillRect(x, z, w, h);
      // חניה פנימית
      const pw = w * 0.5, phh = h * 0.22;
      const px = x + (w - pw) / 2, pz = z + (h - phh) / 2;
      if (w > 40 * k && h > 36 * k) {
        ctx.fillStyle = '#8d939e';
        ctx.fillRect(px, pz, pw, phh);
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 0.3 * k;
        for (let s = px + 3 * k; s < px + pw - 1; s += 3 * k) {
          ctx.beginPath(); ctx.moveTo(s, pz); ctx.lineTo(s, pz + phh * 0.38);
          ctx.moveTo(s, pz + phh); ctx.lineTo(s, pz + phh * 0.62); ctx.stroke();
        }
      }
    } else {
      ctx.fillStyle = r() < 0.5 ? '#97d872' : '#9fdc7b';
      ctx.fillRect(x, z, w, h);
      // גדרות חיות / חצרות
      ctx.strokeStyle = 'rgba(90,160,70,0.45)'; ctx.lineWidth = 0.5 * k;
      for (let s = x + 6 * k; s < x + w - 2; s += r.range(5, 8) * k) {
        ctx.beginPath(); ctx.moveTo(s, z); ctx.lineTo(s, z + 9 * k); ctx.moveTo(s, z + h); ctx.lineTo(s, z + h - 9 * k); ctx.stroke();
      }
    }
  }

  // נהר
  const riverPath = () => {
    ctx.beginPath();
    const p = layout.river;
    ctx.moveTo(X(p[0][0]), Z(p[0][1]));
    for (let i = 1; i < p.length - 1; i++) {
      const mx = (X(p[i][0]) + X(p[i + 1][0])) / 2, mz = (Z(p[i][1]) + Z(p[i + 1][1])) / 2;
      ctx.quadraticCurveTo(X(p[i][0]), Z(p[i][1]), mx, mz);
    }
    ctx.lineTo(X(p[p.length - 1][0]), Z(p[p.length - 1][1]));
  };
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  riverPath(); ctx.strokeStyle = '#7ccf63'; ctx.lineWidth = (layout.riverW + 18) * k; ctx.stroke();
  riverPath(); ctx.strokeStyle = '#eedc9e'; ctx.lineWidth = (layout.riverW + 7) * k; ctx.stroke();
  riverPath(); ctx.strokeStyle = '#3f9fdc'; ctx.lineWidth = layout.riverW * k; ctx.stroke();
  riverPath(); ctx.strokeStyle = '#5fb9ee'; ctx.lineWidth = layout.riverW * 0.6 * k; ctx.stroke();
  ctx.setLineDash([4 * k, 9 * k]);
  riverPath(); ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 0.8 * k; ctx.stroke();
  ctx.setLineDash([]);

  // מדרכות
  ctx.lineCap = 'square';
  for (const r of layout.roads) {
    ctx.strokeStyle = '#d9dde3'; ctx.lineWidth = (r.w + 4) * k;
    ctx.beginPath(); ctx.moveTo(X(r.x1), Z(r.z1)); ctx.lineTo(X(r.x2), Z(r.z2)); ctx.stroke();
  }
  // כבישים
  for (const r of layout.roads) {
    ctx.strokeStyle = r.main ? '#5a6170' : '#6a7180'; ctx.lineWidth = r.w * k;
    ctx.beginPath(); ctx.moveTo(X(r.x1), Z(r.z1)); ctx.lineTo(X(r.x2), Z(r.z2)); ctx.stroke();
  }
  // גשרים
  for (const r of layout.roads) {
    if (!r.bridges) continue;
    const dx = r.x2 - r.x1, dz = r.z2 - r.z1, L = Math.hypot(dx, dz);
    const nx = -dz / L, nz = dx / L;
    for (const [a, b] of r.bridges) {
      for (const side of [-1, 1]) {
        const o = (r.w / 2 + 0.8) * side;
        ctx.strokeStyle = '#c8b28a'; ctx.lineWidth = 1.6 * k; ctx.lineCap = 'butt';
        ctx.beginPath();
        ctx.moveTo(X(r.x1 + dx * a + nx * o), Z(r.z1 + dz * a + nz * o));
        ctx.lineTo(X(r.x1 + dx * b + nx * o), Z(r.z1 + dz * b + nz * o));
        ctx.stroke();
      }
    }
  }
  // קווי הפרדה
  for (const r of layout.roads) {
    ctx.setLineDash(r.main ? [] : [3 * k, 3 * k]);
    ctx.strokeStyle = r.main ? '#ffd23f' : 'rgba(255,255,255,0.85)';
    ctx.lineWidth = (r.main ? 0.45 : 0.35) * k; ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(X(r.x1), Z(r.z1)); ctx.lineTo(X(r.x2), Z(r.z2)); ctx.stroke();
  }
  ctx.setLineDash([]);
  // מעברי חציה בצמתים
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  for (const x of layout.xs) {
    for (const z of layout.zs) {
      for (let s = -2; s <= 2; s++) {
        ctx.fillRect(X(x + s * 1.2 - 0.35), Z(z - 9), 0.7 * k, 2.6 * k);
        ctx.fillRect(X(x + s * 1.2 - 0.35), Z(z + 6.4), 0.7 * k, 2.6 * k);
        ctx.fillRect(X(x - 9), Z(z + s * 1.2 - 0.35), 2.6 * k, 0.7 * k);
        ctx.fillRect(X(x + 6.4), Z(z + s * 1.2 - 0.35), 2.6 * k, 0.7 * k);
      }
    }
  }
  // שמות רחובות
  ctx.font = `700 ${2.4 * k}px Rubik, Arial, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.direction = 'rtl';
  const named = new Map();
  for (const r of layout.roads) {
    const len = Math.hypot(r.x2 - r.x1, r.z2 - r.z1);
    if (len < 30) continue;
    let ang = Math.atan2(r.z2 - r.z1, r.x2 - r.x1);
    if (ang > Math.PI / 2) ang -= Math.PI; if (ang < -Math.PI / 2) ang += Math.PI;
    const count = (named.get(r.name) || 0);
    for (const t of [0.27, 0.73]) {
      if (count > 2) break;
      const x = r.x1 + (r.x2 - r.x1) * t, z = r.z1 + (r.z2 - r.z1) * t;
      if (distToPolyline(x, z, layout.river) < layout.riverW) continue;
      ctx.save();
      ctx.translate(X(x), Z(z)); ctx.rotate(ang);
      ctx.lineWidth = 0.5 * k; ctx.strokeStyle = 'rgba(40,45,60,0.9)';
      ctx.strokeText(r.name, 0, 0);
      ctx.fillStyle = '#ffffff'; ctx.fillText(r.name, 0, 0);
      ctx.restore();
    }
    named.set(r.name, count + 1);
  }
  return cv;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---------- תצלום לווין ----------
// מקטין תמונה גדולה מדי לגודל שהכרטיס הגרפי מסוגל להציג
export function fitImage(img, maxSize) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  if (w <= maxSize && h <= maxSize) return img;
  const s = maxSize / Math.max(w, h);
  const cv = document.createElement('canvas');
  cv.width = Math.round(w * s); cv.height = Math.round(h * s);
  const ctx = cv.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, cv.width, cv.height);
  return cv;
}

// "זיהוי גגות" ניסיוני: מחפש בתצלום צבעים של גגות (אדום/כתום/לבן/בז') ושם שם בתים,
// ובאזורים ירוקים־כהים שם עצים. זה לא מושלם – אחר כך מסדרים בעורך.
export function detectFromImage(img, W, H, seed = 1) {
  const rng = makeRng(seed);
  const cell = 5;
  const cols = Math.floor(W / cell), rows = Math.floor(H / cell);
  const sub = 3;
  const cv = document.createElement('canvas');
  cv.width = cols * sub; cv.height = rows * sub;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, cv.width, cv.height);
  let data;
  try { data = ctx.getImageData(0, 0, cv.width, cv.height).data; } catch (e) { return null; }

  const taken = new Uint8Array(cols * rows);
  const houses = [], trees = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let R = 0, G = 0, B = 0;
      for (let y = 0; y < sub; y++) for (let x = 0; x < sub; x++) {
        const i = ((r * sub + y) * cv.width + (c * sub + x)) * 4;
        R += data[i]; G += data[i + 1]; B += data[i + 2];
      }
      const n = sub * sub;
      const { h, s, v } = rgbToHsv(R / n, G / n, B / n);
      const x = (c + 0.5) * cell - W / 2 + rng.range(-1, 1);
      const z = (r + 0.5) * cell - H / 2 + rng.range(-1, 1);

      const water = h > 180 && h < 250 && s > 0.25;
      const green = h > 60 && h < 170 && s > 0.16;
      const red = (h < 32 || h > 340) && s > 0.32 && v > 0.3;
      const bright = v > 0.68 && s < 0.22;
      const beige = h > 20 && h < 55 && s > 0.12 && s < 0.4 && v > 0.55;
      if (water || v < 0.18) continue;
      if (green) {
        if (v < 0.5 && rng() < 0.45) trees.push({ x, z, s: rng.range(0.8, 1.3), k: rng() < 0.7 ? 0 : 2, c: rng.int(0, 4) });
        continue;
      }
      if (!(red || bright || beige)) continue;
      // לא צמוד לבית אחר
      const near = (cc, rr) => cc >= 0 && rr >= 0 && cc < cols && rr < rows && taken[rr * cols + cc];
      if (near(c - 1, r) || near(c, r - 1) || near(c - 1, r - 1) || near(c + 1, r - 1)) continue;
      if (rng() > (red ? 0.9 : 0.6)) continue;
      taken[r * cols + c] = 1;
      const flat = !red;
      houses.push({
        x, z, rot: 0,
        w: rng.range(3.8, 5.2), d: rng.range(3.6, 5), h: flat ? rng.range(3.5, 7) : rng.range(2.8, 4),
        t: flat ? 1 : 0,
        c: rng.int(0, WALL_COLORS.length - 1), r: rng.int(0, ROOF_COLORS.length - 1),
      });
    }
  }
  return { houses, trees };
}
