import { api, ApiError, esc, safeImg, initials as autoInitials } from '../shared/utils.js';
import { formatPrice } from '../config.js';
import { validateFile, resizeImage, uploadBlob } from './images.js';
import { swatchOf } from '../shared/colors.js';
import { normalizeWhatsapp } from '../shared/phone.js';
import { instagramUrlOf, normalizeInstagram } from '../shared/instagram.js';
import { findDuplicates } from './duplicates.js';
import { combos, comboKey, isSoldOut, soldOutCount } from '../shared/stock.js';
import { applyPercent } from '../shared/prices.js';
import { initIdeas, renderIdeas, loadSeason } from './ideas.js';
import { initCoupons, loadCoupons } from './coupons.js';
import { initSubtitles, renderSubtitles } from './subtitles.js';
import { initCategories, renderCategories, subcategoryOptions, subcategoryPath } from './categories.js';
import { subIdsOf, inSubs } from '../shared/tree.js';
import { initMenu, loadMenu, applyMenu, resetMenu, isTabBlocked } from './menu.js';
import { listingProblems, looksLikeListing, looksMessy, parseListing, splitProductText } from '../shared/text.js';

/* Artículo en varias categorías (ej. unisex): se oculta el desplegable y se tildan todas las que correspondan.
   La primera tildada queda como principal (la que se muestra en la ficha). */
function renderExtraCats(checked = $$('#artExtraCats input:checked').map((i) => i.value)) {
  const box = $('#artExtraCats');
  const multi = $('#artMultiCat').checked;
  const on = new Set(checked);
  const cats = [...state.categories].sort((a, b) => a.order - b.order);
  box.innerHTML = cats
    .map((c) => {
      const subs = state.subcategories.filter((x) => x.categoryId === c.id).sort((a, b) => a.order - b.order);
      if (!subs.length) return '';
      return `<div class="sm:col-span-2 mt-1 text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">${esc(c.name)}</div>${subs
        .map((x) => `<label class="flex items-center gap-2 text-sm py-1"><input type="checkbox" value="${esc(x.id)}" class="rounded text-primary focus:ring-primary"${on.has(x.id) ? ' checked' : ''}> ${esc(x.name)}</label>`)
        .join('')}`;
    })
    .join('');
  box.classList.toggle('hidden', !multi);
  $('#artSubcategory').classList.toggle('hidden', multi);
  $('#artSubcategory').required = !multi;
}


const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const TOKEN_KEY = 'unica_admin_token';
const EXP_KEY = 'unica_admin_exp';
const MAX_PHOTOS = 5;

const state = {
  token: null,
  role: null, // 'admin' u 'owner' (Dueño): lo confirma el servidor al entrar
  articles: [],
  brands: [],
  banners: [],
  branches: [],
  categories: [],
  subcategories: [],
  orders: [],
  staff: [],
  clientInfo: [],
  restock: [],
  tab: 'publicaciones',
};

/* ================================================================ Utilidades UI */

let toastTimer;
function showToast(msg, type = 'ok') {
  const t = $('#toastNotification');
  $('#toastMessage').textContent = msg;
  const icon = $('#toastIcon');
  icon.textContent = type === 'error' ? 'error' : 'check_circle';
  icon.classList.toggle('text-secondary-fixed', type !== 'error');
  icon.classList.toggle('text-primary-fixed-dim', type === 'error');
  t.classList.remove('translate-y-24', 'opacity-0');
  t.classList.add('translate-y-0', 'opacity-100');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    t.classList.add('translate-y-24', 'opacity-0');
    t.classList.remove('translate-y-0', 'opacity-100');
  }, type === 'error' ? 6000 : 3500);
}

function showFormError(el, msg) {
  el.textContent = msg || '';
  el.classList.toggle('hidden', !msg);
}

function setBusy(btn, busy, label) {
  if (!btn) return;
  btn.disabled = busy;
  const icon = btn.querySelector('.material-symbols-outlined');
  const text = btn.querySelector('span:last-child');
  if (busy) {
    btn.dataset.icon = icon?.textContent || '';
    btn.dataset.label = text?.textContent || '';
    if (icon) {
      icon.textContent = 'progress_activity';
      icon.classList.add('spin');
    }
    if (text && label) text.textContent = label;
  } else {
    if (icon && btn.dataset.icon) {
      icon.textContent = btn.dataset.icon;
      icon.classList.remove('spin');
    }
    if (text && btn.dataset.label) text.textContent = btn.dataset.label;
  }
}

function timeAgo(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diff)) return '';
  const min = Math.round(diff / 60000);
  if (min < 1) return 'Actualizado recién';
  if (min < 60) return `Actualizado hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `Actualizado hace ${h} h`;
  const d = Math.round(h / 24);
  if (d < 7) return `Actualizado hace ${d} día${d > 1 ? 's' : ''}`;
  const w = Math.round(d / 7);
  if (d < 31) return `Actualizado hace ${w} semana${w > 1 ? 's' : ''}`;
  return `Actualizado el ${new Date(iso).toLocaleDateString('es-AR')}`;
}

/* ---------------------------------------------------------------- Modales */

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
const modalStack = [];

function openModal(el, focusEl) {
  modalStack.push({ el, returnFocus: document.activeElement });
  el.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  (focusEl || $$(FOCUSABLE, el).find((n) => n.offsetParent !== null))?.focus();
}

function closeModal(el) {
  const i = modalStack.findIndex((m) => m.el === el);
  if (i === -1) return;
  const [{ returnFocus }] = modalStack.splice(i, 1);
  el.classList.add('hidden');
  if (!modalStack.length) document.body.style.overflow = '';
  returnFocus?.focus?.();
}

document.addEventListener('keydown', (e) => {
  const top = modalStack[modalStack.length - 1];
  if (!top) {
    if (e.key === 'Escape' && !$('#drawerOverlay').classList.contains('hidden')) setDrawer(false);
    return;
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    if (top.el.id === 'confirmModal') $('#confirmCancel').click();
    else closeModal(top.el);
  } else if (e.key === 'Tab') {
    // Trampa de foco dentro del modal.
    const items = $$(FOCUSABLE, top.el).filter((n) => n.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
});

$$('[data-close-modal]').forEach((b) => b.addEventListener('click', () => closeModal(b.closest('[role="dialog"]'))));
['#articleModal', '#bannerModal', '#branchModal', '#taxonomyModal', '#stockModal', '#priceModal', '#restoreModal'].forEach((id) =>
  $(id).addEventListener('mousedown', (e) => {
    if (e.target === e.currentTarget) closeModal(e.currentTarget);
  })
);

/**
 * Diálogo de confirmación. Si se pasa `requireText`, el botón solo se habilita
 * cuando el usuario escribe exactamente ese texto.
 */
function confirmDialog({ title, message, okLabel = 'Eliminar', requireText = null }) {
  const modal = $('#confirmModal');
  $('#confirmTitle').textContent = title;
  $('#confirmMessage').textContent = message;
  $('#confirmOkLabel').textContent = okLabel;
  // Ícono del botón según la acción: tacho para borrar, tilde para el resto (aplicar, deshacer…).
  $('#confirmOk .material-symbols-outlined').textContent = okLabel === 'Eliminar' ? 'delete' : 'check_circle';
  const wrap = $('#confirmTypeWrap');
  const input = $('#confirmInput');
  const ok = $('#confirmOk');
  wrap.classList.toggle('hidden', !requireText);
  input.value = '';
  if (requireText) $('#confirmInputLabel').textContent = `Escribí "${requireText}" para confirmar`;
  ok.disabled = !!requireText;
  input.oninput = () => (ok.disabled = input.value.trim() !== requireText);

  return new Promise((resolve) => {
    const finish = (val) => {
      $('#confirmForm').onsubmit = null;
      $('#confirmCancel').onclick = null;
      closeModal(modal);
      resolve(val);
    };
    $('#confirmForm').onsubmit = (e) => {
      e.preventDefault();
      if (!ok.disabled) finish(true);
    };
    $('#confirmCancel').onclick = () => finish(false);
    openModal(modal, requireText ? input : $('#confirmCancel'));
  });
}

/* ================================================================ Sesión */

function saveSession(token, expiresAt) {
  state.token = token;
  try {
    sessionStorage.setItem(TOKEN_KEY, token);
    sessionStorage.setItem(EXP_KEY, String(expiresAt));
  } catch {
    /* modo privado: la sesión dura lo que la pestaña */
  }
}

function clearSession() {
  state.token = null;
  try {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(EXP_KEY);
  } catch {
    /* ignore */
  }
}

function showLogin(message) {
  $('#appView').classList.add('hidden');
  $('#loginView').classList.remove('hidden');
  showFormError($('#loginError'), message || '');
  $('#loginPassword').value = '';
  $('#loginPassword').focus();
}

function logout(message) {
  clearSession();
  state.role = null;
  resetMenu();
  modalStack.slice().forEach((m) => closeModal(m.el));
  state.articles = state.brands = state.banners = state.branches = state.orders = [];
  clearInterval(liveTimer);
  Object.assign(dup, { pairs: [], ids: new Set(), dismissed: null, signature: '' });
  $('#dupBanner').classList.add('hidden');
  showLogin(message);
}

/** Llamada autenticada: ante 401 vuelve al login. */
async function call(path, opts = {}) {
  try {
    return await api(path, { ...opts, token: state.token });
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      logout('Tu sesión venció. Ingresá nuevamente.');
    }
    throw err;
  }
}

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pw = $('#loginPassword').value;
  const errEl = $('#loginError');
  if (!pw) return showFormError(errEl, 'Ingresá la contraseña.');
  const btn = $('#loginSubmit');
  setBusy(btn, true, 'Ingresando…');
  showFormError(errEl, '');
  try {
    const { token, expiresAt, role } = await api('auth', { method: 'POST', body: { password: pw } });
    saveSession(token, expiresAt);
    state.role = role === 'owner' ? 'owner' : 'admin';
    await startApp();
  } catch (err) {
    showFormError(errEl, err.message);
    $('#loginPassword').select();
  } finally {
    setBusy(btn, false);
  }
});

$('#togglePassword').addEventListener('click', (e) => {
  const input = $('#loginPassword');
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  e.currentTarget.setAttribute('aria-pressed', String(show));
  e.currentTarget.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
  e.currentTarget.querySelector('span').textContent = show ? 'visibility_off' : 'visibility';
});

$('#logoutBtn').addEventListener('click', () => logout('Cerraste sesión.'));

async function startApp() {
  $('#loginView').classList.add('hidden');
  $('#appView').classList.remove('hidden');
  const exp = Number(sessionStorage.getItem(EXP_KEY));
  const owner = state.role === 'owner';
  $('#roleName').textContent = owner ? 'Dueño · Única Lencería' : 'Administración Central Rosario';
  $('#roleAvatar').textContent = owner ? 'D' : 'AC';
  if (exp) $('#sessionInfo').textContent = `${owner ? 'Modo Dueño · ' : ''}Sesión hasta las ${new Date(exp).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })} hs`;
  applyMenu();
  await loadMenu(); // antes de abrir una sección, para no mostrar una que esté oculta
  switchTab(location.hash.slice(1) || 'publicaciones', false);
  await loadAll();
}

async function loadAll() {
  try {
    const [articles, brands, banners, branches, categories, subcategories, contact, staff, restock, clientInfo] = await Promise.all([
      call('articles'),
      call('brands'),
      call('banners'),
      call('branches'),
      call('categories'),
      call('subcategories'),
      call('settings'),
      call('staff'),
      call('restock'),
      call('clients').catch(() => []),
    ]);
    Object.assign(state, { articles, brands, banners, branches, categories, subcategories, contact, staff, restock, clientInfo });
    renderAll();
    loadRevocations(); // pedidos de arrepentimiento sin resolver (aviso en Pedidos)
    if (state.tab === 'cupones') loadCoupons(true); // las categorías ya están
    startLive(); // visitas en vivo y pedidos, cada 2 minutos
    loadPriceHistory();
    updatePushUI();
  } catch (err) {
    if (err.status !== 401) showToast(`No se pudieron cargar los datos: ${err.message}`, 'error');
  }
}

function renderAll() {
  renderKpis();
  renderBrandOptions();
  renderArticles();
  renderBanners();
  renderBranches();
  renderBrands();
  renderCategories();
  renderContact();
}

/* ================================================================ Navegación */

const TABS = ['publicaciones', 'categorias', 'portadas', 'marcas', 'sucursales', 'contacto', 'pedidos', 'esperando', 'clientes', 'estadisticas', 'personal', 'redes', 'cupones'];

function switchTab(tab, focus = true) {
  if (!TABS.includes(tab)) tab = 'publicaciones';
  if (isTabBlocked(tab)) {
    // Sección oculta por el Dueño: el admin común no entra ni por la dirección. Los datos siguen intactos.
    if (state.token && tab !== state.tab) showToast('Esa sección no está disponible en este momento.', 'error');
    tab = TABS.find((t) => !isTabBlocked(t)) || 'publicaciones';
  }
  state.tab = tab;
  // En el celular los 4 cuadros de arriba ocupan toda la pantalla: solo se muestran en Publicaciones y Pedidos.
  $('#kpiGrid').classList.toggle('max-sm:hidden', !['publicaciones', 'pedidos'].includes(tab));
  if (tab === 'estadisticas' && state.token && !stats.views) loadStatsViews();
  if (tab === 'cupones' && state.token) loadCoupons();
  if (tab === 'pedidos' && state.token) loadRevocations();
  if (tab === 'redes') {
    if (!$('#ideasPanel').children.length) {
      renderIdeas();
      loadSeason();
      renderSubtitles();
    }
  }
  $$('.tab-section').forEach((s) => s.classList.toggle('hidden', s.id !== `section-${tab}`));
  $$('.nav-btn').forEach((btn) => {
    const on = btn.dataset.tab === tab;
    btn.classList.toggle('bg-primary-container', on);
    btn.classList.toggle('text-on-primary', on);
    btn.classList.toggle('font-semibold', on);
    btn.classList.toggle('shadow-sm', on);
    btn.classList.toggle('text-on-surface-variant', !on);
    btn.classList.toggle('hover:bg-surface-container-high', !on);
    btn.classList.toggle('hover:text-on-surface', !on);
    if (on) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
  if (location.hash.slice(1) !== tab) history.replaceState(null, '', `#${tab}`);
  if (focus) $(`#section-${tab} h1`)?.setAttribute('tabindex', '-1');
  if (focus) $(`#section-${tab} h1`)?.focus({ preventScroll: true });
}

$('#sidebarNav').addEventListener('click', (e) => {
  const btn = e.target.closest('.nav-btn');
  if (!btn) return;
  switchTab(btn.dataset.tab);
  setDrawer(false);
  window.scrollTo({ top: 0 });
});

// Drawer móvil
function setDrawer(open) {
  $('#sidebar').classList.toggle('-translate-x-full', !open);
  $('#drawerOverlay').classList.toggle('hidden', !open);
  $('#drawerOpen').setAttribute('aria-expanded', String(open));
  // Con el menú abierto en el celular, la página de atrás queda quieta: solo se desplaza el menú.
  document.documentElement.classList.toggle('overflow-hidden', open);
  document.body.classList.toggle('overflow-hidden', open);
  if (open) $('#drawerClose').focus();
}
$('#drawerOpen').addEventListener('click', () => setDrawer(true));
$('#drawerClose').addEventListener('click', () => {
  setDrawer(false);
  $('#drawerOpen').focus();
});
$('#drawerOverlay').addEventListener('click', () => setDrawer(false));
matchMedia('(min-width: 1024px)').addEventListener('change', (e) => e.matches && setDrawer(false));

/* ================================================================ KPIs */

function renderKpis() {
  const { articles, brands } = state;
  const active = articles.filter((a) => a.inStock).length;
  $('#kpiActive').textContent = active;
  $('#kpiActiveOf').textContent = `de ${articles.length} en catálogo mayorista`;
  const pct = articles.length ? Math.round((active / articles.length) * 1000) / 10 : 0;
  $('#kpiStockPct').textContent = `${pct.toLocaleString('es-AR')}% con stock disponible`;
  $('#kpiNew').textContent = articles.filter((a) => a.isNew).length;
  $('#kpiBrands').textContent = brands.length;
  const names = brands.slice(0, 5).map((b) => b.name).join(', ');
  $('#kpiBrandNames').textContent = brands.length > 5 ? `${names}…` : names || 'Sin marcas cargadas';
}

/* ================================================================ En vivo: visitas y pedidos */

// Cada 2 minutos (antes 30 segundos): con el admin abierto todo el día es lo que más créditos de Netlify gastaba.
const LIVE_MS = 2 * 60 * 1000;
let liveTimer = null;

function renderLive(p) {
  $('#kpiLive').textContent = p.total;
  $('#kpiLiveUnit').textContent = p.total === 1 ? 'persona' : 'personas';
  const parts = [
    p.views.producto && `${p.views.producto} viendo ${p.views.producto === 1 ? 'un artículo' : 'artículos'}`,
    p.views.pedido && `${p.views.pedido} armando el pedido`,
    p.views.tienda && `${p.views.tienda} recorriendo la tienda`,
  ].filter(Boolean);
  const detail = $('#kpiLiveDetail');
  detail.textContent = p.total ? parts.join(' · ') : 'Nadie en este momento';
  // Al pasar el mouse: qué artículos están mirando.
  detail.title = p.products.length ? p.products.map((x) => `${x.count} × ${x.title}`).join('\n') : '';
}

async function refreshLive() {
  if (!state.token || document.visibilityState !== 'visible') return;
  try {
    const [presence, orders] = await Promise.all([call('presence'), call('orders'), loadMenu()]);
    if (isTabBlocked(state.tab)) switchTab(state.tab, false); // el Dueño la ocultó mientras estaba abierta
    renderLive(presence);
    state.orders = orders;
    renderOrders();
  } catch (err) {
    if (err.status !== 401) $('#kpiLiveDetail').textContent = 'No se pudo actualizar';
  }
}

function startLive() {
  clearInterval(liveTimer);
  refreshLive();
  liveTimer = setInterval(refreshLive, LIVE_MS);
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.token) refreshLive();
});

const ORDER_STATUS = {
  nuevo: { label: 'Nuevo', cls: 'bg-primary text-on-primary' },
  en_preparacion: { label: 'En preparación', cls: 'bg-secondary-container text-on-secondary-container' },
  listo: { label: 'Listo', cls: 'bg-tertiary-container text-on-tertiary-container' },
  entregado: { label: 'Entregado', cls: 'bg-surface-container-high text-on-surface' },
  cancelado: { label: 'Cancelado', cls: 'bg-error-container text-error' },
};

const dateTime = (iso) =>
  new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });

const lineSelection = (l) =>
  [l.colors.length ? `Color: ${l.colors.join(', ')}` : 'Colores surtidos', l.sizes.length ? `Talle: ${l.sizes.join(', ')}` : 'Curva completa'].join(' · ');

const packsWord = (n) => `${n} ${n === 1 ? 'pack' : 'packs'}`;
const missingLines = (o) => o.items.filter((l) => l.prepared < l.qty);
const faltaron = (n) => `${n === 1 ? "Faltó" : "Faltaron"} ${packsWord(n)}`;

/** Aviso para el cliente con lo que no se pudo armar (listo para enviar o copiar). */
function missingMessage(o) {
  const first = (who(o).name || '').split(/[\s–-]+/)[0];
  const list = missingLines(o).map(
    (l) => `• ${l.qty - l.prepared} × ${l.brand}${l.code ? ` Art. ${l.code}` : ''} – ${l.title} (${lineSelection(l)})`
  );
  return [
    `¡Hola${first ? ` ${first}` : ''}! Te escribimos de ÚNICA LENCERÍA por tu pedido ${o.code}.`,
    'Ya lo tenemos listo, pero de esto no nos quedó stock:',
    '',
    ...list,
    '',
    '¿Querés que te ofrezcamos alguna alternativa (otro color, talle o modelo)? Avisanos y lo sumamos. ¡Gracias!',
  ].join('\n');
}

function orderLine(l) {
  const done = l.prepared >= l.qty;
  return `<li class="py-2.5 flex flex-wrap items-center justify-between gap-3 ${done ? 'bg-emerald-50/60 -mx-2 px-2 rounded-lg' : ''}" data-line="${esc(l.lineId)}">
    <div class="min-w-0 flex-1 basis-60">
      <div class="font-semibold">${esc(l.brand)}${l.code ? ` · Art. ${esc(l.code)}` : ''} – ${esc(l.title)}</div>
      <div class="text-[11px] text-on-surface-variant">${esc(lineSelection(l))} · ${l.qty} × ${esc(l.presentation)} a ${esc(formatPrice(l.price))} = <strong>${esc(formatPrice(l.subtotal))}</strong></div>
    </div>
    <div class="flex items-center gap-2" role="group" aria-label="Armado de ${esc(l.title)}">
      <span class="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">Armado</span>
      <div class="inline-flex items-center rounded-full border border-outline-variant bg-surface-container-lowest">
        <button type="button" data-prep-step="-1" ${l.prepared <= 0 ? 'disabled' : ''} class="w-9 h-9 inline-flex items-center justify-center rounded-full text-on-surface-variant hover:text-primary disabled:opacity-30" aria-label="Uno menos armado">−</button>
        <span class="min-w-[3.5rem] text-center text-sm font-bold ${done ? 'text-emerald-700' : 'text-on-surface'}" aria-live="polite">${l.prepared} de ${l.qty}</span>
        <button type="button" data-prep-step="1" ${done ? 'disabled' : ''} class="w-9 h-9 inline-flex items-center justify-center rounded-full text-on-surface-variant hover:text-primary disabled:opacity-30" aria-label="Uno más armado">+</button>
      </div>
      <button type="button" data-prep-full ${done ? 'disabled' : ''} class="px-3 py-1.5 rounded-full text-xs font-bold ${done ? 'bg-emerald-100 text-emerald-800' : 'bg-primary text-on-primary hover:bg-primary-container'} disabled:cursor-default">${done ? '✓ Completo' : '✓ Todo'}</button>
    </div>
  </li>`;
}

