// GET    /api/coupons?code=XXX -> { code, percent } si el cupón sirve (público, para el carrito)
// GET    /api/coupons          -> todos los cupones (admin)
// POST   /api/coupons          -> crea uno: { code, percent, maxUses } (admin)
// PUT    /api/coupons?id=ID    -> cambia %, usos, días, categorías o lo activa/pausa (admin)
// DELETE /api/coupons?id=ID    -> lo borra (admin)
// Cada pedido que se envía con el cupón gasta un uso (lo cuenta /api/orders).
import { randomUUID } from 'node:crypto';
import { error, handle, HttpError, idParam, json, readJson, requireAuth } from '../lib/http.js';
import { readCollection, updateCollection } from '../lib/store.js';
import { couponSubIds, findUsableCoupon, validateCoupon } from '../lib/validate.js';

export default handle(async (req) => {
  const lookup = req.method === 'GET' && new URL(req.url).searchParams.get('code');
  if (lookup !== null && lookup !== false) {
    const c = findUsableCoupon(await readCollection('coupons'), lookup);
    if (!c) throw new HttpError('Ese cupón no existe o ya no tiene usos disponibles.', 404);
    const [subs, cats] = await Promise.all([readCollection('subcategories'), readCollection('categories')]);
    const categories = (c.categoryIds || []).map((id) => cats.find((x) => x.id === id)?.name).filter(Boolean);
    return json({ code: c.code, percent: c.percent, subIds: couponSubIds(c, subs), categories, expiresAt: c.expiresAt || null });
  }
  requireAuth(req);
  switch (req.method) {
    case 'GET':
      return json((await readCollection('coupons')).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))));

    case 'POST': {
      const data = validateCoupon(await readJson(req, 4096));
      const now = new Date().toISOString();
      const coupon = await updateCollection('coupons', (list) => {
        if (list.some((c) => c.code === data.code)) throw new HttpError(`Ya existe un cupón ${data.code}.`, 409);
        if (list.length >= 500) throw new HttpError('Se alcanzó el máximo de cupones: borrá alguno viejo.', 409);
        const c = { id: `coupon-${randomUUID()}`, ...data, active: data.active ?? true, uses: 0, createdAt: now, updatedAt: now };
        return { list: [c, ...list], result: c };
      });
      return json(coupon, 201);
    }

    case 'PUT': {
      const id = idParam(req);
      const data = validateCoupon(await readJson(req, 4096), { partial: true });
      delete data.code; // la palabra clave no se cambia: se crea otro cupón
      const coupon = await updateCollection('coupons', (list) => {
        const i = list.findIndex((c) => c.id === id);
        if (i === -1) throw new HttpError('Cupón no encontrado.', 404);
        list[i] = { ...list[i], ...data, updatedAt: new Date().toISOString() };
        return { list, result: list[i] };
      });
      return json(coupon);
    }

    case 'DELETE': {
      const id = idParam(req);
      await updateCollection('coupons', (list) => {
        if (!list.some((c) => c.id === id)) throw new HttpError('Cupón no encontrado.', 404);
        return { list: list.filter((c) => c.id !== id), result: null };
      });
      return json({ ok: true });
    }

    default:
      return error('Método no permitido.', 405);
  }
});

