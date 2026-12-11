// Asistente para cargar publicaciones: ordena el texto que se copia del proveedor.
// Aprende de lo que ya está cargado en la web (marcas, colores, talles, cómo se titulan las prendas
// y en qué categoría van) para separar bien título, descripción, precio, marca, talles y colores.
// Lo usan el admin (al pegar el texto) y el arreglo de los artículos ya cargados.

const LETTERS = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g;
const isShouting = (s) => {
  const l = (s.match(LETTERS) || []).join('');
  return l.length > 2 && l === l.toUpperCase();
};
/** "CONJUNTO SOFT" → "conjunto soft" (solo si está todo en mayúsculas) y sin signos sueltos en las puntas. */
const tidy = (s) => {
  let x = String(s)
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,;:\-–/*•·|]+|[\s.,;:\-–/*•·|]+$/g, '')
    .trim();
  if (isShouting(x)) x = x.toLowerCase();
  return x;
};
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const plainText = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const titleCase = (s) => tidy(s).replace(/(^|\s)(\S)/g, (_, sp, c) => sp + c.toUpperCase());
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** ¿Vale la pena ordenarlo? (texto largo, con asteriscos, barras, viñetas, precio o varias líneas) */
export const looksMessy = (text) => {
  const t = String(text || '');
  return /[*•·\n$|]|[a-z]\s*\/\s*[a-z]/i.test(t) || t.length > 70;
};

/**
 * Separa un texto en pedazos: por renglones, asteriscos, viñetas, " - " y barras entre palabras.
 * Las barras entre números se respetan (1/2 pierna, 3/4, 7/8).
 */
const pieces = (text) =>
  String(text || '')
    .replace(/\r/g, '')
    .split(/\n+|\s*[*•·|]+\s*|\s+[-–]\s+|(?<=[A-Za-zÁÉÍÓÚÑáéíóúñ.])\s*\/\s*(?=[A-Za-zÁÉÍÓÚÑáéíóúñ])/)
    .map(tidy)
    .filter(Boolean);

export function splitProductText(text) {
  const parts = pieces(text);
  if (!parts.length) return { title: '', description: '' };
  // El título: el primer pedazo (si es muy corto, se le suma el siguiente: "Packs x3" + "bombacha juvenil")
  let title = parts.shift();
  // Si es muy corto se le suma lo siguiente, pero solo hasta la primera coma ("Packs x3" + "cola less entera")
  while (title.length < 14 && parts.length) {
    const [first, ...others] = parts.shift().split(/\s*,\s*/);
    title = `${title} ${first}`;
    if (others.length) parts.unshift(others.join(', '));
  }
  title = capital(title.replace(/\.(?=[A-Za-z])/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, 80);
  const rest = parts.map((p, i) => (i === 0 ? capital(p) : p));
  const description = rest.length ? `${rest.join(', ')}.`.replace(/([.!?])\.$/, '$1') : '';
  return { title, description };
}

/* ---------------------------------------------------------------- Publicación completa */
// Ej.:
//   ART 3780
//   *BODY SIN RELLENO.
//   *CON ARO
//   *COLOR NEGRO
//   *TALLE 85/90/95
//   *COLOR ANIMAL PRINT
//   *TALLE 85/90
//   *$ 12,000
//   MELIFERA
// → código, título, descripción, colores y talles (por color, si los dice), precio, marca,
//   presentación y la categoría que más se parece entre las publicaciones ya cargadas.

const listOf = (s) =>
  String(s)
    .split(/\s*(?:\/|,|;|\s-\s|\by\b|\be\b)\s*/i)
    .map((x) => x.trim())
    .filter(Boolean)
    // "85-90-95" son tres talles; "39-45" o "6-10" es un solo talle (rango de medias o de niños)
    .flatMap((x) => {
      const nums = x.split('-');
      return /^\d{1,3}(?:-\d{1,3})+$/.test(x) && (nums.length > 2 || nums.every((n) => Number(n) >= 70)) ? nums : [x];
    });

/** "$ 12,000" / "12.000" / "$12000,50" → 12000 */
function priceOf(s) {
  const m = String(s).match(/\d[\d.,]*/);
  if (!m) return 0;
  const raw = m[0].replace(/[.,](\d{3})(?=\D|$)/g, '$1').replace(/[.,](\d{1,2})$/, '.$1');
  return Math.round(Number(raw.replace(/[.,](?=\d{3})/g, '')) || 0);
}

// Precio dentro de cualquier renglón: "$ 12.000", "PRECIO: 9500", "x mayor $8.900 c/u", "12.000 pesos"
const PRICE_RE = /(?:precio\s*(?:(?:x|por|al)\s*)?mayor(?:ista)?|precio|valor|mayorista|x\s*mayor)?\s*:?\s*\$\s*\d[\d.,]*(?:\s*(?:c\/u|cada\s+un[oa]|x\s*unidad|pesos|ars))?|(?:precio(?:\s+(?:x|por)\s+mayor)?|valor)\s*:?\s*\d[\d.,]*(?:\s*(?:c\/u|pesos|ars))?|\b\d{1,3}(?:[.,]\d{3})+\s*(?:pesos|ars)\b/i;
const CODE_RE = /^(?:art(?:[ií]culo)?|c[oó]d(?:igo)?|modelo|mod)\.?\s*(?:n[°ºo]\.?\s*)?[:#]?\s*([\w-]+)/i;
const INLINE_CODE_RE = /\b(?:art(?:[ií]culo)?|c[oó]d(?:igo)?)\.?\s*(?:n[°ºo]\.?\s*)?[:#]?\s*(\d[\w-]*)\b/i;
const PRESENT_RE = /\b(?:pack|packs|caja|bolsa)\s*(?:x|de|por)?\s*(\d+)(?:\s*(?:unid(?:ades|\.)?|u\.?|prendas))?\b|\b(?:x|por)\s*(\d+)\s*(?:unid(?:ades|\.)?|u\.)|\b(?:x|por)\s+(?:la\s+)?unidad\b|\bpor\s+unidad\b/i;
const SIZE_TOKEN = /^(?:\d{1,3}|[xX]{0,3}[sSmMlL]|xxl|xxxl|[234]?xl|u|[uú]nico|t\.?\s*[uú]nico|talle\s+[uú]nico|\d{1,2}\s*-\s*\d{1,2}|especiales?)$/i;

/** Lo que se aprende de las publicaciones ya cargadas. */
function learn(ctx = {}) {
  const arts = ctx.articles || [];
  const brands = [...new Set([...(ctx.brands || []), ...arts.map((a) => a.brand)].filter(Boolean))].sort((a, b) => b.length - a.length);
  const colors = new Map();
  for (const a of arts) for (const c of [...(a.colors || []), ...Object.values(a.colorsBySize || {}).flat()]) if (c) colors.set(plainText(c), c);
  return { arts, brands, colors };
}

const WORD_STOP = new Set(['con', 'sin', 'por', 'para', 'del', 'las', 'los', 'una', 'uno', 'and', 'color', 'colores', 'talle', 'talles', 'pack', 'unid', 'unidad']);
const wordsOf = (s) => new Set(plainText(s).split(/[^a-z0-9ñ]+/).filter((w) => w.length >= 3 && !WORD_STOP.has(w)));

/** La categoría y presentación de las publicaciones más parecidas (por las palabras del título). */
function similar(title, description, arts) {
  const mine = wordsOf(`${title} ${title} ${description}`); // el título pesa doble
  if (!mine.size || !arts.length) return {};
  const scored = arts
    .map((a) => {
      const theirs = wordsOf(`${a.title} ${a.description || ''}`);
      let hits = 0;
      for (const w of mine) if (theirs.has(w)) hits += 1;
      // La primera palabra (conjunto, boxer, medias…) es la que más dice
      const first = plainText(title).split(/\s+/)[0];
      if (first && plainText(a.title).split(/\s+/)[0] === first) hits += 2;
      return { a, hits };
    })
    .filter((x) => x.hits >= 2)
    .sort((x, y) => y.hits - x.hits)
    .slice(0, 7);
  if (!scored.length) return {};
  const vote = (get) => {
    const m = new Map();
    for (const { a, hits } of scored) {
      const k = get(a);
      if (k) m.set(k, (m.get(k) || 0) + hits);
    }
    return [...m].sort((x, y) => y[1] - x[1])[0]?.[0] || '';
  };
  return { subcategoryId: vote((a) => a.subcategoryId), presentation: vote((a) => a.presentation) };
}

/** ¿Es un texto de publicación completa? (código, precio, talles o colores) */
export const looksLikeListing = (text) =>
  /\n/.test(String(text || '')) || /(\bart\.?\s*\d|\$|\btalles?\b|\bcolou?r(es)?\b|precio)/i.test(String(text || ''));

/**
 * ctx: { brands: [nombres], articles: [publicaciones ya cargadas] } (o la lista de marcas, como antes).
 */
export function parseListing(text, ctx = {}) {
  const { arts, brands, colors } = learn(Array.isArray(ctx) ? { brands: ctx } : ctx);
  const out = { code: '', title: '', description: '', brand: '', price: 0, presentation: '', sizes: [], colors: [], colorsBySize: {}, subcategoryId: '' };
  const isKnownColor = (s) => colors.has(plainText(s));
  const isSizeList = (s) => {
    const parts = listOf(s);
    return parts.length > 0 && parts.every((p) => SIZE_TOKEN.test(p.trim()));
  };
  const isColorList = (s) => {
    const parts = listOf(s);
    return parts.length > 0 && parts.every((p) => isKnownColor(p));
  };
  const colorName = (s) => colors.get(plainText(s)) || titleCase(s);
  const sizeName = (s) => {
    const t = s.trim();
    if (/[uú]nico/i.test(t)) return 'Unico';
    return /^\d/.test(t) ? t.replace(/\s+/g, '') : t.toUpperCase();
  };

  const desc = [];
  const pairs = []; // [color, [talles]]
  let lastColors = null;
  // Renglones, y dentro de cada renglón los pedazos separados por *, •, | o " - "
  // El último renglón tal cual (para reconocer una marca nueva escrita sola al final)
  const rawLines = String(text || '').replace(/\r/g, '').split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const lastRaw = rawLines.length > 1 ? tidy(rawLines[rawLines.length - 1].replace(/^[\s*•·\-–|]+/, '')) : '';
  const lines = String(text || '')
    .replace(/\r/g, '')
    .split(/\n+/)
    .flatMap((l) => l.split(/\s*[*•·|]+\s*|\s+[-–]\s+/))
    .map((l) => l.replace(/^[\s*•·\-–|]+/, '').trim())
    .filter(Boolean);

  for (let line of lines) {
    let m;
    // Código: "ART 3780", "COD. 3780", "Modelo 3780" (al principio o en el medio del renglón)
    if ((m = line.match(CODE_RE)) && /\d/.test(m[1])) {
      out.code = out.code || m[1].toUpperCase();
      line = line.slice(m[0].length).trim();
    } else if ((m = line.match(INLINE_CODE_RE))) {
      out.code = out.code || m[1].toUpperCase();
      line = line.replace(m[0], ' ').trim();
    }
    // Precio en cualquier parte del renglón (no queda ni en el título ni en la descripción)
    if ((m = line.match(PRICE_RE))) {
      const p = priceOf(m[0]);
      if (p > 0) out.price = out.price || p;
      line = line.replace(m[0], ' ').trim();
    } else if (/^\d[\d.,]*\s*\$?$/.test(line) && priceOf(line) >= 100) {
      out.price = out.price || priceOf(line);
      continue;
    }
    // Talles en medio del renglón: "… TALLES 85/90" o "talle 1-2-3" (se sacan de ahí)
    if ((m = line.match(/(?:^|\s)talles?\s*:?\s*((?:\d{1,3}|xs|s|m|l|xl|xxl|xxxl|u|[uú]nico)(?:\s*[/,-]\s*(?:\d{1,3}|xs|s|m|l|xl|xxl|xxxl))*)(?=\s|$)/i)) && line.trim().toLowerCase().indexOf(m[0].trim().toLowerCase()) > 0) {
      out.sizes.push(...listOf(m[1]).map(sizeName));
      line = line.replace(m[0], ' ').trim();
    }
    // Marca conocida (en un renglón solo o dentro del título): se saca del texto
    for (const b of brands) {
      const re = new RegExp(`(^|[^\\p{L}\\d])${escapeRe(plainText(b))}(?=$|[^\\p{L}\\d])`, 'u');
      if (re.test(plainText(line))) {
        out.brand = out.brand || b;
        const cut = new RegExp(`(^|[^\\p{L}\\d])${escapeRe(b).replace(/\s+/g, '\\s+')}(?=$|[^\\p{L}\\d])`, 'iu');
        line = line.replace(cut, '$1').trim();
        break;
      }
    }
    // Presentación: "PACK X 3", "x 6 unidades", "x unidad"
    if ((m = line.match(PRESENT_RE))) {
      const n = m[1] || m[2];
      out.presentation = out.presentation || (n ? `Pack x ${n} Unid.` : 'X unidad');
      const rest = tidy(line.replace(m[0], ' '));
      // Si el renglón era solo eso, no sigue. Si empieza así ("PACK X3 BOMBACHAS") queda como título;
      // si está al final ("Medias soquetes x 6 unidades") se saca de ahí.
      // (pero si es lo primero que hay, como "Art 530 packs x3", queda para el título)
      if (rest.length < 3) {
        if (!desc.length) desc.push(tidy(line));
        continue;
      }
      if (line.toLowerCase().indexOf(m[0].toLowerCase()) > 0) line = rest;
    }
    line = tidy(line);
    if (!line || /^(?:precio|valor|mayorista|c\/u)$/i.test(line)) continue;
    const low = plainText(line);
    // Colores: "COLOR NEGRO", "COLORES: BLANCO, NEGRO Y NUDE"
    if ((m = low.match(/^colou?r(?:es)?\s*:?\s*(.+)$/))) {
      lastColors = listOf(line.replace(/^colou?r(?:es)?\s*:?\s*/i, '')).map(colorName);
      for (const c of lastColors) pairs.push([c, null]);
      continue;
    }
    // Talles: "TALLE 85/90/95", "TALLES S AL XL", "T: 1-2-3"
    if ((m = low.match(/^(?:talles?|t)\s*[.:]?\s*(.+)$/)) && (isSizeList(m[1]) || /^talles?\b/.test(low))) {
      const raw = line.replace(/^(?:talles?|t)\s*[.:]?\s*/i, '');
      const range = raw.match(/^(\w+)\s+al\s+(\w+)$/i);
      const order = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'];
      const sizes =
        range && order.includes(range[1].toUpperCase()) && order.includes(range[2].toUpperCase())
          ? order.slice(order.indexOf(range[1].toUpperCase()), order.indexOf(range[2].toUpperCase()) + 1)
          : listOf(raw).map(sizeName);
      out.sizes.push(...sizes);
      // Talles justo después de un color: son de ese color
      if (lastColors) for (const c of lastColors) pairs.find((p) => p[0] === c && !p[1])?.splice(1, 1, sizes);
      lastColors = null;
      continue;
    }
    // Renglón con solo colores conocidos ("Negro / Blanco / Nude") o solo talles ("85-90-95")
    if (isColorList(line) && desc.length) {
      lastColors = listOf(line).map(colorName);
      for (const c of lastColors) pairs.push([c, null]);
      continue;
    }
    if (isSizeList(line) && desc.length && !/^\d$/.test(line)) {
      out.sizes.push(...listOf(line).map(sizeName));
      continue;
    }
    // Último renglón corto en mayúsculas, sin ser prenda: suele ser una marca nueva
    if (lastRaw && line === lastRaw && !out.brand && line.split(/\s+/).length <= 3 && isShouting(rawLines[rawLines.length - 1]) && desc.length) {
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
  // Lo que falta, se toma de las publicaciones más parecidas
  const near = similar(out.title, out.description, arts);
  out.subcategoryId = near.subcategoryId || '';
  if (!out.presentation && near.presentation) {
    out.presentation = near.presentation;
    out.presentationGuessed = true;
  }
  return out;
}

/* ---------------------------------------------------------------- Publicaciones mal armadas */

/**
 * Motivos por los que una publicación parece no estar ordenada (el texto del proveedor quedó entero):
 * precio, código, talles, colores o la marca adentro del título; asteriscos o barras; todo en mayúsculas;
 * título larguísimo; o precio/código metidos en la descripción. [] = está bien.
 */
export function listingProblems(a, brands = []) {
  const title = String(a.title || '');
  const desc = String(a.description || '');
  const low = plainText(title);
  const out = [];
  if (PRICE_RE.test(title) || /\$\s*\d/.test(title)) out.push('precio en el título');
  if (/\b(?:art(?:[ií]culo)?|c[oó]d(?:igo)?)\.?\s*(?:n[°ºo]\.?\s*)?[:#]?\s*\d/i.test(title)) out.push('código en el título');
  if (/\btalles?\b\s*:?\s*[\dsmlxu]/i.test(title)) out.push('talles en el título');
  if (/\bcolou?r(?:es)?\b\s*:?\s*[a-záéíóúñ]/i.test(title)) out.push('colores en el título');
  if (/[*•|]/.test(title)) out.push('asteriscos en el título');
  else if (/[A-Za-zÁÉÍÓÚÑáéíóúñ]\s*\/\s*[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(title)) out.push('barras en el título');
  const brand = [a.brand, ...brands].find((b) => b && b.length > 2 && new RegExp(`(^|[^\\p{L}\\d])${escapeRe(plainText(b))}(?=$|[^\\p{L}\\d])`, 'u').test(low));
  if (brand) out.push('la marca en el título');
  if (isShouting(title) && title.length > 20) out.push('todo en mayúsculas');
  if (title.length > 90) out.push('título muy largo');
  if (PRICE_RE.test(desc) || /\$\s*\d/.test(desc)) out.push('precio en la descripción');
  if (/\b(?:art(?:[ií]culo)?|c[oó]d(?:igo)?)\.?\s*(?:n[°ºo]\.?\s*)?[:#]?\s*\d/i.test(desc)) out.push('código en la descripción');
  return out;
}
