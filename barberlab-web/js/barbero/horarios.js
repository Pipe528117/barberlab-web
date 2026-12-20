import { supabase } from "../config/supabase.js";
import { DIAS_SEMANA, requireBarberoSession, showToast } from "./common.js";

let currentBarbero = null;

function toHHMM(val, fallback = "") {
  if (!val) return fallback;
  return String(val).slice(0, 5);
}

async function loadHorarios() {
  const grid = document.getElementById("horarios-grid");
  const { data, error } = await supabase
    .from("horarios_barbero")
    .select("*")
    .eq("barbero_id", currentBarbero.id)
    .order("dia_semana");

  if (error) {
    grid.innerHTML = `<div class="text-sm text-rose-400">${error.message}</div>`;
    return;
  }

  const byDay = new Map((data || []).map((r) => [r.dia_semana, r]));

  grid.innerHTML = DIAS_SEMANA.map((nombre, dia) => {
    const row = byDay.get(dia) || {
      dia_semana: dia,
      trabaja: dia !== 0,
      hora_inicio: "09:00",
      hora_fin: dia === 5 ? "21:00" : "20:00",
      almuerzo_inicio: dia === 0 ? "" : "13:00",
      almuerzo_fin: dia === 0 ? "" : "14:00",
    };

    return `
      <div data-dia="${dia}" class="rounded-2xl bg-[#0B0F17] border border-slate-800 p-4 grid grid-cols-1 md:grid-cols-12 items-center gap-3">
        <div class="md:col-span-3 flex items-center gap-3">
          <input type="checkbox" class="chk-trabaja accent-[#0D7CFF] w-4 h-4" ${row.trabaja ? "checked" : ""} />
          <span class="text-sm font-bold text-white">${nombre}</span>
        </div>
        <div class="md:col-span-4 flex items-center gap-2 text-xs">
          <span class="text-slate-400 w-12 shrink-0">Turno:</span>
          <input type="time" class="inp-inicio flex-1 rounded-lg bg-[#05080E] border border-slate-700 px-2 py-1.5 text-white" value="${toHHMM(row.hora_inicio, "09:00")}" />
          <span class="text-slate-500">–</span>
          <input type="time" class="inp-fin flex-1 rounded-lg bg-[#05080E] border border-slate-700 px-2 py-1.5 text-white" value="${toHHMM(row.hora_fin, "20:00")}" />
        </div>
        <div class="md:col-span-5 flex items-center gap-2 text-xs">
          <span class="text-slate-400 w-16 shrink-0">Almuerzo:</span>
          <input type="time" class="inp-alm-ini flex-1 rounded-lg bg-[#05080E] border border-slate-700 px-2 py-1.5 text-white" value="${toHHMM(row.almuerzo_inicio, "")}" />
          <span class="text-slate-500">–</span>
          <input type="time" class="inp-alm-fin flex-1 rounded-lg bg-[#05080E] border border-slate-700 px-2 py-1.5 text-white" value="${toHHMM(row.almuerzo_fin, "")}" />
        </div>
      </div>`;
  }).join("");
}

async function saveHorarios() {
  const rows = [...document.querySelectorAll("[data-dia]")].map((el) => {
    const dia = Number(el.dataset.dia);
    const trabaja = el.querySelector(".chk-trabaja").checked;
    const hIni = el.querySelector(".inp-inicio").value || null;
    const hFin = el.querySelector(".inp-fin").value || null;
    const aIni = el.querySelector(".inp-alm-ini").value || null;
    const aFin = el.querySelector(".inp-alm-fin").value || null;

    return {
      barbero_id: currentBarbero.id,
      dia_semana: dia,
      trabaja,
      hora_inicio: trabaja ? hIni : null,
      hora_fin: trabaja ? hFin : null,
      almuerzo_inicio: trabaja && aIni && aFin ? aIni : null,
      almuerzo_fin: trabaja && aIni && aFin ? aFin : null,
      actualizado_en: new Date().toISOString(),
    };
  });

  const { error } = await supabase
    .from("horarios_barbero")
    .upsert(rows, { onConflict: "barbero_id,dia_semana" });

  if (error) {
    showToast("Error al guardar horarios: " + error.message);
    return;
  }

  showToast("Horarios y almuerzo actualizados.");
}

async function init() {
  const session = await requireBarberoSession();
  if (!session || !session.barbero) return;
  currentBarbero = session.barbero;

  document.getElementById("btn-save-horarios").addEventListener("click", saveHorarios);
  await loadHorarios();
  if (window.lucide) window.lucide.createIcons();
}

init();
