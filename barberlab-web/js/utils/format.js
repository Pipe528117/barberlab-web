export function formatCOP(value) {
  const n = Number(value) || 0;
  return "$" + n.toLocaleString("es-CO") + " COP";
}

export function formatTime12(hhmm) {
  if (!hhmm) return "";
  const [h, m] = String(hhmm).slice(0, 5).split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = ((h + 11) % 12) + 1;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

export function formatIsoTimeBogota(isoString) {
  return new Intl.DateTimeFormat("es-CO", {
    timeZone: "America/Bogota",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(isoString));
}

export function formatIsoDateBogota(isoString) {
  return new Intl.DateTimeFormat("es-CO", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(isoString));
}

export function nextValidDateISO() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  if (d.getDay() === 0) d.setDate(d.getDate() + 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export const ESTADO_META = {
  disponible: { label: "Disponible", dot: "bg-emerald-400", text: "text-emerald-300", border: "border-emerald-500/40 bg-emerald-500/10" },
  ocupado: { label: "Ocupado", dot: "bg-amber-400", text: "text-amber-300", border: "border-amber-500/40 bg-amber-500/10" },
  en_almuerzo: { label: "En almuerzo", dot: "bg-orange-400", text: "text-orange-300", border: "border-orange-500/40 bg-orange-500/10" },
  en_descanso: { label: "En descanso", dot: "bg-sky-400", text: "text-sky-300", border: "border-sky-500/40 bg-sky-500/10" },
  ausente: { label: "Ausente", dot: "bg-rose-400", text: "text-rose-300", border: "border-rose-500/40 bg-rose-500/10" },
  fuera_de_turno: { label: "Fuera de turno", dot: "bg-slate-400", text: "text-slate-300", border: "border-slate-600/40 bg-slate-700/20" },
};

export const MOTIVO_LABELS = {
  cambio_de_horario: "Cambio de horario",
  emergencia_personal: "Emergencia personal",
  no_puede_asistir: "No puedo asistir",
  error_al_agendar: "Error al agendar",
  encontro_otra_opcion: "Encontré otra opción",
  precio: "Precio",
  otro: "Otro motivo",
};