/** Nombre de quien armó el pedido: el actual del personal (por si lo cambiaron) o el que quedó guardado. */
const preparedName = (o) => (o.preparedBy ? (state.staff || []).find((p) => p.id === o.preparedBy)?.name || o.preparedByName || '' : '');

/** Opciones de "Armó": el personal actual (y quien ya no está, si armó este pedido). */
function staffOptions(o) {
  const people = [...(state.staff || [])].sort((a, b) => staffStats(b.id).total - staffStats(a.id).total || a.name.localeCompare(b.name, 'es'));
  const gone = o.preparedBy && !people.some((p) => p.id === o.preparedBy);
  return [
    `<option value="">${people.length ? '— Elegir —' : 'Cargá el personal primero'}</option>`,
    ...people.map((p) => `<option value="${esc(p.id)}"${p.id === o.preparedBy ? ' selected' : ''}>${esc(p.name)}</option>`),
    gone ? `<option value="${esc(o.preparedBy)}" selected disabled>${esc(o.preparedByName || 'Sin nombre')} (ya no está)</option>` : '',
  ].join('');
}

/** Botones con mensajes de WhatsApp ya escritos para avisarle al cliente cómo va su pedido. */
function customerMessages(o) {
  if (!o.phone) return '';
  const first = (who(o).name || '').split(/[\s–-]+/)[0];
  const hola = `¡Hola${first ? ` ${first}` : ''}!`;
  const delivery = o.info.delivery || '';
  const pickup = delivery.match(/^Retiro en (.+?)(?: \(Casa Central\))?$/)?.[1];
  const ready = pickup
    ? `${hola} Tu pedido ${o.code} de ÚNICA LENCERÍA ya está listo para retirar en ${pickup}. Total: ${formatPrice(o.total)}. ¡Te esperamos!`
    : /env[ií]o|expreso|transporte/i.test(delivery)
      ? `${hola} Tu pedido ${o.code} de ÚNICA LENCERÍA ya está listo y lo despachamos por expreso. Total: ${formatPrice(o.total)}. Cuando tengamos el comprobante del envío te lo pasamos.`
      : `${hola} Tu pedido ${o.code} de ÚNICA LENCERÍA ya está listo. Total: ${formatPrice(o.total)}. ¿Cómo preferís recibirlo o retirarlo?`;
  const review = state.contact?.reviewUrl;
  const buttons = [
    ['Recibimos tu pedido', `${hola} Recibimos tu pedido ${o.code} en ÚNICA LENCERÍA. Ya lo estamos preparando y te avisamos cuando esté listo. ¡Gracias!`, true],
    [pickup ? 'Listo para retirar' : 'Está listo', ready, ['listo', 'entregado'].includes(o.status)],
    [
      'Pedir reseña',
      review ? `${hola} Gracias por tu compra en ÚNICA LENCERÍA. ¿Nos ayudás dejando tu opinión en Google? Nos sirve muchísimo: ${review}` : '',
      o.status === 'entregado',
    ],
  ].filter(([, , show]) => show);
  return `<div class="mt-3 pt-3 border-t border-outline-variant/20">
    <p class="text-xs font-bold uppercase tracking-wider text-on-surface-variant mb-2">Avisar al cliente</p>
    <div class="flex flex-wrap gap-2">${buttons
      .map(([label, text]) =>
        text
          ? `<a href="${esc(`https://wa.me/${o.phone}?text=${encodeURIComponent(text)}`)}" target="_blank" rel="noopener noreferrer" class="min-h-[40px] inline-flex items-center gap-1.5 px-4 rounded-full bg-[#25D366] text-white text-xs font-bold hover:opacity-90">${esc(label)}</a>`
          : `<span class="min-h-[40px] inline-flex items-center px-4 rounded-full border border-dashed border-outline-variant text-xs text-on-surface-variant">${esc(label)}: cargá el link de reseñas en WhatsApp & Instagram</span>`
      )
      .join('')}</div>
  </div>`;
}

function orderCard(o) {
  const st = ORDER_STATUS[o.status] || ORDER_STATUS.nuevo;
  const prepared = o.items.reduce((n, l) => n + l.prepared, 0);
  // Artículos agrupados por tanda: el pedido original y lo que se fue sumando después.
  const batches = [...new Set(o.items.map((l) => l.batch))].sort((a, b) => a - b);
  const groups = batches
    .map((b) => {
      const ls = o.items.filter((l) => l.batch === b);
      const title = b === 1 ? `Pedido original · ${dateTime(ls[0].addedAt || o.createdAt)}` : `Sumado después · ${dateTime(ls[0].addedAt || o.updatedAt)}`;
      return `${batches.length > 1 ? `<p class="mt-3 text-[11px] font-bold uppercase tracking-wider ${b === 1 ? 'text-on-surface-variant' : 'text-primary'}">${esc(title)}</p>` : ''}
        <ul class="divide-y divide-outline-variant/20 text-sm">${ls.map(orderLine).join('')}</ul>`;
    })
    .join('');
  const missing = missingLines(o);
  const missingPacks = missing.reduce((n, l) => n + l.qty - l.prepared, 0);
  const notice =
    o.status === 'listo'
      ? missing.length
        ? `<div class="mt-3 p-3 rounded-xl bg-error-container/40 border border-error/30">
            <p class="text-sm font-bold text-on-surface">${faltaron(missingPacks)}: avisale al cliente</p>
            <textarea readonly rows="7" data-missing-text class="mt-2 w-full rounded-lg bg-surface-container-lowest border-none text-sm text-on-surface focus:ring-2 focus:ring-primary">${esc(missingMessage(o))}</textarea>
            <div class="mt-2 flex flex-wrap gap-2">
              ${o.phone ? `<a href="${esc(`https://wa.me/${o.phone}?text=${encodeURIComponent(missingMessage(o))}`)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#25D366] text-white text-xs font-bold hover:opacity-90">Avisar por WhatsApp</a>` : ''}
              <button type="button" data-copy-missing class="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-outline-variant text-on-surface text-xs font-bold hover:bg-surface-container">Copiar mensaje</button>
            </div>
          </div>`
        : '<p class="mt-3 p-3 rounded-xl bg-emerald-50 text-sm font-bold text-emerald-800">✓ Todo armado: no faltó nada.</p>'
      : '';
  const options = Object.entries(ORDER_STATUS)
    .map(([k, v]) => `<option value="${k}"${k === o.status ? ' selected' : ''}>${v.label}</option>`)
    .join('');
  const phone = o.info.phone || (o.phone ? `+${o.phone}` : '');
  return `<article class="rounded-2xl bg-surface-container-lowest border ${o.status === 'nuevo' ? 'border-primary/50' : 'border-outline-variant/30'} shadow-sm" data-id="${esc(o.id)}">
  <details>
    <summary class="list-none cursor-pointer p-4 flex flex-wrap items-center gap-x-4 gap-y-2">
      <span class="font-bold text-primary">#${o.number}</span>
      <span class="px-2 py-0.5 rounded-md bg-surface-container-high text-xs font-bold tracking-wider" title="Código que figura en el mensaje de WhatsApp">${esc(o.code)}</span>
      <span class="min-w-0 flex-1 basis-full sm:basis-0 order-last sm:order-none">
        <span class="block font-semibold truncate">${esc(who(o).name || 'Sin nombre')}${who(o).city ? ` <span class="font-normal text-on-surface-variant">· ${esc(who(o).city)}</span>` : ''}</span>
        <span class="block text-[11px] text-on-surface-variant">${esc(dateTime(o.createdAt))} · ${packsWord(o.packs)} · ${esc(o.info.delivery || 'A coordinar')}${o.batches > 1 ? ` · <strong class="text-primary">sumó cosas ${o.batches - 1} ${o.batches === 2 ? 'vez' : 'veces'}</strong>` : ''}${preparedName(o) ? ` · Armó: <strong>${esc(preparedName(o))}</strong>` : ''}</span>
      </span>
      <span class="text-xs font-semibold ${prepared >= o.packs ? 'text-emerald-700' : 'text-on-surface-variant'}" title="Packs armados">Armado ${prepared}/${o.packs}</span>
      <span class="font-bold whitespace-nowrap">${esc(formatPrice(o.total))}${o.coupon ? `<span class="block text-[11px] font-bold text-emerald-700" title="Total sin descuento: ${esc(formatPrice(o.gross))}">🏷️ ${esc(o.coupon.code)} -${o.coupon.percent}%</span>` : ''}</span>
      <span class="px-2.5 py-0.5 rounded-full text-xs font-bold ${st.cls}">${st.label}</span>
    </summary>
    <div class="px-4 pb-4 border-t border-outline-variant/20">
      ${phone ? `<p class="mt-3 text-sm">WhatsApp: ${o.phone ? `<a class="font-bold text-primary hover:underline" href="https://wa.me/${esc(o.phone)}" target="_blank" rel="noopener noreferrer">${esc(phone)}</a>` : esc(phone)}</p>` : ''}
      ${groups}
      ${o.info.notes ? `<p class="mt-2 text-sm"><strong>Aclaraciones:</strong> ${esc(o.info.notes)}</p>` : ''}
      ${notice}
      ${customerMessages(o)}
      <div class="mt-3 pt-3 border-t border-outline-variant/20 flex flex-wrap items-center justify-between gap-3">
        <label class="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-on-surface-variant">Estado
          <select data-order-status class="bg-surface-container-low px-3 py-1.5 pr-8 rounded-xl text-sm text-on-surface border-none focus:ring-2 focus:ring-primary font-semibold normal-case tracking-normal">${options}</select>
        </label>
        <label class="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-on-surface-variant">Armó
          <select data-order-staff class="max-w-[11rem] bg-surface-container-low px-3 py-1.5 pr-8 rounded-xl text-sm text-on-surface border-none focus:ring-2 focus:ring-primary font-semibold normal-case tracking-normal">${staffOptions(o)}</select>
        </label>
        <button type="button" data-order-delete class="flex items-center gap-1 text-xs font-bold text-on-surface-variant hover:text-error"><span class="material-symbols-outlined text-[18px]" aria-hidden="true">delete</span> Eliminar</button>
      </div>
    </div>
  </details>
</article>`;
}

function renderOrders() {
  const orders = state.orders || [];
  const fresh = orders.filter((o) => o.status === 'nuevo').length;
  const badge = $('#ordersBadge');
  badge.textContent = fresh > 99 ? '99+' : String(fresh);
  badge.classList.toggle('hidden', !fresh);
  const filter = $('#ordersFilter').value;
  const list = filter === 'all' ? orders : orders.filter((o) => o.status === filter);
  $('#ordersCount').textContent = `${list.length} ${list.length === 1 ? 'pedido' : 'pedidos'}${fresh ? ` · ${fresh} ${fresh === 1 ? 'nuevo' : 'nuevos'}` : ''}`;
  // Conserva abiertos los pedidos que se estaban mirando.
  const open = new Set($$('#ordersContainer details[open]').map((d) => d.closest('article').dataset.id));
  const container = $('#ordersContainer');
  container.innerHTML = list.length
    ? list.map(orderCard).join('')
    : `<div class="p-10 rounded-2xl border border-dashed border-outline-variant text-center text-sm text-on-surface-variant">${
        orders.length ? 'No hay pedidos con ese estado.' : 'Todavía no llegó ningún pedido. Aparecen acá cuando alguien envía su pedido por WhatsApp desde la web.'
      }</div>`;
  open.forEach((id) => container.querySelector(`article[data-id="${CSS.escape(id)}"] details`)?.setAttribute('open', ''));
  // Clientes, estadísticas y personal salen de los mismos pedidos.
  renderClients();
  renderStats();
  renderStaff();
}

/* ================================================================ Clientes */
// Cada WhatsApp de los pedidos es un cliente. Los pedidos viejos sin WhatsApp no se cuentan.

