// registrar — archivo único listo para pegar en Supabase > Edge Functions
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
export const db = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
export const CORS = {
  "Access-Control-Allow-Origin": Deno.env.get("BOOK_ORIGIN") ?? "*",
  "Access-Control-Allow-Headers": "content-type, x-admin-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
export const json = (o: unknown, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "content-type": "application/json" } });
export const log = (evento: string, detalle: unknown) =>
  db().from("registro").insert({ evento, detalle }).then(() => {}, () => {});

/** Crea (o recupera) al comprador. Devuelve su link personal. Idempotente por pago_id. */
export async function otorgar(p: { email: string; origen: string; pago_id?: string; monto?: number; moneda?: string; regalo_de?: string; nota?: string }) {
  const email = p.email.trim().toLowerCase();
  const c = db();
  if (p.pago_id) {
    const { data } = await c.from("compradores").select("*").eq("pago_id", p.pago_id).maybeSingle();
    if (data) return { comprador: data, nuevo: false };
  }
  const { data: ya } = await c.from("compradores").select("*").eq("email", email).maybeSingle();
  if (ya) { await c.from("compradores").update({ activo: true }).eq("id", ya.id); return { comprador: { ...ya, activo: true }, nuevo: false }; }
  const { data, error } = await c.from("compradores").insert({ email, origen: p.origen, pago_id: p.pago_id, monto: p.monto, moneda: p.moneda, regalo_de: p.regalo_de, nota: p.nota }).select().single();
  if (error) throw error;
  await log("otorgado", { email, origen: p.origen, pago_id: p.pago_id });
  return { comprador: data, nuevo: true };
}
export const linkDe = (token: string) => `${Deno.env.get("BOOK_URL")}?k=${token}`;

/** Envía el link por mail (Resend). Requiere RESEND_API_KEY y un remitente verificado. */
export async function enviarLink(email: string, token: string) {
  const key = Deno.env.get("RESEND_API_KEY"); if (!key) { await log("sin_mail", { email }); return false; }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: Deno.env.get("MAIL_FROM"), to: [email], reply_to: "notasparaelalma67@gmail.com",
      subject: "Tu libro: Encuentros para el Alma con Lily",
      html: `<p>¡Gracias por tu compra!</p><p>Este es tu acceso personal al libro:</p><p><a href="${linkDe(token)}">Abrir Encuentros para el Alma con Lily</a></p>
<p><b>Importante:</b> el acceso es personal, no transferible y funciona en hasta 2 dispositivos. No compartas este link.</p><p>Si tenés algún problema escribinos a notasparaelalma67@gmail.com</p>`,
    }),
  });
  await log(r.ok ? "mail_ok" : "mail_error", { email, status: r.status });
  return r.ok;
}

// Guarda la encuesta de próximos libros y los comentarios de lectores.
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  try {
    const b = await req.json(); const c = db();
    let comprador_id: string | null = null;
    if (b.k) { const { data } = await c.from("compradores").select("id").eq("token", b.k).eq("activo", true).maybeSingle(); comprador_id = data?.id ?? null; }
    if (!comprador_id) return json({ ok: false, error: "invalido" }, 403);
    const limpio = (s: unknown, n: number) => String(s ?? "").trim().slice(0, n);
    if (b.tipo === "encuesta") {
      await c.from("encuestas").delete().eq("comprador_id", comprador_id);  // 1 voto por comprador (puede cambiarlo)
      const { error } = await c.from("encuestas").insert({ comprador_id, sel: Number.isInteger(b.sel) ? b.sel : null, otra: limpio(b.otra, 300), news: !!b.news });
      if (error) { await log("error_encuesta", String(error.message)); return json({ ok: false, error: "guardar" }, 500); }
    } else if (b.tipo === "opinion") {
      const texto = limpio(b.texto, 1500); if (texto.length < 3) return json({ ok: false, error: "vacio" }, 400);
      const { error } = await c.from("opiniones").insert({ comprador_id, nombre: limpio(b.nombre, 40), texto, publicar: !!b.publicar });
      if (error) { await log("error_opinion", String(error.message)); return json({ ok: false, error: "guardar" }, 500); }
    } else return json({ ok: false }, 400);
    return json({ ok: true });
  } catch (e) { await log("error_registrar", String(e)); return json({ ok: false }, 500); }
});
