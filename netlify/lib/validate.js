// Validación de inputs del admin. Todo lo que llega del cliente pasa por acá.
import { normalizeInstagram } from '../../src/shared/instagram.js';
import { formatWhatsapp, normalizeWhatsapp } from '../../src/shared/phone.js';
import { HttpError } from './http.js';

const IMAGE_URL_RE = /^(\/img\/[\w.-]+|\/api\/images\?key=[\w.-]+)$/;

const clean = (v) =>
  String(v ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function text(obj, key, { label, min = 0, max, required = false }) {
  const raw = obj[key];
  if (raw === undefined || raw === null) {
    if (required) throw new HttpError(`${label} es obligatorio.`);
    return '';
  }
  if (typeof raw !== 'string' && typeof raw !== 'number') throw new HttpError(`${label} no es válido.`);
  const v = clean(raw);
  if (required && !v) throw new HttpError(`${label} es obligatorio.`);
  if (v && v.length < min) throw new HttpError(`${label} debe tener al menos ${min} caracteres.`);
  if (v.length > max) throw new HttpError(`${label} admite hasta ${max} caracteres.`);
  return v;
}

function list(obj, key, { label, maxItems, maxLen }) {
  const raw = obj[key] ?? [];
  if (!Array.isArray(raw)) throw new HttpError(`${label} debe ser una lista.`);
  if (raw.length > maxItems) throw new HttpError(`${label}: máximo ${maxItems} elementos.`);
  const out = [];
  for (const item of raw) {
    if (typeof item !== 'string') throw new HttpError(`${label}: valor inválido.`);
    const v = clean(item);
    if (!v) continue;
    if (v.length > maxLen) throw new HttpError(`${label}: cada valor admite hasta ${maxLen} caracteres.`);
    if (!out.some((o) => o.toLowerCase() === v.toLowerCase())) out.push(v);
  }
  return out;
}

/** { talle: [colores] } — colores distintos por talle ({} = una sola tira para todos). */
function colorsBySize(obj, key) {
  const raw = obj[key] ?? {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new HttpError('Los colores por talle no son válidos.');
  const entries = Object.entries(raw);
  if (entries.length > 20) throw new HttpError('Colores por talle: máximo 20 talles.');
  const sizes = Array.isArray(obj.sizes) ? obj.sizes.map((s) => clean(s).toLowerCase()) : null;
  const out = {};
  for (const [size, colors] of entries) {
    const k = clean(size);
    if (!k || k.length > 20) throw new HttpError('Colores por talle: talle inválido.');
    if (sizes && !sizes.includes(k.toLowerCase())) continue; // talle que ya no está en la curva
    out[k] = list({ c: colors }, 'c', { label: `Colores del talle ${k}`, maxItems: 20, maxLen: 30 });
  }
  return out;
}

function price(obj, key, label, { optional = false } = {}) {
  if (optional && (obj[key] === undefined || obj[key] === null || obj[key] === '')) return 0;
  const n = Number(obj[key]);
  if (!Number.isFinite(n) || n < 0 || n > 100_000_000) throw new HttpError(`${label} debe ser un número entre 0 y 100.000.000.`);
  return Math.round(n);
}

function bool(obj, key, label) {
  if (typeof obj[key] !== 'boolean') throw new HttpError(`${label} debe ser verdadero o falso.`);
  return obj[key];
}

function images(obj, key, max) {
  const raw = obj[key] ?? [];
  if (!Array.isArray(raw)) throw new HttpError('Las imágenes deben ser una lista.');
  if (raw.length > max) throw new HttpError(`Máximo ${max} fotos.`);
  raw.forEach((u) => {
    if (typeof u !== 'string' || !IMAGE_URL_RE.test(u)) throw new HttpError('URL de imagen inválida.');
  });
  return [...new Set(raw)];
}

function imageUrl(obj, key, { required = false } = {}) {
  const v = obj[key];
  if (v === undefined || v === null || v === '') {
    if (required) throw new HttpError('La imagen es obligatoria.');
    return '';
  }
  if (typeof v !== 'string' || !IMAGE_URL_RE.test(v)) throw new HttpError('URL de imagen inválida.');
  return v;
}

/** Aplica solo los campos presentes (para PUT parcial); en creación exige los obligatorios. */
function pick(body, rules, { partial }) {
  const out = {};
  for (const [key, rule] of Object.entries(rules)) {
    if (partial && !(key in body)) continue;
    out[key] = rule(body);
  }
  return out;
}

export function validateArticle(body, { partial = false } = {}) {
  return pick(
    body,
    {
      brand: (b) => text(b, 'brand', { label: 'La marca', max: 60, required: true }),
      code: (b) => text(b, 'code', { label: 'El código de artículo', max: 30 }),
      title: (b) => text(b, 'title', { label: 'El título', min: 3, max: 200, required: true }),
      description: (b) => text(b, 'description', { label: 'La descripción', max: 1000 }),
      sizes: (b) => list(b, 'sizes', { label: 'Talles', maxItems: 20, maxLen: 20 }),
      colors: (b) => list(b, 'colors', { label: 'Colores', maxItems: 20, maxLen: 30 }),
      colorsBySize: (b) => colorsBySize(b, 'colorsBySize'),
      presentation: (b) => text(b, 'presentation', { label: 'La presentación', max: 40, required: true }),
      saleType: (b) => text(b, 'saleType', { label: 'El tipo de venta', max: 200 }),
      tag: (b) => text(b, 'tag', { label: 'La etiqueta', max: 30 }),
      priceUnit: (b) => price(b, 'priceUnit', 'El precio por unidad', { optional: true }),
      pricePack: (b) => price(b, 'pricePack', 'El precio del pack'),
      // Precio de oferta (0 = sin oferta). Tiene que ser menor al precio normal.
      offerPrice: (b) => {
        const offer = price(b, 'offerPrice', 'El precio de oferta', { optional: true });
        const normal = Number(b.pricePack) || 0;
        if (offer && normal && offer >= normal) throw new HttpError('El precio de oferta tiene que ser menor al precio normal.');
        return offer;
      },
      isNew: (b) => bool(b, 'isNew', 'Novedad'),
      inStock: (b) => bool(b, 'inStock', 'Stock'),
      images: (b) => images(b, 'images', 5),
      subcategoryId: (b) => optionalId(b, 'subcategoryId', 'La subcategoría'),
      // Otras subcategorías donde también aparece (ej. unisex). Sin repetir la principal.
      extraSubcategoryIds: (b) => {
        const raw = b.extraSubcategoryIds ?? [];
        if (!Array.isArray(raw) || raw.length > 20) throw new HttpError('Las otras categorías no son válidas.');
        return [...new Set(raw.map((x, i) => optionalId({ x }, 'x', 'La categoría extra')).filter((x) => x && x !== b.subcategoryId))];
      },
      // Combinaciones agotadas "talle|color" (ver src/shared/stock.js).
      soldOut: (b) => {
        const raw = b.soldOut ?? [];
        if (!Array.isArray(raw) || raw.length > 400) throw new HttpError('Los agotados no son válidos.');
        return [...new Set(raw.map((k) => {
          if (typeof k !== 'string' || k.length > 120 || (k.match(/\|/g) || []).length !== 1) throw new HttpError('Combinación agotada inválida.');
          return k.split('|').map(clean).join('|');
        }))];
      },
    },
    { partial }
  );
}

/** Id opcional ('' = sin asignar). La existencia real la verifica la función que lo usa. */
function optionalId(obj, key, label) {
  const v = obj[key];
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string' || !/^[\w-]{1,80}$/.test(v)) throw new HttpError(`${label} no es válida.`);
  return v;
}

function requiredId(obj, key, label) {
  const v = optionalId(obj, key, label);
  if (!v) throw new HttpError(`${label} es obligatoria.`);
  return v;
}

function order(obj, key) {
  const n = Number(obj[key]);
  if (!Number.isInteger(n) || n < 0 || n > 10000) throw new HttpError('El orden debe ser un número entero entre 0 y 10000.');
  return n;
}

function slugField(obj, key) {
  const v = obj[key];
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v) || v.length > 60) {
    throw new HttpError('El slug solo admite minúsculas, números y guiones (máx. 60).');
  }
  return v;
}