const DAY_MS = 86400000;
const INACTIVE_DAYS = 60;
const daysSince = (iso) => Math.floor((Date.now() - Date.parse(iso)) / DAY_MS);
const sinceText = (d) => (d <= 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`);
const firstName = (name) => (name || '').split(/[\s–-]+/)[0];

/** Nombre y localidad del pedido, con lo cargado a mano en Clientes por encima. */
function who(o) {
  const info = (state.clientInfo || []).find((c) => c.phone === o.phone);
  return { name: info?.name || o.info.name || '', city: info?.city || o.info.city || '' };
}

function buildClients(orders = state.orders) {
  const map = new Map();
  for (const o of orders || []) {
    if (!o.phone) continue;
    const c = map.get(o.phone) || { phone: o.phone, phoneDisplay: '', name: '', city: '', orders: [], total: 0, packs: 0, first: o.createdAt, last: o.createdAt };
    c.orders.push(o);
    if (o.status !== 'cancelado') {
      c.total += o.total;
      c.packs += o.packs;
    }
    if (o.createdAt >= c.last || !c.name) {
      c.name = o.info.name || c.name;
      c.city = o.info.city || c.city;
      c.phoneDisplay = o.info.phone || c.phoneDisplay;
    }
    if (o.createdAt > c.last) c.last = o.createdAt;
    if (o.createdAt < c.first) c.first = o.createdAt;
    map.set(o.phone, c);
  }
  // Lo cargado a mano en Clientes manda sobre lo que escribieron en el pedido.
  for (const info of state.clientInfo || []) {
    const c = map.get(info.phone);
    if (!c) continue;
    if (info.name) c.name = info.name;
    if (info.city) c.city = info.city;
    c.notes = info.notes || '';
  }
  return [...map.values()];
}

function clientCard(c) {
  const days = daysSince(c.last);
  const inactive = days > INACTIVE_DAYS;
  const greeting = inactive
    ? `¡Hola${firstName(c.name) ? ` ${firstName(c.name)}` : ''}! Te escribimos de ÚNICA LENCERÍA. Hace un tiempo que no te vemos y queríamos contarte que ingresaron novedades. Mirá el catálogo actualizado en la web y cualquier consulta, escribinos.`
    : `¡Hola${firstName(c.name) ? ` ${firstName(c.name)}` : ''}! Te escribimos de ÚNICA LENCERÍA.`;
  const orders = [...c.orders]
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .map((o) => {
      const st = ORDER_STATUS[o.status] || ORDER_STATUS.nuevo;
      return `<li class="py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span class="font-bold text-primary">#${o.number}</span>
        <span class="px-2 py-0.5 rounded-md bg-surface-container-high text-xs font-bold">${esc(o.code)}</span>
        <span class="text-on-surface-variant text-xs">${esc(dateTime(o.createdAt))} · ${packsWord(o.packs)} · ${esc(o.info.delivery || 'A coordinar')}</span>
        <span class="ml-auto font-bold">${esc(formatPrice(o.total))}</span>
        <span class="px-2 py-0.5 rounded-full text-[11px] font-bold ${st.cls}">${st.label}</span>
      </li>`;
    })
    .join('');
  return `<article class="rounded-2xl bg-surface-container-lowest border ${inactive ? 'border-amber-300' : 'border-outline-variant/30'} shadow-sm">
  <details>
    <summary class="list-none cursor-pointer p-4 flex flex-wrap items-center gap-x-4 gap-y-2">
      <span class="min-w-0 flex-1 basis-52">
        <span class="block font-semibold truncate">${esc(c.name || 'Sin nombre')}${c.city ? ` <span class="font-normal text-on-surface-variant">· ${esc(c.city)}</span>` : ''}</span>
        <span class="block text-[11px] text-on-surface-variant">${esc(c.phoneDisplay || `+${c.phone}`)} · cliente desde ${esc(new Date(c.first).toLocaleDateString('es-AR'))}</span>
      </span>
      <span class="text-xs text-on-surface-variant">${c.orders.length} ${c.orders.length === 1 ? 'pedido' : 'pedidos'} · ${packsWord(c.packs)}</span>
      <span class="text-xs ${inactive ? 'font-bold text-amber-800' : 'text-on-surface-variant'}">Último: ${sinceText(days)}</span>
      ${inactive ? '<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[11px] font-bold">Hace tiempo que no compra</span>' : ''}
      <span class="font-bold whitespace-nowrap">${esc(formatPrice(c.total))}</span>
    </summary>
    <div class="px-4 pb-4 border-t border-outline-variant/20">
      <ul class="divide-y divide-outline-variant/20">${orders}</ul>
      ${c.notes ? `<p class="mt-3 p-3 rounded-xl bg-amber-50 text-sm whitespace-pre-line"><b>Notas:</b> ${esc(c.notes)}</p>` : ''}
      <form data-client-form class="hidden mt-3 grid gap-2 sm:grid-cols-2">
        <label class="text-xs font-semibold">Nombre y apellido / comercio<input name="name" maxlength="80" value="${esc(c.name)}" class="mt-1 w-full rounded-xl bg-surface-container-low border-none text-sm"></label>
        <label class="text-xs font-semibold">Localidad<input name="city" maxlength="80" value="${esc(c.city)}" class="mt-1 w-full rounded-xl bg-surface-container-low border-none text-sm"></label>
        <label class="text-xs font-semibold sm:col-span-2">Notas<textarea name="notes" rows="3" maxlength="1000" class="mt-1 w-full rounded-xl bg-surface-container-low border-none text-sm">${esc(c.notes || '')}</textarea></label>
        <div class="sm:col-span-2 flex gap-2"><button class="px-4 py-2 rounded-full bg-primary text-on-primary text-xs font-bold">Guardar</button><button type="button" data-client-cancel class="px-4 py-2 rounded-full bg-surface-container-high text-xs font-bold">Cancelar</button></div>
      </form>
      <div class="mt-3 flex flex-wrap gap-2">
        <button type="button" data-client-edit class="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-surface-container-high text-xs font-bold hover:opacity-90">Editar datos</button>
        <a href="${esc(`https://wa.me/${c.phone}?text=${encodeURIComponent(greeting)}`)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#25D366] text-white text-xs font-bold hover:opacity-90">${inactive ? 'Escribirle para que vuelva' : 'Escribirle por WhatsApp'}</a>
      </div>
    </div>
  </details>
</article>`;
}

function renderClients() {
  const container = $('#clientsContainer');
  if (!container) return;
  const all = buildClients();
  const plainText = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const q = plainText($('#clientsSearch').value).trim();
  const list = all.filter((c) => !q || plainText(`${c.name} ${c.city} ${c.phone} ${c.phoneDisplay}`).includes(q.replace(/[^a-z0-9 ]/g, '') || q));
  const sort = $('#clientsSort').value;
  const cmp = {
    total: (a, b) => b.total - a.total,
    orders: (a, b) => b.orders.length - a.orders.length || b.total - a.total,
    recent: (a, b) => String(b.last).localeCompare(String(a.last)),
    inactive: (a, b) => String(a.last).localeCompare(String(b.last)),
  }[sort];
  list.sort(cmp);
  const inactive = all.filter((c) => daysSince(c.last) > INACTIVE_DAYS).length;
  $('#clientsCount').textContent = `${list.length} ${list.length === 1 ? 'cliente' : 'clientes'}${inactive ? ` · ${inactive} hace tiempo que no compran` : ''}`;
  const open = new Set($$('#clientsContainer details[open]').map((d) => d.closest('article').dataset.phone));
  container.innerHTML = list.length
    ? list.map((c) => clientCard(c).replace('<article ', `<article data-phone="${esc(c.phone)}" `)).join('')
    : `<div class="p-10 rounded-2xl border border-dashed border-outline-variant text-center text-sm text-on-surface-variant">${
        all.length ? 'Ningún cliente coincide con la búsqueda.' : 'Todavía no hay clientes: aparecen acá a medida que llegan pedidos con WhatsApp.'
      }</div>`;
  open.forEach((p) => container.querySelector(`article[data-phone="${CSS.escape(p)}"] details`)?.setAttribute('open', ''));
}

$('#clientsContainer').addEventListener('click', (e) => {
  const form = e.target.closest('article')?.querySelector('[data-client-form]');
  if (!form) return;
  if (e.target.closest('[data-client-edit]')) form.classList.remove('hidden');
  if (e.target.closest('[data-client-cancel]')) form.classList.add('hidden');
});
$('#clientsContainer').addEventListener('submit', async (e) => {
  const form = e.target.closest('[data-client-form]');
  if (!form) return;
  e.preventDefault();
  const phone = form.closest('article').dataset.phone;
  const body = Object.fromEntries(new FormData(form));
  try {
    const saved = await call(`clients?phone=${encodeURIComponent(phone)}`, { method: 'PUT', body });
    state.clientInfo = [...state.clientInfo.filter((c) => c.phone !== phone), saved];
    renderClients();
    renderOrders();
    showToast('Datos del cliente guardados.');
  } catch (err) {
    showToast(`No se pudo guardar: ${err.message}`, 'error');
  }
});
$('#clientsSearch').addEventListener('input', renderClients);
$('#clientsSort').addEventListener('change', renderClients);

/* ================================================================ Estadísticas */

const stats = { views: null, loading: false };

async function loadStatsViews() {
  if (stats.loading) return;
  stats.loading = true;
  try {
    stats.views = await call('stats');
  } catch (err) {
    if (err.status !== 401) showToast(`No se pudieron cargar las visitas: ${err.message}`, 'error');
  } finally {
    stats.loading = false;
    renderStats();
  }
}

/** Lunes de la semana de una fecha (hora local), para agrupar pedidos por semana. */
function weekStart(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

function statTile(label, value, note = '') {
  return `<div class="p-4 rounded-2xl bg-surface-container-lowest border border-outline-variant/30 shadow-sm min-w-0">
    <p class="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-on-surface-variant">${esc(label)}</p>
    <p class="mt-2 font-headline-xl text-2xl sm:text-3xl font-bold text-on-surface">${esc(value)}</p>
    ${note ? `<p class="mt-1 text-xs text-on-surface-variant">${esc(note)}</p>` : ''}
  </div>`;
}

function weeksChart(orders) {
  const start = weekStart(Date.now());
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const from = new Date(start);
    from.setDate(from.getDate() - (7 - i) * 7);
    const to = new Date(from);
    to.setDate(to.getDate() + 7);
    const list = orders.filter((o) => {
      const t = Date.parse(o.createdAt);
      return t >= from.getTime() && t < to.getTime();
    });
    return { from, count: list.length, total: list.reduce((n, o) => n + o.total, 0) };
  });
  const max = Math.max(1, ...weeks.map((w) => w.count));
  const best = weeks.reduce((b, w) => (w.count > b.count ? w : b), weeks[0]);
  const label = (d) => d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });
  const H = 160;
  const bars = weeks
    .map((w, i) => {
      const h = w.count ? Math.max(4, Math.round((w.count / max) * H)) : 0;
      const desc = `Semana del ${label(w.from)}: ${w.count} ${w.count === 1 ? 'pedido' : 'pedidos'} · ${formatPrice(w.total)}`;
      return `<div class="relative flex-1 flex flex-col items-center justify-end h-full group" tabindex="0" role="img" aria-label="${esc(desc)}">
        <span class="pointer-events-none absolute bottom-full mb-1 hidden group-hover:block group-focus:block z-10 whitespace-nowrap px-2.5 py-1.5 rounded-lg bg-inverse-surface text-inverse-on-surface text-[11px] font-semibold shadow-lg">${esc(desc)}</span>
        ${w === best && w.count ? `<span class="mb-1 text-[11px] font-bold text-on-surface">${w.count}</span>` : ''}
        <span class="block w-full max-w-[24px] rounded-t bg-[#be185d] group-hover:opacity-80" style="height:${h}px"></span>
        <span class="absolute -bottom-6 text-[10px] text-on-surface-variant ${i === weeks.length - 1 ? 'font-bold' : ''}">${i === weeks.length - 1 ? 'Esta' : label(w.from)}</span>
      </div>`;
    })
    .join('');
  const table = weeks
    .map((w) => `<tr><td class="pr-4">${esc(label(w.from))}</td><td class="pr-4 text-right">${w.count}</td><td class="text-right">${esc(formatPrice(w.total))}</td></tr>`)
    .join('');
  return `<div class="relative h-[${H}px] flex items-end gap-1 sm:gap-3 border-b border-outline-variant/40 mb-8" style="height:${H}px">${bars}</div>
    <details class="text-xs text-on-surface-variant"><summary class="cursor-pointer font-semibold">Ver como tabla</summary>
      <table class="mt-2"><thead><tr><th class="text-left pr-4">Semana del</th><th class="text-right pr-4">Pedidos</th><th class="text-right">Total</th></tr></thead><tbody>${table}</tbody></table>
    </details>`;
}

function rankRow(i, title, sub, value) {
  return `<li class="flex items-center gap-3 text-sm">
    <span class="w-6 h-6 shrink-0 rounded-full bg-surface-container-high text-xs font-bold flex items-center justify-center">${i + 1}</span>
    <span class="min-w-0 flex-1"><span class="block font-semibold truncate">${esc(title)}</span><span class="block text-[11px] text-on-surface-variant">${esc(sub)}</span></span>
    <span class="text-xs font-bold whitespace-nowrap">${esc(value)}</span>
  </li>`;
}

function renderStats() {
  if (!$('#statsKpis')) return;
  const orders = (state.orders || []).filter((o) => o.status !== 'cancelado');
  const now = Date.now();
  const last30 = orders.filter((o) => now - Date.parse(o.createdAt) <= 30 * DAY_MS);
  const total30 = last30.reduce((n, o) => n + o.total, 0);
  const newClients = buildClients().filter((c) => now - Date.parse(c.first) <= 30 * DAY_MS).length;
  $('#statsKpis').innerHTML = [
    statTile('Pedidos (30 días)', String(last30.length)),
    statTile('Total pedido (30 días)', formatPrice(total30), 'Estimado, según precios de lista'),
    statTile('Pedido promedio', last30.length ? formatPrice(Math.round(total30 / last30.length)) : '–'),
    statTile('Clientes nuevos (30 días)', String(newClients)),
  ].join('');
  $('#statsWeeks').innerHTML = weeksChart(orders);

  // Más pedidos (90 días)
  const packsById = new Map();
  for (const o of orders.filter((x) => now - Date.parse(x.createdAt) <= 90 * DAY_MS)) {
    for (const l of o.items) {
      const e = packsById.get(l.id) || { title: l.title, brand: l.brand, code: l.code, packs: 0, total: 0 };
      e.packs += l.qty;
      e.total += l.subtotal;
      packsById.set(l.id, e);
    }
  }
  const top = [...packsById.values()].sort((a, b) => b.packs - a.packs).slice(0, 10);
  $('#statsTop').innerHTML = top.length
    ? top.map((e, i) => rankRow(i, e.title, `${e.brand}${e.code ? ` · Art. ${e.code}` : ''} · ${formatPrice(e.total)}`, packsWord(e.packs))).join('')
    : '<li class="text-sm text-on-surface-variant">Todavía no hay pedidos en los últimos 90 días.</li>';

  // Muy mirados, poco pedidos (30 días)
  const looked = $('#statsLooked');
  if (!stats.views) {
    looked.innerHTML = '<li class="text-sm text-on-surface-variant">Cargando visitas…</li>';
    if (state.tab === 'estadisticas') loadStatsViews();
    return;
  }
  const packs30 = new Map();
  for (const o of last30) for (const l of o.items) packs30.set(l.id, (packs30.get(l.id) || 0) + l.qty);
  const byId = new Map(state.articles.map((a) => [a.id, a]));
  const rows = Object.entries(stats.views.byArticle)
    .filter(([id, views]) => byId.has(id) && views >= 3)
    .map(([id, views]) => ({ a: byId.get(id), views, packs: packs30.get(id) || 0 }))
    .sort((x, y) => x.packs / x.views - y.packs / y.views || y.views - x.views)
    .slice(0, 10);
  const since = stats.views.since ? new Date(`${stats.views.since}T12:00:00`).toLocaleDateString('es-AR') : null;
  $('#statsViewsNote').textContent = since
    ? `Veces que se abrió la ficha desde el ${since} (hasta 30 días) contra packs pedidos. Puede ser el precio, la foto o la descripción.`
    : 'Las visitas se cuentan desde que se agregó esta sección: en unos días vas a ver datos acá.';
  looked.innerHTML = rows.length
    ? rows.map((r, i) => rankRow(i, r.a.title, `${r.a.brand}${r.a.code ? ` · Art. ${r.a.code}` : ''} · ${r.packs ? packsWord(r.packs) + ' pedidos' : 'ningún pedido'}`, `${r.views} vistas`)).join('')
    : '<li class="text-sm text-on-surface-variant">Todavía no hay suficientes visitas (se muestran artículos con 3 vistas o más).</li>';
}

/* ================================================================ Esperando stock */
// "Avisame cuando vuelva": se muestra primero lo que ya volvió a estar disponible.

function restockInfo(r) {
  const a = state.articles.find((x) => x.id === r.articleId);
  const [size, color] = r.combo ? r.combo.split('|') : ['', ''];
  const available = !!a && a.inStock && (!r.combo || !isSoldOut(a, size, color));
  const what = [size && `Talle ${size}`, color].filter(Boolean).join(' · ');
  return { a, available, what };
}

function renderRestock() {
  const box = $('#restockContainer');
  if (!box) return;
  const rows = (state.restock || []).map((r) => ({ r, ...restockInfo(r) })).sort((x, y) => Number(y.available) - Number(x.available) || String(y.r.createdAt).localeCompare(String(x.r.createdAt)));
  const ready = rows.filter((x) => x.available).length;
  const badge = $('#restockBadge');
  badge.textContent = String(ready);
  badge.classList.toggle('hidden', !ready);
  $('#restockCount').textContent = rows.length ? `${rows.length} ${rows.length === 1 ? 'aviso pedido' : 'avisos pedidos'}${ready ? ` · ${ready} listo${ready === 1 ? '' : 's'} para avisar` : ''}` : '';
  box.innerHTML = rows.length
    ? rows
        .map(({ r, a, available, what }) => {
          const title = a ? `${a.brand}${a.code ? ` · Art. ${a.code}` : ''} – ${a.title}` : 'Artículo borrado';
          const first = (r.name || '').split(/[s–-]+/)[0];
          const text = `¡Hola${first ? ` ${first}` : ''}! Te escribimos de ÚNICA LENCERÍA: volvió ${a ? a.title : 'el artículo que esperabas'}${what ? ` (${what})` : ''}. Lo podés pedir acá: ${location.origin}/#producto/${r.articleId}`;
          return `<article class="p-4 rounded-2xl bg-surface-container-lowest border ${available ? 'border-emerald-400' : 'border-outline-variant/30'} shadow-sm flex flex-wrap items-center gap-3" data-restock="${esc(r.id)}">
            <div class="min-w-0 flex-1 basis-full sm:basis-0">
              <p class="font-semibold text-on-surface">${esc(title)}</p>
              <p class="text-xs text-on-surface-variant">${what ? `${esc(what)} · ` : ''}${esc(r.name || 'Sin nombre')} · ${esc(r.phoneDisplay || `+${r.phone}`)} · ${esc(dateTime(r.createdAt))}</p>
            </div>
            <span class="px-2.5 py-0.5 rounded-full text-xs font-bold ${available ? 'bg-emerald-100 text-emerald-800' : 'bg-surface-container-high text-on-surface-variant'}">${available ? 'Listo para avisar' : a ? 'Sigue agotado' : 'Ya no existe'}</span>
            ${available ? `<a href="${esc(`https://wa.me/${r.phone}?text=${encodeURIComponent(text)}`)}" target="_blank" rel="noopener noreferrer" class="min-h-[40px] inline-flex items-center px-4 rounded-full bg-[#25D366] text-white text-xs font-bold">Avisar por WhatsApp</a>` : ''}
            <button type="button" data-restock-done class="min-h-[40px] px-4 rounded-full border border-outline-variant text-xs font-bold text-on-surface hover:bg-surface-container">${available ? 'Ya avisé' : 'Borrar'}</button>
          </article>`;
        })
        .join('')
    : '<div class="p-10 rounded-2xl border border-dashed border-outline-variant text-center text-sm text-on-surface-variant">Nadie está esperando stock por ahora. Cuando una clienta toque “Avisame cuando vuelva” en un artículo agotado, aparece acá.</div>';
}

