// Configuración de Supabase para BARBERLAB
// Pega aquí tu llave pública (anon o publishable) desde:
// Supabase → Conectar → App Frameworks (o Configuración → API)
// ¡NUNCA pongas aquí la llave service_role!

export const SUPABASE_URL = "https://jvjhbauuvfdgbzxmpqmp.supabase.co";
export const SUPABASE_ANON_KEY = "sb_publishable_AW-iBGPhv_KcJVWeyaUDZg_sgEnVIdO";

export const IS_SUPABASE_CONFIGURED =
  Boolean(SUPABASE_ANON_KEY) &&
  !SUPABASE_ANON_KEY.includes("PEGA_AQUI");

export const supabase =
  IS_SUPABASE_CONFIGURED && window.supabase
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
    : null;
