// Botón de arrepentimiento (Res. 424/2020 de Comercio Interior): la persona pide cancelar su compra.
// POST /api/revocations          -> lo manda el formulario de /arrepentimiento (público). Responde una página
//                                   con el número de trámite (o JSON si se pide con fetch).
// GET  /api/revocations          -> lista de pedidos de arrepentimiento (admin)
// PUT  /api/revocations?id=ID    -> { status: 'pendiente' | 'resuelto' } (admin)
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { error, handle, HttpError, idParam, json, readJson, requireAuth } from '../lib/http.js';
import { readCollection, readContact, updateCollection } from '../lib/store.js';
import { sendPush } from '../lib/push.js';
import { formatWhatsapp, normalizeWhatsapp } from '../../src/shared/phone.js';

const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_KEEP = 2000;
const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const visitorHash = (ip) => createHash('sha256').update(`unica-arrepentimiento:${ip || ''}`).digest('hex').slice(0, 16);

/** Página simple de respuesta para el formulario (sin JavaScript). */
function page(title, body, status = 200) {
  const html = `<!DOCTYPE html><html lang="es-AR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)} | ÚNICA Lencería</title>
<style>body{font:16px/1.6 system-ui,sans-serif;margin:0;background:#fdf2f8;color:#1e293b}main{max-width:560px;margin:40px auto;padding:28px;background:#fff;border-radius:20px;border:1px solid #fbcfe8}
h1{font-size:1.4rem;color:#831843;margin-top:0}.code{font-size:1.8rem;font-weight:800;letter-spacing:.08em;color:#be185d;background:#fdf2f8;padding:10px 16px;border-radius:12px;display:inline-block}
a{color:#be185d;font-weight:700}</style></head><body><main>${body}<p><a href="/">Volver a la tienda</a></p></main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

async function readBody(req) {
  const type = req.headers.get('content-type') || '';
  if (type.includes('application/json')) return { data: await readJson(req, 8192), asJson: true };
  const text = await req.text();
  if (text.length > 8192) throw new HttpError('El formulario es demasiado largo.', 413);
  return { data: Object.fromEntries(new URLSearchParams(text)), asJson: false };
}

export default handle(async (req, context) => {
  switch (req.method) {
    case 'POST': {
      const { data, asJson } = await readBody(req);
      try {
        if (data.website) throw new HttpError('Solicitud inválida.'); // campo trampa para robots
        const name = clean(data.name, 80);
        if (name.length < 2) throw new HttpError('Completá tu nombre.');
        const phone = normalizeWhatsapp(clean(data.phone, 30));
        if (!phone) throw new HttpError('Revisá tu WhatsApp: escribilo con código de área, sin 0 ni 15 (ej. 341 555-1234).');
        const orderCode = clean(data.orderCode, 20).toUpperCase();
        const detail = clean(data.detail, 500);
        const visitor = visitorHash(context?.ip);
        const now = new Date().toISOString();
        const item = await updateCollection('revocations', (list) => {
          const recent = list.filter((r) => r.visitor === visitor && Date.now() - Date.parse(r.createdAt) < 60 * 60 * 1000).length;
          if (recent >= 5) throw new HttpError('Ya recibimos varias solicitudes desde esta conexión. Escribinos por WhatsApp.', 429);
          const used = new Set(list.map((r) => r.code));
          let code;
          do code = `ARR-${Array.from({ length: 6 }, () => CHARS[randomInt(CHARS.length)]).join('')}`;
          while (used.has(code));
          const r = { id: `rev-${randomUUID()}`, code, name, phone: formatWhatsapp(phone), orderCode, detail, status: 'pendiente', visitor, createdAt: now };
          return { list: [r, ...list].slice(0, MAX_KEEP), result: r };
        });
        const notice = sendPush({
          title: `Pedido de arrepentimiento ${item.code}`,
          body: `${item.name}${item.orderCode ? ` · pedido ${item.orderCode}` : ''} · ${item.phone}`,
          url: '/admin/#pedidos',
          tag: item.id,
        }).catch(() => {});
        if (typeof context?.waitUntil === 'function') context.waitUntil(notice);
        else await Promise.race([notice, new Promise((r) => setTimeout(r, 3000))]);
        if (asJson) return json({ ok: true, code: item.code }, 201);
        const contact = await readContact();
        return page(
          'Recibimos tu solicitud',
          `<h1>Recibimos tu solicitud de arrepentimiento</h1>
<p>Tu número de trámite es:</p><p class="code">${esc(item.code)}</p>
<p>Guardalo: te sirve para cualquier consulta. Te vamos a contactar por WhatsApp para coordinar la devolución. Tenés derecho a cancelar la compra dentro de los 10 días corridos desde que la recibiste, sin costo para vos.</p>
<p>Si querés adelantarte, escribinos al WhatsApp <a href="https://wa.me/${esc(contact.whatsappNumber)}?text=${encodeURIComponent(`Hola, hice el trámite de arrepentimiento ${item.code}`)}">${esc(contact.whatsappDisplay)}</a>.</p>`,
          201
        );
      } catch (err) {
        if (asJson || !(err instanceof HttpError)) throw err;
        return page('Falta un dato', `<h1>No se pudo enviar</h1><p>${esc(err.message)}</p><p><a href="/arrepentimiento">Volver al formulario</a></p>`, err.status || 400);
      }
    }

    case 'GET': {
      requireAuth(req);
      const list = await readCollection('revocations');
      return json(list.map(({ visitor, ...r }) => r));
    }

    case 'PUT': {
      requireAuth(req);
      const id = idParam(req);
      const { status } = await readJson(req, 1024);
      if (!['pendiente', 'resuelto'].includes(status)) throw new HttpError('Estado inválido.');
      const item = await updateCollection('revocations', (list) => {
        const i = list.findIndex((r) => r.id === id);
        if (i === -1) throw new HttpError('Solicitud no encontrada.', 404);
        list[i] = { ...list[i], status, statusAt: new Date().toISOString() };
        return { list, result: list[i] };
      });
      const { visitor, ...rest } = item;
      return json(rest);
    }

    default:
      return error('Método no permitido.', 405);
  }
});