$('#restockContainer').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-restock-done]');
  if (!btn) return;
  const id = btn.closest('[data-restock]').dataset.restock;
  btn.disabled = true;
  try {
    await call(`restock?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    state.restock = state.restock.filter((r) => r.id !== id);
    renderRestock();
  } catch (err) {
    btn.disabled = false;
    if (err.status !== 401) showToast(err.message, 'error');
  }
});

/* ================================================================ Personal */
// Quién arma los pedidos. Las cuentas salen de los pedidos (campo preparedBy); los cancelados no cuentan.

const staffEdit = { id: null };

function staffStats(id) {
  const now = Date.now();
  // Cuenta solo los pedidos ya terminados (Listo o Entregado).
  const mine = (state.orders || []).filter((o) => o.preparedBy === id && ['listo', 'entregado'].includes(o.status));
  return {
    total: mine.length,
    month: mine.filter((o) => now - Date.parse(o.createdAt) <= 30 * DAY_MS).length,
    // Prendas: cantidad × lo que trae cada presentación ("Pack x 3" = 3; sin número = 1).
    units: mine.reduce((n, o) => n + (o.items || []).reduce((m, l) => m + l.qty * (Number(String(l.presentation || '').match(/xs*(d+)/i)?.[1]) || 1), 0), 0),
  };
}

function staffCard(p) {
  const st = staffStats(p.id);
  const editing = staffEdit.id === p.id;
  const name = editing
    ? `<form data-staff-rename class="flex gap-2"><label class="sr-only" for="rename-${esc(p.id)}">Nuevo nombre</label>
        <input id="rename-${esc(p.id)}" value="${esc(p.name)}" maxlength="40" class="flex-1 min-w-0 px-3 py-2 bg-surface-container-low rounded-xl text-base border-none focus:ring-2 focus:ring-primary">
        <button type="submit" class="px-3 rounded-xl bg-primary text-on-primary text-xs font-bold">Guardar</button></form>`
    : `<p class="font-bold text-on-surface text-lg truncate">${esc(p.name)}</p>`;
  return `<article class="p-4 rounded-2xl bg-surface-container-lowest border border-outline-variant/30 shadow-sm flex flex-col gap-3" data-staff="${esc(p.id)}">
    ${name}
    <div class="grid grid-cols-3 gap-2 text-center">
      <div class="p-2 rounded-xl bg-surface-container-low"><p class="text-xl font-bold text-on-surface">${st.total}</p><p class="text-[11px] text-on-surface-variant">${st.total === 1 ? "pedido armado" : "pedidos armados"}</p></div>
      <div class="p-2 rounded-xl bg-surface-container-low"><p class="text-xl font-bold text-on-surface">${st.month}</p><p class="text-[11px] text-on-surface-variant">últimos 30 días</p></div>
      <div class="p-2 rounded-xl bg-surface-container-low"><p class="text-xl font-bold text-on-surface">${st.units}</p><p class="text-[11px] text-on-surface-variant">${st.units === 1 ? "prenda" : "prendas"}</p></div>
    </div>
    <div class="flex gap-2">
      <button type="button" data-staff-action="${editing ? 'cancel' : 'rename'}" class="flex-1 min-h-[40px] px-3 rounded-full border border-outline-variant text-xs font-bold text-on-surface hover:bg-surface-container">${editing ? 'Cancelar' : 'Cambiar nombre'}</button>
      <button type="button" data-staff-action="delete" class="flex-1 min-h-[40px] px-3 rounded-full border border-outline-variant text-xs font-bold text-error hover:bg-error-container">Quitar</button>
    </div>
  </article>`;
}

function renderStaff() {
  const box = $('#staffContainer');
  if (!box) return;
  const people = [...(state.staff || [])].sort((a, b) => staffStats(b.id).total - staffStats(a.id).total || a.name.localeCompare(b.name, 'es'));
  box.innerHTML = people.length
    ? people.map(staffCard).join('')
    : '<div class="col-span-full p-10 rounded-2xl border border-dashed border-outline-variant text-center text-sm text-on-surface-variant">Todavía no cargaste personal. Agregá a quienes arman los pedidos con el campo de arriba.</div>';
}

async function reloadStaff() {
  state.staff = await call('staff');
  renderStaff();
  renderOrders(); // los desplegables "Armó" de cada pedido
}

$('#staffForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('#staffName');
  const errEl = $('#staffError');
  showFormError(errEl, '');
  const name = input.value.trim();
  if (name.length < 2) return showFormError(errEl, 'Escribí el nombre (mínimo 2 letras).');
  const btn = $('#staffAdd');
  setBusy(btn, true, 'Agregando…');
  try {
    await call('staff', { method: 'POST', body: { name } });
    input.value = '';
    await reloadStaff();
    showToast(`${name} quedó agregada al personal.`);
  } catch (err) {
    if (err.status !== 401) showFormError(errEl, err.message);
  } finally {
    setBusy(btn, false);
  }
});

$('#staffContainer').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-staff-action]');
  if (!btn) return;
  const id = btn.closest('[data-staff]').dataset.staff;
  const person = state.staff.find((p) => p.id === id);
  if (!person) return;
  const action = btn.dataset.staffAction;
  if (action === 'rename' || action === 'cancel') {
    staffEdit.id = action === 'rename' ? id : null;
    renderStaff();
    if (action === 'rename') $(`#rename-${CSS.escape(id)}`)?.select();
    return;
  }
  const ok = await confirmDialog({
    title: 'Quitar del personal',
    message: `${person.name} deja de aparecer para elegir en los pedidos. Los pedidos que ya armó siguen mostrando su nombre.`,
    okLabel: 'Quitar',
  });
  if (!ok) return;
  try {
    await call(`staff?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    await reloadStaff();
    showToast(`${person.name} ya no está en el personal.`);
  } catch (err) {
    if (err.status !== 401) showToast(err.message, 'error');
  }
});

$('#staffContainer').addEventListener('submit', async (e) => {
  const form = e.target.closest('[data-staff-rename]');
  if (!form) return;
  e.preventDefault();
  const id = form.closest('[data-staff]').dataset.staff;
  const name = form.querySelector('input').value.trim();
  try {
    await call(`staff?id=${encodeURIComponent(id)}`, { method: 'PUT', body: { name } });
    staffEdit.id = null;
    await reloadStaff();
    showToast('Nombre actualizado.');
  } catch (err) {
    if (err.status !== 401) showToast(err.message, 'error');
  }
});

/* ================================================================ Precios en bloque */
// Aumento (o baja) por porcentaje a todo el catálogo, una marca, una categoría o una subcategoría.
// La vista previa usa la misma cuenta que el servidor (src/shared/prices.js). Se puede deshacer.

const priceForm = { last: null };
const plainName = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
const brandOptions = () => [...new Set(state.articles.map((a) => a.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));

function priceScopeTest() {
  const type = $('#priceScopeType').value;
  const value = $('#priceScopeValue').value;
  if (type === 'all') return () => true;
  if (type === 'brand') return (a) => plainName(a.brand) === plainName(value);
  if (type === 'category') {
    const ids = new Set(state.subcategories.filter((s) => s.categoryId === value).map((s) => s.id));
    return (a) => inSubs(a, ids);
  }
  return (a) => subIdsOf(a).includes(value);
}

function fillPriceScopeValues() {
  const type = $('#priceScopeType').value;
  $('#priceScopeValueWrap').classList.toggle('hidden', type === 'all');
  const sel = $('#priceScopeValue');
  if (type === 'brand') {
    $('#priceScopeValueLabel').textContent = 'Marca';
    sel.innerHTML = brandOptions().map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join('');
  } else if (type === 'category') {
    $('#priceScopeValueLabel').textContent = 'Categoría';
    sel.innerHTML = [...state.categories].sort((a, b) => a.order - b.order).map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
  } else if (type === 'subcategory') {
    $('#priceScopeValueLabel').textContent = 'Subcategoría';
    sel.innerHTML = state.subcategories
      .map((s) => ({ s, path: subcategoryPath(s.id) }))
      .sort((x, y) => x.path.localeCompare(y.path, 'es'))
      .map(({ s, path }) => `<option value="${esc(s.id)}">${esc(path)}</option>`)
      .join('');
  }
}

function renderPricePreview() {
  const percent = Number($('#pricePercent').value);
  const round = Number($('#priceRound').value);
  const list = state.articles
    .filter(priceScopeTest())
    .sort((a, b) => String(a.brand).localeCompare(String(b.brand), 'es') || String(a.title).localeCompare(String(b.title), 'es'));
  const valid = $('#pricePercent').value.trim() !== '' && Number.isFinite(percent) && percent !== 0 && percent >= -90 && percent <= 300;
  $('#priceApply').disabled = !valid || !list.length;
  const n = `${list.length} ${list.length === 1 ? 'artículo' : 'artículos'}`;
  $('#pricePreviewTitle').textContent = !list.length
    ? 'No hay artículos en ese alcance.'
    : valid
      ? `Se van a cambiar ${n} (${percent > 0 ? '+' : ''}${percent}%):`
      : `${n} en ese alcance. Escribí el porcentaje (entre -90 y 300) para ver los precios nuevos.`;
  $('#pricePreview').innerHTML = list
    .map((a) => {
      const now = a.pricePack || a.priceUnit || 0;
      const next = valid ? applyPercent(now, percent, round) : null;
      return `<tr><td class="p-2"><span class="font-semibold">${esc(a.title)}</span><span class="block text-[11px] text-on-surface-variant">${esc(a.brand)}${a.code ? ` · Art. ${esc(a.code)}` : ''}</span></td>
        <td class="p-2 text-right whitespace-nowrap text-on-surface-variant">${esc(formatPrice(now))}</td>
        <td class="p-2 text-right whitespace-nowrap font-bold ${next == null ? '' : next > now ? 'text-primary' : 'text-emerald-700'}">${next == null ? '–' : esc(formatPrice(next))}</td></tr>`;
    })
    .join('');
}

function renderPriceUndo() {
  const last = priceForm.last;
  $('#priceUndoBar').classList.toggle('hidden', !last);
  if (!last) return;
  const when = new Date(last.at).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  $('#priceUndoText').textContent = `Último cambio de precios: ${last.percent > 0 ? '+' : ''}${last.percent}% a ${last.label} (${last.count} artículos, el ${when}).`;
}

async function loadPriceHistory() {
  try {
    priceForm.last = (await call('prices')).last;
    renderPriceUndo();
  } catch {
    /* sin historial: no se muestra la barra */
  }
}

$('#bulkPriceBtn').addEventListener('click', () => {
  $('#priceScopeType').value = 'all';
  $('#pricePercent').value = '';
  $('#priceRound').value = '100';
  showFormError($('#priceError'), '');
  fillPriceScopeValues();
  renderPricePreview();
  openModal($('#priceModal'), $('#priceScopeType'));
});
$('#priceScopeType').addEventListener('change', () => {
  fillPriceScopeValues();
  renderPricePreview();
});
['#priceScopeValue', '#priceRound'].forEach((id) => $(id).addEventListener('change', renderPricePreview));
$('#pricePercent').addEventListener('input', renderPricePreview);
$('#priceModal').addEventListener('click', (e) => {
  if (e.target.closest('[data-close-price]')) closeModal($('#priceModal'));
});

$('#priceApply').addEventListener('click', async () => {
  const percent = Number($('#pricePercent').value);
  const count = state.articles.filter(priceScopeTest()).length;
  const ok = await confirmDialog({
    title: 'Aplicar el cambio de precios',
    message: `Se ${percent > 0 ? 'aumentan' : 'bajan'} un ${Math.abs(percent)}% los precios de ${count} ${count === 1 ? 'artículo' : 'artículos'}. Se ve en la tienda al instante. Si te equivocás, después podés deshacerlo.`,
    okLabel: 'Aplicar',
  });
  if (!ok) return;
  const btn = $('#priceApply');
  setBusy(btn, true, 'Aplicando…');
  try {
    const type = $('#priceScopeType').value;
    const r = await call('prices', { method: 'POST', body: { scope: { type, value: $('#priceScopeValue').value }, percent, round: Number($('#priceRound').value) } });
    state.articles = await call('articles');
    priceForm.last = r.last;
    renderAll();
    renderPriceUndo();
    closeModal($('#priceModal'));
    showToast(`Listo: ${r.changed} precios actualizados (${percent > 0 ? '+' : ''}${percent}% a ${r.label}).`);
  } catch (err) {
    if (err.status !== 401) showFormError($('#priceError'), err.message);
  } finally {
    setBusy(btn, false);
  }
});

$('#priceUndoBtn').addEventListener('click', async () => {
  const last = priceForm.last;
  if (!last) return;
  const ok = await confirmDialog({
    title: 'Deshacer el cambio de precios',
    message: `Los ${last.count} artículos de ${last.label} vuelven al precio que tenían antes del ${last.percent > 0 ? '+' : ''}${last.percent}%. Si después editaste a mano el precio de alguno de esos artículos, también vuelve al anterior.`,
    okLabel: 'Deshacer',
  });
  if (!ok) return;
  const btn = $('#priceUndoBtn');
  setBusy(btn, true, 'Deshaciendo…');
  try {
    const r = await call('prices', { method: 'POST', body: { undo: true } });
    state.articles = await call('articles');
    priceForm.last = r.last;
    renderAll();
    renderPriceUndo();
    showToast(`Listo: ${r.restored} precios volvieron a como estaban.`);
  } catch (err) {
    if (err.status !== 401) showToast(err.message, 'error');
  } finally {
    setBusy(btn, false);
  }
});

/* ================================================================ App instalable y avisos de pedidos */

const app = { reg: null, installPrompt: null };
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function deviceName() {
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return 'Celular Android';
  if (isIOS) return 'iPhone / iPad';
  if (/windows/i.test(ua)) return 'Computadora Windows';
  if (/mac/i.test(ua)) return 'Mac';
  return 'Dispositivo';
}

function urlBase64ToUint8Array(base64) {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

function pushStatus(msg) {
  $('#pushStatus').textContent = msg;
  $('#pushStatus').classList.toggle('hidden', !msg);
}

// Navegadores dentro de otras apps (Instagram, Facebook, WhatsApp...): ahí no hay avisos.
const inAppBrowser = () => /FBAN|FBAV|Instagram|Line\/|WhatsApp|; wv\)/i.test(navigator.userAgent);

/** Por qué no se pueden activar los avisos en este navegador ('' = sí se puede). */
function pushBlocker() {
  if (inAppBrowser()) return 'Estás dentro de otra app (WhatsApp, Instagram…). Abrí el admin en Chrome o Safari para activar los avisos.';
  if (isIOS && !isStandalone()) return 'En iPhone: tocá Compartir → “Agregar a inicio” y abrí el admin desde ese ícono. Desde ahí se activan los avisos.';
  if (!pushSupported()) return 'Este navegador no permite avisos. Probá desde Chrome (Android o compu) o desde el ícono del admin en el iPhone.';
  return '';
}

async function updatePushUI() {
  const btn = $('#pushBtn');
  if (!state.token) return btn.classList.add('hidden');
  btn.classList.remove('hidden');
  const label = btn.querySelector('span:last-child');
  const blocker = pushBlocker();
  if (blocker || !app.reg) {
    btn.dataset.on = 'false';
    label.textContent = 'Activar avisos de pedidos';
    btn.querySelector('.material-symbols-outlined').classList.remove('icon-fill');
    return pushStatus(blocker);
  }
  const sub = await app.reg.pushManager.getSubscription().catch(() => null);
  const on = !!sub && Notification.permission === 'granted';
  btn.dataset.on = String(on);
  label.textContent = on ? 'Avisos de pedidos: activados' : 'Activar avisos de pedidos';
  btn.querySelector('.material-symbols-outlined').classList.toggle('icon-fill', on);
  if (Notification.permission === 'denied') {
    pushStatus(
      isIOS
        ? 'Los avisos están bloqueados: en el iPhone andá a Ajustes → Notificaciones → Única Admin y activalos.'
        : 'Los avisos están bloqueados: tocá el candado (o los 3 puntitos → Información del sitio) → Notificaciones → Permitir, y volvé a tocar el botón.'
    );
  } else pushStatus(on ? 'Te avisamos acá de cada pedido nuevo. Tocá para desactivarlos.' : '');
  // Si este celular tiene los avisos prendidos, se vuelve a anotar en el servidor (por si se perdió).
  if (on && !app.pushSynced) {
    app.pushSynced = true;
    call('push', { method: 'POST', body: { subscription: sub.toJSON(), device: deviceName() } }).catch(() => {});
  }
}

$('#pushBtn').addEventListener('click', async () => {
  const btn = $('#pushBtn');
  const blocker = pushBlocker();
  if (blocker || !app.reg) {
    pushStatus(blocker || 'El admin todavía se está preparando: esperá unos segundos y volvé a tocar.');
    return;
  }
  // El permiso se pide YA, en el mismo toque: el iPhone lo exige (si se espera algo antes, no pregunta).
  const asking = btn.dataset.on === 'true' ? null : Notification.requestPermission();
  btn.disabled = true;
  try {
    const current = await app.reg.pushManager.getSubscription();
    if (btn.dataset.on === 'true' && current) {
      if (!window.confirm('¿Desactivar los avisos de pedidos en este dispositivo?')) return;
      await call('push', { method: 'DELETE', body: { endpoint: current.endpoint } }).catch(() => {});
      await current.unsubscribe();
      showToast('Avisos desactivados en este dispositivo.');
      return;
    }
    const permission = await asking;
    if (permission !== 'granted') {
      pushStatus(permission === 'denied' ? 'Los avisos quedaron bloqueados. Mirá abajo cómo habilitarlos.' : 'No se activaron: hay que tocar “Permitir” cuando el celular lo pregunta.');
      return;
    }
    pushStatus('Activando…');
    const { publicKey } = await call('push');
    const key = urlBase64ToUint8Array(publicKey);
    let sub = current;
    // Si la suscripción vieja es de otras claves, se rehace
    if (sub && sub.options?.applicationServerKey && new Uint8Array(sub.options.applicationServerKey).join() !== key.join()) {
      await sub.unsubscribe().catch(() => {});
      sub = null;
    }
    sub = sub || (await app.reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
    await call('push', { method: 'POST', body: { subscription: sub.toJSON(), device: deviceName() } });
    app.pushSynced = true;
    const { sent } = await call('push', { method: 'POST', body: { test: true, endpoint: sub.endpoint } });
    showToast(sent ? 'Avisos activados: te mandamos uno de prueba.' : 'Avisos activados.');
    pushStatus(
      sent
        ? 'Listo. Si no te llegó el de prueba en unos segundos, revisá en Ajustes del celular que Chrome (o Única Admin) tenga permitidas las notificaciones.'
        : 'Activados, pero el aviso de prueba no salió. Tocá de nuevo el botón en un rato.'
    );
  } catch (err) {
    if (err.status !== 401) pushStatus(`No se pudieron activar los avisos: ${err.message || err.name}. Probá de nuevo.`);
  } finally {
    btn.disabled = false;
    const msg = $('#pushStatus').textContent;
    await updatePushUI();
    // Se deja a la vista el mensaje del intento (updatePushUI lo pisaría)
    if (msg && !$('#pushStatus').textContent.startsWith('Los avisos están bloqueados')) pushStatus(msg);
  }
});

// Instalar como app (Chrome, Edge y Android). En iPhone se instala desde Compartir → Agregar a inicio.
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  app.installPrompt = e;
  $('#installBtn').classList.remove('hidden');
});
window.addEventListener('appinstalled', () => {
  app.installPrompt = null;
  $('#installBtn').classList.add('hidden');
  showToast('Listo: el admin quedó instalado como app.');
});
$('#installBtn').addEventListener('click', async () => {
  if (!app.installPrompt) return;
  app.installPrompt.prompt();
  await app.installPrompt.userChoice.catch(() => null);
  app.installPrompt = null;
  $('#installBtn').classList.add('hidden');
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker
    .register('/admin/sw.js', { scope: '/admin/' })
    .then((reg) => {
      app.reg = reg;
      updatePushUI();
    })
    .catch((err) => console.warn('No se pudo preparar el admin como app.', err));
  // Al tocar un aviso con el admin abierto: ir a Pedidos.
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'abrir') location.href = e.data.url;
  });
}

/* ================================================================ Copia de seguridad */

$('#backupBtn').addEventListener('click', async () => {
  const btn = $('#backupBtn');
  setBusy(btn, true, 'Armando la copia…');
  try {
    const { downloadBackup } = await import('./backup.js');
    const r = await downloadBackup({ call, subcategoryPath, buildClients });
    showToast(`Copia descargada: ${r.articles} artículos y ${r.orders} pedidos. Guardala en un lugar seguro (por ejemplo, Google Drive).`);
  } catch (err) {
    if (err.status !== 401) showToast(`No se pudo armar la copia: ${err.message}`, 'error');
  } finally {
    setBusy(btn, false);
  }
});

/* ================================================================ Recuperar desde una copia */

const restoreState = { missing: [] };

$('#restoreBtn').addEventListener('click', () => {
  $('#restoreFile').value = '';
  $('#restoreSummary').textContent = '';
  $('#restoreList').innerHTML = '';
  $('#restoreAllWrap').classList.add('hidden');
  $('#restoreApply').disabled = true;
  showFormError($('#restoreError'), '');
  setDrawer(false);
  openModal($('#restoreModal'), $('#restoreFile'));
});
$('#restoreModal').addEventListener('click', (e) => {
  if (e.target.closest('[data-close-restore]')) closeModal($('#restoreModal'));
});

$('#restoreFile').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  showFormError($('#restoreError'), '');
  $('#restoreSummary').textContent = 'Leyendo la copia…';
  try {
    const { findMissingArticles } = await import('./restore.js');
    const r = await findMissingArticles(file, { current: state.articles, categories: state.categories, subcategories: state.subcategories });
    restoreState.missing = r.missing;
    const from = r.date ? ` del ${r.date}` : '';
    $('#restoreSummary').textContent = r.missing.length
      ? `La copia${from} tiene ${r.total} artículos. ${r.missing.length} ya no están en la web:`
      : `La copia${from} tiene ${r.total} artículos y todos siguen en la web. No hay nada para recuperar.`;
    $('#restoreList').innerHTML = r.missing
      .map(
        (a, i) => `<li><label class="flex items-start gap-2 p-2 rounded-xl hover:bg-surface-container-low"><input type="checkbox" data-restore-item="${i}" checked class="mt-1 rounded">
          <span class="min-w-0"><span class="block text-sm font-semibold">${esc(a.title)}</span><span class="block text-[11px] text-on-surface-variant">${esc(a.brand)}${a.code ? ` · Art. ${esc(a.code)}` : ''} · ${esc(formatPrice(a.pricePack))} · ${a.photos.length} foto${a.photos.length === 1 ? '' : 's'} en la copia</span></span></label></li>`
      )
      .join('');
    $('#restoreAllWrap').classList.toggle('hidden', !r.missing.length);
    $('#restoreAllWrap').classList.toggle('flex', !!r.missing.length);
    $('#restoreAll').checked = true;
    $('#restoreApply').disabled = !r.missing.length;
  } catch (err) {
    $('#restoreSummary').textContent = '';
    showFormError($('#restoreError'), err.message || 'No se pudo leer el archivo.');
  }
});

$('#restoreAll').addEventListener('change', (e) => {
  $$('#restoreList [data-restore-item]').forEach((c) => (c.checked = e.target.checked));
});

$('#restoreApply').addEventListener('click', async () => {
  const chosen = $$('#restoreList [data-restore-item]:checked').map((c) => restoreState.missing[Number(c.dataset.restoreItem)]);
  if (!chosen.length) return showFormError($('#restoreError'), 'Elegí al menos un artículo.');
  const btn = $('#restoreApply');
  setBusy(btn, true, 'Recuperando…');
  const { restoreArticle } = await import('./restore.js');
  let ok = 0;
  let noPhotos = 0;
  const failed = [];
  for (const [i, item] of chosen.entries()) {
    $('#restoreSummary').textContent = `Recuperando ${i + 1} de ${chosen.length}…`;
    try {
      const r = await restoreArticle(item, call);
      ok++;
      if (r.lostPhotos) noPhotos++;
    } catch (err) {
      if (err.status === 401) break;
      failed.push(`${item.title}: ${err.message}`);
    }
  }
  setBusy(btn, false);
  state.articles = await call('articles');
  renderAll();
  const lost = noPhotos ? ` ${noPhotos} quedaron sin alguna foto (se borraron junto con el artículo): subíselas de nuevo editándolos.` : '';
  $('#restoreSummary').textContent = `Listo: se recuperaron ${ok} de ${chosen.length}.${lost}`;
  showFormError($('#restoreError'), failed.length ? `No se pudieron recuperar: ${failed.join(' · ')}` : '');
  $('#restoreList').innerHTML = '';
  $('#restoreAllWrap').classList.add('hidden');
  btn.disabled = true;
  showToast(`Se recuperaron ${ok} artículos.`);
});

$('#statsRefresh').addEventListener('click', () => {
  stats.views = null;
  refreshLive();
  loadStatsViews();
});

$('#ordersFilter').addEventListener('change', renderOrders);
$('#ordersRefresh').addEventListener('click', () => {
  refreshLive();
  loadRevocations();
});

/* ---------------------------------------------------------------- Botón de arrepentimiento */
// Pedidos de cancelación que mandan los clientes desde /arrepentimiento (la ley pide responder dentro de las 24 hs).

let revocations = [];
async function loadRevocations() {
  try {
    revocations = await call('revocations');
  } catch {
    revocations = [];
  }
  renderRevocations();
}

function renderRevocations() {
  const box = $('#revocationsBox');
  const pending = revocations.filter((r) => r.status !== 'resuelto');
  box.classList.toggle('hidden', !pending.length);
  if (!pending.length) return (box.innerHTML = '');
  box.innerHTML = `<p class="flex items-center gap-2 text-sm font-bold text-amber-900"><span class="material-symbols-outlined text-[20px]" aria-hidden="true">undo</span>${
    pending.length === 1 ? '1 pedido de arrepentimiento sin resolver' : `${pending.length} pedidos de arrepentimiento sin resolver`
  }</p>
  <p class="text-xs text-amber-900 mt-0.5">La persona quiere cancelar su compra (botón de arrepentimiento). Contactala por WhatsApp para coordinar la devolución.</p>
  <ul class="mt-2 flex flex-col gap-2">${pending
    .map(
      (r) => `<li class="p-3 rounded-xl bg-white/90 text-sm flex flex-wrap items-center justify-between gap-2">
      <span class="min-w-0"><strong>${esc(r.code)}</strong> · ${esc(r.name)} · ${esc(r.phone)}${r.orderCode ? ` · pedido <strong>${esc(r.orderCode)}</strong>` : ''}
        <span class="block text-xs text-on-surface-variant">${esc(dateTime(r.createdAt))}${r.detail ? ` · ${esc(r.detail)}` : ''}</span></span>
      <span class="flex gap-2 shrink-0">
        <a class="px-3 py-1.5 rounded-full bg-whatsapp text-white text-xs font-bold" target="_blank" rel="noopener noreferrer" href="https://wa.me/${esc(normalizeWhatsapp(r.phone) || '')}?text=${encodeURIComponent(`Hola ${r.name}, recibimos tu pedido de arrepentimiento ${r.code}. Te escribimos para coordinar la devolución.`)}">WhatsApp</a>
        <button type="button" data-revocation-done="${esc(r.id)}" class="px-3 py-1.5 rounded-full bg-amber-500 text-white text-xs font-bold">Marcar resuelto</button>
      </span>
    </li>`
    )
    .join('')}</ul>`;
}

$('#revocationsBox').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-revocation-done]');
  if (!b) return;
  b.disabled = true;
  try {
    const r = await call(`revocations?id=${encodeURIComponent(b.dataset.revocationDone)}`, { method: 'PUT', body: { status: 'resuelto' } });
    revocations = revocations.map((x) => (x.id === r.id ? r : x));
    renderRevocations();
    showToast(`Pedido de arrepentimiento ${r.code} marcado como resuelto.`);
  } catch (err) {
    b.disabled = false;
    showToast(err.message, 'error');
  }
});

/** Guarda un cambio del pedido y vuelve a dibujar la lista (manteniendo el pedido abierto). */
async function saveOrder(id, body) {
  const updated = await call(`orders?id=${encodeURIComponent(id)}`, { method: 'PUT', body });
  state.orders = state.orders.map((o) => (o.id === id ? updated : o));
  renderOrders();
  return updated;
}

$('#ordersContainer').addEventListener('change', async (e) => {
  const who = e.target.closest('[data-order-staff]');
  if (who) {
    const id = who.closest('article').dataset.id;
    who.disabled = true;
    try {
      const updated = await saveOrder(id, { preparedBy: who.value });
      showToast(preparedName(updated) ? `Pedido #${updated.number}: lo armó ${preparedName(updated)}.` : `Pedido #${updated.number}: sin asignar.`);
    } catch (err) {
      who.disabled = false;
      if (err.status !== 401) showToast(err.message, 'error');
    }
    return;
  }
  const select = e.target.closest('[data-order-status]');
  if (!select) return;
  const id = select.closest('article').dataset.id;
  const order = state.orders.find((o) => o.id === id);
  if (['listo', 'entregado'].includes(select.value) && !order?.preparedBy) {
    select.value = order?.status || 'nuevo';
    showToast('Antes de marcarlo Listo, elegí en “Armó” quién lo armó.', 'error');
    select.closest('article').querySelector('[data-order-staff]')?.focus();
    return;
  }
  select.disabled = true;
  try {
    const updated = await saveOrder(id, { status: select.value });
    const missing = missingLines(updated).reduce((n, l) => n + l.qty - l.prepared, 0);
    showToast(
      updated.status === 'listo' && missing
        ? `Pedido #${updated.number} listo. ${faltaron(missing)}: abajo está el aviso para el cliente.`
        : `Pedido #${updated.number}: ${ORDER_STATUS[updated.status].label}.`
    );
  } catch (err) {
    select.disabled = false;
    if (err.status !== 401) showToast(err.message, 'error');
  }
});

$('#ordersContainer').addEventListener('click', async (e) => {
  const article = e.target.closest('article[data-id]');
  if (!article) return;
  const id = article.dataset.id;
  const order = state.orders.find((o) => o.id === id);
  if (!order) return;

  // Armado: +1 / −1 o "todo" en un artículo.
  const step = e.target.closest('[data-prep-step]');
  const full = e.target.closest('[data-prep-full]');
  if (step || full) {
    const lineId = e.target.closest('[data-line]').dataset.line;
    const line = order.items.find((l) => l.lineId === lineId);
    const prepared = full ? line.qty : Math.max(0, Math.min(line.qty, line.prepared + Number(step.dataset.prepStep)));
    (step || full).disabled = true;
    try {
      // Pedido nuevo que se empieza a armar: pasa solo a "En preparación".
      if (order.status === 'nuevo') await saveOrder(id, { status: 'en_preparacion' });
      await saveOrder(id, { line: lineId, prepared });
    } catch (err) {
      if (err.status !== 401) showToast(err.message, 'error');
      renderOrders();
    }
    return;
  }

  if (e.target.closest('[data-copy-missing]')) {
    const text = article.querySelector('[data-missing-text]').value;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = article.querySelector('[data-missing-text]');
      area.select();
      document.execCommand('copy');
    }
    showToast('Mensaje copiado: pegalo en el chat del cliente.');
    return;
  }

  if (e.target.closest('[data-order-delete]')) {
    if (!window.confirm(`¿Eliminar el pedido #${order.number} (${order.code})? No se puede deshacer.`)) return;
    try {
      await call(`orders?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      state.orders = state.orders.filter((o) => o.id !== id);
      renderOrders();
      showToast(`Pedido #${order.number} eliminado.`);
    } catch (err) {
      if (err.status !== 401) showToast(err.message, 'error');
    }
  }
});

