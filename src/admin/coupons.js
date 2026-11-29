// Admin → Cupones: palabra clave + % de descuento + usos disponibles. Se usan en el carrito de la web.
import { esc } from '../shared/utils.js';

const $ = (sel, root = document) => root.querySelector(sel);
let d; // { call, showToast }
let list = [];
let loaded = false;

const left = (c) => Math.max(0, c.maxUses - (c.uses || 0));

function card(c) {
  const done = left(c) === 0;
  const status = c.active === false ? ['Pausado', 'bg-surface-container-high text-on-surface-variant'] : done ? ['Agotado', 'bg-error-container text-error'] : ['Activo', 'bg-emerald-100 text-emerald-800'];
  const pct = Math.min(100, Math.round(((c.uses || 0) / c.maxUses) * 100));
  return `<article data-coupon="${esc(c.id)}" class="p-4 rounded-2xl bg-surface-container-lowest border border-outline-variant/30 shadow-sm flex flex-col gap-3">
  <div class="flex items-start justify-between gap-2">
    <div class="min-w-0">
      <p class="font-mono text-lg font-bold tracking-wider text-on-surface break-all">${esc(c.code)}</p>
      <p class="text-sm font-bold text-primary">${c.percent}% de descuento</p>
    </div>
    <span class="shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${status[1]}">${status[0]}</span>
  </div>
  <div>
    <div class="flex justify-between text-xs text-on-surface-variant"><span>Usado ${c.uses || 0} de ${c.maxUses}</span><span>Quedan <strong class="text-on-surface">${left(c)}</strong></span></div>
    <div class="mt-1 h-2 rounded-full bg-surface-container-high overflow-hidden"><div class="h-full bg-primary" style="width:${pct}%"></div></div>
  </div>
  <div class="flex flex-wrap gap-2">
    <button type="button" data-coupon-action="uses" class="px-3 py-2 rounded-lg bg-surface-container-high text-xs font-bold text-primary">Cambiar usos</button>
    <button type="button" data-coupon-action="percent" class="px-3 py-2 rounded-lg bg-surface-container-high text-xs font-bold text-primary">Cambiar %</button>
    <button type="button" data-coupon-action="toggle" class="px-3 py-2 rounded-lg bg-surface-container-high text-xs font-bold text-primary">${c.active === false ? 'Activar' : 'Pausar'}</button>
    <button type="button" data-coupon-action="delete" class="px-3 py-2 rounded-lg bg-error-container text-xs font-bold text-error">Borrar</button>
  </div>
</article>`;
}

function render() {
  const box = $('#couponsList');
  if (!box) return;
  box.innerHTML = list.length
    ? list.map(card).join('')
    : '<p class="col-span-full p-6 rounded-2xl bg-surface-container-low text-sm text-on-surface-variant text-center">Todavía no creaste cupones.</p>';
}

export async function loadCoupons(force = false) {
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

export function initCoupons(deps) {
  d = deps;
  $('#couponCreate').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#couponCreateError');
    err.textContent = '';
    err.classList.add('hidden');
    const body = { code: $('#couponCode').value, percent: Number($('#couponPercent').value), maxUses: Number($('#couponUses').value) };
    const btn = $('#couponCreateBtn');
    btn.disabled = true;
    try {
      const c = await d.call('coupons', { method: 'POST', body });
      list = [c, ...list];
      render();
      e.target.reset();
      d.showToast(`Cupón ${c.code} creado: ${c.percent}% para ${c.maxUses} ${c.maxUses === 1 ? 'uso' : 'usos'}.`);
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
    const c = list.find((x) => x.id === b.closest('[data-coupon]').dataset.coupon);
    if (!c) return;
    const action = b.dataset.couponAction;
    if (action === 'toggle') return save(c.id, { active: c.active === false }, c.active === false ? `Cupón ${c.code} activado.` : `Cupón ${c.code} pausado: ya no se puede usar.`);
    if (action === 'uses') {
      const v = prompt(`¿Cuántos usos en total para ${c.code}? (ya se usó ${c.uses || 0} ${c.uses === 1 ? 'vez' : 'veces'})`, String(c.maxUses));
      if (v === null) return;
      return save(c.id, { maxUses: Number(v) }, 'Usos actualizados.');
    }
    if (action === 'percent') {
      const v = prompt(`Nuevo % de descuento para ${c.code} (de 1 a 90):`, String(c.percent));
      if (v === null) return;
      return save(c.id, { percent: Number(v) }, 'Descuento actualizado.');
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
