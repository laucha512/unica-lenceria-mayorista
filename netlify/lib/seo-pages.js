// Páginas livianas para buscadores: HTML completo desde el servidor, con los datos del admin.
// La tienda (index.html) sigue siendo donde se arma el pedido; estas páginas llevan hasta ahí.
import { formatPrice, instagramUrl, instagramUser, SITE_URL, whatsappDisplay, whatsappLink, whatsappNumber } from '../../src/config.js';
import { imageSrcset, imageUrl } from '../../src/shared/images.js';
import { openingHours } from '../../src/shared/opening-hours.js';
import { hasOffer, regularPrice, salePrice } from '../../src/shared/prices.js';
import { availableColors, availableSizes } from '../../src/shared/stock.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** JSON dentro de <script>: "<" escapado para que un texto del admin no pueda cerrar la etiqueta. */
const ldJson = (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;

const abs = (path) => `${SITE_URL}${path}`;
const clip = (s, max = 155) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);
/**
 * Título prolijo para Google: sin asteriscos y, si está todo en MAYÚSCULAS, en minúscula con la
 * primera en mayúscula ("*CONJUNTO SOFT *COLA LESS" → "Conjunto soft, cola less"). En la web no cambia.
 */
export function niceTitle(t) {
  let x = String(t || '')
    .replace(/\s*\*+\s*/g, ', ')
    .replace(/\.\s*,/g, ',')
    .replace(/(\s*,\s*)+/g, ', ')
    .replace(/^[,\s.]+|[,\s]+$/g, '')
    .replace(/\s+/g, ' ');
  const letters = x.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, '');
  if (letters && letters === letters.toUpperCase()) x = x.toLowerCase();
  return x.charAt(0).toUpperCase() + x.slice(1);
}
/** Si no tiene descripción, una armada con sus datos (más texto = mejor para Google). */
function autoSummary(a, brandName) {
  const bits = [`${niceTitle(a.title)} de ${brandName} por mayor`];
  if (a.presentation) bits.push(`Presentación: ${a.presentation.replace(/\.+$/, '')}`);
  const sizes = availableSizes(a);
  if (sizes.length) bits.push(`Talles: ${sizes.join(', ')}`);
  const colors = availableColors(a);
  if (colors.length) bits.push(`Colores: ${colors.join(', ')}`);
  return `${bits.join('. ')}.`;
}
/** Foto en JPG de 1200 px: WhatsApp y Google la muestran siempre (con WebP a veces no). */
const jpgImage = (src) => (/^\/(api\/images\?|img\/)/.test(String(src || '')) ? `${imageUrl(src, 1200)}&fm=jpg` : src);

/**
 * Listado de productos para Google Merchant Center (fichas gratuitas en la pestaña Shopping).
 * Se carga en Merchant Center como "feed programado" con la dirección /feed/google.xml.
 */
