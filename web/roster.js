/* Lišta dole: kolik zvířat přinesly děti a kdo všechno ve scéně je.

   Vlevo počet úlovků (ukázková zvířata z katalogu se nepočítají, jinak by po
   úklidu lišta tvrdila, že nic nezmizelo), za ním každé zvíře zvlášť — druh
   a jméno z odeslané fotky, ukázková jen druhem. Nejnovější je vpředu, takže právě přidané
   zvíře dítě najde hned na začátku; víc zvířat = delší seznam (zalomí se).

   Klávesa i lištu skryje. */

let bar = null;
let tally = null;
let list = null;

export function init() {
  bar = document.getElementById('roster');
  tally = document.getElementById('tally');
  list = document.getElementById('feed');
}

export function toggle() {
  if (bar) bar.style.display = bar.style.display === 'none' ? '' : 'none';
}

/** Kdo je ve scéně (`nouns` = tvary slova pro 1 / 2–4 / 5+ ze scene.json); přepisuje se při každé změně obsazení. */
export function cast(actors, nouns) {
  if (!tally) return;
  const words = nouns && nouns.length === 3 ? nouns : ['zvíře', 'zvířata', 'zvířat'];
  const kids = actors.filter((a) => !a.ambient).length;
  tally.textContent = kids ? `${kids} ${plural(kids, words)} od dětí` : 'Ukázka: ' + words[1];
  list.textContent = '';
  for (const a of actors.slice().reverse()) {
    const item = document.createElement('span');
    item.className = a.ambient ? 'ev demo' : 'ev';
    item.textContent = a.who ? `${a.label} · ${a.who}` : a.label;
    list.appendChild(item);
  }
}

function plural(n, words) {
  return n === 1 ? words[0] : n >= 2 && n <= 4 ? words[1] : words[2];
}