/* ================================================================ Artículos */

function renderBrandOptions() {
  const names = state.brands.map((b) => b.name);
  state.articles.forEach((a) => !names.includes(a.brand) && names.push(a.brand));
  const filter = $('#articleBrandFilter');
  const current = filter.value;
  filter.innerHTML =
    '<option value="all">Todas las Marcas</option>' + names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
  filter.value = names.includes(current) ? current : 'all';
}

function filteredArticles() {
  // Busca en título, marca, código, descripción, colores, categoría y subcategoría; sin importar tildes
  // ni mayúsculas, y cada palabra por separado ("bikinis kaury" encuentra bikinis de Kaury).
  const plain = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const words = plain($('#articleSearchInput').value).split(/\s+/).filter(Boolean);
  // "bikinis" también encuentra "Bikini"; "corpiños" encuentra "Corpiño".
  const matches = (hay, w) => hay.includes(w) || (w.length > 3 && w.endsWith('s') && hay.includes(w.slice(0, w.endsWith('es') ? -2 : -1)));
  const brand = $('#articleBrandFilter').value;
  const onlyNew = $('#articleNewFilter').value === 'new';
  return state.articles.filter((a) => {
    const hay = plain(`${a.title} ${a.brand} ${a.code} ${a.description} ${a.saleType} ${(a.colors || []).join(' ')} ${subIdsOf(a).map(subcategoryPath).join(' ')}`);
    // "rojo/blanco" = rojo o blanco
    return words.every((w) => { const alts = w.split("/").filter(Boolean); return !alts.length || alts.some((alt) => matches(hay, alt)); }) && (brand === 'all' || a.brand === brand) && (!onlyNew || a.isNew);
  });
}

function articleCard(a) {
  const tagCls = 'px-1.5 py-0.5 rounded bg-surface-container text-on-surface text-[10px] font-bold';
  const colorCls = 'px-2 py-0.5 rounded-full bg-surface-container-low border border-outline-variant/30 text-on-surface text-[10px]';
  return `
<article class="bg-surface-container-lowest border border-outline-variant/30 rounded-2xl overflow-hidden shadow-sm hover:shadow-md transition-shadow flex flex-col justify-between" data-id="${esc(a.id)}">
  <div>
    <div class="relative h-48 bg-surface-container-high overflow-hidden">
      <img src="${esc(safeImg(a.images?.[0]))}" alt="${esc(a.title)}" class="w-full h-full object-cover ${a.inStock ? '' : 'grayscale opacity-60'}" loading="lazy" decoding="async">
      <div class="absolute top-2.5 left-2.5 flex items-center gap-1.5 flex-wrap">
        <span class="px-2 py-0.5 rounded-full bg-surface-container-lowest/90 backdrop-blur-sm text-primary text-[11px] font-bold shadow-sm">${esc(a.brand)}</span>
        ${a.isNew ? '<span class="px-2 py-0.5 rounded-full bg-primary text-on-primary text-[11px] font-bold shadow-sm">NOVEDAD</span>' : ''}
        ${a.inStock ? '' : '<span class="px-2 py-0.5 rounded-full bg-inverse-surface text-inverse-on-surface text-[11px] font-bold shadow-sm">SIN STOCK</span>'}
        ${soldOutCount(a) ? `<span class="px-2 py-0.5 rounded-full bg-error-container text-error text-[11px] font-bold shadow-sm" title="Talles o colores agotados">${soldOutCount(a)} agotado${soldOutCount(a) === 1 ? '' : 's'}</span>` : ''}
        ${dup.ids.has(a.id) ? '<span class="px-2 py-0.5 rounded-full bg-amber-400 text-amber-950 text-[11px] font-bold shadow-sm" title="Hay otra publicación muy parecida: revisala en el aviso amarillo">⚠ Posible repetida</span>' : ''}
      </div>
      <span class="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-full bg-surface/90 text-on-surface text-[11px] font-semibold">${esc(a.presentation)}</span>
      ${a.images?.length > 1 ? `<span class="absolute bottom-2.5 left-2.5 px-2 py-0.5 rounded-full bg-surface/90 text-on-surface text-[11px] font-semibold">${a.images.length} fotos</span>` : ''}
    </div>
    <div class="p-4">
      <h3 class="font-headline-sm text-base font-bold text-on-surface line-clamp-1" title="${esc(a.title)}">${esc(a.title)}${a.code ? ` <span class="font-body-md text-xs text-on-surface-variant font-semibold">Art. ${esc(a.code)}</span>` : ''}</h3>
      <p class="text-[11px] font-semibold mt-1 ${a.subcategoryId ? 'text-primary' : 'text-error'}">${esc(subIdsOf(a).map(subcategoryPath).filter(Boolean).join(' + ') || 'Sin categoría asignada')}</p>
      <p class="text-xs text-on-surface-variant mt-1 line-clamp-2">${esc(a.description || a.saleType || '')}</p>
      <div class="mt-3 flex items-center gap-1.5 flex-wrap">
        <span class="text-[11px] text-on-surface-variant font-medium">Talles:</span>
        ${a.sizes.map((s) => `<span class="${tagCls}">${esc(s)}</span>`).join('') || '<span class="text-[11px] text-on-surface-variant">—</span>'}
      </div>
      <div class="mt-2 flex items-center gap-1 flex-wrap">
        <span class="text-[11px] text-on-surface-variant font-medium">Colores:</span>
        ${
          Object.keys(a.colorsBySize || {}).length
            ? '<span class="text-[11px] text-primary font-bold">por talle</span>'
            : a.colors.map((c) => `<span class="${colorCls}">${esc(c)}</span>`).join('') || '<span class="text-[11px] text-on-surface-variant">—</span>'
        }
      </div>
      ${Object.entries(a.colorsBySize || {})
        .map(([size, list]) => `<p class="mt-1 text-[11px] text-on-surface"><span class="${tagCls}">${esc(size)}</span> ${esc(list.join(', ') || '—')}</p>`)
        .join('')}
      <div class="mt-4 pt-3 border-t border-outline-variant/20 flex items-center justify-between">
        <span class="text-[10px] text-on-surface-variant uppercase font-bold tracking-wider">Precio ${esc(a.presentation)}</span>
        <span class="text-base font-bold text-primary">${a.offerPrice > 0 && a.offerPrice < (a.pricePack || a.priceUnit) ? `<s class="text-xs font-normal text-on-surface-variant mr-1">${esc(formatPrice(a.pricePack || a.priceUnit))}</s>${esc(formatPrice(a.offerPrice))} <span class="px-1.5 py-0.5 rounded bg-primary text-on-primary text-[10px]">OFERTA</span>` : esc(formatPrice(a.pricePack || a.priceUnit))}</span>
      </div>
    </div>
  </div>
  <div class="p-3 bg-surface-container-low/60 border-t border-outline-variant/20 flex items-center justify-between">
    <button type="button" data-action="toggle-new" aria-pressed="${a.isNew}" class="flex items-center gap-1 text-[11px] font-bold ${a.isNew ? 'text-primary' : 'text-on-surface-variant hover:text-primary'}">
      <span class="material-symbols-outlined text-[16px] ${a.isNew ? 'icon-fill' : ''}" aria-hidden="true">star</span>
      <span>${a.isNew ? 'Destacado' : 'Destacar'}</span>
    </button>
    <div class="flex items-center gap-1">
      <button type="button" data-action="edit" class="p-2 sm:p-1 text-on-surface-variant hover:text-primary rounded" title="Editar" aria-label="Editar ${esc(a.title)}"><span class="material-symbols-outlined text-[18px]" aria-hidden="true">edit</span></button>
      ${combos(a).length > 1 ? `<button type="button" data-action="stock" class="p-2 sm:p-1 text-on-surface-variant hover:text-primary rounded" title="Talles y colores agotados" aria-label="Talles y colores agotados de ${esc(a.title)}"><span class="material-symbols-outlined text-[18px]" aria-hidden="true">inventory_2</span></button>` : ''}
      <button type="button" data-action="toggle-stock" class="p-2 sm:p-1 text-on-surface-variant hover:text-primary rounded" title="${a.inStock ? 'Pausar stock' : 'Reactivar stock'}" aria-label="${a.inStock ? 'Pausar stock de' : 'Reactivar stock de'} ${esc(a.title)}"><span class="material-symbols-outlined text-[18px]" aria-hidden="true">${a.inStock ? 'pause_circle' : 'play_circle'}</span></button>
      <button type="button" data-action="delete" class="p-2 sm:p-1 text-on-surface-variant hover:text-error rounded" title="Eliminar" aria-label="Eliminar ${esc(a.title)}"><span class="material-symbols-outlined text-[18px]" aria-hidden="true">delete</span></button>
    </div>
  </div>
</article>`;
}

/** Aviso: publicaciones que quedaron sin ordenar (precio, código, talles o colores en el título, todo en mayúsculas…). */
function renderBadListings() {
  const box = $('#badListBox');
  const brands = state.brands.map((b) => b.name);
  const list = state.articles.map((a) => ({ a, why: listingProblems(a, brands) })).filter((x) => x.why.length);
  box.classList.toggle('hidden', !list.length);
  if (!list.length) {
    box.innerHTML = '';
    return;
  }
  const one = list.length === 1;
  box.innerHTML = `<p class="flex items-center gap-2 text-sm font-bold text-sky-900"><span class="material-symbols-outlined text-[20px]" aria-hidden="true">auto_fix_high</span>${
    one ? 'Hay 1 publicación que parece mal armada' : `Hay ${list.length} publicaciones que parecen mal armadas`
  }: quedó texto del proveedor sin ordenar. Tocá “Arreglar” y el asistente te propone cómo dejarla.</p>
  <ul class="mt-2 flex flex-col gap-1.5 max-h-72 overflow-y-auto">${list
    .map(
      ({ a, why }) => `<li class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/80">
      <span class="min-w-0 text-sm"><span class="font-semibold text-on-surface">${esc(a.brand ? `${a.brand} · ` : '')}${esc(a.title.length > 80 ? `${a.title.slice(0, 80)}…` : a.title)}</span>
        <span class="block text-xs text-sky-900">${esc(why.join(' · '))}</span></span>
      <button type="button" data-fix-listing="${esc(a.id)}" class="shrink-0 px-3 py-1.5 rounded-full bg-sky-600 text-white text-xs font-bold">Arreglar</button>
    </li>`
    )
    .join('')}</ul>`;
}

/** Abre la publicación con la propuesta del asistente ya armada (título + descripción + lo que encuentre). */
function fixListing(a) {
  openArticleModal(a);
  const text = [a.title, a.description].filter(Boolean).join('\n');
  const t = parseListing(text, { brands: state.brands.map((b) => b.name), articles: state.articles.filter((x) => x.id !== a.id) });
  if (!t.title) return showToast('No encontré cómo ordenarla: editala a mano.', 'error');
  t.replaceDescription = true;
  if (a.subcategoryId) t.subcategoryId = ''; // la categoría que ya tiene no se toca
  if (a.presentation) delete t.presentation;
  showTidy(t);
  $('#artTidy').scrollIntoView({ block: 'center' });
  $('#artTidyOk').focus(); // así el título no queda con el foco (al salir de él se recalculaba)
}

$('#badListBox').addEventListener('click', (e) => {
  const b = e.target.closest('[data-fix-listing]');
  const art = b && state.articles.find((a) => a.id === b.dataset.fixListing);
  if (art) fixListing(art);
});

/** Aviso arriba de todo: artículos que quedaron sin categoría (ej. al borrar una categoría). */
function renderNoCategory() {
  const box = $('#noCatBox');
  const valid = new Set(state.subcategories.map((s) => s.id));
  const list = state.articles.filter((a) => !subIdsOf(a).some((id) => valid.has(id)));
  box.classList.toggle('hidden', !list.length);
  if (!list.length) {
    box.innerHTML = '';
    return;
  }
  const one = list.length === 1;
  box.innerHTML = `<p class="flex items-center gap-2 text-sm font-bold text-amber-900"><span class="material-symbols-outlined text-[20px]" aria-hidden="true">warning</span>${
    one ? 'Hay 1 artículo sin categoría: no aparece en ninguna sección de la web hasta que le pongas una.' : `Hay ${list.length} artículos sin categoría: no aparecen en ninguna sección de la web hasta que les pongas una.`
  }</p>
  <ul class="mt-2 flex flex-col gap-1.5">${list
    .map(
      (a) => `<li class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/80">
      <span class="min-w-0 text-sm font-semibold text-on-surface">${esc(a.brand ? `${a.brand} · ` : '')}${esc(a.title)}</span>
      <button type="button" data-nocat-edit="${esc(a.id)}" class="shrink-0 px-3 py-1.5 rounded-full bg-amber-500 text-white text-xs font-bold">Ponerle categoría</button>
    </li>`
    )
    .join('')}</ul>`;
}

$('#noCatBox').addEventListener('click', (e) => {
  const b = e.target.closest('[data-nocat-edit]');
  const art = b && state.articles.find((a) => a.id === b.dataset.nocatEdit);
  if (art) openArticleModal(art);
});

function renderArticles() {
  const list = filteredArticles();
  $('#articlesContainer').innerHTML = list.length
    ? list.map(articleCard).join('')
    : `<div class="col-span-full p-10 rounded-2xl border border-dashed border-outline-variant text-center text-sm text-on-surface-variant">${
        !state.articles.length
          ? 'Todavía no hay artículos. Creá el primero con “Nueva Publicación Mayorista”.'
          : $('#articleNewFilter').value === 'new' && !state.articles.some((a) => a.isNew)
            ? 'No hay artículos marcados como novedad.'
            : 'Ningún artículo coincide con la búsqueda.'
      }</div>`;
  $('#articlesCountBadge').textContent = `Mostrando ${list.length} de ${state.articles.length} artículos`;
  renderNoCategory();
  renderBadListings();
  scheduleDuplicateCheck();
  renderRestock(); // si cambió el stock, puede haber avisos listos
}

/* ================================================================ Talles y colores agotados */
// Grilla talle × color: cada combinación se marca agotada o disponible. Se guarda en `soldOut`.

const stock = { article: null, out: new Set() };

function stockCell(key, label, extra = '') {
  const out = stock.out.has(key);
  return `<button type="button" data-combo="${esc(key)}" aria-pressed="${out}" ${extra} class="min-w-[4.5rem] px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-colors ${
    out ? 'bg-error-container border-error/40 text-error line-through' : 'bg-emerald-50 border-emerald-200 text-emerald-900 hover:border-emerald-500'
  }">${esc(label)}</button>`;
}

function renderStockGrid() {
  const a = stock.article;
  const sizes = a.sizes || [];
  const colors = a.colors || [];
  const perSize = Object.keys(a.colorsBySize || {}).length > 0;
  const groupBtn = (attr, value, label) =>
    `<button type="button" ${attr}="${esc(value)}" class="text-left font-bold text-on-surface hover:text-primary underline decoration-dotted" title="Marcar o desmarcar todo">${esc(label)}</button>`;
  let html;
  if (perSize || (sizes.length && !colors.length) || (!sizes.length && colors.length)) {
    // Colores distintos por talle, o solo talles, o solo colores: una fila por talle (o una sola fila).
    const rows = sizes.length ? sizes : [''];
    html = `<div class="space-y-3">${rows
      .map((size) => {
        const rowColors = perSize ? a.colorsBySize[size] || [] : colors;
        const cells = rowColors.length
          ? rowColors.map((c) => stockCell(comboKey(size, c), c)).join('')
          : stockCell(comboKey(size, ''), 'Disponible');
        return `<div class="flex flex-wrap items-center gap-2">
          ${size ? `<span class="w-24 shrink-0">${groupBtn('data-stock-row', size, `Talle ${size}`)}</span>` : ''}
          ${cells}
        </div>`;
      })
      .join('')}</div>`;
    if (!perSize && !sizes.length) html = `<div class="flex flex-wrap gap-2">${colors.map((c) => stockCell(comboKey('', c), c)).join('')}</div>`;
    if (!perSize && !colors.length) html = `<div class="flex flex-wrap gap-2">${sizes.map((s) => stockCell(comboKey(s, ''), `Talle ${s}`)).join('')}</div>`;
  } else {
    // Talles × colores: tabla con filas por talle y columnas por color.
    html = `<div class="overflow-x-auto"><table class="text-xs border-separate border-spacing-1">
      <thead><tr><th class="text-left text-on-surface-variant font-semibold pr-2">Talle</th>${colors
        .map((c) => `<th class="text-left">${groupBtn('data-stock-col', c, c)}</th>`)
        .join('')}</tr></thead>
      <tbody>${sizes
        .map(
          (s) =>
            `<tr><th scope="row" class="text-left pr-2">${groupBtn('data-stock-row', s, s)}</th>${colors
              .map((c) => `<td>${stockCell(comboKey(s, c), stock.out.has(comboKey(s, c)) ? 'Agotado' : 'Hay', `aria-label="Talle ${esc(s)}, ${esc(c)}"`)}</td>`)
              .join('')}</tr>`
        )
        .join('')}</tbody></table></div>`;
  }
  $('#stockGrid').innerHTML = html;
  const total = combos(a).length;
  const n = combos(a).filter((c) => stock.out.has(comboKey(c.size, c.color))).length;
  $('#stockCount').textContent = n ? `${n} de ${total} combinaciones agotadas` : 'Todo disponible';
}

function openStockModal(article) {
  stock.article = article;
  stock.out = new Set(article.soldOut || []);
  $('#stockModalSub').textContent = `${article.brand}${article.code ? ` · Art. ${article.code}` : ''} – ${article.title}`;
  showFormError($('#stockError'), '');
  renderStockGrid();
  openModal($('#stockModal'), $('#stockGrid button'));
}

$('#stockModal').addEventListener('click', async (e) => {
  if (e.target.closest('[data-close-stock]')) return closeModal($('#stockModal'));
  const a = stock.article;
  const toggleAll = (keys) => {
    const allOut = keys.every((k) => stock.out.has(k));
    keys.forEach((k) => (allOut ? stock.out.delete(k) : stock.out.add(k)));
  };
  const cell = e.target.closest('[data-combo]');
  const row = e.target.closest('[data-stock-row]');
  const col = e.target.closest('[data-stock-col]');
  if (cell) {
    const k = cell.dataset.combo;
    stock.out.has(k) ? stock.out.delete(k) : stock.out.add(k);
  } else if (row) toggleAll(combos(a).filter((c) => c.size === row.dataset.stockRow).map((c) => comboKey(c.size, c.color)));
  else if (col) toggleAll(combos(a).filter((c) => c.color === col.dataset.stockCol).map((c) => comboKey(c.size, c.color)));
  else if (e.target.closest('#stockSave')) {
    const btn = $('#stockSave');
    setBusy(btn, true, 'Guardando…');
    try {
      // Solo se guardan combinaciones que existen hoy en el artículo.
      const valid = new Set(combos(a).map((c) => comboKey(c.size, c.color)));
      const soldOut = [...stock.out].filter((k) => valid.has(k));
      const updated = await call(`articles?id=${encodeURIComponent(a.id)}`, { method: 'PUT', body: { soldOut } });
      replaceArticle(updated);
      renderArticles();
      closeModal($('#stockModal'));
      showToast(soldOut.length ? `Guardado: ${soldOut.length} combinación${soldOut.length === 1 ? '' : 'es'} agotada${soldOut.length === 1 ? '' : 's'}. Ya se ve en la tienda.` : 'Guardado: todo disponible.');
    } catch (err) {
      if (err.status !== 401) showFormError($('#stockError'), err.message);
    } finally {
      setBusy(btn, false);
    }
    return;
  } else return;
  const focusKey = cell?.dataset.combo;
  renderStockGrid();
  if (focusKey) $(`#stockGrid [data-combo="${CSS.escape(focusKey)}"]`)?.focus();
});

/* ================================================================ Publicaciones repetidas */

const dup = {
  pairs: [], // [{ a, b, key, reasons, score }]
  ids: new Set(), // publicaciones que aparecen en algún par (para el aviso en la tarjeta)
  dismissed: null, // Set de pares marcados "son distintas" (se carga del servidor)
  signature: '', // para no repetir el análisis si nada cambió
  run: 0,
  timer: null,
};

function scheduleDuplicateCheck() {
  clearTimeout(dup.timer);
  dup.timer = setTimeout(checkDuplicates, 400);
}

