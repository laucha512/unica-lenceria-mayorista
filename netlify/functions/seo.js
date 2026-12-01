// Páginas para buscadores y sitemap. Salen de los mismos datos del admin (cambios visibles en hasta 10 minutos).
import { setContact } from '../../src/config.js';
import { normalizeName, slugify } from '../../src/shared/tree.js';
import { handle } from '../lib/http.js';
import { brandPage, branchesPage, catalogPage, categoryPage, googleFeed, howToBuyPage, privacyPage, returnsPage, revocationPage, setLegal, termsPage, notFoundPage, productPage, sitemapXml } from '../lib/seo-pages.js';
import { readCollection, readContact } from '../lib/store.js';

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

const respond = (body, { status = 200, type = 'text/html; charset=utf-8', formAction = false } = {}) =>
  new Response(body, {
    status,
    headers: {
      ...SECURITY_HEADERS,
      // Solo la página del botón de arrepentimiento puede mandar su formulario (a /api/revocations)
      ...(formAction ? { 'Content-Security-Policy': SECURITY_HEADERS['Content-Security-Policy'].replace("form-action 'none'", "form-action 'self'") } : {}),
      'Content-Type': type,
      'Cache-Control': 'public, max-age=0, must-revalidate',
      'Netlify-CDN-Cache-Control': status === 200 ? 'public, max-age=600, stale-while-revalidate=86400, durable' : 'public, max-age=60',
    },
  });

/** Artículos con stock, más nuevos primero, y sus marcas (con el nombre registrado en el admin). */
async function loadCatalog() {
  const [articles, registered, cats, subs] = await Promise.all([readCollection('articles'), readCollection('brands'), readCollection('categories'), readCollection('subcategories')]);
  const names = new Map(registered.map((b) => [normalizeName(b.name), b.name]));
  const brandOf = (a) => {
    const name = names.get(normalizeName(a.brand)) || a.brand;
    return { name, slug: slugify(name) };
  };
  const inStock = articles
    .filter((a) => a.inStock)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const brands = new Map();
  for (const a of inStock) {
    const { name, slug } = brandOf(a);
    if (!brands.has(slug)) brands.set(slug, { name, slug, count: 0, articles: [] });
    const entry = brands.get(slug);
    entry.count += 1;
    entry.articles.push(a);
  }
  // Categorías y subcategorías con artículos (páginas tipo "Boxer por mayor")
  const subIds = (a) => [a.subcategoryId, ...(a.extraSubcategoryIds || [])].filter(Boolean);
  const groups = [];
  for (const cat of cats.filter((c) => c.isActive !== false).sort((a, b) => a.order - b.order)) {
    const children = subs.filter((s) => s.categoryId === cat.id && s.isActive !== false).sort((a, b) => a.order - b.order);
    const ids = new Set(children.map((s) => s.id));
    const catArticles = inStock.filter((a) => subIds(a).some((id) => ids.has(id)));
    if (!catArticles.length) continue;
    const entry = { cat, sub: null, path: `/categoria/${cat.slug}`, articles: catArticles, children: [] };
    groups.push(entry);
    for (const sub of children) {
      const list = inStock.filter((a) => subIds(a).includes(sub.id));
      if (!list.length) continue;
      const child = { cat, sub, path: `/categoria/${cat.slug}/${sub.slug}`, articles: list };
      entry.children.push(child);
      groups.push(child);
    }
  }
  return { all: articles, articles: inStock, brandOf, groups, brands: [...brands.values()].sort((a, b) => a.name.localeCompare(b.name, 'es')) };
}

export default handle(async (req) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  const path = new URL(req.url).pathname.replace(/\/+$/, '') || '/';
  const [, section, param] = path.split('/');
  const contact = await readContact();
  setContact(contact); // WhatsApp e Instagram vigentes del admin en todas las páginas
  setLegal(contact); // titular, CUIT y Data Fiscal para el pie
  const notFound = () => respond(notFoundPage(path), { status: 404 });

  if (path === '/como-comprar') return respond(howToBuyPage());
  if (path === '/devoluciones') return respond(returnsPage());
  if (path === '/terminos') return respond(termsPage());
  if (path === '/privacidad') return respond(privacyPage());
  // El formulario se manda a /api/revocations (sin JavaScript): esta página permite enviar formularios
  if (path === '/arrepentimiento') return respond(revocationPage(), { formAction: true });

  if (path === '/sucursales') {
    const branches = (await readCollection('branches')).filter((b) => b.active);
    return respond(branchesPage({ branches: branches.sort((a, b) => Number(b.isMain) - Number(a.isMain)) }));
  }

  const catalog = await loadCatalog();

  if (path === '/sitemap.xml') return respond(sitemapXml(catalog), { type: 'application/xml; charset=utf-8' });
  if (path === '/catalogo') return respond(catalogPage(catalog));
  if (path === '/feed/google.xml') return respond(googleFeed(catalog), { type: 'application/xml; charset=utf-8' });

  if (section === 'marca' && param) {
    const brand = catalog.brands.find((b) => b.slug === param);
    return brand ? respond(brandPage({ brand, articles: brand.articles })) : notFound();
  }

  if (section === 'categoria' && param) {
    const group = catalog.groups.find((g) => g.path === path);
    return group ? respond(categoryPage(group)) : notFound();
  }

  if (section === 'producto' && param) {
    const article = catalog.all.find((a) => a.id === param);
    return article ? respond(productPage({ article, brand: catalog.brandOf(article) })) : notFound();
  }

  return notFound();
});

export const config = {
  path: ['/catalogo', '/sucursales', '/como-comprar', '/devoluciones', '/terminos', '/privacidad', '/arrepentimiento', '/sitemap.xml', '/feed/google.xml', '/marca/:slug', '/categoria/:cat', '/categoria/:cat/:sub', '/producto/:id'],
};