export function validateCategory(body, { partial = false } = {}) {
  return pick(
    body,
    {
      name: (b) => text(b, 'name', { label: 'El nombre de la categoría', min: 2, max: 40, required: true }),
      slug: (b) => slugField(b, 'slug'),
      order: (b) => order(b, 'order'),
      isActive: (b) => bool(b, 'isActive', 'Activa'),
    },
    { partial }
  );
}

export function validateSubcategory(body, { partial = false } = {}) {
  return pick(
    body,
    {
      categoryId: (b) => requiredId(b, 'categoryId', 'La categoría principal'),
      name: (b) => text(b, 'name', { label: 'El nombre de la subcategoría', min: 2, max: 40, required: true }),
      slug: (b) => slugField(b, 'slug'),
      order: (b) => order(b, 'order'),
      isActive: (b) => bool(b, 'isActive', 'Activa'),
    },
    { partial }
  );
}

/** Lista de ids para reordenar (se valida que coincidan con los existentes en la función). */
export function validateIdList(body, key = 'ids') {
  const v = body[key];
  if (!Array.isArray(v) || !v.length || v.length > 200 || v.some((x) => typeof x !== 'string' || !/^[\w-]{1,80}$/.test(x))) {
    throw new HttpError('Lista de orden inválida.');
  }
  if (new Set(v).size !== v.length) throw new HttpError('La lista de orden tiene elementos repetidos.');
  return v;
}

