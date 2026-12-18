/*
 * LA BARBER — Configuración de conexión
 *
 * Completá estos dos valores con los datos de tu proyecto de Supabase
 * (Project Settings → API). La "anon public key" es pública por diseño:
 * la seguridad la dan las reglas de la base de datos (supabase/schema.sql).
 *
 * Mientras estén vacíos, la página funciona en MODO DEMO: los turnos se
 * guardan solo en este navegador, útil para probar el diseño.
 */
window.LA_BARBER_CONFIG = {
  SUPABASE_URL: "https://vxxrshvoysbyjipawnlh.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_2ieKYkU_dzJb9_Tw0bpR5A_vdQPq7iK",

  // Datos para transferir la seña (se muestran al reservar).
  // Para no pedir seña, dejá ALIAS vacío: "".
  SENA: {
    ALIAS: "Labarber.96",
    TITULAR: "Leandro Agustín Cuello",
    ENTIDAD: "Mercado Pago",
    PORCENTAJE: 40, // % del total de los servicios elegidos (redondeado a $100)
  },

  // Aviso de puntualidad que aparece junto a los horarios.
  LLEGADA_ANTES: "10 a 15 minutos",
  TOLERANCIA_MIN: 10,
};
