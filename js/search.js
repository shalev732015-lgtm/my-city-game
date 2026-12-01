// שורת חיפוש "איפה הבית שלי?" עם השלמה אוטומטית
import { normalizeHe } from './util.js';

export class Search {
  // getItems() מחזיר רשימה של {name, icon, kind, aliases, go()}
  constructor(getItems) {
    this.getItems = getItems;
    this.input = document.getElementById('search');
    this.list = document.getElementById('search-results');
    this.sel = 0;
    this.results = [];
    this.input.addEventListener('input', () => this.update());
    this.input.addEventListener('focus', () => this.update());
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { this.sel = Math.min(this.sel + 1, this.results.length - 1); this.render(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { this.sel = Math.max(this.sel - 1, 0); this.render(); e.preventDefault(); }
      else if (e.key === 'Enter') { if (this.results[this.sel]) this.choose(this.results[this.sel]); }
      else if (e.key === 'Escape') { this.close(); this.input.blur(); }
    });
    document.addEventListener('pointerdown', (e) => {
      if (!e.target.closest('#search-wrap')) this.close();
    });
  }

  score(item, q) {
    const names = [item.name, ...(item.aliases || [])].map(normalizeHe);
    let best = 0;
    for (const n of names) {
      if (n === q) best = Math.max(best, 100);
      else if (n.startsWith(q)) best = Math.max(best, 80);
      else if (n.split(' ').some((w) => w.startsWith(q))) best = Math.max(best, 60);
      else if (n.includes(q)) best = Math.max(best, 40);
    }
    return best + (item.priority || 0);
  }

  update() {
    const q = normalizeHe(this.input.value);
    const items = this.getItems();
    if (!q) {
      // בלי טקסט – מציגים את המקומות המיוחדים
      this.results = items.filter((i) => i.kind !== 'רחוב').slice(0, 8);
    } else {
      this.results = items
        .map((i) => ({ i, s: this.score(i, q) }))
        .filter((r) => r.s > 0)
        .sort((a, b) => b.s - a.s)
        .slice(0, 8)
        .map((r) => r.i);
    }
    this.sel = 0;
    this.render(q);
  }

  render(q) {
    this.list.innerHTML = '';
    if (!this.results.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = q ? 'לא מצאתי 🤔 נסו שם אחר' : 'אין עדיין מקומות';
      this.list.appendChild(li);
    }
    this.results.forEach((r, k) => {
      const li = document.createElement('li');
      li.className = k === this.sel ? 'sel' : '';
      li.innerHTML = `<span>${r.icon || '📍'}</span><span></span><span class="kind">${r.kind || ''}</span>`;
      li.children[1].textContent = r.name;
      li.addEventListener('pointerdown', (e) => { e.preventDefault(); this.choose(r); });
      this.list.appendChild(li);
    });
    this.list.hidden = false;
  }

  choose(item) {
    this.input.value = item.name;
    this.close();
    this.input.blur();
    item.go();
  }

  close() { this.list.hidden = true; }
}