export function validateBrand(body) {
  const name = text(body, 'name', { label: 'El nombre de la marca', min: 2, max: 40, required: true });
  const category = text(body, 'category', { label: 'La categoría', min: 2, max: 50, required: true });
  const initials = text(body, 'initials', { label: 'Las siglas', max: 3 }).toUpperCase();
  if (initials && !/^[A-Z0-9ÁÉÍÓÚÑ]{1,3}$/.test(initials)) throw new HttpError('Las siglas deben ser de 1 a 3 letras o números.');
  return { name, category, initials, logo: imageUrl(body, 'logo') };
}

/** Filas de horario: [{ days: 'Lun a Vie', hours: '9:00 a 19:30 hs' }]. Sin días = aclaración. */
function branchHours(obj, key) {
  const raw = obj[key] ?? [];
  if (!Array.isArray(raw)) throw new HttpError('Los horarios deben ser una lista.');
  if (raw.length > 8) throw new HttpError('Horarios: máximo 8 filas.');
  const out = [];
  for (const row of raw) {
    if (!row || typeof row !== 'object') throw new HttpError('Horarios: fila inválida.');
    const days = text(row, 'days', { label: 'Los días', max: 40 });
    const hours = text(row, 'hours', { label: 'El horario', max: 80 });
    if (!days && !hours) continue;
    if (!hours) throw new HttpError(`Falta el horario de "${days}".`);
    out.push({ days, hours });
  }
  return out;
}

const BRANCH_ICONS = ['inventory_2', 'local_shipping', 'verified'];

export function validateBranch(body, { partial = false } = {}) {
  return pick(
    body,
    {
      name: (b) => text(b, 'name', { label: 'El nombre de la sucursal', min: 3, max: 60, required: true }),
      subtitle: (b) => text(b, 'subtitle', { label: 'El subtítulo', max: 60 }),
      description: (b) => text(b, 'description', { label: 'La descripción', max: 300 }),
      mapQuery: (b) => text(b, 'mapQuery', { label: 'La dirección para el mapa', max: 120 }),
      hours: (b) => branchHours(b, 'hours'),
      highlight: (b) => text(b, 'highlight', { label: 'El destacado', max: 80 }),
      icon: (b) => (BRANCH_ICONS.includes(b.icon) ? b.icon : 'verified'),
      isMain: (b) => bool(b, 'isMain', 'Casa Central'),
      kind: (b) => (b.kind === 'minorista' ? 'minorista' : 'mayorista'),
      active: (b) => bool(b, 'active', 'Activa'),
    },
    { partial }
  );
}

export function validateBanner(body, { partial = false } = {}) {
  return pick(
    body,
    {
      // Solo existe la Portada de Inicio (los banners promocional y de categoría se quitaron).
      type: (b) => {
        if (b.type !== 'hero') throw new HttpError('Tipo de portada inválido.');
        return b.type;
      },
      label: (b) => text(b, 'label', { label: 'La etiqueta', max: 40, required: true }),
      title: (b) => text(b, 'title', { label: 'El título', min: 3, max: 90, required: true }),
      description: (b) => text(b, 'description', { label: 'La descripción', max: 240 }),
      alt: (b) => text(b, 'alt', { label: 'El texto alternativo', max: 160 }),
      format: (b) => text(b, 'format', { label: 'El formato', max: 80 }),
      image: (b) => imageUrl(b, 'image', { required: true }),
      active: (b) => bool(b, 'active', 'Activo'),
    },
    { partial }
  );
}

