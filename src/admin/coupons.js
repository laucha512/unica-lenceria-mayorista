// Admin → Cupones: palabra clave + % de descuento + usos + días habilitado + categorías. Se usan en el carrito de la web.
import { esc } from '../shared/utils.js';

const $ = (sel, root = document) => root.querySelector(sel);
let d; // { state, call, showToast }
let list = [];
let loaded = false;

const unlimited = (c) => !(c.maxUses > 0);
const left = (c) => (unlimited(c) ? Infinity : Math.max(0, c.maxUses - (c.uses || 0)));
const expired = (c) => !!c.expiresAt && Date.parse(c.expiresAt) <= Date.now();
const daysLeft = (c) => Math.max(0, Math.ceil((Date.parse(c.expiresAt) - Date.now()) / 86400000));
const dateText = (iso) => new Date(iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric', year: 'numeric' });
const categories = () => [...(d.state.categories || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name, 'es'));
const catNames = (ids) => ids.map((id) => categories().find((c) => c.id === id)?.name || '(categoría borrada)');

/** Casillas de categorías. Ninguna marcada = toda la web. */
const catChecks = (selected = []) =>
  categories()
    .map(
      (c) => `<label class="inline-flex items-center gap-2 px-3 py-2 rounded-full bg-surface-container-low text-sm font-semibold cursor-pointer">
        <input type="checkbox" value="${esc(c.id)}"${selected.includes(c.id) ? ' checked' : ''} class="rounded text-primary focus:ring-primary">${esc(c.name)}</label>`
    )
    .join('') || '<span class="text-xs text-on-surface-variant">No hay categorías cargadas.</span>';
const checkedIn = (box) => [...box.querySelectorAll('input[type=checkbox]:checked')].map((i) => i.value);

function card(c) {
  const status =
    c.active === false
      ? ['Pausado', 'bg-surface-container-high text-on-surface-variant']
      : expired(c)
        ? ['Vencido', 'bg-error-container text-error']
        : left(c) === 0
          ? ['Agotado', 'bg-error-container text-error']
          : ['Activo', 'bg-emerald-100 text-emerald-800'];
  const pct = unlimited(c) ? 0 : Math.min(100, Math.round(((c.uses || 0) / c.maxUses) * 100));
  const when = !c.expiresAt
    ? 'Sin vencimiento'
    : expired(c)
      ? `Venció el ${dateText(c.expiresAt)}`
      : `Vence el ${dateText(c.expiresAt)} (${daysLeft(c) === 1 ? 'queda 1 día' : `quedan ${daysLeft(c)} días`})`;
  const where = c.categoryIds?.length ? `Solo en: ${catNames(c.categoryIds).join(', ')}` : 'En toda la web';
  return `<article data-coupon="${esc(c.id)}" class="p-4 rounded-2xl bg-surface-container-lowest border border-outline-variant/30 shadow-sm flex flex-col gap-3">
  <div class="flex items-start justify-between gap-2">
    <div class="min-w-0">
      <p class="font-mono text-lg font-bold tracking-wider text-on-surface break-all">${esc(c.code)}</p>
      <p class="text-sm font-bold text-primary">${c.percent}% de descuento</p>
    </div>
    <span class="shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${status[1]}">${status[0]}</span>
  </div>
  <ul class="text-xs text-on-surface-variant space-y-1">
    <li>📅 ${esc(when)}</li>
    <li>🏷️ ${esc(where)}</li>
  </ul>
  <div>
    <div class="flex justify-between text-xs text-on-surface-variant"><span>Usado ${c.uses || 0} ${unlimited(c) ? (c.uses === 1 ? 'vez' : 'veces') : `de ${c.maxUses}`}</span><span>${unlimited(c) ? '<strong class="text-on-surface">Usos sin límite</strong>' : `Quedan <strong class="text-on-surface">${left(c)}</strong>`}</span></div>
    ${unlimited(c) ? '' : `<div class="mt-1 h-2 rounded-full bg-surface-container-high overflow-hidden"><div class="h-full bg-primary" style="width:${pct}%"></div></div>`}
  </div>
  <div class="flex flex-wrap gap-2">
    <button type="button" data-coupon-action="uses" class="px-3 py-2 rounded-lg bg-surface-container-high text-xs font-bold text-primary">Cambiar usos</button>
    <button type="button" data-coupon-action="days" class="px-3 py-2 rounded-lg bg-surface-container-high text-xs font-bold text-primary">Cambiar días</button>
    <button type="button" data-coupon-action="percent" class="px-3 py-2 rounded-lg bg-surface-container-high text-xs font-bold text-primary">Cambiar %</button>
    <button type="button" data-coupon-action="cats" class="px-3 py-2 rounded-lg bg-surface-container-high text-xs font-bold text-primary">Categorías</button>
    <button type="button" data-coupon-action="toggle" class="px-3 py-2 rounded-lg bg-surface-container-high text-xs font-bold text-primary">${c.active === false ? 'Activar' : 'Pausar'}</button>
    <button type="button" data-coupon-action="delete" class="px-3 py-2 rounded-lg bg-error-container text-xs font-bold text-error">Borrar</button>
  </div>
  <div data-cats-edit class="hidden p-3 rounded-xl bg-surface-container-low/60 border border-outline-variant/30">
    <p class="text-xs font-bold text-on-surface-variant mb-2">Marcá dónde corre el cupón (sin marcar ninguna = toda la web)</p>
    <div class="flex flex-wrap gap-2" data-cats-box>${catChecks(c.categoryIds || [])}</div>
    <button type="button" data-coupon-action="cats-save" class="mt-3 px-4 py-2 rounded-full bg-primary text-on-primary text-xs font-bold">Guardar categorías</button>
  </div>
</article>`;
}

function render() {
  const box = $('#couponsList');
  if (!box) return;
  const cats = $('#couponCats');
  if (cats && !cats.dataset.ready) {
    cats.innerHTML = catChecks();
    if (categories().length) cats.dataset.ready = '1';
  }
  box.innerHTML = list.length
    ? list.map(card).join('')
    : '<p class="col-span-full p-6 rounded-2xl bg-surface-container-low text-sm text-on-surface-variant text-center">Todavía no creaste cupones.</p>';
}

export async function loadCoupons(force = false) {
  const cats = $('#couponCats');
  if (cats) delete cats.dataset.ready; // por si se agregaron categorías
  if (loaded && !force) return render();
  try {
    list = await d.call('coupons');
    loaded = true;
  } catch (err) {
    d.showToast(`No se pudieron cargar los cupones: ${err.message}`, 'error');
  }
  render();
}

async function save(id, body, okMsg) {
  try {
    const c = await d.call(`coupons?id=${encodeURIComponent(id)}`, { method: 'PUT', body });
    list = list.map((x) => (x.id === id ? c : x));
    render();
    d.showToast(okMsg);
  } catch (err) {
    d.showToast(err.message, 'error');
  }
}

/** Lo que escribió en un prompt: vacío o 0 = sin límite. null = canceló. */
const askNumber = (text, current) => {
  const v = prompt(text, current ? String(current) : '');
  if (v === null) return null;
  const n = Number(v.trim() || 0);
  if (!Number.isInteger(n) || n < 0) {
    d.showToast('Escribí un número entero (o dejalo vacío para sin límite).', 'error');
    return null;
  }
  return n;
};

export function initCoupons(deps) {
  d = deps;
  $('#couponCreate').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#couponCreateError');
    err.textContent = '';
    err.classList.add('hidden');
    const body = {
      code: $('#couponCode').value,
      percent: Number($('#couponPercent').value),
      maxUses: $('#couponUses').value.trim() ? Number($('#couponUses').value) : 0,
      days: $('#couponDays').value.trim() ? Number($('#couponDays').value) : 0,
      categoryIds: checkedIn($('#couponCats')),
    };
    const btn = $('#couponCreateBtn');
    btn.disabled = true;
    try {
      const c = await d.call('coupons', { method: 'POST', body });
      list = [c, ...list];
      render();
      e.target.reset();
      d.showToast(`Cupón ${c.code} creado.`);
    } catch (ex) {
      err.textContent = ex.message;
      err.classList.remove('hidden');
    } finally {
      btn.disabled = false;
    }
  });
  // Se ve en mayúsculas y sin espacios, como lo va a escribir el cliente
  $('#couponCode').addEventListener('input', (e) => {
    e.target.value = e.target.value.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  });
  $('#couponsRefresh').addEventListener('click', () => loadCoupons(true));
  $('#couponsList').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-coupon-action]');
    if (!b) return;
    const article = b.closest('[data-coupon]');
    const c = list.find((x) => x.id === article.dataset.coupon);
    if (!c) return;
    const action = b.dataset.couponAction;
    if (action === 'toggle') return save(c.id, { active: c.active === false }, c.active === false ? `Cupón ${c.code} activado.` : `Cupón ${c.code} pausado: ya no se puede usar.`);
    if (action === 'uses') {
      const n = askNumber(`¿Cuántos usos en total para ${c.code}? Ya se usó ${c.uses || 0} ${c.uses === 1 ? 'vez' : 'veces'}.\nDejalo vacío para usos sin límite.`, c.maxUses);
      if (n !== null) save(c.id, { maxUses: n }, n ? 'Usos actualizados.' : 'Ahora tiene usos sin límite.');
      return;
    }
    if (action === 'days') {
      const n = askNumber(`¿Cuántos días más va a estar habilitado ${c.code}, contando desde hoy?\nDejalo vacío para que no venza.`, c.expiresAt && !expired(c) ? daysLeft(c) : '');
      if (n !== null) save(c.id, { days: n }, n ? `Habilitado por ${n} ${n === 1 ? 'día' : 'días'}.` : 'Ahora no tiene vencimiento.');
      return;
    }
    if (action === 'percent') {
      const v = prompt(`Nuevo % de descuento para ${c.code} (de 1 a 90):`, String(c.percent));
      if (v !== null) save(c.id, { percent: Number(v) }, 'Descuento actualizado.');
      return;
    }
    if (action === 'cats') return $('[data-cats-edit]', article).classList.toggle('hidden');
    if (action === 'cats-save') {
      const ids = checkedIn($('[data-cats-box]', article));
      return save(c.id, { categoryIds: ids }, ids.length ? `Ahora corre solo en: ${catNames(ids).join(', ')}.` : 'Ahora corre en toda la web.');
    }
    if (action === 'delete') {
      if (!confirm(`¿Borrar el cupón ${c.code}? Ya no se va a poder usar. Los pedidos que lo usaron no cambian.`)) return;
      try {
        await d.call(`coupons?id=${encodeURIComponent(c.id)}`, { method: 'DELETE' });
        list = list.filter((x) => x.id !== c.id);
        render();
        d.showToast('Cupón borrado.');
      } catch (err) {
        d.showToast(err.message, 'error');
      }
    }
  });
}