async function checkDuplicates() {
  if (!state.token || !state.articles.length) return;
  const signature = state.articles.map((a) => `${a.id}:${a.updatedAt || ''}`).join(',');
  if (signature === dup.signature && dup.dismissed) return;
  const run = ++dup.run;
  const status = $('#dupStatus');
  try {
    if (!dup.dismissed) dup.dismissed = new Set(await call('duplicates'));
    const pairs = await findDuplicates(state.articles, dup.dismissed, (done, total) => {
      if (run !== dup.run || done >= total) return status.classList.add('hidden');
      status.textContent = `Revisando fotos para detectar publicaciones repetidas… ${done} de ${total}`;
      status.classList.remove('hidden');
    });
    if (run !== dup.run) return; // hubo cambios mientras se analizaba: vale el análisis nuevo
    status.classList.add('hidden');
    dup.signature = signature;
    dup.pairs = pairs;
    const before = [...dup.ids].join();
    dup.ids = new Set(pairs.flatMap((p) => [p.a.id, p.b.id]));
    renderDuplicates();
    // Las tarjetas muestran "Posible repetida": se redibujan solo si eso cambió.
    if ([...dup.ids].join() !== before) renderArticles();
  } catch (err) {
    status.classList.add('hidden');
    if (err.status !== 401) console.warn('No se pudieron revisar las publicaciones repetidas.', err);
  }
}

function dupArticle(a) {
  const sizes = a.sizes?.length ? a.sizes.join(', ') : '—';
  const colors = a.colors?.length ? a.colors.join(', ') : Object.keys(a.colorsBySize || {}).length ? 'por talle' : '—';
  return `<div class="rounded-xl bg-surface-container-lowest border border-outline-variant/40 p-3 flex gap-3 min-w-0" data-dup-article="${esc(a.id)}">
    <img src="${esc(safeImg(a.images?.[0]))}" alt="" class="w-24 h-28 sm:w-28 sm:h-32 rounded-lg object-cover bg-surface-container-high shrink-0" loading="lazy" decoding="async">
    <div class="min-w-0 flex-1 text-xs text-on-surface-variant space-y-0.5">
      <p class="font-bold text-primary">${esc(a.brand)}${a.code ? ` · Art. ${esc(a.code)}` : ''}</p>
      <p class="text-sm font-bold text-on-surface">${esc(a.title)}</p>
      <p><strong class="text-on-surface">${esc(formatPrice(a.pricePack || a.priceUnit))}</strong> · ${esc(a.presentation)}</p>
      <p>Talles: ${esc(sizes)}</p>
      <p>Colores: ${esc(colors)}</p>
      ${a.description ? `<p class="line-clamp-2">${esc(a.description)}</p>` : ''}
      <p class="text-[11px]">${a.inStock ? 'Con stock' : 'Sin stock'}${a.isNew ? ' · Novedad' : ''}${a.images?.length > 1 ? ` · ${a.images.length} fotos` : ''}</p>
      <div class="pt-1.5 flex flex-wrap gap-1.5">
        <button type="button" data-dup-edit="${esc(a.id)}" class="px-3 py-1.5 rounded-full border border-outline-variant text-on-surface font-bold hover:bg-surface-container">Editar</button>
        <button type="button" data-dup-delete="${esc(a.id)}" class="px-3 py-1.5 rounded-full bg-error-container text-error font-bold hover:opacity-90">Eliminar esta</button>
      </div>
    </div>
  </div>`;
}

function renderDuplicates() {
  const n = dup.pairs.length;
  $('#dupBanner').classList.toggle('hidden', !n);
  if (!n) return;
  $('#dupTitle').textContent =
    n === 1 ? 'Se detectaron 2 publicaciones muy parecidas' : `Se detectaron ${n} pares de publicaciones muy parecidas`;
  const open = $('#dupToggle').getAttribute('aria-expanded') === 'true';
  $('#dupToggleText').textContent = open ? 'Ocultar' : 'Revisar';
  $('#dupList').classList.toggle('hidden', !open);
  $('#dupList').innerHTML = dup.pairs
    .map(
      (p) => `<article class="rounded-2xl bg-white/70 border border-amber-200 p-3" data-pair="${esc(p.key)}">
      <div class="flex flex-wrap items-center gap-1.5 mb-2">
        <span class="text-xs font-bold text-amber-950 mr-1">Coinciden:</span>
        ${p.reasons.map((r) => `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold ${r.startsWith('Foto') ? 'bg-amber-400 text-amber-950' : 'bg-amber-100 text-amber-900'}">${esc(r)}</span>`).join('')}
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">${dupArticle(p.a)}${dupArticle(p.b)}</div>
      <div class="mt-3 flex justify-end">
        <button type="button" data-dup-dismiss class="px-4 py-2 rounded-full border border-amber-400 bg-white text-amber-950 text-xs font-bold hover:bg-amber-100">Son distintas: no avisar más</button>
      </div>
    </article>`
    )
    .join('');
}

$('#dupToggle').addEventListener('click', () => {
  const btn = $('#dupToggle');
  btn.setAttribute('aria-expanded', String(btn.getAttribute('aria-expanded') !== 'true'));
  renderDuplicates();
});

$('#dupList').addEventListener('click', async (e) => {
  const edit = e.target.closest('[data-dup-edit]');
  if (edit) {
    const art = state.articles.find((a) => a.id === edit.dataset.dupEdit);
    if (art) openArticleModal(art);
    return;
  }

  const del = e.target.closest('[data-dup-delete]');
  if (del) {
    const art = state.articles.find((a) => a.id === del.dataset.dupDelete);
    if (!art) return;
    const ok = await confirmDialog({
      title: 'Eliminar publicación repetida',
      message: `Se eliminará "${art.title}"${art.code ? ` (Art. ${art.code})` : ''} y sus fotos subidas. La otra publicación queda como está. Esta acción no se puede deshacer.`,
    });
    if (!ok) return;
    try {
      await call(`articles?id=${encodeURIComponent(art.id)}`, { method: 'DELETE' });
      state.articles = state.articles.filter((a) => a.id !== art.id);
      renderAll();
      showToast(`Publicación "${art.title}" eliminada.`);
    } catch (err) {
      if (err.status !== 401) showToast(err.message, 'error');
    }
    return;
  }

  const dismiss = e.target.closest('[data-dup-dismiss]');
  if (dismiss) {
    const key = dismiss.closest('[data-pair]').dataset.pair;
    const [a, b] = key.split('|');
    dismiss.disabled = true;
    try {
      await call('duplicates', { method: 'POST', body: { a, b } });
      dup.dismissed.add(key);
      dup.pairs = dup.pairs.filter((p) => p.key !== key);
      dup.ids = new Set(dup.pairs.flatMap((p) => [p.a.id, p.b.id]));
      renderDuplicates();
      renderArticles();
      showToast('Listo: esas dos publicaciones no se van a marcar más como repetidas.');
    } catch (err) {
      dismiss.disabled = false;
      if (err.status !== 401) showToast(err.message, 'error');
    }
  }
});

$('#articleSearchInput').addEventListener('input', renderArticles);
$('#articleBrandFilter').addEventListener('change', renderArticles);
$('#articleNewFilter').addEventListener('change', renderArticles);

function replaceArticle(updated) {
  const i = state.articles.findIndex((a) => a.id === updated.id);
  if (i === -1) state.articles.unshift(updated);
  else state.articles[i] = updated;
}

$('#articlesContainer').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const id = btn.closest('article').dataset.id;
  const art = state.articles.find((a) => a.id === id);
  if (!art) return;
  const action = btn.dataset.action;

  if (action === 'edit') return openArticleModal(art);
  if (action === 'stock') return openStockModal(art);

  if (action === 'delete') {
    const ok = await confirmDialog({
      title: 'Eliminar artículo',
      message: `Se eliminará "${art.title}" y sus fotos subidas. Esta acción no se puede deshacer.`,
    });
    if (!ok) return;
    try {
      await call(`articles?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      state.articles = state.articles.filter((a) => a.id !== id);
      renderAll();
      showToast(`Artículo "${art.title}" eliminado.`);
    } catch (err) {
      if (err.status !== 401) showToast(err.message, 'error');
    }
    return;
  }

  const field = action === 'toggle-new' ? 'isNew' : 'inStock';
  btn.disabled = true;
  try {
    const updated = await call(`articles?id=${encodeURIComponent(id)}`, { method: 'PUT', body: { [field]: !art[field] } });
    replaceArticle(updated);
    renderKpis();
    renderArticles();
    // Con "Solo novedades", al quitar una la tarjeta desaparece: el foco vuelve al filtro.
    ($(`#articlesContainer article[data-id="${CSS.escape(id)}"] button[data-action="${action}"]`) || $('#articleNewFilter')).focus();
    if (field === 'isNew') showToast(updated.isNew ? `"${updated.title}" marcado como NOVEDAD.` : `"${updated.title}" quitado de novedades.`);
    else showToast(`Stock de "${updated.title}" ${updated.inStock ? 'activado' : 'pausado temporalmente'}.`);
  } catch (err) {
    btn.disabled = false;
    if (err.status !== 401) showToast(err.message, 'error');
  }
});

/* ---------------------------------------------------------------- Modal de artículo */

const PRESET_SIZES = ['85', '90', '95', '100', '105', '110', 'Especiales', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'];
const PRESET_COLORS = ['Blanco', 'Negro', 'Nude', 'Rosa Pastel', 'Borravino', 'Azul Marino'];
/**
 * Colores para elegir rápido: los que más se usan en las publicaciones cargadas (sin repetir
 * "Visón" / "Vison" / "VISON": queda la forma más usada) y después los de siempre.
 */
function presetColors(limit = 24) {
  const key = (c) => String(c).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const count = new Map(); // clave -> { total, formas: Map(forma -> veces) }
  for (const a of state.articles) {
    for (const c of new Set([...(a.colors || []), ...Object.values(a.colorsBySize || {}).flat()])) {
      if (!c || /surtid|varios|estamp|print|flores|corazon|distint/i.test(c)) continue;
      const k = key(c);
      const e = count.get(k) || { total: 0, forms: new Map() };
      e.total += 1;
      e.forms.set(c, (e.forms.get(c) || 0) + 1);
      count.set(k, e);
    }
  }
  const top = [...count.values()]
    .filter((e) => e.total >= 2)
    .sort((x, y) => y.total - x.total)
    .slice(0, limit)
    .map((e) => [...e.forms].sort((x, y) => y[1] - x[1])[0][0])
    // "rosa vintage" → "Rosa Vintage" (si estaba todo en minúscula)
    .map((c) => (c === c.toLowerCase() ? c.replace(/(^|\s)\S/g, (m) => m.toUpperCase()) : c));
  const seen = new Set(top.map(key));
  return [...top, ...PRESET_COLORS.filter((c) => !seen.has(key(c)))];
}

/** Valores activos respetando el orden que ya tenía el artículo; los nuevos van al final. */
const keepOrder = (chips, original) => {
  const on = chips.filter((c) => c.on).map((c) => c.value);
  const rank = (v) => (original.includes(v) ? original.indexOf(v) : original.length + on.indexOf(v));
  return on.sort((a, b) => rank(a) - rank(b));
};

const form = {
  editingId: null,
  original: { sizes: [], colors: [] },
  sizes: [], // { value, on }
  colors: [], // { value, on }
  bySize: false, // colores distintos por talle
  sizeColors: new Map(), // talle → Set de colores (solo con bySize)
  photos: [], // { url?, blob?, preview }
};

function renderSizeChips() {
  $('#sizesChipsContainer').innerHTML = form.sizes
    .map(
      (s, i) => `<button type="button" data-i="${i}" aria-pressed="${s.on}" class="px-3 py-1 rounded-full text-xs font-bold transition-all ${
        s.on ? 'bg-primary-container text-on-primary ring-1 ring-primary' : 'bg-surface-container-high text-on-surface-variant'
      }">${esc(s.value)}</button>`
    )
    .join('');
}

function renderColorChips() {
  $('#colorSwatchesContainer').innerHTML = form.colors
    .map((c, i) => {
      const hex = swatchOf(c.value);
      const dot = hex
        ? `<span class="w-3.5 h-3.5 rounded-full border border-gray-300" style="background:${hex}" aria-hidden="true"></span>`
        : '<span class="w-3.5 h-3.5 rounded-full border border-dashed border-gray-400 bg-gradient-to-br from-white to-gray-200" aria-hidden="true"></span>';
      return `<button type="button" data-i="${i}" aria-pressed="${c.on}" class="flex items-center gap-1.5 px-2.5 py-1 rounded-full border cursor-pointer text-xs font-medium transition-all ${
        c.on ? 'bg-primary-fixed border-primary text-primary ring-1 ring-primary' : 'bg-surface-container-low border-outline-variant/40 text-on-surface'
      }">${dot} ${esc(c.value)}</button>`;
    })
    .join('');
}

/** Una tira de colores por cada talle activo (modo "Colores distintos por talle"). */
function renderColorsBySize() {
  const box = $('#colorsBySizeContainer');
  box.classList.toggle('hidden', !form.bySize);
  $('#colorSwatchesContainer').classList.toggle('hidden', form.bySize);
  $('#colorsLabel').textContent = form.bySize ? 'Colores (agregá acá colores nuevos y marcalos en cada talle)' : 'Colores Disponibles';
  if (!form.bySize) return (box.innerHTML = '');
  const sizes = form.sizes.filter((s) => s.on).map((s) => s.value);
  if (!sizes.length) {
    box.innerHTML = '<p class="text-xs text-on-surface-variant">Activá al menos un talle para elegir sus colores.</p>';
    return;
  }
  box.innerHTML = sizes
    .map((size) => {
      const on = form.sizeColors.get(size) || new Set();
      const chips = form.colors
        .map((c) => {
          const active = on.has(c.value);
          const hex = swatchOf(c.value);
          const dot = hex
            ? `<span class="w-3 h-3 rounded-full border border-gray-300" style="background:${hex}" aria-hidden="true"></span>`
            : '<span class="w-3 h-3 rounded-full border border-dashed border-gray-400 bg-gradient-to-br from-white to-gray-200" aria-hidden="true"></span>';
          return `<button type="button" data-size-color="${esc(c.value)}" aria-pressed="${active}" class="flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-medium transition-all ${
            active ? 'bg-primary-fixed border-primary text-primary ring-1 ring-primary' : 'bg-surface-container-lowest border-outline-variant/40 text-on-surface'
          }">${dot} ${esc(c.value)}</button>`;
        })
        .join('');
      return `<div class="p-3 rounded-xl border border-outline-variant/40 bg-surface-container-lowest" data-size-row="${esc(size)}">
  <div class="flex items-center justify-between gap-2 mb-2">
    <span class="text-xs font-bold text-on-surface">Talle <span class="px-2 py-0.5 rounded-full bg-primary-container text-on-primary">${esc(size)}</span></span>
    <span class="text-[11px] text-on-surface-variant">${on.size ? `${on.size} color${on.size === 1 ? '' : 'es'}` : 'Sin colores'}</span>
  </div>
  <div class="flex flex-wrap gap-2" role="group" aria-label="Colores del talle ${esc(size)}">${chips}</div>
</div>`;
    })
    .join('');
}

$('#colorsBySizeContainer').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-size-color]');
  if (!b) return;
  const size = b.closest('[data-size-row]').dataset.sizeRow;
  const color = b.dataset.sizeColor;
  const set = form.sizeColors.get(size) || new Set();
  set.has(color) ? set.delete(color) : set.add(color);
  form.sizeColors.set(size, set);
  renderColorsBySize();
  $(`#colorsBySizeContainer [data-size-row="${CSS.escape(size)}"] button[data-size-color="${CSS.escape(color)}"]`)?.focus();
});

$('#artColorsBySize').addEventListener('change', (e) => {
  form.bySize = e.target.checked;
  if (form.bySize) {
    // Arranca cada talle con los colores que ya estaban marcados.
    const on = form.colors.filter((c) => c.on).map((c) => c.value);
    form.sizes.filter((s) => s.on).forEach((s) => {
      if (!form.sizeColors.get(s.value)?.size) form.sizeColors.set(s.value, new Set(on));
    });
  } else {
    // Vuelve a una sola tira: quedan marcados todos los colores usados en algún talle.
    const used = new Set([...form.sizeColors.values()].flatMap((set) => [...set]));
    if (used.size) form.colors.forEach((c) => (c.on = used.has(c.value)));
    renderColorChips();
  }
  renderColorsBySize();
});

function renderPhotos() {
  const row = $('#photosPreviewRow');
  row.innerHTML =
    form.photos
      .map(
        (p, i) => `
<div class="relative w-16 h-16 rounded-lg bg-surface-container-high overflow-hidden border border-outline-variant/40 group">
  <img alt="Foto ${i + 1}" class="w-full h-full object-cover" src="${esc(safeImg(p.preview))}">
  ${i === 0 ? '<span class="absolute bottom-0 left-0 right-0 bg-primary text-on-primary text-[9px] text-center font-bold">Principal</span>' : `<button type="button" data-main="${i}" class="absolute bottom-0 left-0 right-0 bg-surface/90 text-primary text-[9px] font-bold hover:bg-primary hover:text-on-primary" aria-label="Usar foto ${i + 1} como principal">Principal</button>`}
  <button type="button" data-remove="${i}" class="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-inverse-surface/80 text-inverse-on-surface flex items-center justify-center hover:bg-error" aria-label="Quitar foto ${i + 1}"><span class="material-symbols-outlined text-[14px]" aria-hidden="true">close</span></button>
</div>`
      )
      .join('') +
    (form.photos.length < MAX_PHOTOS
      ? `<span class="w-16 h-16 rounded-lg bg-surface-container-low border border-dashed border-outline-variant flex items-center justify-center text-on-surface-variant text-[11px] text-center">${form.photos.length}/${MAX_PHOTOS}</span>`
      : '');
}

$('#sizesChipsContainer').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-i]');
  if (!b) return;
  const s = form.sizes[b.dataset.i];
  s.on = !s.on;
  renderSizeChips();
  renderColorsBySize();
  $(`#sizesChipsContainer button[data-i="${b.dataset.i}"]`).focus();
});
$('#colorSwatchesContainer').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-i]');
  if (!b) return;
  const c = form.colors[b.dataset.i];
  c.on = !c.on;
  renderColorChips();
  $(`#colorSwatchesContainer button[data-i="${b.dataset.i}"]`).focus();
});

function addCustom(listName, inputSel, render) {
  const input = $(inputSel);
  const v = input.value.replace(/\s+/g, ' ').trim();
  if (!v) return;
  const list = form[listName];
  const existing = list.find((x) => x.value.toLowerCase() === v.toLowerCase());
  if (existing) existing.on = true;
  else if (list.length >= 20) return showToast('Máximo 20 valores.', 'error');
  else list.push({ value: v, on: true });
  input.value = '';
  render();
}
$('#addSizeBtn').addEventListener('click', () => addCustom('sizes', '#customSize', renderSizeChips));
$('#addColorBtn').addEventListener('click', () =>
  addCustom('colors', '#customColor', () => {
    renderColorChips();
    renderColorsBySize();
  })
);
$('#addSizeBtn').addEventListener('click', renderColorsBySize);
$('#customSize').addEventListener('keydown', (e) => e.key === 'Enter' && (e.preventDefault(), $('#addSizeBtn').click()));
$('#customColor').addEventListener('keydown', (e) => e.key === 'Enter' && (e.preventDefault(), $('#addColorBtn').click()));

async function addPhotoFiles(files) {
  const errEl = $('#articleFormError');
  showFormError(errEl, '');
  const room = MAX_PHOTOS - form.photos.length;
  if (room <= 0) return showFormError(errEl, `Máximo ${MAX_PHOTOS} fotos por artículo.`);
  const list = [...files];
  if (list.length > room) showToast(`Solo se agregaron ${room} foto(s): el máximo es ${MAX_PHOTOS}.`, 'error');
  for (const file of list.slice(0, room)) {
    try {
      validateFile(file);
      const blob = await resizeImage(file, { maxSize: 1200 });
      form.photos.push({ blob, preview: URL.createObjectURL(blob) });
      renderPhotos();
    } catch (err) {
      showFormError(errEl, err.message);
    }
  }
}

$('#photoInput').addEventListener('change', async (e) => {
  await addPhotoFiles(e.target.files);
  e.target.value = '';
});

$('#photosPreviewRow').addEventListener('click', (e) => {
  const rm = e.target.closest('[data-remove]');
  const main = e.target.closest('[data-main]');
  if (rm) {
    const [p] = form.photos.splice(Number(rm.dataset.remove), 1);
    if (p.blob) URL.revokeObjectURL(p.preview);
    renderPhotos();
  } else if (main) {
    const [p] = form.photos.splice(Number(main.dataset.main), 1);
    form.photos.unshift(p);
    renderPhotos();
  }
});

// Arrastrar y soltar en los dropzones
function wireDrop(zoneSel, onFiles) {
  const zone = $(zoneSel);
  ['dragenter', 'dragover'].forEach((ev) =>
    zone.addEventListener(ev, (e) => {
      e.preventDefault();
      zone.classList.add('is-dragover');
    })
  );
  ['dragleave', 'drop'].forEach((ev) => zone.addEventListener(ev, () => zone.classList.remove('is-dragover')));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    if (e.dataTransfer?.files?.length) onFiles(e.dataTransfer.files);
  });
}
wireDrop('#photoDrop', addPhotoFiles);