export function googleFeed({ articles, brandOf, groups = [] }) {
  const catOf = (a) => groups.find((g) => !g.sub && g.articles.includes(a))?.cat;
  const tag = (k, v) => (v === undefined || v === null || v === '' ? '' : `<g:${k}>${esc(String(v))}</g:${k}>`);
  const items = articles
    .filter((a) => a.images?.length && salePrice(a) > 0)
    .map((a) => {
      const brand = brandOf(a).name;
      const cat = (catOf(a)?.name || '').toLowerCase();
      const kids = /ni[ñn]/.test(cat);
      const gender = /hombre/.test(cat) ? 'male' : /mujer/.test(cat) ? 'female' : 'unisex';
      const sizes = availableSizes(a);
      const colors = availableColors(a);
      return `<item>${[
        tag('id', a.code ? `${a.code}-${a.id.slice(-6)}` : a.id),
        `<title>${esc(clip(`${niceTitle(a.title)} ${brand} por mayor`, 150))}</title>`,
        `<description>${esc(clip(a.description || autoSummary(a, brand), 4900))}</description>`,
        `<link>${esc(abs(`/producto/${a.id}`))}</link>`,
        tag('image_link', abs(jpgImage(a.images[0]))),
        ...a.images.slice(1, 10).map((src) => tag('additional_image_link', abs(jpgImage(src)))),
        tag('availability', 'in_stock'),
        // En oferta: precio normal + precio de oferta (Google muestra el tachado)
        tag('price', `${(hasOffer(a) ? regularPrice(a) : salePrice(a)).toFixed(2)} ARS`),
        hasOffer(a) ? tag('sale_price', `${salePrice(a).toFixed(2)} ARS`) : '',
        tag('brand', brand),
        tag('condition', 'new'),
        tag('identifier_exists', 'no'),
        tag('google_product_category', '213'), // Indumentaria > Ropa interior y medias
        tag('product_type', [catOf(a)?.name, brand].filter(Boolean).join(' > ')),
        tag('gender', gender),
        tag('age_group', kids ? 'kids' : 'adult'),
        tag('color', colors.slice(0, 3).join('/')),
        tag('size', sizes.length === 1 ? sizes[0] : ''),
        tag('is_bundle', /pack/i.test(`${a.presentation} ${a.title}`) ? 'yes' : ''),
      ].join('')}</item>`;
    });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel>
<title>ÚNICA Lencería Mayorista</title><link>${esc(abs('/'))}</link><description>Lencería y ropa interior por mayor en Rosario</description>
${items.join('\n')}
</channel></rss>`;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const directionsUrl = (b) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(b.mapQuery || `${b.name}, Rosario, Santa Fe`)}`;

const CSS = `
*{box-sizing:border-box}
body{margin:0;background:#fcf8fa;color:#334155;font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;overflow-wrap:anywhere}
a{color:#be185d}
img{display:block;max-width:100%;height:auto}
h1,h2,h3{color:#0f172a;line-height:1.2;font-family:Georgia,"Times New Roman",serif}
h1{font-size:clamp(1.8rem,5vw,2.6rem);margin:.25rem 0 .75rem}
h2{font-size:1.45rem;margin:2.25rem 0 .75rem}
h3{font-size:1.1rem;margin:0 0 .25rem}
.wrap{max-width:1120px;margin:0 auto;padding:0 16px}
.top{background:#fff;border-bottom:1px solid #fbcfe8}
.top .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 20px;padding-top:10px;padding-bottom:10px}
.logo{display:flex;align-items:center;gap:10px;color:#0f172a;font-weight:700;text-decoration:none}
.logo img{width:40px;height:40px;border-radius:50%}
.logo small{display:block;color:#be185d;font-size:.68rem;letter-spacing:.08em;text-transform:uppercase}
.nav{display:flex;flex-wrap:wrap;gap:0 16px}
.nav a{display:block;padding:10px 0;color:#334155;font-size:.9rem;font-weight:600;text-decoration:none}
.nav a:hover,.nav a[aria-current]{color:#be185d}
main{padding:20px 0 48px}
.crumbs{font-size:.82rem}
.lead{max-width:760px}
.btn{display:inline-block;margin:6px 8px 6px 0;padding:12px 22px;border-radius:999px;background:#be185d;color:#fff;font-weight:700;text-decoration:none}
.btn:hover{background:#970046}
.btn.alt{background:#fff;color:#be185d;border:1px solid #f9a8d4}
.chips{display:flex;flex-wrap:wrap;gap:8px;padding:0;margin:0;list-style:none}
.chips a{display:block;padding:8px 14px;border-radius:999px;background:#fff;border:1px solid #fbcfe8;font-size:.9rem;font-weight:600;text-decoration:none}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(155px,1fr));gap:14px;padding:0;margin:0;list-style:none}
.card{display:block;height:100%;background:#fff;border:1px solid #fbcfe8;border-radius:16px;overflow:hidden;color:inherit;text-decoration:none}
.card img{width:100%;aspect-ratio:4/5;object-fit:cover;background:#fdf2f8}
.card div{padding:10px 12px;font-size:.88rem;line-height:1.35}
.card b{display:block;color:#0f172a}
.card span{display:block;margin-top:4px;color:#be185d;font-weight:700}
.boxes{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px}
.box{background:#fff;border:1px solid #fbcfe8;border-radius:16px;padding:18px}
.box p{margin:.4rem 0}
.product{display:grid;gap:24px}
.product img{width:100%;border-radius:16px;background:#fdf2f8}
.price{color:#be185d;font-size:1.8rem;font-weight:700}
dl{margin:1rem 0;padding:12px 14px;background:#fdf2f8;border-radius:12px}
dt{font-weight:700;color:#0f172a}
dd{margin:0 0 .5rem}
.foot{padding:24px 0 32px;background:#fdf2f8;border-top:1px solid #fbcfe8;font-size:.88rem}
.legal{display:flex;flex-wrap:wrap;gap:6px 14px;margin:.6rem 0}
.legal .arr{font-weight:800}
.form{display:grid;gap:12px;max-width:520px;margin:1rem 0}
.form label{display:grid;gap:4px;font-weight:600;font-size:.92rem}
.form input,.form textarea{font:inherit;padding:10px 12px;border:1px solid #f9a8d4;border-radius:12px;background:#fff}
.form .trap{position:absolute;left:-9999px}
@media(min-width:760px){.product{grid-template-columns:minmax(0,5fr) minmax(0,6fr)}}
`;

// Datos del titular para el pie y las páginas legales (los pone seo.js en cada pedido)
let legal = {};
export const setLegal = (c) => {
  legal = c || {};
};
// Formulario oficial de reclamos (Ventanilla Federal Única de Defensa del Consumidor)
export const CONSUMER_URL = 'https://autogestion.produccion.gob.ar/consumidores';

const NAV = [
  ['/', 'Inicio'],
  ['/catalogo', 'Catálogo'],
  ['/sucursales', 'Sucursales y contacto'],
  ['/como-comprar', 'Cómo comprar'],
];

function layout({ path, title, description, body, image = '/og-image.jpg', ogType = 'website', schema = [] }) {
  const nav = NAV.map(([href, label]) => `<a href="${href}"${href === path ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  return `<!DOCTYPE html>
<html lang="es-AR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(clip(description))}">
<link rel="canonical" href="${esc(abs(path))}">
<meta name="theme-color" content="#be185d">
<meta property="og:type" content="${ogType}">
<meta property="og:locale" content="es_AR">
<meta property="og:site_name" content="ÚNICA LENCERÍA Mayorista">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(clip(description))}">
<meta property="og:url" content="${esc(abs(path))}">
<meta property="og:image" content="${esc(abs(jpgImage(image)))}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" type="image/png" sizes="96x96" href="/favicon-96.png">
<link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>${CSS}</style>
${schema.map(ldJson).join('\n')}
</head>
<body>
<header class="top"><div class="wrap">
  <a class="logo" href="/"><img src="/img/logo-unica.webp" alt="" width="40" height="40"><span>ÚNICA LENCERÍA<small>Mayorista • Rosario</small></span></a>
  <nav class="nav" aria-label="Secciones">${nav}</nav>
</div></header>
<main><div class="wrap">
${body}
</div></main>
<footer class="foot"><div class="wrap">
  <p><strong>ÚNICA LENCERÍA</strong>: lencería y ropa interior por mayor en Rosario, Santa Fe, sin compra mínima y con envíos a toda la Argentina.</p>
  <p>WhatsApp: <a href="${esc(whatsappLink('Hola Única Mayorista, quiero hacer una consulta'))}" rel="noopener noreferrer">${esc(whatsappDisplay())}</a> • Instagram: <a href="${esc(instagramUrl())}" rel="noopener noreferrer">@${esc(instagramUser())}</a></p>
  <p class="legal"><a class="arr" href="/arrepentimiento">Botón de arrepentimiento</a><a href="/terminos">Términos y condiciones</a><a href="/privacidad">Política de privacidad</a><a href="/devoluciones">Cambios y devoluciones</a><a href="${esc(CONSUMER_URL)}" rel="noopener noreferrer">Defensa de las y los Consumidores. Para reclamos. Ingrese aquí</a>${legal.dataFiscalUrl ? `<a href="${esc(legal.dataFiscalUrl)}" rel="noopener noreferrer">Data Fiscal</a>` : ''}</p>
  ${legal.legalName || legal.cuit ? `<p>${esc([legal.legalName, legal.cuit && `CUIT ${legal.cuit}`, legal.legalAddress, legal.email].filter(Boolean).join(' · '))}</p>` : ''}
</div></footer>
</body>
</html>`;
}

/* ------------------------------------------------------------ Componentes */

const crumbsSchema = (items) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: abs(path) })),
});

const crumbs = (items) =>
  `<nav class="crumbs" aria-label="Ruta de navegación">${items
    .map(([name, path], i) => (i === items.length - 1 ? esc(name) : `<a href="${esc(path)}">${esc(name)}</a> › `))
    .join('')}</nav>`;

const productCard = (a) => `<li><a class="card" href="/producto/${esc(a.id)}">
  <img src="${esc(imageUrl(a.images[0] || '/og-image.jpg', 480))}" srcset="${esc(imageSrcset(a.images[0], [320, 480]))}" sizes="(min-width: 760px) 240px, 50vw" alt="${esc(`${niceTitle(a.title)} ${a.brand} por mayor`)}" width="400" height="500" loading="lazy" decoding="async">
  <div><b>${esc(niceTitle(a.title))}</b>${esc(a.brand)}<span>${hasOffer(a) ? `<s style="color:#64748b;font-weight:400">${esc(formatPrice(regularPrice(a)))}</s> ` : ''}${esc(formatPrice(salePrice(a)))}</span></div>
</a></li>`;

const brandChips = (brands) =>
  `<ul class="chips">${brands
    .map((b) => `<li><a href="/marca/${esc(b.slug)}">${esc(b.name)} (${b.count})</a></li>`)
    .join('')}</ul>`;

/* ----------------------------------------------------------------- Páginas */

export function catalogPage({ articles, brands, groups = [] }) {
  const names = brands.slice(0, 6).map((b) => b.name).join(', ');
  return layout({
    path: '/catalogo',
    title: 'Catálogo de Lencería por Mayor en Rosario | ÚNICA',
    description: `Catálogo mayorista de lencería y ropa interior: ${plural(articles.length, 'artículo', 'artículos')} en packs y por unidad de ${names} y más. Sin compra mínima.`,
    schema: [crumbsSchema([['Inicio', '/'], ['Catálogo', '/catalogo']])],
    body: `${crumbs([['Inicio', '/'], ['Catálogo', '/catalogo']])}
<h1>Catálogo de lencería y ropa interior por mayor</h1>
<p class="lead">${plural(articles.length, 'artículo disponible', 'artículos disponibles')} de ${plural(brands.length, 'marca', 'marcas')}, en packs cerrados y por unidad, sin compra mínima. Desde la tienda podés filtrar por categoría y armar tu pedido.</p>
<p><a class="btn" href="/#articulos-marcas">Armar mi pedido</a></p>
${groups.length ? `<h2>Categorías</h2><p>${groups.filter((g) => !g.sub).map((g) => `<a class="btn alt" href="${esc(g.path)}">${esc(g.cat.name)}</a>`).join(" ")}</p>` : ""}
<h2>Marcas</h2>
${brandChips(brands)}
<h2>Todos los artículos</h2>
<ul class="grid">${articles.map(productCard).join('')}</ul>`,
  });
}

/** Página de una categoría o subcategoría: "Boxer / Slip de Hombre por mayor en Rosario". */
export function categoryPage({ cat, sub, path, articles, children = [] }) {
  // Sin emojis en el título para Google ("FIESTAS 2027 🎀🎁" → "FIESTAS 2027")
  const clean = (s) => String(s || '').replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '').replace(/\s+/g, ' ').trim();
  const name = sub ? `${clean(sub.name)} de ${clean(cat.name)}` : clean(cat.name);
  const trail = [['Inicio', '/'], ['Catálogo', '/catalogo'], [clean(cat.name), `/categoria/${cat.slug}`], ...(sub ? [[clean(sub.name), path]] : [])];
  const store = `/?categoria=${encodeURIComponent(cat.slug)}${sub ? `&subcategoria=${encodeURIComponent(sub.slug)}` : ''}`;
  const brandNames = [...new Set(articles.map((a) => a.brand))].slice(0, 5).join(', ');
  return layout({
    path,
    title: `${clip(name, 45)} por Mayor en Rosario | ÚNICA`,
    description: clip(`${name} por mayor: ${plural(articles.length, 'artículo disponible', 'artículos disponibles')} de ${brandNames}. Lencería mayorista en Rosario, sin compra mínima y con envíos a toda la Argentina.`),
    schema: [crumbsSchema(trail)],
    body: `${crumbs(trail)}
<h1>${esc(name)} por mayor</h1>
<p class="lead">${plural(articles.length, 'artículo', 'artículos')} de ${esc(name.toLowerCase())} para revendedoras y comercios: ${esc(brandNames)} y más. Sin compra mínima y con envíos a toda la Argentina.</p>
<p><a class="btn" href="${esc(store)}">Ver y pedir en la tienda</a></p>
${children.length ? `<h2>Subcategorías</h2><p>${children.map((c) => `<a class="btn alt" href="${esc(c.path)}">${esc(clean(c.sub.name))}</a>`).join(' ')}</p>` : ''}
<h2>Artículos</h2>
<ul class="grid">${articles.map(productCard).join('')}</ul>`,
  });
}

export function brandPage({ brand, articles }) {
  const path = `/marca/${brand.slug}`;
  const trail = [['Inicio', '/'], ['Catálogo', '/catalogo'], [brand.name, path]];
  return layout({
    path,
    title: `${brand.name} por Mayor en Rosario | ÚNICA Lencería Mayorista`,
    description: `Comprá ${brand.name} por mayor en Rosario: ${plural(articles.length, 'artículo disponible', 'artículos disponibles')} en packs y por unidad. Sin compra mínima y con envíos a toda la Argentina.`,
    schema: [crumbsSchema(trail)],
    body: `${crumbs(trail)}
<h1>${esc(brand.name)} por mayor en Rosario</h1>
<p class="lead">${plural(articles.length, 'artículo', 'artículos')} de ${esc(brand.name)} para revendedoras y comercios, sin compra mínima y con envíos a toda la Argentina.</p>
<p><a class="btn" href="/?marca=${esc(brand.slug)}">Pedir ${esc(brand.name)} en la tienda</a></p>
<h2>Artículos de ${esc(brand.name)}</h2>
<ul class="grid">${articles.map(productCard).join('')}</ul>`,
  });
}

export function productPage({ article: a, brand }) {
  const path = `/producto/${a.id}`;
  const trail = [['Inicio', '/'], ['Catálogo', '/catalogo'], [brand.name, `/marca/${brand.slug}`], [niceTitle(a.title), path]];
  const facts = [
    a.code && ['Artículo', a.code],
    a.presentation && ['Presentación', a.presentation],
    availableSizes(a).length && ['Talles', availableSizes(a).join(', ')],
    availableColors(a).length && ['Colores', availableColors(a).join(', ')],
  ].filter(Boolean);
  const summary = a.description || autoSummary(a, brand.name);
  return layout({
    path,
    ogType: 'product',
    image: a.images[0] || '/og-image.jpg',
    title: `${clip(`${niceTitle(a.title)} ${brand.name}`, 50)} por Mayor | ÚNICA`,
    description: `${summary} ${a.presentation || ''}. Lencería mayorista en Rosario, sin compra mínima y con envíos a toda la Argentina.`.replace(/\s*\.(\s*\.)+/g, '.'),
    schema: [
      crumbsSchema(trail),
      {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: niceTitle(a.title),
        brand: { '@type': 'Brand', name: brand.name },
        ...(a.code ? { sku: a.code } : {}),
        description: summary,
        image: a.images.map((src) => abs(src)),
        offers: {
          '@type': 'Offer',
          url: abs(path),
          price: salePrice(a),
          priceCurrency: 'ARS',
          availability: `https://schema.org/${a.inStock ? 'InStock' : 'OutOfStock'}`,
        },
      },
    ],
    body: `${crumbs(trail)}
<div class="product">
  <img src="${esc(imageUrl(a.images[0] || '/og-image.jpg', 640))}" srcset="${esc(imageSrcset(a.images[0], [480, 640, 800]))}" sizes="(min-width: 760px) 500px, 100vw" alt="${esc(`${niceTitle(a.title)} ${brand.name}`)}" width="800" height="1000" fetchpriority="high">
  <div>
    <h1>${esc(niceTitle(a.title))}</h1>
    <p><a href="/marca/${esc(brand.slug)}">${esc(brand.name)}</a></p>
    <p class="price">${hasOffer(a) ? `<s style="color:#64748b;font-size:1rem;font-weight:400">${esc(formatPrice(regularPrice(a)))}</s> ` : ''}${esc(formatPrice(salePrice(a)))} <small>${esc(a.presentation)}</small></p>
    <p>${esc(summary)}</p>
    ${facts.length ? `<dl>${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''}
    ${
      a.inStock
        ? `<a class="btn" href="/#producto/${esc(a.id)}">Pedir este artículo</a>`
        : '<p><strong>Sin stock por el momento.</strong></p>'
    }
    <a class="btn alt" href="/marca/${esc(brand.slug)}">Más de ${esc(brand.name)}</a>
  </div>
