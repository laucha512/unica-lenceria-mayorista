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