function fillBrandSelect(selected) {
  const names = state.brands.map((b) => b.name);
  if (selected && !names.includes(selected)) names.push(selected);
  $('#artBrand').innerHTML =
    names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('') + '<option value="__new__">+ Agregar nueva marca…</option>';
  $('#artBrand').value = selected || names[0] || '__new__';
  toggleNewBrandInput();
}

function toggleNewBrandInput() {
  const isNew = $('#artBrand').value === '__new__';
  $('#artNewBrand').classList.toggle('hidden', !isNew);
  if (isNew) $('#artNewBrand').focus();
}
$('#artBrand').addEventListener('change', toggleNewBrandInput);

function openArticleModal(article = null) {
  form.editingId = article?.id || null;
  $('#articleModalTitle').textContent = article ? 'Editar Publicación Mayorista' : 'Nueva Publicación de Producto Mayorista';
  $('#articleSubmit span:last-child').textContent = article ? 'Guardar Cambios' : 'Guardar & Publicar';
  showFormError($('#articleFormError'), '');
  $('#artTidy').classList.add('hidden');
  $('#articleForm').reset();
  $('#artNewBrand').value = '';
  fillBrandSelect(article?.brand);
  $('#artSubcategory').innerHTML = subcategoryOptions(article?.subcategoryId || '');
  const extras = article?.extraSubcategoryIds || [];
  $('#artMultiCat').checked = extras.length > 0;
  renderExtraCats(extras.length ? [article.subcategoryId, ...extras] : []);
  $('#artTitle').value = article?.title || '';
  $('#artCode').value = article?.code || '';
  $('#artTag').value = article?.tag || '';
  $('#artSaleType').value = article?.saleType || '';
  $('#artDescription').value = article?.description || '';
  $('#artPresentation').value = article?.presentation || 'Pack x 6 Unid.';
  $('#artPricePack').value = article ? article.pricePack || article.priceUnit || '' : '';
  $('#artOfferPrice').value = article?.offerPrice || '';
  $('#artIsNew').checked = article ? article.isNew : false;
  $('#artInStock').checked = article ? article.inStock : true;

  form.original = { sizes: article?.sizes || [], colors: article?.colors || [] };
  const sizes = article?.sizes || ['85', '90', '95', '100'];
  form.sizes = [...new Set([...PRESET_SIZES, ...sizes])].map((v) => ({ value: v, on: sizes.includes(v) }));
  const colors = article?.colors || [];
  const bySize = article?.colorsBySize || {};
  const sizeColorValues = Object.values(bySize).flat();
  form.colors = [...new Set([...presetColors(), ...colors, ...sizeColorValues])].map((v) => ({ value: v, on: colors.includes(v) }));
  form.bySize = Object.keys(bySize).length > 0;
  form.sizeColors = new Map(Object.entries(bySize).map(([k, v]) => [k, new Set(v)]));
  $('#artColorsBySize').checked = form.bySize;
  form.photos.forEach((p) => p.blob && URL.revokeObjectURL(p.preview));
  form.photos = (article?.images || []).map((url) => ({ url, preview: url }));

  renderSizeChips();
  renderColorChips();
  renderColorsBySize();
  renderPhotos();
  openModal($('#articleModal'), $('#artTitle'));
}

$('#newArticleBtn').addEventListener('click', () => openArticleModal());

/* Asistente: al pegar todo el texto del proveedor en el título, propone título corto + descripción. */
let tidySuggestion = null;
let tidySource = ''; // el texto pegado tal cual (con renglones), aunque el campo lo muestre en una línea
let tidyDismissed = ''; // si dijo "Dejarlo como está", no se vuelve a ofrecer para ese texto
const flat = (t) => String(t).replace(/\s*\n\s*/g, ' ').trim();
function suggestTidy() {
  const shown = $('#artTitle').value;
  const text = tidySource && flat(tidySource) === shown.trim() ? tidySource : shown;
  if (text === tidyDismissed || !(looksLikeListing(text) || looksMessy(text))) {
    tidySuggestion = null;
    return $('#artTidy').classList.add('hidden');
  }
  // Aprende de las publicaciones ya cargadas: marcas, colores, talles y categoría de las más parecidas
  tidySuggestion = parseListing(text, { brands: state.brands.map((b) => b.name), articles: state.articles.filter((a) => a.id !== form.editingId) });
  if (!tidySuggestion.title || tidySuggestion.title === shown.trim()) return $('#artTidy').classList.add('hidden');
  showTidy(tidySuggestion);
}

/** Muestra el cuadrito "¿Lo ordeno así?" con lo que propone el asistente. */
function showTidy(t) {
  tidySuggestion = t;
  $('#artTidyTitle').textContent = t.title;
  $('#artTidyDesc').textContent = t.description || '(nada para la descripción)';
  const bySize = Object.keys(t.colorsBySize || {}).length > 0;
  const more = [
    t.code && ['Código', t.code],
    t.brand && ['Marca', t.brand],
    t.price && ['Precio', formatPrice(t.price)],
    t.presentation && ['Presentación', t.presentation + (t.presentationGuessed ? ' (como las parecidas)' : '')],
    t.subcategoryId && ['Categoría', (subcategoryPath(t.subcategoryId) || '') + ' (como las parecidas)'],
    t.sizes?.length && ['Talles', t.sizes.join(', ')],
    bySize
      ? ['Colores por talle', Object.entries(t.colorsBySize).map(([k, v]) => k + ': ' + v.join(', ')).join(' · ')]
      : t.colors?.length && ['Colores', t.colors.join(', ')],
  ].filter(Boolean);
  $('#artTidyMore').innerHTML = more.map(([k, v]) => '<li><span class="font-semibold">' + esc(k) + ':</span> ' + esc(v) + '</li>').join('');
  $('#artTidy').classList.remove('hidden');
}
$('#artTitle').addEventListener('paste', (e) => {
  const raw = e.clipboardData?.getData('text') || '';
  if (raw.includes('\n')) {
    // El campo es de una línea: se guarda el texto con renglones para poder leer talles, colores y precio
    e.preventDefault();
    tidySource = raw;
    $('#artTitle').value = flat(raw);
  } else tidySource = '';
  setTimeout(suggestTidy, 0);
});
$('#artTitle').addEventListener('blur', (e) => {
  // Si el foco va al cuadrito ("Usar así"), o es la propuesta de "Arreglar", no se recalcula: si no, se escondía antes del toque
  if (e.relatedTarget && $('#artTidy').contains(e.relatedTarget)) return;
  if (tidySuggestion?.replaceDescription && !$('#artTidy').classList.contains('hidden')) return;
  suggestTidy();
});
$('#artTidyOk').addEventListener('click', () => {
  const t = tidySuggestion;
  if (!t) return;
  $('#artTitle').value = t.title;
  const desc = $('#artDescription');
  const current = desc.value.trim();
  // Al arreglar una publicación mal armada, la descripción se reemplaza (ya incluye lo que tenía, ordenado)
  if (t.replaceDescription) desc.value = t.description || current;
  else if (t.description && !current.includes(t.description)) desc.value = [t.description, current].filter(Boolean).join(' ');
  if (!t.simple) {
    if (t.code) $('#artCode').value = t.code;
    if (t.price) $('#artPricePack').value = t.price;
    if (t.presentation && !(t.presentationGuessed && form.editingId)) $('#artPresentation').value = t.presentation;
    // Categoría de las publicaciones más parecidas (solo si todavía no eligió una)
    if (t.subcategoryId && (!form.editingId || !$('#artSubcategory').value) && [...$('#artSubcategory').options].some((o) => o.value === t.subcategoryId)) {
      $('#artSubcategory').value = t.subcategoryId;
      $('#artSubcategory').dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (t.brand) {
      const known = state.brands.find((b) => b.name.toLowerCase() === t.brand.toLowerCase());
      if (known) fillBrandSelect(known.name);
      else {
        fillBrandSelect();
        $('#artBrand').value = '__new__';
        toggleNewBrandInput();
        $('#artNewBrand').value = t.brand;
      }
    }
    if (t.sizes.length) {
      const all = [...new Set([...form.sizes.map((x) => x.value), ...t.sizes])];
      form.sizes = all.map((v) => ({ value: v, on: t.sizes.includes(v) }));
    }
    if (t.colors.length) {
      const all = [...new Set([...form.colors.map((x) => x.value), ...t.colors])];
      const bySize = Object.keys(t.colorsBySize).length > 0;
      form.colors = all.map((v) => ({ value: v, on: !bySize && t.colors.includes(v) }));
      form.bySize = bySize;
      form.sizeColors = new Map(Object.entries(t.colorsBySize).map(([k, v]) => [k, new Set(v)]));
      $('#artColorsBySize').checked = bySize;
    }
    renderSizeChips();
    renderColorChips();
    renderColorsBySize();
  }
  $('#artTidy').classList.add('hidden');
  tidySource = '';
  for (const id of ['#artDescription', '#artTitle', '#artCode', '#artPricePack']) $(id).dispatchEvent(new Event('input', { bubbles: true }));
  $('#artTitle').focus();
  showToast(t.simple ? 'Listo: título y descripción ordenados.' : 'Listo: completé la publicación. Revisá categoría, fotos y presentación antes de guardar.');
});
$('#artTidyNo').addEventListener('click', () => {
  tidyDismissed = $('#artTitle').value;
  $('#artTidy').classList.add('hidden');
});

async function ensureBrand(name) {
  if (state.brands.some((b) => b.name.toLowerCase() === name.toLowerCase())) {
    return state.brands.find((b) => b.name.toLowerCase() === name.toLowerCase()).name;
  }
  const brand = await call('brands', { method: 'POST', body: { name, category: 'Distribución Directa', initials: autoInitials(name) } });
  state.brands.push(brand);
  return brand.name;
}

$('#articleForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = $('#articleFormError');
  showFormError(errEl, '');

  const brandSel = $('#artBrand').value;
  const newBrand = $('#artNewBrand').value.trim();
  const title = $('#artTitle').value.trim();
  const pricePack = Number($('#artPricePack').value);
  const presentation = $('#artPresentation').value.trim();

  const problems = [];
  if (brandSel === '__new__' && newBrand.length < 2) problems.push('el nombre de la nueva marca');
  if (title.length < 3) problems.push('el título (mínimo 3 caracteres)');
  if (!presentation) problems.push('la presentación mayorista');
  if ($('#artPricePack').value === '' || !(pricePack >= 0)) problems.push('el precio del pack');
  const offerPrice = Number($('#artOfferPrice').value) || 0;
  if (offerPrice && offerPrice >= pricePack) problems.push('un precio de oferta menor al precio normal');
  if ($('#artMultiCat').checked ? !$$('#artExtraCats input:checked').length : !$('#artSubcategory').value) problems.push('la categoría / subcategoría');
  if (!form.photos.length) problems.push('al menos una foto');
  if (form.bySize && !form.sizes.some((s) => s.on)) problems.push('al menos un talle (para los colores por talle)');
  if (problems.length) return showFormError(errEl, `Completá: ${problems.join(', ')}.`);

  const btn = $('#articleSubmit');
  setBusy(btn, true, 'Guardando…');
  try {
    const brand = brandSel === '__new__' ? await ensureBrand(newBrand) : brandSel;

    // Sube las fotos nuevas (las existentes ya tienen URL).
    const pending = form.photos.filter((p) => p.blob && !p.url);
    let n = 0;
    for (const p of pending) {
      $('#articleSubmit span:last-child').textContent = `Subiendo foto ${++n}/${pending.length}…`;
      p.url = await uploadBlob(p.blob, state.token);
    }

    const sizes = keepOrder(form.sizes, form.original.sizes);
    const palette = form.colors.map((c) => c.value);
    const colorsBySize = {};
    if (form.bySize) {
      sizes.forEach((size) => {
        const set = form.sizeColors.get(size) || new Set();
        colorsBySize[size] = palette.filter((c) => set.has(c));
      });
    }
    const colors = form.bySize
      ? palette.filter((c) => Object.values(colorsBySize).some((list) => list.includes(c))).slice(0, 20)
      : keepOrder(form.colors, form.original.colors);

    const body = {
      brand,
      title,
      code: $('#artCode').value.trim(),
      tag: $('#artTag').value.trim(),
      saleType: $('#artSaleType').value.trim(),
      description: $('#artDescription').value.trim(),
      presentation,
      sizes,
      colors,
      colorsBySize,
      pricePack,
      offerPrice,
      isNew: $('#artIsNew').checked,
      inStock: $('#artInStock').checked,
      images: form.photos.map((p) => p.url),
      ...(() => {
        if (!$('#artMultiCat').checked) return { subcategoryId: $('#artSubcategory').value, extraSubcategoryIds: [] };
        const [first, ...rest] = $$('#artExtraCats input:checked').map((i) => i.value);
        return { subcategoryId: first, extraSubcategoryIds: rest };
      })(),
    };
    const saved = form.editingId
      ? await call(`articles?id=${encodeURIComponent(form.editingId)}`, { method: 'PUT', body })
      : await call('articles', { method: 'POST', body });
    replaceArticle(saved);
    renderAll();
    closeModal($('#articleModal'));
    showToast(form.editingId ? `Cambios en "${saved.title}" guardados.` : `¡Artículo "${saved.title}" publicado en el catálogo mayorista!`);
  } catch (err) {
    if (err.status === 401) return;
    showFormError(errEl, err.message);
  } finally {
    setBusy(btn, false);
  }
});

/* ================================================================ Contacto & WhatsApp */

/** Muestra cómo queda el número para los links y habilita "Probar en WhatsApp". */
function updateContactPreview() {
  const number = normalizeWhatsapp($('#contactWhatsapp').value);
  const test = $('#contactTest');
  test.classList.toggle('hidden', !number);
  test.classList.toggle('inline-flex', !!number);
  if (number) test.href = `https://wa.me/${number}`;
  $('#contactPreview').textContent = number
    ? `Los botones de la web van a abrir el chat con +${number}.`
    : $('#contactWhatsapp').value.trim()
      ? 'Revisá el número: escribilo con código de área, sin 0 ni 15.'
      : '';
}

/** Muestra el link de Instagram que se va a usar en la web y habilita "Probar en Instagram". */
function updateInstagramPreview() {
  const user = normalizeInstagram($('#contactInstagram').value);
  const test = $('#contactInstagramTest');
  test.classList.toggle('hidden', !user);
  test.classList.toggle('inline-flex', !!user);
  if (user) test.href = instagramUrlOf(user);
  $('#contactInstagramPreview').textContent = user
    ? `Los links de la web van a llevar a ${instagramUrlOf(user)} y se va a mostrar como @${user}.`
    : $('#contactInstagram').value.trim()
      ? 'Revisá el Instagram: solo letras, números, puntos y guiones bajos.'
      : '';
}

function renderContact() {
  $('#contactWhatsapp').value = state.contact?.whatsappDisplay || '';
  $('#contactInstagram').value = state.contact?.instagramUser ? `@${state.contact.instagramUser}` : '';
  $('#contactReview').value = state.contact?.reviewUrl || '';
  $('#contactLegalName').value = state.contact?.legalName || '';
  $('#contactCuit').value = state.contact?.cuit || '';
  $('#contactEmail').value = state.contact?.email || '';
  $('#contactLegalAddress').value = state.contact?.legalAddress || '';
  $('#contactDataFiscal').value = state.contact?.dataFiscalUrl || '';
  showFormError($('#contactFormError'), '');
  updateContactPreview();
  updateInstagramPreview();
}

$('#contactWhatsapp').addEventListener('input', updateContactPreview);
$('#contactInstagram').addEventListener('input', updateInstagramPreview);

$('#contactForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = $('#contactFormError');
  showFormError(errEl, '');
  const whatsappDisplay = $('#contactWhatsapp').value.trim();
  if (!normalizeWhatsapp(whatsappDisplay)) {
    return showFormError(errEl, 'Número inválido. Escribilo con código de área, sin 0 ni 15 (ej. 341 259-1367), o completo (ej. +54 9 341 259-1367).');
  }
  const instagramUser = normalizeInstagram($('#contactInstagram').value);
  if (!instagramUser) {
    $('#contactInstagram').focus();
    return showFormError(errEl, 'Instagram inválido. Escribí el usuario (ej. @unicamayoristalenceria) o pegá el link del perfil.');
  }
  const btn = $('#contactSubmit');
  setBusy(btn, true, 'Guardando…');
  try {
    state.contact = await call('settings', { method: 'PUT', body: {
        whatsappDisplay,
        instagramUser,
        reviewUrl: $('#contactReview').value.trim(),
        legalName: $('#contactLegalName').value.trim(),
        cuit: $('#contactCuit').value.trim(),
        email: $('#contactEmail').value.trim(),
        legalAddress: $('#contactLegalAddress').value.trim(),
        dataFiscalUrl: $('#contactDataFiscal').value.trim(),
      },
    });
    renderContact();
    showToast('Cambios guardados: el WhatsApp y el Instagram ya se ven en toda la web.');
  } catch (err) {
    if (err.status !== 401) showFormError(errEl, err.message);
  } finally {
    setBusy(btn, false);
  }
});

/* ================================================================ Portadas */

// Solo existe la Portada de Inicio (la foto grande de la tienda).
const BANNER_TYPE = { hero: { cls: 'bg-primary text-on-primary', name: 'Portada Inicio' } };

function bannerCard(b) {
  const t = BANNER_TYPE.hero;
  return `
<article class="rounded-2xl bg-surface-container-lowest border border-outline-variant/30 shadow-sm overflow-hidden flex flex-col group" data-id="${esc(b.id)}">
  <div class="relative h-48 bg-surface-container-high overflow-hidden">
    <img alt="${esc(b.alt || b.title)}" class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ${b.active ? '' : 'grayscale opacity-60'}" src="${esc(safeImg(b.image))}" loading="lazy" decoding="async">
    <span class="absolute top-3 left-3 px-2.5 py-1 rounded-full ${t.cls} text-[11px] font-bold uppercase tracking-wider shadow">${esc(b.label)}</span>
    <span class="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-surface/90 ${b.active ? 'text-primary' : 'text-on-surface-variant'} text-[11px] font-bold">${b.active ? 'Activo' : 'Inactivo'}</span>
  </div>
  <div class="p-5 flex-1 flex flex-col justify-between">
    <div>
      <h3 class="font-headline-sm text-lg text-on-surface font-bold">${esc(b.title)}</h3>
      <p class="text-xs text-on-surface-variant mt-1">${esc(b.description)}</p>
      <div class="mt-3 flex items-center gap-2 text-xs text-on-surface-variant">
        <span class="material-symbols-outlined text-[16px]" aria-hidden="true">aspect_ratio</span> ${esc(b.format || t.name)}
      </div>
    </div>
    <div class="mt-4 pt-3 border-t border-outline-variant/20 flex items-center justify-between">
      <span class="text-[11px] text-on-surface-variant">${esc(timeAgo(b.updatedAt))}</span>
      <div class="flex items-center gap-1">
        <button type="button" data-action="edit" class="p-1.5 text-on-surface-variant hover:text-primary rounded-lg hover:bg-surface-container" title="Editar / reemplazar imagen" aria-label="Editar ${esc(b.title)}"><span class="material-symbols-outlined text-[18px]" aria-hidden="true">edit</span></button>
        <button type="button" data-action="toggle" aria-pressed="${b.active}" class="p-1.5 text-on-surface-variant hover:text-primary rounded-lg hover:bg-surface-container" title="${b.active ? 'Desactivar' : 'Activar'}" aria-label="${b.active ? 'Desactivar' : 'Activar'} ${esc(b.title)}"><span class="material-symbols-outlined text-[18px]" aria-hidden="true">${b.active ? 'visibility' : 'visibility_off'}</span></button>
        <button type="button" data-action="delete" class="p-1.5 text-on-surface-variant hover:text-error rounded-lg hover:bg-surface-container" title="Eliminar" aria-label="Eliminar ${esc(b.title)}"><span class="material-symbols-outlined text-[18px]" aria-hidden="true">delete</span></button>
      </div>
    </div>
  </div>
</article>`;
}

function renderBanners() {
  $('#bannersContainer').innerHTML = state.banners.length
    ? state.banners.map(bannerCard).join('')
    : '<div class="col-span-full p-10 rounded-2xl border border-dashed border-outline-variant text-center text-sm text-on-surface-variant">No hay portadas cargadas.</div>';
}

const bannerForm = { editingId: null, blob: null, preview: null, image: null };

function setBannerPreview(src) {
  const img = $('#bannerPreview');
  img.classList.toggle('hidden', !src);
  if (src) img.src = safeImg(src);
  $('#bannerDropText').textContent = src ? 'Haga clic para reemplazar la imagen' : 'Haga clic para subir la imagen';
}

function openBannerModal(banner = null) {
  bannerForm.editingId = banner?.id || null;
  if (bannerForm.preview) URL.revokeObjectURL(bannerForm.preview);
  bannerForm.blob = bannerForm.preview = null;
  bannerForm.image = banner?.image || null;
  $('#bannerModalTitle').textContent = banner ? 'Editar Portada' : 'Nueva Portada';
  showFormError($('#bannerFormError'), '');
  $('#bannerForm').reset();
  $('#bannerLabel').value = banner?.label || '';
  $('#bannerTitle').value = banner?.title || '';
  $('#bannerDescription').value = banner?.description || '';
  $('#bannerAlt').value = banner?.alt || '';
  $('#bannerActive').checked = banner ? banner.active : true;
  setBannerPreview(bannerForm.image);
  openModal($('#bannerModal'), $('#bannerTitle'));
}