</div>`,
  });
}

export function branchesPage({ branches }) {
  const n = branches.length;
  const schema = branches.map((b) => {
    const [street, city = 'Rosario', region = 'Santa Fe'] = (b.mapQuery || b.name).split(',').map((s) => s.trim());
    return {
      '@context': 'https://schema.org',
      '@type': ['LocalBusiness', 'ClothingStore'],
      '@id': `${SITE_URL}/#${b.id}`,
      name: `ÚNICA LENCERÍA – ${b.isMain ? 'Casa Central ' : ''}${b.name}`,
      description: b.description,
      url: abs('/sucursales'),
      image: abs('/og-image.jpg'),
      telephone: `+${whatsappNumber()}`,
      priceRange: '$$',
      address: { '@type': 'PostalAddress', streetAddress: street, addressLocality: city, addressRegion: region, addressCountry: 'AR' },
      openingHoursSpecification: openingHours(b.hours),
    };
  });
  const cards = branches
    .map(
      (b) => `<section class="box">
  <h2 style="margin:0 0 .25rem">${esc(b.name)}</h2>
  ${b.subtitle ? `<p><strong>${esc(b.subtitle)}</strong></p>` : ''}
  ${b.description ? `<p>${esc(b.description)}</p>` : ''}
  ${b.hours.map((r) => `<p>${r.days ? `<strong>${esc(r.days)}:</strong> ` : ''}${esc(r.hours)}</p>`).join('')}
  ${b.highlight ? `<p>${esc(b.highlight)}</p>` : ''}
  <a class="btn alt" href="${esc(directionsUrl(b))}" rel="noopener noreferrer">Cómo llegar</a>
</section>`
    )
    .join('');
  return layout({
    path: '/sucursales',
    title: 'Sucursales y Contacto | ÚNICA Lencería Mayorista en Rosario',
    description: `Dónde comprar lencería por mayor en Rosario: direcciones, horarios y WhatsApp de ${n === 1 ? 'nuestro local' : `nuestros ${n} locales`}${n ? ` (${branches.map((b) => b.name).join(', ')})` : ''}.`,
    schema,
    body: `<h1>Locales de lencería mayorista en Rosario</h1>
<p class="lead">Visitanos o escribinos para coordinar tu pedido, retiro o envío.</p>
<p><a class="btn" href="${esc(whatsappLink('Hola Única Mayorista, quiero hacer una consulta'))}" rel="noopener noreferrer">WhatsApp ${esc(whatsappDisplay())}</a>
<a class="btn alt" href="${esc(instagramUrl())}" rel="noopener noreferrer">Instagram @${esc(instagramUser())}</a></p>
${n ? `<div class="boxes">${cards}</div>` : '<p>Por el momento no hay sucursales disponibles. Escribinos por WhatsApp y coordinamos tu pedido.</p>'}`,
  });
}

