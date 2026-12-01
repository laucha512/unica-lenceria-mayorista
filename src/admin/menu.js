// Menú configurable: el Dueño (OWNER_PASSWORD) oculta o vuelve a mostrar secciones del menú lateral.
// La lista se guarda en el servidor (/api/settings?menu=1) y vale para todos los dispositivos.
// Ocultar solo saca el acceso del menú: no borra artículos, pedidos, categorías ni código.

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

let deps = null;
let hidden = new Set();
let editing = false;
let saving = Promise.resolve();

const isOwner = () => deps.state.role === 'owner';
const labelOf = (el) => (el.querySelector('.text-sm')?.textContent || el.textContent).replace(/\s+/g, ' ').trim();

/** ¿La sección (pestaña) está bloqueada para quien está mirando? El Dueño entra a todo. */
export const isTabBlocked = (tab) => !isOwner() && hidden.has(tab);

export function initMenu(d) {
  deps = d; // { state, call, showToast, onChange }
  $('#menuCfgBtn').addEventListener('click', () => setEditing(!editing));
  $('#menuCfgDone').addEventListener('click', () => setEditing(false));
  $('#menuShowAll').addEventListener('click', () => {
    if (!hidden.size) return;
    hidden = new Set();
    applyMenu();
    save('Se muestran todas las secciones.');
  });
  // En modo edición, tocar un ítem lo oculta/muestra en vez de abrirlo (fase de captura: antes que la navegación).
  $('#sidebar').addEventListener(
    'click',
    (e) => {
      if (!editing) return;
      const item = e.target.closest('[data-menu]');
      if (!item || !$('#sidebar').contains(item)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const key = item.dataset.menu;
      const nowHidden = !hidden.has(key);
      if (nowHidden) hidden.add(key);
      else hidden.delete(key);
      applyMenu();
      save(`${labelOf(item)}: ${nowHidden ? 'oculta del menú' : 'visible otra vez'}.`);
    },
    true,
  );
}

/** Trae del servidor la lista de ocultas (si falla, deja la que había). Devuelve true si cambió. */
export async function loadMenu() {
  if (editing) return false; // mientras el Dueño edita, manda lo que ve en pantalla
  try {
    const { hidden: list } = await deps.call('settings?menu=1');
    const next = new Set(Array.isArray(list) ? list : []);
    const changed = next.size !== hidden.size || [...next].some((k) => !hidden.has(k));
    hidden = next;
    applyMenu();
    return changed;
  } catch {
    return false;
  }
}

export function applyMenu() {
  const owner = isOwner();
  $('#ownerMenuBox').classList.toggle('hidden', !owner);
  $('#menuHiddenCount').textContent = `Ocultas: ${hidden.size}`;
  $('#menuShowAll').disabled = !hidden.size;
  $$('#sidebar [data-menu]').forEach((el) => {
    const off = hidden.has(el.dataset.menu);
    el.classList.toggle('menu-hidden', off);
    const oldEye = el.querySelector('.menu-eye');
    if (oldEye) oldEye.outerHTML = '';
    if (editing) {
      const eye = document.createElement('span');
      eye.className = `menu-eye ${off ? 'text-on-surface-variant' : 'text-primary'}`;
      eye.innerHTML = `<span class="material-symbols-outlined text-[18px]" aria-hidden="true">${off ? 'visibility_off' : 'visibility'}</span>${off ? 'Oculta' : ''}`;
      el.appendChild(eye);
      el.setAttribute('aria-pressed', String(!off));
    } else {
      el.removeAttribute('aria-pressed');
    }
  });
}

function setEditing(on) {
  editing = on && isOwner();
  $('#sidebar').classList.toggle('menu-editing', editing);
  $('#menuCfgPanel').classList.toggle('hidden', !editing);
  $('#menuCfgBtn').setAttribute('aria-expanded', String(editing));
  applyMenu();
}

/** Guarda la lista completa (en fila, para que dos toques rápidos no se pisen). */
function save(okMessage) {
  const list = [...hidden];
  saving = saving.then(async () => {
    try {
      await deps.call('settings?menu=1', { method: 'PUT', body: { hidden: list } });
      deps.showToast(okMessage);
    } catch (err) {
      deps.showToast(`No se pudo guardar el menú: ${err.message}`, 'error');
      const wasEditing = editing;
      editing = false;
      await loadMenu(); // vuelve a lo que quedó guardado
      editing = wasEditing;
      applyMenu();
    }
  });
  deps.onChange?.();
}

/** Al cerrar sesión. */
export function resetMenu() {
  setEditing(false);
  hidden = new Set();
  applyMenu();
}