/** Contacto: el WhatsApp (cómo se muestra y su número para wa.me) y el usuario de Instagram. */
export function validateContact(body) {
  const display = text(body, 'whatsappDisplay', { label: 'El número de WhatsApp', min: 8, max: 30, required: true });
  const number = normalizeWhatsapp(display);
  if (!number) {
    throw new HttpError('Número de WhatsApp inválido. Escribilo con código de área, sin 0 ni 15 (ej. 341 259-1367), o completo (ej. +54 9 341 259-1367).');
  }
  const instagramUser = normalizeInstagram(text(body, 'instagramUser', { label: 'El Instagram', max: 120, required: true }));
  if (!instagramUser) throw new HttpError('Usuario de Instagram inválido. Escribilo como @usuario o pegá el link del perfil.');
  // Link para dejar reseña en Google (opcional): se manda a la clienta cuando el pedido se entrega.
  const reviewUrl = text(body, 'reviewUrl', { label: 'El link de reseñas', max: 300 });
  if (reviewUrl && !/^https:\/\/[^\s<>"]+$/.test(reviewUrl)) throw new HttpError('El link de reseñas tiene que empezar con https://');
  // Datos legales del pie de página (opcionales): titular, CUIT, email, domicilio y Data Fiscal de ARCA
  const legalName = text(body, 'legalName', { label: 'El titular o razón social', max: 120 });
  const cuitRaw = text(body, 'cuit', { label: 'El CUIT', max: 20 });
  const cuitDigits = cuitRaw.replace(/\D/g, '');
  if (cuitRaw && cuitDigits.length !== 11) throw new HttpError('El CUIT tiene que tener 11 números (ej. 27-12345678-9).');
  const cuit = cuitDigits ? `${cuitDigits.slice(0, 2)}-${cuitDigits.slice(2, 10)}-${cuitDigits.slice(10)}` : '';
  const email = text(body, 'email', { label: 'El email', max: 120 }).toLowerCase();
  if (email && !/^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/.test(email)) throw new HttpError('Revisá el email de contacto.');
  const legalAddress = text(body, 'legalAddress', { label: 'El domicilio', max: 160 });
  let dataFiscalUrl = text(body, 'dataFiscalUrl', { label: 'El link del Data Fiscal', max: 300 });
  // Se acepta el código HTML que da ARCA o solo el link: se guarda el link
  const qr = dataFiscalUrl.match(/https?:\/\/qr\.(?:afip|arca)\.gob\.ar\/\?qr=[\w-]+/i);
  if (dataFiscalUrl && !qr) throw new HttpError('El Data Fiscal tiene que ser el link de ARCA (empieza con http://qr.afip.gob.ar/?qr=…) o el código que te da ARCA.');
  dataFiscalUrl = qr ? qr[0].replace(/^http:/, 'https:') : '';
  return { whatsappNumber: number, whatsappDisplay: display, instagramUser, reviewUrl, legalName, cuit, email, legalAddress, dataFiscalUrl };
}

/* ------------------------------------------------------------ Pedidos y visitas (públicos) */

export const ORDER_STATUSES = ['nuevo', 'en_preparacion', 'listo', 'entregado', 'cancelado'];

/**
 * Pedido enviado desde el carrito: solo ids y cantidades; precios y nombres los pone el servidor.
 * El WhatsApp es obligatorio: identifica a la persona para sumar a su pedido abierto.
 */
export function validateOrder(body) {
  if (!Array.isArray(body.items) || !body.items.length) throw new HttpError('El pedido está vacío.');
  if (body.items.length > 100) throw new HttpError('El pedido tiene demasiadas líneas.');
  const items = body.items.map((i) => {
    if (!i || typeof i.id !== 'string' || !/^[\w-]{1,64}$/.test(i.id)) throw new HttpError('Artículo inválido.');
    const qty = Number(i.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 999) throw new HttpError('Cantidad inválida.');
    return {
      id: i.id,
      qty,
      colors: list(i, 'colors', { label: 'Colores', maxItems: 30, maxLen: 40 }),
      sizes: list(i, 'sizes', { label: 'Talles', maxItems: 30, maxLen: 40 }),
    };
  });
  const info = body.info && typeof body.info === 'object' ? body.info : {};
  const phoneDisplay = text(info, 'phone', { label: 'Tu WhatsApp', max: 30, required: true });
  const phone = normalizeWhatsapp(phoneDisplay);
  if (!phone) throw new HttpError('Revisá tu WhatsApp: escribilo con código de área, sin 0 ni 15 (ej. 341 555-1234).');
  return {
    items,
    phone,
    coupon: couponCode(body.coupon),
    info: {
      phone: formatWhatsapp(phoneDisplay), // siempre igual: +54 9 341 720-3083
      name: text(info, 'name', { label: 'El nombre y comercio', min: 2, max: 80, required: true }),
      city: text(info, 'city', { label: 'La localidad', min: 2, max: 80, required: true }),
      delivery: text(info, 'delivery', { label: 'La entrega', max: 120 }),
      notes: text(info, 'notes', { label: 'Las aclaraciones', max: 400 }),
    },
  };
}

/* ---------------------------------------------------------------- Cupones */

/** Palabra clave en mayúsculas, sin espacios ni acentos: "verano 20" → "VERANO20". */
export const couponCode = (v) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 20);

function intIn(obj, key, label, min, max) {
  const n = Number(obj[key]);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(`${label} debe ser un número entero entre ${min} y ${max}.`);
  return n;
}

export function validateCoupon(body, { partial = false } = {}) {
  const out = pick(
    body,
    {
      code: (b) => {
        const c = couponCode(b.code);
        if (c.length < 3) throw new HttpError('La palabra clave tiene que tener al menos 3 letras o números.');
        return c;
      },
      percent: (b) => intIn(b, 'percent', 'El descuento (%)', 1, 90),
      // 0 o vacío = sin límite de usos
      maxUses: (b) => (b.maxUses === '' || b.maxUses === null || b.maxUses === undefined ? 0 : intIn(b, 'maxUses', 'Los usos disponibles', 0, 100000)),
      active: (b) => (b.active === undefined ? true : bool(b, 'active', 'Activo')),
      // Vacío = toda la web; si no, solo los artículos de esas categorías
      categoryIds: (b) => {
        const raw = b.categoryIds ?? [];
        if (!Array.isArray(raw) || raw.length > 50) throw new HttpError('Las categorías del cupón no son válidas.');
        return [...new Set(raw.map((x) => optionalId({ x }, 'x', 'La categoría')).filter(Boolean))];
      },
    },
    { partial }
  );
  // Días habilitado: 0 o vacío = sin vencimiento. Se cuenta desde hoy.
  if ('days' in body || !partial) {
    const days = body.days === '' || body.days === null || body.days === undefined ? 0 : intIn(body, 'days', 'Los días habilitado', 0, 3650);
    out.expiresAt = days ? new Date(Date.now() + days * 86400000).toISOString() : null;
  }
  return out;
}

const couponExpired = (c) => !!c.expiresAt && Date.parse(c.expiresAt) <= Date.now();
const couponUsedUp = (c) => c.maxUses > 0 && (c.uses || 0) >= c.maxUses;

/** El cupón con esa palabra clave, si está activo, no venció y le quedan usos. */
export function findUsableCoupon(list, code) {
  const c = list.find((x) => x.code === couponCode(code));
  return c && c.active !== false && !couponExpired(c) && !couponUsedUp(c) ? c : null;
}

/** Subcategorías donde corre el cupón (vacío = toda la web). */
export const couponSubIds = (coupon, subcategories) =>
  coupon.categoryIds?.length ? subcategories.filter((s) => coupon.categoryIds.includes(s.categoryId)).map((s) => s.id) : [];

export const PRESENCE_VIEWS = ['tienda', 'producto', 'pedido'];

/** Aviso de una persona navegando la tienda (anónimo: un id al azar por pestaña). */
export function validatePresence(body) {
  const sid = String(body.sid || '');
  if (!/^[a-z0-9]{16,32}$/.test(sid)) throw new HttpError('Sesión inválida.');
  if (body.leave === true) return { sid, leave: true };
  const view = PRESENCE_VIEWS.includes(body.view) ? body.view : 'tienda';
  const productId = typeof body.productId === 'string' && /^[\w-]{1,64}$/.test(body.productId) ? body.productId : '';
  const cart = Number.isInteger(body.cart) && body.cart >= 0 && body.cart <= 99999 ? body.cart : 0;
  return { sid, leave: false, view, productId: view === 'producto' ? productId : '', cart };
}