/** Cambios y devoluciones (la pide Google Merchant Center): se coordinan por WhatsApp. */
/* ------------------------------------------------------------ Páginas legales */
// Datos del titular (se cargan en el admin → WhatsApp & Instagram → Datos legales).

/** Titular, CUIT, domicilio y email, si están cargados. */
function legalLines() {
  return [
    legal.legalName && ['Titular', legal.legalName],
    legal.cuit && ['CUIT', legal.cuit],
    legal.legalAddress && ['Domicilio', legal.legalAddress],
    legal.email && ['Email', legal.email],
    ['WhatsApp', whatsappDisplay()],
  ].filter(Boolean);
}
const legalBox = () => `<dl>${legalLines().map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
const owner = () => legal.legalName || 'ÚNICA LENCERÍA';
const legalPage = (path, name, description, body) =>
  layout({
    path,
    title: `${name} | ÚNICA Lencería Mayorista`,
    description,
    schema: [crumbsSchema([['Inicio', '/'], [name, path]])],
    body: `${crumbs([['Inicio', '/'], [name, path]])}\n<h1>${esc(name)}</h1>\n${body}`,
  });

export function returnsPage() {
  const wa = whatsappLink('Hola Única Mayorista, quiero consultar por un cambio o devolución');
  return legalPage(
    '/devoluciones',
    'Cambios y devoluciones',
    'Cambios y devoluciones en ÚNICA Lencería Mayorista: productos con falla hasta 15 días desde la compra y botón de arrepentimiento dentro de los 10 días.',
    `<p class="lead">Los cambios y devoluciones se coordinan por WhatsApp o en nuestros locales de Rosario. Tené a mano tu código de pedido.</p>
