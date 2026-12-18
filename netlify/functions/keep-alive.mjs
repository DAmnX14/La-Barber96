/*
 * LA BARBER — Mantener activa la base de datos
 *
 * Supabase pausa los proyectos gratuitos después de una semana sin uso.
 * Esta función programada de Netlify hace una consulta liviana a la base
 * todos los días, así el proyecto nunca queda inactivo.
 *
 * Usa la clave pública (la misma de js/config.js): solo lee la lista de
 * servicios, que ya es pública.
 */
const SUPABASE_URL = process.env.SUPABASE_URL || "https://vxxrshvoysbyjipawnlh.supabase.co";
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || "sb_publishable_2ieKYkU_dzJb9_Tw0bpR5A_vdQPq7iK";

export default async () => {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/services?select=name&limit=1`, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
  });
  const body = await res.text();
  console.log(`keep-alive: ${res.status} ${body.slice(0, 120)}`);
  return new Response(`keep-alive: ${res.status}`, { status: res.ok ? 200 : 502 });
};

// Todos los días a las 12:00 UTC (09:00 en Argentina).
export const config = { schedule: "0 12 * * *" };
