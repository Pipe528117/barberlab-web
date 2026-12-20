import { supabase } from "../config/supabase.js";
import { formatCOP, formatIsoDateBogota } from "../utils/format.js";
import { requireBarberoSession, showToast } from "./common.js";

let currentBarbero = null;

async function loadCortes() {
  const list = document.getElementById("cortes-list");
  list.innerHTML = `<div class="col-span-full text-sm text-slate-400">Cargando historial...</div>`;

  const { data, error } = await supabase
    .from("cortes_realizados")
    .select("*")
    .eq("barbero_id", currentBarbero.id)
    .order("realizado_en", { ascending: false })
    .limit(60);

  if (error) {
    list.innerHTML = `<div class="col-span-full text-sm text-rose-400">${error.message}</div>`;
    return;
  }

  const rows = data || [];
  const totalIngresos = rows.reduce((sum, r) => sum + Number(r.precio_cobrado_cop || 0), 0);
  const promedio = rows.length > 0 ? Math.round(totalIngresos / rows.length) : 0;

  document.getElementById("kpi-cortes-total").textContent = String(rows.length);
  document.getElementById("kpi-cortes-ingresos").textContent = formatCOP(totalIngresos);
  document.getElementById("kpi-cortes-promedio").textContent = formatCOP(promedio);

  if (rows.length === 0) {
    list.innerHTML = `<div class="col-span-full rounded-2xl bg-[#0B0F17] border border-slate-800 p-8 text-center text-sm text-slate-400">Aún no tienes cortes registrados.</div>`;
    return;
  }

  list.innerHTML = rows
    .map(
      (r) => `
      <article class="rounded-xl bg-[#0B0F17] border border-blue-500/25 p-5 space-y-2">
        <div class="flex items-start justify-between gap-2">
          <h3 class="text-base font-bold text-white">${r.nombre_corte}</h3>
          <span class="text-sm font-extrabold text-[#0D7CFF]">${formatCOP(r.precio_cobrado_cop)}</span>
        </div>
        <div class="text-xs text-slate-400">${formatIsoDateBogota(r.realizado_en)} · ${r.duracion_real_min || 30} min</div>
        ${r.notas_tecnicas ? `<p class="text-xs text-slate-300 bg-[#05080E] border border-slate-800 rounded-lg px-3 py-2">${r.notas_tecnicas}</p>` : ""}
      </article>`
    )
    .join("");
}

async function init() {
  const session = await requireBarberoSession();
  if (!session || !session.barbero) return;
  currentBarbero = session.barbero;

  document.getElementById("form-nuevo-corte").addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = {
      barbero_id: currentBarbero.id,
      nombre_corte: document.getElementById("corte-nombre").value.trim(),
      precio_cobrado_cop: Number(document.getElementById("corte-precio").value),
      duracion_real_min: Number(document.getElementById("corte-duracion").value) || 30,
      notas_tecnicas: document.getElementById("corte-notas").value.trim() || null,
      publicar_en_galeria: document.getElementById("corte-publicar").checked,
    };

    const { error } = await supabase.from("cortes_realizados").insert(payload);
    if (error) {
      showToast("Error al guardar: " + error.message);
      return;
    }

    e.target.reset();
    document.getElementById("corte-duracion").value = "30";
    showToast("Corte registrado correctamente.");
    await loadCortes();
  });

  await loadCortes();
  if (window.lucide) window.lucide.createIcons();
}

init();