<h2>Productos con falla</h2>
<p>Si un producto llegó con una falla de fabricación, podés pedir el cambio o la devolución <strong>dentro de los 15 días corridos desde la compra</strong>. El producto tiene que estar sin uso, con su etiqueta y en su empaque original. El envío de vuelta queda a cargo del comprador.</p>
<p>Por tratarse de ropa interior, por higiene no se aceptan cambios de prendas usadas o sin su empaque.</p>
<h2>Botón de arrepentimiento (compras a distancia)</h2>
<p>Si sos consumidor final y compraste por la web o por WhatsApp, tenés derecho a arrepentirte de la compra <strong>dentro de los 10 días corridos desde que recibiste el producto</strong>, sin dar motivo y sin costo para vos, como indica la Ley 24.240 de Defensa del Consumidor. El producto tiene que estar sin uso y en el mismo estado en que lo recibiste. Lo pedís desde el <a href="/arrepentimiento">Botón de arrepentimiento</a>.</p>
<h2>Garantía legal</h2>
<p>Lo indicado en esta página no limita los derechos que la Ley 24.240 de Defensa del Consumidor les reconoce a los consumidores finales.</p>
<p><a class="btn" href="${esc(wa)}" rel="noopener noreferrer">Consultar por WhatsApp ${esc(whatsappDisplay())}</a></p>
<p>También podés acercarte a nuestros locales: <a href="/sucursales">ver sucursales y horarios</a>.</p>`
  );
}

export function revocationPage() {
  return legalPage(
    '/arrepentimiento',
    'Botón de arrepentimiento',
    'Botón de arrepentimiento de ÚNICA Lencería Mayorista: pedí la cancelación de tu compra dentro de los 10 días corridos desde que la recibiste.',
    `<p class="lead">Si compraste a distancia (por la web o por WhatsApp) podés arrepentirte de la compra <strong>dentro de los 10 días corridos desde que recibiste el producto</strong>, sin dar motivo y sin costo para vos (Ley 24.240, art. 34, y Resolución 424/2020).</p>
