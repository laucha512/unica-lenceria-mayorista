// GET /api/settings            -> datos de contacto públicos (WhatsApp e Instagram)
// PUT /api/settings            -> cambia el WhatsApp y el Instagram (admin); se aplica en toda la web
// GET /api/settings?social=1   -> temporada de ideas de Redes en uso (admin)
// PUT /api/settings?social=1   -> { season }: pasa a otra temporada y reinicia el contador de semanas (admin)
// GET /api/settings?menu=1     -> { hidden: [...] } secciones del menú del admin ocultas (admin)
// PUT /api/settings?menu=1     -> { hidden: [...] } cambia las secciones ocultas (solo Dueño). No borra datos.
import { error, handle, HttpError, json, readJson, requireAuth, requireOwner } from '../lib/http.js';
import { readCollection, readContact, updateCollection } from '../lib/store.js';
import { validateContact } from '../lib/validate.js';

const MENU_KEY = /^[a-z-]{2,30}$/;

export default handle(async (req) => {
  if (new URL(req.url).searchParams.has('menu')) {
    if (req.method === 'GET') {
      requireAuth(req);
      const row = (await readCollection('settings')).find((r) => r.id === 'menu');
      return json({ hidden: row?.hidden || [] });
    }
    if (req.method === 'PUT') {
      requireOwner(req);
      const list = (await readJson(req, 4096)).hidden;
      if (!Array.isArray(list) || list.length > 40 || !list.every((k) => typeof k === 'string' && MENU_KEY.test(k))) {
        throw new HttpError('Lista de secciones inválida.');
      }
      const row = { id: 'menu', hidden: [...new Set(list)], updatedAt: new Date().toISOString() };
      await updateCollection('settings', (rows) => ({ list: [...rows.filter((r) => r.id !== 'menu'), row], result: row }));
      return json({ hidden: row.hidden });
    }
    return error('Método no permitido.', 405);
  }
  const social = new URL(req.url).searchParams.has('social');
  if (social) {
    requireAuth(req);
    if (req.method === 'GET') {
      const row = (await readCollection('settings')).find((r) => r.id === 'social');
      return json(row || { id: 'social', season: 0, startedAt: null });
    }
    if (req.method === 'PUT') {
      const season = Number((await readJson(req, 1024)).season);
      if (!Number.isInteger(season) || season < 0 || season > 50) throw new HttpError('Temporada inválida.');
      const row = { id: 'social', season, startedAt: new Date().toISOString() };
      await updateCollection('settings', (list) => ({ list: [...list.filter((r) => r.id !== 'social'), row], result: row }));
      return json(row);
    }
    return error('Método no permitido.', 405);
  }
  switch (req.method) {
    case 'GET':
      return json(await readContact());

    case 'PUT': {
      requireAuth(req);
      const data = validateContact(await readJson(req));
      const contact = { id: 'contact', ...data, updatedAt: new Date().toISOString() };
      await updateCollection('settings', (list) => ({ list: [contact, ...list.filter((r) => r.id !== 'contact')], result: contact }));
      return json(data);
    }

    default:
      return error('Método no permitido.', 405);
  }
});
