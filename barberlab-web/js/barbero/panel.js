import { supabase } from "../config/supabase.js";
import { formatCOP, formatIsoTimeBogota } from "../utils/format.js";
import { BARBERO_ESTADOS, getBogotaTodayISO, requireBarberoSession, showToast } from "./common.js";

let currentBarbero = null;
let currentCitas = [];

const ESTADO_CITA_BADGE = {
  pendiente: "bg-amber-500/15 border-amber-400/50 text-amber-300",
  confirmada: "bg-emerald-500/15 border-emerald-400/50 text-emerald-300",
  en_atencion: "bg-sky-500/15 border-sky-400/50 text-sky-300",
  completada: "bg-blue-500/15 border-blue-400/50 text-blue-300",
  cancelada: "bg-rose-500/15 border-rose-400/50 text-rose-300",
  no_asistio: "bg-slate-700/50 border-slate-500 text-slate-300",
};

function renderStatusButtons() {
  const wrap = document.getElementById("status-buttons");
  wrap.innerHTML = BARBERO_ESTADOS.map((st) => {
    const active = currentBarbero?.estado_actual === st.key;
    return `
      <button type="button" data-status="${st.key}" class="rounded-xl p-3.5 border text-left flex items-center gap-2.5 transition-all ${
        active
          ? `${st.border} bg-slate-900 shadow-lg ring-1 ring-blue-500/40`
          : "border-slate-800 bg-[#070A10] hover:border-slate-600"
      }">
        <span class="w-2.5 h-2.5 rounded-full ${st.dot} shrink-0"></span>
        <span class="text-sm font-bold ${active ? "text-white" : "text-slate-300"}">${st.label}</span>
      </button>`;
  }).join("");

  wrap.querySelectorAll("[data-status]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const nextStatus = btn.dataset.status;
      const { error } = await supabase
        .from("barberos")
        .update({ estado_actual: nextStatus, estado_actualizado_en: new Date().toISOString() })
        .eq("id", currentBarbero.id);
      if (error) {
        showToast("Error cambiando estado: " + error.message);
        return;
      }
      currentBarbero.estado_actual = nextStatus;
      renderStatusButtons();
      showToast("Estado actualizado en vivo.");
    });
  });
}