<p>Completá este formulario: no hace falta registrarse. Al enviarlo te damos un <strong>número de trámite</strong> y te contactamos por WhatsApp para coordinar la devolución. El producto tiene que estar sin uso y en el mismo estado en que lo recibiste.</p>
<form class="form" method="post" action="/api/revocations">
  <label>Nombre y apellido *<input name="name" required minlength="2" maxlength="80" autocomplete="name"></label>
  <label>Tu WhatsApp *<input name="phone" required maxlength="30" inputmode="tel" autocomplete="tel" placeholder="Ej. 341 555-1234"></label>
  <label>Código de pedido (si lo tenés)<input name="orderCode" maxlength="20" placeholder="Ej. 8W35UH"></label>
  <label>¿Qué querés devolver? (opcional)<textarea name="detail" maxlength="500" rows="3"></textarea></label>
  <label class="trap" aria-hidden="true">No completar<input name="website" tabindex="-1" autocomplete="off"></label>
  <button class="btn" type="submit">Enviar solicitud de arrepentimiento</button>
</form>
<p>Si preferís, también podés pedirlo por WhatsApp al <a href="${esc(whatsappLink('Hola, quiero arrepentirme de mi compra'))}" rel="noopener noreferrer">${esc(whatsappDisplay())}</a>.</p>`
  );
}

export function termsPage() {
  return legalPage(
    '/terminos',
    'Términos y condiciones',
    'Términos y condiciones de compra en ÚNICA Lencería Mayorista: pedidos, precios, pagos, envíos, cambios y datos del titular.',
    `<p class="lead">Al hacer un pedido en este sitio aceptás estas condiciones. Si tenés dudas, escribinos antes de comprar.</p>