async function pickBannerFile(files) {
  const file = files?.[0];
  if (!file) return;
  const errEl = $('#bannerFormError');
  showFormError(errEl, '');
  try {
    validateFile(file);
    const blob = await resizeImage(file, { maxSize: 1920, quality: 0.85 });
    if (bannerForm.preview) URL.revokeObjectURL(bannerForm.preview);
    bannerForm.blob = blob;
    bannerForm.preview = URL.createObjectURL(blob);
    setBannerPreview(bannerForm.preview);
  } catch (err) {
    showFormError(errEl, err.message);
  }
}
$('#bannerImageInput').addEventListener('change', async (e) => {
  await pickBannerFile(e.target.files);
  e.target.value = '';
});
wireDrop('#bannerDrop', pickBannerFile);
$('#newBannerBtn').addEventListener('click', () => openBannerModal());

$('#bannerForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = $('#bannerFormError');
  showFormError(errEl, '');
  const title = $('#bannerTitle').value.trim();
  const label = $('#bannerLabel').value.trim() || BANNER_TYPE.hero.name;
  const problems = [];
  if (!bannerForm.blob && !bannerForm.image) problems.push('la imagen');
  if (title.length < 3) problems.push('el título (mínimo 3 caracteres)');
  if (problems.length) return showFormError(errEl, `Completá: ${problems.join(', ')}.`);

  const btn = $('#bannerSubmit');
  setBusy(btn, true, 'Guardando…');
  try {
    let image = bannerForm.image;
    if (bannerForm.blob) {
      $('#bannerSubmit span:last-child').textContent = 'Subiendo imagen…';
      image = await uploadBlob(bannerForm.blob, state.token);
    }
    const type = 'hero';
    const body = {
      type,
      label,
      title,
      description: $('#bannerDescription').value.trim(),
      alt: $('#bannerAlt').value.trim(),
      image,
      active: $('#bannerActive').checked,
    };
    if (!bannerForm.editingId) body.format = 'Se muestra vertical 4:5 (recomendado 1200×1500 px)';
    if (bannerForm.editingId) await call(`banners?id=${encodeURIComponent(bannerForm.editingId)}`, { method: 'PUT', body });
    else await call('banners', { method: 'POST', body });
    // Recarga: activar una portada inicio puede desactivar otra.
    state.banners = await call('banners');
    renderBanners();
    renderKpis();
    closeModal($('#bannerModal'));
    showToast(bannerForm.editingId ? `Portada "${title}" actualizada.` : `Portada "${title}" creada.`);
  } catch (err) {
    if (err.status !== 401) showFormError(errEl, err.message);
  } finally {
    setBusy(btn, false);
  }
});

$('#bannersContainer').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const id = btn.closest('article').dataset.id;
  const b = state.banners.find((x) => x.id === id);
  if (!b) return;
  const action = btn.dataset.action;
  if (action === 'edit') return openBannerModal(b);
  try {
    if (action === 'toggle') {
      btn.disabled = true;
      await call(`banners?id=${encodeURIComponent(id)}`, { method: 'PUT', body: { active: !b.active } });
      showToast(`Portada "${b.title}" ${b.active ? 'desactivada' : 'activada'}.`);
    } else if (action === 'delete') {
      const ok = await confirmDialog({ title: 'Eliminar portada', message: `Se eliminará la portada "${b.title}". Esta acción no se puede deshacer.` });
      if (!ok) return;
      await call(`banners?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      showToast(`Portada "${b.title}" eliminada.`);
    }
    state.banners = await call('banners');
    renderBanners();
    renderKpis();
    $(`#bannersContainer article[data-id="${CSS.escape(id)}"] button[data-action="${action}"]`)?.focus();
  } catch (err) {
    btn.disabled = false;
    if (err.status !== 401) showToast(err.message, 'error');
  }
});

/* ================================================================ Sucursales */

function branchCard(b) {
  const hours = b.hours.map((r) => (r.days ? `<strong>${esc(r.days)}:</strong> ${esc(r.hours)}` : esc(r.hours))).join('<br>');
  const panelBtn = (panel, icon, label) =>
    `<button type="button" data-action="${panel}" class="flex-1 min-w-[6.5rem] px-2.5 py-2 rounded-lg bg-surface-container-high text-xs font-bold text-primary hover:bg-secondary-container flex items-center justify-center gap-1" aria-label="${label} de ${esc(b.name)}"><span class="material-symbols-outlined text-[16px]" aria-hidden="true">${icon}</span>${label}</button>`;
  return `
<article class="rounded-2xl bg-surface-container-lowest border border-outline-variant/30 shadow-sm p-5 flex flex-col" data-id="${esc(b.id)}">
  <div class="flex flex-wrap items-center gap-2 mb-2">
    <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold ${b.active ? 'bg-secondary-container text-on-secondary-container' : 'bg-error-container text-error'}">${b.active ? 'Visible en la web' : 'Desactivada: no se ve en la web'}</span>
    ${b.isMain ? '<span class="px-2.5 py-0.5 rounded-full bg-primary text-on-primary text-[11px] font-bold">Casa Central</span>' : ''}
    ${b.kind === 'minorista' ? '<span class="px-2.5 py-0.5 rounded-full bg-amber-500 text-white text-[11px] font-bold">Minorista</span>' : '<span class="px-2.5 py-0.5 rounded-full bg-surface-container-high text-on-surface text-[11px] font-bold">Mayorista</span>'}
  </div>
  <div class="flex-1 ${b.active ? '' : 'opacity-60'}">
    <h2 class="font-headline-sm text-lg text-on-surface font-bold">${esc(b.name)}</h2>
    ${b.subtitle ? `<p class="text-xs font-bold text-primary mt-0.5">${esc(b.subtitle)}</p>` : ''}
    <p class="text-xs text-on-surface-variant mt-2">${esc(b.description) || '<em>Sin descripción</em>'}</p>
    <p class="text-xs text-on-surface mt-2 p-3 rounded-xl bg-surface-container-low">${hours || '<em>Sin horarios cargados</em>'}</p>
  </div>
  <div class="mt-4 pt-3 border-t border-outline-variant/20 flex flex-wrap gap-2">
    ${panelBtn('datos', 'edit', 'Datos')}
    ${panelBtn('descripcion', 'description', 'Descripción')}
    ${panelBtn('horarios', 'schedule', 'Horarios')}
  </div>
  <div class="mt-2 flex flex-wrap gap-2">
    <button type="button" data-action="toggle" class="flex-1 px-2.5 py-2 rounded-lg border border-outline-variant/50 text-xs font-bold text-on-surface hover:bg-surface-container flex items-center justify-center gap-1" aria-label="${b.active ? 'Desactivar' : 'Activar'} ${esc(b.name)}"><span class="material-symbols-outlined text-[16px]" aria-hidden="true">${b.active ? 'pause_circle' : 'play_circle'}</span>${b.active ? 'Desactivar' : 'Activar'}</button>
    <button type="button" data-action="delete" class="flex-1 px-2.5 py-2 rounded-lg border border-outline-variant/50 text-xs font-bold text-error hover:bg-error-container flex items-center justify-center gap-1" aria-label="Borrar ${esc(b.name)}"><span class="material-symbols-outlined text-[16px]" aria-hidden="true">delete</span>Borrar</button>
  </div>
</article>`;
}

function renderBranches() {
  $('#branchesContainer').innerHTML = state.branches.length
    ? state.branches.map(branchCard).join('')
    : '<div class="col-span-full p-10 rounded-2xl border border-dashed border-outline-variant text-center text-sm text-on-surface-variant">No hay sucursales cargadas.</div>';
}

const branchForm = { editingId: null, panel: null };
const BRANCH_PANELS = {
  datos: { title: 'Datos', focus: '#branchName' },
  descripcion: { title: 'Descripción', focus: '#branchDescription' },
  horarios: { title: 'Horarios', focus: null },
};

function addHoursRow({ days = '', hours = '' } = {}) {
  $('#branchHoursRows').insertAdjacentHTML(
    'beforeend',
    `<div class="flex items-start gap-2" data-hours-row>
  <div class="flex-1 min-w-0 flex flex-col sm:flex-row gap-2">
    <input type="text" data-hours-days maxlength="40" value="${esc(days)}" placeholder="Días (ej. Lun a Vie)" aria-label="Días" class="w-full sm:w-2/5 px-3 py-2 bg-surface-container-low rounded-xl text-sm border-none focus:ring-2 focus:ring-primary">
    <input type="text" data-hours-time maxlength="80" value="${esc(hours)}" placeholder="Horario (ej. 9:00 a 19:30 hs)" aria-label="Horario" class="w-full sm:flex-1 min-w-0 px-3 py-2 bg-surface-container-low rounded-xl text-sm border-none focus:ring-2 focus:ring-primary">
  </div>
  <button type="button" data-remove-hours class="p-2 text-on-surface-variant hover:text-error rounded-lg hover:bg-surface-container shrink-0" aria-label="Quitar esta fila"><span class="material-symbols-outlined text-[18px]" aria-hidden="true">delete</span></button>
</div>`
  );
}

$('#addBranchHoursBtn').addEventListener('click', () => {
  if ($$('[data-hours-row]').length >= 8) return showFormError($('#branchFormError'), 'Máximo 8 filas de horarios.');
  addHoursRow();
  $$('[data-hours-days]').at(-1).focus();
});
$('#branchHoursRows').addEventListener('click', (e) => {
  const b = e.target.closest('[data-remove-hours]');
  if (!b) return;
  b.closest('[data-hours-row]').remove();
  $('#addBranchHoursBtn').focus();
});

/** Con `panel` abre solo ese panel (datos, descripción u horarios); sin sucursal, todos para crear una. */
function openBranchModal(branch = null, panel = null) {
  branchForm.editingId = branch?.id || null;
  branchForm.panel = panel;
  $('#branchModalTitle').textContent = branch ? `${BRANCH_PANELS[panel].title}: ${branch.name}` : 'Nueva sucursal';
  $$('[data-branch-panel]').forEach((el) => el.classList.toggle('hidden', !!panel && el.dataset.branchPanel !== panel));
  showFormError($('#branchFormError'), '');
  $('#branchName').value = branch?.name || '';
  $('#branchSubtitle').value = branch?.subtitle || '';
  $('#branchMapQuery').value = branch?.mapQuery || '';
  $('#branchIsMain').checked = !!branch?.isMain;
  $(`[name="branchKind"][value="${branch?.kind === 'minorista' ? 'minorista' : 'mayorista'}"]`).checked = true;
  $('#branchDescription').value = branch?.description || '';
  $('#branchHighlight').value = branch?.highlight || '';
  $('#branchHoursRows').innerHTML = '';
  (branch?.hours?.length ? branch.hours : [{}]).forEach(addHoursRow);
  const focus = panel ? BRANCH_PANELS[panel].focus : '#branchName';
  openModal($('#branchModal'), focus ? $(focus) : $('[data-hours-days]'));
}

$('#newBranchBtn').addEventListener('click', () => openBranchModal());

/** Solo los campos del panel abierto, para no pisar el resto. */
function branchBody(panel) {
  const hours = $$('[data-hours-row]').map((row) => ({
    days: $('[data-hours-days]', row).value.trim(),
    hours: $('[data-hours-time]', row).value.trim(),
  }));
  const parts = {
    datos: {
      name: $('#branchName').value.trim(),
      subtitle: $('#branchSubtitle').value.trim(),
      mapQuery: $('#branchMapQuery').value.trim(),
      isMain: $('#branchIsMain').checked,
      kind: $('[name="branchKind"]:checked')?.value || 'mayorista',
    },
    descripcion: { description: $('#branchDescription').value.trim(), highlight: $('#branchHighlight').value.trim() },
    horarios: { hours },
  };
  return panel ? parts[panel] : { ...parts.datos, ...parts.descripcion, ...parts.horarios, active: true };
}

$('#branchForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = $('#branchFormError');
  showFormError(errEl, '');
  const body = branchBody(branchForm.panel);
  if ('name' in body && body.name.length < 3) return showFormError(errEl, 'Completá el nombre o dirección (mínimo 3 caracteres).');
  const incomplete = (body.hours || []).find((r) => r.days && !r.hours);
  if (incomplete) return showFormError(errEl, `Falta el horario de "${incomplete.days}".`);

  const btn = $('#branchSubmit');
  setBusy(btn, true, 'Guardando…');
  try {
    const id = branchForm.editingId;
    if (id) await call(`branches?id=${encodeURIComponent(id)}`, { method: 'PUT', body });
    else await call('branches', { method: 'POST', body });
    // Recarga: marcar una Casa Central desmarca la anterior.
    state.branches = await call('branches');
    renderBranches();
    closeModal($('#branchModal'));
    showToast(id ? 'Cambios guardados: ya se ven en la web.' : `Sucursal "${body.name}" creada.`);
  } catch (err) {
    if (err.status !== 401) showFormError(errEl, err.message);
  } finally {
    setBusy(btn, false);
  }
});

$('#branchesContainer').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const id = btn.closest('article').dataset.id;
  const b = state.branches.find((x) => x.id === id);
  if (!b) return;
  const action = btn.dataset.action;
  if (BRANCH_PANELS[action]) return openBranchModal(b, action);
  try {
    if (action === 'toggle') {
      btn.disabled = true;
      await call(`branches?id=${encodeURIComponent(id)}`, { method: 'PUT', body: { active: !b.active } });
      showToast(`Sucursal "${b.name}" ${b.active ? 'desactivada: ya no se ve en la web' : 'activada: ya se ve en la web'}.`);
    } else if (action === 'delete') {
      const ok = await confirmDialog({
        title: 'Borrar sucursal',
        message: `Se borrará "${b.name}" con sus horarios y descripción, y no se puede deshacer. Si solo cierra por un tiempo, cancelá y usá Desactivar.`,
        okLabel: 'Borrar',
      });
      if (!ok) return;
      await call(`branches?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      showToast(`Sucursal "${b.name}" borrada.`);
    }
    state.branches = await call('branches');
    renderBranches();
    $(`#branchesContainer article[data-id="${CSS.escape(id)}"] button[data-action="${action}"]`)?.focus();
  } catch (err) {
    btn.disabled = false;
    if (err.status !== 401) showToast(err.message, 'error');
  }
});

/* ================================================================ Marcas */

function brandBadge(b, size = 'sm') {
  const box = size === 'sm' ? 'w-6 h-6 text-xs rounded-full bg-secondary-container' : 'w-9 h-9 text-sm rounded-xl bg-surface-container-lowest shadow-sm';
  return b.logo
    ? `<img src="${esc(safeImg(b.logo))}" alt="" class="${box} object-contain p-0.5 shrink-0" loading="lazy">`
    : `<span class="${box} text-primary font-bold flex items-center justify-center shrink-0" aria-hidden="true">${esc(b.initials)}</span>`;
}

function renderBrands() {
  $('#liveBrandsStrip').innerHTML = state.brands
    .map(
      (b) => `
<div class="flex items-center gap-2.5 px-4 py-2 rounded-full bg-surface-container-lowest shadow-sm border border-outline-variant/30 shrink-0">
  ${brandBadge(b)}
  <div class="flex flex-col">
    <span class="text-xs font-bold uppercase text-on-surface">${esc(b.name)}</span>
    <span class="text-[10px] text-on-surface-variant">${esc(b.category)}</span>
  </div>
</div>`
    )
    .join('');
  $('#brandListContainer').innerHTML = state.brands
    .map(
      (b) => `
<div class="p-3 rounded-xl bg-surface-container-low flex items-center gap-3" data-id="${esc(b.id)}">
  ${brandBadge(b, 'md')}
  <div class="flex-1 min-w-0">
    <div class="text-xs font-bold text-on-surface break-words">${esc(b.name)}</div>
    <div class="text-[11px] text-on-surface-variant">${esc(b.category)}</div>
  </div>
  <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">Publicada</span>
  <button type="button" data-action="delete" class="p-1 rounded-lg text-on-surface-variant/70 hover:text-error hover:bg-error-container" title="Eliminar marca" aria-label="Eliminar marca ${esc(b.name)}">
    <span class="material-symbols-outlined text-[18px]" aria-hidden="true">delete</span>
  </button>
</div>`
    )
    .join('');
  $('#brandCounter').textContent = `${state.brands.length} Marcas Incorporadas`;
}

const brandForm = { blob: null, preview: null };

async function pickBrandLogo(files) {
  const file = files?.[0];
  if (!file) return;
  const errEl = $('#brandFormError');
  showFormError(errEl, '');
  try {
    validateFile(file, { allowSvg: true });
    const blob = await resizeImage(file, { maxSize: 400, quality: 0.9 });
    if (brandForm.preview) URL.revokeObjectURL(brandForm.preview);
    brandForm.blob = blob;
    brandForm.preview = URL.createObjectURL(blob);
    const img = $('#brandLogoPreview');
    img.src = brandForm.preview;
    img.classList.remove('hidden');
    $('#brandUploadLabel').textContent = `Logo listo: ${file.name}`;
  } catch (err) {
    showFormError(errEl, err.message);
  }
}
$('#brandLogoInput').addEventListener('change', async (e) => {
  await pickBrandLogo(e.target.files);
  e.target.value = '';
});
wireDrop('#brandLogoDrop', pickBrandLogo);

function resetBrandForm() {
  $('#brandForm').reset();
  if (brandForm.preview) URL.revokeObjectURL(brandForm.preview);
  brandForm.blob = brandForm.preview = null;
  $('#brandLogoPreview').classList.add('hidden');
  $('#brandUploadLabel').textContent = 'Haga clic para subir isotipo oficial';
}

$('#brandForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = $('#brandFormError');
  showFormError(errEl, '');
  const name = $('#newBrandName').value.trim();
  const category = $('#newBrandCategory').value.trim();
  const initials = $('#newBrandInitials').value.trim().toUpperCase();
  if (name.length < 2 || category.length < 2) return showFormError(errEl, 'Completá el nombre y la categoría de la marca.');
  if (initials && !/^[A-Z0-9ÁÉÍÓÚÑ]{1,3}$/.test(initials)) return showFormError(errEl, 'Las siglas deben ser de 1 a 3 letras o números.');
  if (state.brands.some((b) => b.name.toLowerCase() === name.toLowerCase())) return showFormError(errEl, `La marca "${name}" ya está en el carrusel.`);

  const btn = e.submitter || $('#brandForm button[type="submit"]');
  setBusy(btn, true, 'Incorporando…');
  try {
    const logo = brandForm.blob ? await uploadBlob(brandForm.blob, state.token) : '';
    const brand = await call('brands', { method: 'POST', body: { name, category, initials, logo } });
    state.brands.push(brand);
    resetBrandForm();
    renderAll();
    showToast(`¡Firma "${brand.name}" agregada al carrusel de inicio!`);
  } catch (err) {
    if (err.status !== 401) showFormError(errEl, err.message);
  } finally {
    setBusy(btn, false);
  }
});

$('#brandListContainer').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-action="delete"]');
  if (!btn) return;
  const id = btn.closest('[data-id]').dataset.id;
  const b = state.brands.find((x) => x.id === id);
  if (!b) return;
  const used = state.articles.filter((a) => a.brand === b.name).length;
  // Doble confirmación: el módulo es "solo agregar" y borrar es la excepción.
  const first = await confirmDialog({
    title: `¿Quitar "${b.name}" del carrusel?`,
    message: `Este módulo está pensado para solo agregar marcas. ${used ? `Hay ${used} artículo(s) de esta marca: seguirán publicados, pero la marca dejará de aparecer en el carrusel.` : 'La marca dejará de aparecer en el carrusel de la tienda.'}`,
    okLabel: 'Continuar',
  });
  if (!first) return;
  const second = await confirmDialog({
    title: 'Confirmación final',
    message: 'Esta acción no se puede deshacer.',
    okLabel: 'Eliminar marca',
    requireText: b.name,
  });
  if (!second) return;
  try {
    await call(`brands?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    state.brands = state.brands.filter((x) => x.id !== id);
    renderAll();
    showToast(`Marca "${b.name}" eliminada del carrusel.`);
  } catch (err) {
    if (err.status !== 401) showToast(err.message, 'error');
  }
});

/* ================================================================ Inicio */

initMenu({ state, showToast, call });
initIdeas({ state, showToast, call });
initCoupons({ state, showToast, call });
initSubtitles({ showToast });
initCategories({
  state,
  call,
  confirmDialog,
  openModal,
  closeModal,
  showToast,
  showFormError,
  setBusy,
  onChange: () => {
    renderArticles();
  },
});

window.addEventListener('hashchange', () => {
  if (state.token) switchTab(location.hash.slice(1), false);
});

(async function init() {
  let token = null;
  let exp = 0;
  try {
    token = sessionStorage.getItem(TOKEN_KEY);
    exp = Number(sessionStorage.getItem(EXP_KEY));
  } catch {
    /* ignore */
  }
  if (!token || !exp || exp < Date.now()) {
    clearSession();
    return showLogin();
  }
  state.token = token;
  try {
    const { role } = await api('auth', { token });
    state.role = role === 'owner' ? 'owner' : 'admin';
    await startApp();
  } catch {
    clearSession();
    showLogin('Tu sesión venció. Ingresá nuevamente.');
  }
})();

$('#artMultiCat').addEventListener('change', () => renderExtraCats([]));