async function loadAgenda() {
  if (!currentBarbero) return;
  const dateVal = document.getElementById("agenda-date").value;
  const startIso = `${dateVal}T00:00:00-05:00`;
  const endIso = `${dateVal}T23:59:59-05:00`;

  const list = document.getElementById("agenda-list");
  list.innerHTML = `<div class="text-sm text-slate-400 py-4">Cargando citas...</div>`;

  const { data, error } = await supabase
    .from("citas")
    .select(`
      id, codigo_reserva, inicio, fin, estado, precio_acordado_cop, notas_cliente, servicio_id, cliente_id,
      perfiles!citas_cliente_id_fkey(nombre_completo, correo),
      servicios(nombre, duracion_minutos)
    `)
    .eq("barbero_id", currentBarbero.id)
    .gte("inicio", startIso)
    .lte("inicio", endIso)
    .order("inicio", { ascending: true });

  if (error) {
    list.innerHTML = `<div class="text-sm text-rose-400 py-4">${error.message}</div>`;
    return;
  }

  currentCitas = data || [];
  document.getElementById("kpi-total").textContent = String(currentCitas.length);
  document.getElementById("kpi-pendientes").textContent = String(currentCitas.filter((c) => c.estado === "pendiente").length);
  document.getElementById("kpi-confirmadas").textContent = String(currentCitas.filter((c) => c.estado === "confirmada").length);
  document.getElementById("kpi-completadas").textContent = String(currentCitas.filter((c) => c.estado === "completada").length);

  if (currentCitas.length === 0) {
    list.innerHTML = `<div class="rounded-2xl bg-[#0B0F17] border border-slate-800 p-8 text-center text-sm text-slate-400">No hay citas agendadas para esta fecha.</div>`;
    return;
  }

  list.innerHTML = currentCitas
    .map((c) => {
      const perfil = Array.isArray(c.perfiles) ? c.perfiles[0] : c.perfiles;
      const srv = Array.isArray(c.servicios) ? c.servicios[0] : c.servicios;
      const badgeCls = ESTADO_CITA_BADGE[c.estado] || ESTADO_CITA_BADGE.pendiente;
      const canStart = ["pendiente", "confirmada"].includes(c.estado);
      const canFinish = ["pendiente", "confirmada", "en_atencion"].includes(c.estado);
      const canNoShow = ["pendiente", "confirmada"].includes(c.estado);

      return `
        <article class="rounded-2xl bg-[#0B0F17] border border-blue-500/25 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div class="space-y-1.5">
            <div class="flex items-center gap-2.5 flex-wrap">
              <span class="text-sm font-black text-[#0D7CFF]">${formatIsoTimeBogota(c.inicio)} – ${formatIsoTimeBogota(c.fin)}</span>
              <span class="text-xs font-bold text-slate-400">${c.codigo_reserva || "#" + c.id}</span>
              <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${badgeCls}">${c.estado.replace("_", " ")}</span>
            </div>
            <div class="text-base font-bold text-white">${srv?.nombre || "Servicio"} — <span class="text-[#38BDF8]">${formatCOP(c.precio_acordado_cop)}</span></div>
            <div class="text-xs text-slate-300">Cliente: <strong class="text-white">${perfil?.nombre_completo || "Cliente walk-in"}</strong>${perfil?.correo ? ` (${perfil.correo})` : ""}</div>
            ${c.notas_cliente ? `<div class="text-xs text-amber-300">Nota: ${c.notas_cliente}</div>` : ""}
          </div>

          <div class="flex items-center gap-2 flex-wrap shrink-0">
            ${canStart ? `<button type="button" data-action="en_atencion" data-id="${c.id}" class="px-3.5 py-2 rounded-full bg-sky-600 hover:bg-sky-500 text-xs font-bold text-white transition-colors">▶ Iniciar turno</button>` : ""}
            ${canFinish ? `<button type="button" data-action="completada" data-id="${c.id}" class="px-3.5 py-2 rounded-full bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white transition-colors">✅ Finalizar</button>` : ""}
            ${canNoShow ? `<button type="button" data-action="no_asistio" data-id="${c.id}" class="px-3.5 py-2 rounded-full border border-rose-500/50 text-rose-300 hover:bg-rose-600 hover:text-white text-xs font-bold transition-colors">🚫 No asistió</button>` : ""}
          </div>
        </article>`;
    })
    .join("");

  list.querySelectorAll("[data-action]").forEach((btn) => {
    btn.addEventListener("click", () => handleAppointmentAction(Number(btn.dataset.id), btn.dataset.action));
  });
}

async function handleAppointmentAction(citaId, nextState) {
  const cita = currentCitas.find((c) => c.id === citaId);
  if (!cita) return;

  const { error } = await supabase
    .from("citas")
    .update({ estado: nextState, actualizado_en: new Date().toISOString() })
    .eq("id", citaId);

  if (error) {
    showToast("Error: " + error.message);
    return;
  }

  // Si se finaliza el turno, registrar en cortes_realizados
  if (nextState === "completada") {
    const srv = Array.isArray(cita.servicios) ? cita.servicios[0] : cita.servicios;
    await supabase.from("cortes_realizados").upsert(
      {
        cita_id: cita.id,
        barbero_id: currentBarbero.id,
        cliente_id: cita.cliente_id || null,
        servicio_id: cita.servicio_id || null,
        nombre_corte: srv?.nombre || "Corte",
        precio_cobrado_cop: cita.precio_acordado_cop,
        duracion_real_min: srv?.duracion_minutos || 30,
        notas_tecnicas: cita.notas_cliente || null,
      },
      { onConflict: "cita_id" }
    );
  }

  showToast(`Cita actualizada a "${nextState.replace("_", " ")}".`);
  await loadAgenda();
}

async function init() {
  const session = await requireBarberoSession();
  if (!session || !session.barbero) return;
  currentBarbero = session.barbero;

  document.getElementById("agenda-date").value = getBogotaTodayISO();
  document.getElementById("agenda-date").addEventListener("change", loadAgenda);
  document.getElementById("btn-refresh-agenda").addEventListener("click", loadAgenda);

  renderStatusButtons();
  await loadAgenda();

  supabase
    .channel("barbero-panel-live")
    .on("postgres_changes", { event: "*", schema: "public", table: "citas" }, loadAgenda)
    .subscribe();

  if (window.lucide) window.lucide.createIcons();
}

init();