<h2>Quién vende</h2>
${legalBox()}
<h2>Pedidos</h2>
<p>Elegís los artículos en la web y enviás el pedido por WhatsApp. El pedido queda confirmado cuando te respondemos con la disponibilidad de stock y el total. Hasta ese momento podemos ajustar cantidades, talles o colores según el stock real.</p>
<h2>Precios</h2>
<p>Los precios publicados son mayoristas, en pesos argentinos, por la presentación indicada en cada artículo (por unidad o por pack). Pueden cambiar sin aviso previo; se respeta el precio vigente al momento en que confirmamos tu pedido.</p>
<h2>Pagos</h2>
<p>Se paga por transferencia o depósito bancario. Te pasamos los datos al confirmar el pedido.</p>
<h2>Envíos y retiros</h2>
<p>Despachamos por expreso o transporte a toda la Argentina. El costo del envío queda a cargo del comprador. También podés retirar en nuestros locales de Rosario.</p>
<h2>Cambios, devoluciones y arrepentimiento</h2>
<p>Ver <a href="/devoluciones">Cambios y devoluciones</a> y el <a href="/arrepentimiento">Botón de arrepentimiento</a>.</p>
<h2>Datos personales</h2>
<p>Ver la <a href="/privacidad">Política de privacidad</a>.</p>
<h2>Defensa del consumidor</h2>
<p>Lo indicado acá no limita los derechos de los consumidores finales según la Ley 24.240. Para reclamos: <a href="${esc(CONSUMER_URL)}" rel="noopener noreferrer">Defensa de las y los Consumidores. Para reclamos. Ingrese aquí</a>.</p>`
  );
}

export function privacyPage() {
  return legalPage(
    '/privacidad',
    'Política de privacidad',
    'Política de privacidad de ÚNICA Lencería Mayorista: qué datos pedimos, para qué los usamos y cómo ejercer tus derechos (Ley 25.326).',
    `<p class="lead">Cuidamos tus datos de acuerdo con la Ley 25.326 de Protección de Datos Personales.</p>
