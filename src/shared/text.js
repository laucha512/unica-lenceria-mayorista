// Ordena el texto de un producto (el que se copia del proveedor) en título corto + descripción.
// Ej.: "*CONJUNTO SOFT *CORPIÑO CON BASE *COLA LESS ENTERA *DETALLE DE PUNTILLA"
//   → título "Conjunto soft" · descripción "Corpiño con base, cola less entera, detalle de puntilla."
// Lo usan el admin (al pegar el texto) y el arreglo de los artículos ya cargados.

const LETTERS = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g;
const isShouting = (s) => {
  const l = (s.match(LETTERS) || []).join('');
  return l.length > 2 && l === l.toUpperCase();
};
/** "CONJUNTO SOFT" → "Conjunto soft" (solo si está todo en mayúsculas). */
const tidy = (s) => {
  let x = s.replace(/\s+/g, ' ').replace(/^[\s.,;:\-–]+|[\s.,;:\-–]+$/g, '').trim();
  if (isShouting(x)) x = x.toLowerCase();
  return x;
};
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** ¿Vale la pena ordenarlo? (texto largo, con asteriscos, viñetas o varias líneas) */
export const looksMessy = (text) => /[*•·\n]/.test(String(text || '')) || String(text || '').length > 70;

export function splitProductText(text) {
  const parts = String(text || '')
    .replace(/\r/g, '')
    .split(/\n+|\s*[*•·]+\s*|\s+[-–]\s+/)
    .map(tidy)
    .filter(Boolean);
  if (!parts.length) return { title: '', description: '' };
  // El título: el primer pedazo (si es muy corto, se le suma el siguiente: "Packs x3" + "bombacha juvenil")
  let title = parts.shift();
  while (title.length < 14 && parts.length) title = `${title} ${parts.shift()}`;
  title = capital(title.replace(/\.(?=\S)/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, 80);
  const rest = parts.map((p, i) => (i === 0 ? capital(p) : p));
  const description = rest.length ? `${rest.join(', ')}.`.replace(/([.!?])\.$/, '$1') : '';
  return { title, description };
}

/* ---------------------------------------------------------------- Publicación completa */
// Texto tipo:
//   ART 3780
//   *BODY SIN RELLENO.
//   *CON ARO
//   *COLOR NEGRO
//   *TALLE 85/90/95
//   *COLOR ANIMAL PRINT
//   *TALLE 85/90
//   *$ 12,000
//   MELIFERA
// → código, título, descripción, colores y talles (por color, si los dice), precio y marca.

const plainText = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const titleCase = (s) => tidy(s).replace(/(^|\s)(\S)/g, (_, sp, c) => sp + c.toUpperCase());
const listOf = (s) => String(s).split(/\s*(?:\/|,|-|\by\b|\be\b)\s*/i).map((x) => x.trim()).filter(Boolean);
/** "$ 12,000" / "12.000" / "$12000,50" → 12000 */
function priceOf(s) {
  const m = String(s).match(/\d[\d.,]*/);
  if (!m) return 0;
  const raw = m[0].replace(/[.,](\d{3})(?=\D|$)/g, '$1').replace(/[.,](\d{1,2})$/, '.$1');
  return Math.round(Number(raw.replace(/[.,](?=\d{3})/g, '')) || 0);
}

/** ¿Es un texto de publicación completa? (código, precio, talles o colores) */
export const looksLikeListing = (text) =>
  /\n/.test(String(text || '')) && /(\bart\.?\s*\d|\$|\btalles?\b|\bcolor(es)?\b)/i.test(String(text || ''));

export function parseListing(text, knownBrands = []) {
  const lines = String(text || '')
    .replace(/\r/g, '')
    .split(/\n+/)
    .map((l) => l.replace(/^[\s*•·\-–]+/, '').trim())
    .filter(Boolean);
  const out = { code: '', title: '', description: '', brand: '', price: 0, presentation: '', sizes: [], colors: [], colorsBySize: {} };
  const brands = new Map(knownBrands.map((b) => [plainText(b), b]));
  const desc = [];
  const pairs = []; // [color, [talles]]
  let lastColors = null;
  for (const line of lines) {
    const low = plainText(line);
    let m;
    if ((m = line.match(/^art(?:[ií]culo)?\.?\s*(?:n[°ºo]\.?\s*)?([\w-]+)/i))) {
      out.code = m[1];
      const rest = line.slice(m[0].length).trim();
      if (rest) desc.push(rest);
      continue;
    }
    if (/^\$|precio/i.test(line) || /^\d[\d.,]*\s*\$?$/.test(line)) {
      out.price = priceOf(line);
      continue;
    }
    if ((m = low.match(/^colou?r(?:es)?\s*:?\s*(.+)$/))) {
      lastColors = listOf(line.replace(/^colou?r(?:es)?\s*:?\s*/i, '')).map(titleCase);
      for (const c of lastColors) pairs.push([c, null]);
      continue;
    }
    if ((m = low.match(/^talles?\s*:?\s*(.+)$/))) {
      const sizes = listOf(line.replace(/^talles?\s*:?\s*/i, '')).map((x) => x.toUpperCase());
      out.sizes.push(...sizes);
      // Talles justo después de un color: son de ese color
      if (lastColors) for (const c of lastColors) pairs.find((p) => p[0] === c && !p[1])?.splice(1, 1, sizes);
      lastColors = null;
      continue;
    }
    if (/^pack\s*x?\s*\d|^x\s*unidad|^por unidad/i.test(line)) {
      out.presentation = titleCase(line).replace(/^Pack\s*x?\s*(\d+).*/i, 'Pack x $1 Unid.');
      continue;
    }
    if (brands.has(low)) {
      out.brand = brands.get(low);
      continue;
    }
    // Última línea en mayúsculas sola y corta: suele ser la marca
    if (line === lines[lines.length - 1] && !out.brand && line.split(/\s+/).length <= 3 && isShouting(line) && desc.length) {
      out.brand = titleCase(line);
      continue;
    }
    desc.push(line);
  }
  const { title, description } = splitProductText(desc.join('\n'));
  out.title = title;
  out.description = description;
  out.colors = [...new Set(pairs.map((p) => p[0]))];
  out.sizes = [...new Set(out.sizes)];
  // Colores por talle solo si cada color dijo sus talles y no son todos iguales
  if (pairs.length && pairs.every((p) => p[1]) && new Set(pairs.map((p) => p[1].join())).size > 1) {
    for (const size of out.sizes) out.colorsBySize[size] = pairs.filter((p) => p[1].includes(size)).map((p) => p[0]);
  }
  return out;
}
