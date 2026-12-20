import { supabase, IS_SUPABASE_CONFIGURED } from "../config/supabase.js";

export const BARBERO_ESTADOS = [
  { key: "disponible", label: "Disponible", dot: "bg-emerald-400", border: "border-emerald-500/50", text: "text-emerald-300" },
  { key: "ocupado", label: "Ocupado", dot: "bg-amber-400", border: "border-amber-500/50", text: "text-amber-300" },
  { key: "almuerzo", label: "En almuerzo", dot: "bg-sky-400", border: "border-sky-500/50", text: "text-sky-300" },
  { key: "fuera_de_turno", label: "Fuera de turno", dot: "bg-slate-500", border: "border-slate-600", text: "text-slate-300" },
];

export const DIAS_SEMANA = [
  "Domingo",
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
];

export function showToast(msg) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add("hidden"), 3500);
}

export function getBogotaTodayISO() {
  const d = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Bogota" }));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export async function requireBarberoSession() {
  if (!IS_SUPABASE_CONFIGURED || !supabase) {
    showToast("Configura tu llave pública en js/config/supabase.js");
    return null;
  }

  const { data: sessionData } = await supabase.auth.getSession();
  const user = sessionData?.session?.user;
  if (!user) {
    window.location.href = "../../index.html";
    return null;
  }

  const { data: perfil } = await supabase
    .from("perfiles")
    .select("id, nombre_completo, correo, rol")
    .eq("id", user.id)
    .maybeSingle();

  if (!perfil || !["barbero", "admin"].includes(perfil.rol)) {
    alert("Esta sección es exclusiva para barberos y administradores.");
    window.location.href = "../../index.html";
    return null;
  }

  // Buscar el registro del barbero vinculado al perfil
  let { data: barbero } = await supabase
    .from("barberos")
    .select("*")
    .eq("perfil_id", user.id)
    .maybeSingle();

  // Si es admin y aún no tiene perfil_id vinculado, usar el primero activo como vista por defecto
  if (!barbero && perfil.rol === "admin") {
    const { data: firstB } = await supabase
      .from("barberos")
      .select("*")
      .eq("activo", true)
      .order("id")
      .limit(1)
      .maybeSingle();
    barbero = firstB;
  }

  const nameEl = document.getElementById("staff-name");
  if (nameEl) nameEl.textContent = barbero?.nombre_publico || perfil.nombre_completo;

  const logoutBtn = document.getElementById("btn-staff-logout");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      await supabase.auth.signOut();
      window.location.href = "../../index.html";
    });
  }

  return { user, perfil, barbero };
}