<h2>Responsable</h2>
${legalBox()}
<h2>Qué datos pedimos y para qué</h2>
<p>Cuando hacés un pedido te pedimos tu WhatsApp, tu nombre o el de tu comercio y tu localidad. Los usamos solo para preparar y coordinar tus pedidos, reconocerte en compras siguientes y avisarte sobre tu pedido. No los vendemos ni los compartimos con terceros, salvo con la empresa de transporte cuando hay un envío.</p>
<p>La web guarda en tu navegador el pedido que estás armando y tus datos de contacto para que no los tengas que volver a escribir. No usamos publicidad de terceros.</p>
<h2>Tus derechos</h2>
<p>Podés pedirnos ver, corregir o borrar tus datos en cualquier momento escribiéndonos por WhatsApp${legal.email ? ` o a ${esc(legal.email)}` : ''}. El titular de los datos personales tiene la facultad de ejercer el derecho de acceso a los mismos en forma gratuita a intervalos no inferiores a seis meses, salvo que se acredite un interés legítimo al efecto, conforme lo establecido en el artículo 14, inciso 3 de la Ley N° 25.326.</p>
<p>La AGENCIA DE ACCESO A LA INFORMACIÓN PÚBLICA, en su carácter de Órgano de Control de la Ley N° 25.326, tiene la atribución de atender las denuncias y reclamos que interpongan quienes resulten afectados en sus derechos por incumplimiento de las normas vigentes en materia de protección de datos personales.</p>`
  );
}

export function howToBuyPage() {
  const faq = [
    ['¿Hay compra mínima?', 'No. Podés hacer tu pedido por cualquier monto y combinar marcas y líneas en una sola compra.'],
    ['¿Cómo se venden los artículos?', 'Cada artículo indica su presentación: por unidad o en packs, como packs x3, con sus talles y colores disponibles.'],
    ['¿Hacen envíos?', 'Sí. Despachamos por expresos y transporte a toda la Argentina en 24/48 hs. También podés coordinar el retiro en nuestros locales de Rosario.'],
    ['¿Cómo se paga?', 'Por transferencia o depósito.'],
    ['¿Cómo consigo la lista de precios?', 'Descargala desde la página principal, en PDF o Excel, actualizada al día con fotos, talles, colores y precios. También podés pedirla por WhatsApp.'],
  ];
  return layout({
    path: '/como-comprar',
    title: 'Cómo Comprar Lencería por Mayor | ÚNICA Rosario',
    description: 'Cómo comprar lencería y ropa interior por mayor en ÚNICA: sin compra mínima, packs y curvas de talles, pago por transferencia y envíos a toda la Argentina.',
    body: `<h1>Cómo comprar lencería por mayor</h1>
<p class="lead">Comprar en ÚNICA es simple, ya sea para tu comercio o para reventa.</p>
<div class="boxes">
  <section class="box"><h2 style="margin:0 0 .25rem;font-size:1.15rem">1. Elegí</h2><p>Mirá el <a href="/catalogo">catálogo</a> o descargá la lista de precios desde la <a href="/#articulos-marcas">página principal</a>.</p></section>
  <section class="box"><h2 style="margin:0 0 .25rem;font-size:1.15rem">2. Armá tu pedido</h2><p>Combiná marcas, talles y colores, sin monto mínimo.</p></section>
  <section class="box"><h2 style="margin:0 0 .25rem;font-size:1.15rem">3. Recibilo</h2><p>Abonás por transferencia o depósito y despachamos en 24/48 hs a tu localidad.</p></section>
</div>
<p style="margin-top:1rem"><a class="btn" href="/#articulos-marcas">Armar mi pedido</a></p>
<h2>Preguntas frecuentes</h2>
${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('\n')}`,
  });
}

export function notFoundPage(path) {
  return layout({
    path,
    title: 'Página no encontrada | ÚNICA Lencería Mayorista',
    description: 'La página que buscás no existe o el artículo ya no está disponible.',
    body: `<h1>No encontramos esta página</h1>
<p>Puede que el artículo o la marca ya no estén disponibles.</p>
<p><a class="btn" href="/catalogo">Ver el catálogo</a></p>`,
  }).replace('<meta name="theme-color"', '<meta name="robots" content="noindex">\n<meta name="theme-color"');
}

export function sitemapXml({ articles, brands, groups = [] }) {
  const newest = (list) => list.map((a) => String(a.updatedAt || a.createdAt || '')).sort().pop() || '';
  const entry = (path, lastmod = '') =>
    `<url><loc>${esc(abs(path))}</loc>${lastmod ? `<lastmod>${esc(lastmod)}</lastmod>` : ''}</url>`;
  const urls = [
    entry('/', newest(articles)),
    entry('/catalogo', newest(articles)),
    entry('/sucursales'),
    entry('/como-comprar'),
    entry('/devoluciones'),
    entry('/terminos'),
    entry('/privacidad'),
    entry('/arrepentimiento'),
    ...groups.map((g) => entry(g.path, newest(g.articles))),
    ...brands.map((b) => entry(`/marca/${b.slug}`, newest(b.articles))),
    ...articles.map((a) => entry(`/producto/${a.id}`, a.updatedAt || a.createdAt)),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`;
}
