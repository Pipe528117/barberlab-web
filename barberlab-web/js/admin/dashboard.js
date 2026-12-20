import { supabase, IS_SUPABASE_CONFIGURED } from "../config/supabase.js";
import { ESTADO_META, formatCOP, formatIsoTimeBogota } from "../utils/format.js";

const BARBERO_ESTADOS = [
  { key: "disponible", label: "Disponible", dot: "bg-emerald-400" },
  { key: "ocupado", label: "Ocupado", dot: "bg-amber-400" },
  { key: "en_almuerzo", label: "Almuerzo", dot: "bg-orange-400" },
  { key: "en_descanso", label: "Descanso", dot: "bg-sky-400" },
  { key: "ausente", label: "Ausente", dot: "bg-rose-400" },
  { key: "fuera_de_turno", label: "Fuera", dot: "bg-slate-400" },
];

const CITA_BADGE = {
  pendiente: "bg-amber-500/15 border-amber-400/40 text-amber-300",
  confirmada: "bg-emerald-500/15 border-emerald-400/40 text-emerald-300",
  en_atencion: "bg-blue-500/20 border-blue-400/50 text-blue-200",
  completada: "bg-sky-500/15 border-sky-400/40 text-sky-300",
  cancelada: "bg-rose-500/15 border-rose-400/40 text-rose-300",
  no_asistio: "bg-slate-700/50 border-slate-500 text-slate-300",
};

const CITA_LABEL = {
  pendiente: "Pendiente",
  confirmada: "Confirmada",
  en_atencion: "En atención",
  completada: "Finalizada",
  cancelada: "Cancelada",
  no_asistio: "No asistió",
};

const DIAS_SEMANA = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

const BARBER_PHOTOS = {
  "santiago-castellanos": "../../assets/img/barbero-santiago.jpg",
  "walcott-capera": "../../assets/img/barbero-walcott.jpg",
  "juan-tello": "../../assets/img/barbero-juan.jpg",
};

const DEFAULT_SERVICE_PHOTOS = {
  "corte clásico": "../../assets/img/corte-clasico.jpg",
  "corte clasico": "../../assets/img/corte-clasico.jpg",
  "corte + fade": "../../assets/img/corte-fade.jpg",
  "barba y perfilado": "../../assets/img/barba-perfilado.jpg",
  "combo completo": "../../assets/img/combo-completo.jpg",
};

const GOAL_CUTS_MONTH = 120;

const state = {
  admin: null,
  activeTab: "overview",
  chartMode: "days",
  search: "",
  selectedYearMonth: "",
  barberos: [],
  servicios: [],
  citasMes: [],
  agendaCitas: [],
  cortesMes: [],
  clientes: [],
  staffPerfiles: [],
  citasCountByClient: new Map(),
  horariosSitio: [],
  reportesError: [],
  politicas: null,
};

let overviewChart = null;
let analyticsBarberChart = null;
let analyticsServiceChart = null;

// -----------------------------------------------------------------------------
// Utilidades
// -----------------------------------------------------------------------------
function esc(v) {
  return String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function showToast(msg, isError = false) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.className = `fixed bottom-6 right-6 z-[90] px-4 py-3 rounded-xl text-sm font-semibold text-white shadow-2xl border ${
    isError ? "bg-rose-950/95 border-rose-500/60" : "bg-[#0F1623] border-blue-500/50"
  }`;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add("hidden"), 4000);
}

function getBogotaNow() {
  return new Date(new Date().toLocaleString("en-US", { timeZone: "America/Bogota" }));
}

function getBogotaTodayISO() {
  const d = getBogotaNow();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function getBogotaCurrentYearMonth() {
  return getBogotaTodayISO().slice(0, 7);
}

function getBogotaDateKey(iso) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(iso));
  return `${parts.find((p) => p.type === "year").value}-${parts.find((p) => p.type === "month").value}-${parts.find((p) => p.type === "day").value}`;
}

function formatDateTimeBogota(iso) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("es-CO", {
    timeZone: "America/Bogota",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}

function getMonthRangeISO(yearMonthStr) {
  const ym = yearMonthStr && /^\d{4}-\d{2}$/.test(yearMonthStr) ? yearMonthStr : getBogotaCurrentYearMonth();
  const [y, m] = ym.split("-").map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  const mm = String(m).padStart(2, "0");
  return {
    startDate: `${y}-${mm}-01`,
    endDate: `${y}-${mm}-${String(lastDay).padStart(2, "0")}`,
    startIso: `${y}-${mm}-01T00:00:00-05:00`,
    endIso: `${y}-${mm}-${String(lastDay).padStart(2, "0")}T23:59:59-05:00`,
    daysInMonth: lastDay,
    yearMonth: `${y}-${mm}`,
  };
}

function formatShortCOP(n) {
  const v = Number(n) || 0;
  return "$" + v.toLocaleString("es-CO", { maximumFractionDigits: 0 });
}

function getGreeting() {
  const h = getBogotaNow().getHours();
  if (h < 12) return "Buenos días";
  if (h < 18) return "Buenas tardes";
  return "Buenas noches";
}

function getServicePhoto(s) {
  if (s?.foto_url) return s.foto_url;
  return DEFAULT_SERVICE_PHOTOS[String(s?.nombre || "").trim().toLowerCase()] || "";
}

function openModal(id) {
  document.getElementById(id)?.classList.remove("hidden");
}

function closeModal(id) {
  document.getElementById(id)?.classList.add("hidden");
}

function matchesSearch(text) {
  if (!state.search) return true;
  return String(text ?? "").toLowerCase().includes(state.search);
}

const CITAS_SELECT = `
  id, codigo_reserva, barbero_id, servicio_id, cliente_id, inicio, fin, estado, precio_acordado_cop, notas_cliente,
  perfiles!citas_cliente_id_fkey(nombre_completo, correo),
  servicios(nombre, duracion_minutos),
  barberos(nombre_publico)
`;

// -----------------------------------------------------------------------------
// Sesión y permisos
// -----------------------------------------------------------------------------
async function requireAdmin() {
  if (!IS_SUPABASE_CONFIGURED || !supabase) {
    showToast("Configura tu llave pública en js/config/supabase.js", true);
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

  if (!perfil || perfil.rol !== "admin") {
    alert("Acceso restringido: solo administradores pueden entrar a Admin Studio.");
    window.location.href = perfil?.rol === "barbero" ? "../barbero/panel.html" : "../../index.html";
    return null;
  }

  return perfil;
}

// -----------------------------------------------------------------------------
// Carga global de datos desde Supabase (mes seleccionado + catálogos)
// -----------------------------------------------------------------------------
async function loadAllData() {
  const { startIso, endIso } = getMonthRangeISO(state.selectedYearMonth);

  const [barbersRes, servicesRes, citasRes, cortesRes, clientsRes, staffRes, allCitasMiniRes, hoursRes, polRes, errRes] = await Promise.all([
    supabase.from("barberos").select("*").order("id", { ascending: true }),
    supabase.from("servicios").select("*").order("id", { ascending: true }),
    supabase
      .from("citas")
      .select(CITAS_SELECT)
      .gte("inicio", startIso)
      .lte("inicio", endIso)
      .order("inicio", { ascending: true }),
    supabase
      .from("cortes_realizados")
      .select("id, cita_id, barbero_id, nombre_corte, precio_cobrado_cop, notas_tecnicas, realizado_en, barberos(nombre_publico)")
      .gte("realizado_en", startIso)
      .lte("realizado_en", endIso)
      .order("realizado_en", { ascending: false }),
    supabase
      .from("perfiles")
      .select("id, nombre_completo, correo, telefono, foto_url, rol, proveedor_auth, activo, creado_en, actualizado_en")
      .eq("rol", "cliente")
      .order("creado_en", { ascending: false }),
    supabase
      .from("perfiles")
      .select("id, nombre_completo, correo, telefono, rol, activo, creado_en")
      .in("rol", ["barbero", "admin"]),
    supabase.from("citas").select("cliente_id, estado"),
    supabase.from("horarios_sitio").select("*").order("dia_semana", { ascending: true }),
    supabase.from("politicas_cancelacion").select("*").eq("id", 1).maybeSingle(),
    supabase.from("reportes_error").select("*").order("creado_en", { ascending: false }).limit(200),
  ]);

  if (barbersRes.error) showToast("Error cargando barberos: " + barbersRes.error.message, true);
  if (citasRes.error) showToast("Error cargando citas: " + citasRes.error.message, true);

  state.barberos = barbersRes.data || [];
  state.servicios = servicesRes.data || [];
  state.citasMes = citasRes.data || [];
  state.cortesMes = cortesRes.data || [];
  state.clientes = clientsRes.data || [];
  state.staffPerfiles = staffRes.data || [];
  state.horariosSitio = hoursRes.data || [];
  state.politicas = polRes.data || null;
  state.reportesError = errRes?.error ? [] : (errRes?.data || []);

  // Conteo histórico total de citas por cliente (todos los meses y años)
  const counts = new Map();
  for (const c of allCitasMiniRes.data || []) {
    if (!c.cliente_id) continue;
    const prev = counts.get(c.cliente_id) || { total: 0, bad: 0 };
    prev.total++;
    if (["cancelada", "no_asistio"].includes(c.estado)) prev.bad++;
    counts.set(c.cliente_id, prev);
  }
  state.citasCountByClient = counts;

  populateBarberSelects();
  renderAll();
  await loadAgendaCitas();
}

// Consulta en vivo para Agenda y Turnos (soporta cualquier mes, año, rango o todas)
async function loadAgendaCitas() {
  const mode = document.getElementById("filter-mode")?.value || "day";
  const dateVal = document.getElementById("filter-date")?.value;
  const monthVal = document.getElementById("filter-month")?.value;
  const fromVal = document.getElementById("filter-from")?.value;
  const toVal = document.getElementById("filter-to")?.value;

  let query = supabase.from("citas").select(CITAS_SELECT).order("inicio", { ascending: mode !== "all" });

  if (mode === "day" && dateVal) {
    query = query.gte("inicio", `${dateVal}T00:00:00-05:00`).lte("inicio", `${dateVal}T23:59:59-05:00`);
  } else if (mode === "month" && monthVal) {
    const r = getMonthRangeISO(monthVal);
    query = query.gte("inicio", r.startIso).lte("inicio", r.endIso);
  } else if (mode === "range") {
    if (fromVal) query = query.gte("inicio", `${fromVal}T00:00:00-05:00`);
    if (toVal) query = query.lte("inicio", `${toVal}T23:59:59-05:00`);
  } else if (mode === "all") {
    query = query.limit(500);
  }

  const { data, error } = await query;
  if (error) {
    showToast("Error consultando agenda: " + error.message, true);
    state.agendaCitas = [];
  } else {
    state.agendaCitas = data || [];
  }
  renderAgenda();
}

function populateBarberSelects() {
  const filterBarber = document.getElementById("filter-barber");
  const filterCortes = document.getElementById("filter-cortes-barber");
  const resBarber = document.getElementById("res-barbero");

  const opts = state.barberos
    .map((b) => `<option value="${b.id}">${esc(b.nombre_publico)}${b.activo ? "" : " (Inactivo)"}</option>`)
    .join("");

  if (filterBarber) {
    const prev = filterBarber.value;
    filterBarber.innerHTML = `<option value="all">Todos los barberos</option>${opts}`;
    if (prev) filterBarber.value = prev;
  }
  if (filterCortes) {
    const prev = filterCortes.value;
    filterCortes.innerHTML = `<option value="all">Todos</option>${opts}`;
    if (prev) filterCortes.value = prev;
  }
  if (resBarber) {
    resBarber.innerHTML = state.barberos
      .filter((b) => b.activo)
      .map((b) => `<option value="${b.id}">${esc(b.nombre_publico)}</option>`)
      .join("");
  }
}

// -----------------------------------------------------------------------------
// Métricas financieras
// -----------------------------------------------------------------------------
function computeStats() {
  const todayKey = getBogotaTodayISO();
  const completedCitasIds = new Set();

  const byBarber = new Map();
  for (const b of state.barberos) {
    byBarber.set(b.id, { barbero: b, cutsToday: 0, cutsMonth: 0, revCitas: 0, revWalkIn: 0, totalRev: 0 });
  }

  const byDay = new Map();
  const byService = new Map();

  let monthRev = 0;
  let monthCuts = 0;
  let todayCuts = 0;
  let todayRev = 0;
  let liveNow = 0;
  let pendingToday = 0;

  for (const c of state.citasMes) {
    const dk = getBogotaDateKey(c.inicio);
    if (c.estado === "en_atencion") liveNow++;
    if (dk === todayKey && ["pendiente", "confirmada"].includes(c.estado)) pendingToday++;

    if (c.estado === "completada") {
      completedCitasIds.add(c.id);
      const price = Number(c.precio_acordado_cop) || 0;
      monthRev += price;
      monthCuts++;
      byDay.set(dk, (byDay.get(dk) || 0) + price);

      const sName = c.servicios?.nombre || "Otro";
      byService.set(sName, (byService.get(sName) || 0) + price);

      const bRow = byBarber.get(c.barbero_id);
      if (bRow) {
        bRow.cutsMonth++;
        bRow.revCitas += price;
        bRow.totalRev += price;
        if (dk === todayKey) bRow.cutsToday++;
      }

      if (dk === todayKey) {
        todayCuts++;
        todayRev += price;
      }
    }
  }

  for (const cr of state.cortesMes) {
    if (cr.cita_id && completedCitasIds.has(cr.cita_id)) continue;
    const dk = getBogotaDateKey(cr.realizado_en);
    const price = Number(cr.precio_cobrado_cop) || 0;
    monthRev += price;
    monthCuts++;
    byDay.set(dk, (byDay.get(dk) || 0) + price);

    const sName = cr.nombre_corte || "Walk-in";
    byService.set(sName, (byService.get(sName) || 0) + price);

    const bRow = byBarber.get(cr.barbero_id);
    if (bRow) {
      bRow.cutsMonth++;
      bRow.revWalkIn += price;
      bRow.totalRev += price;
      if (dk === todayKey) bRow.cutsToday++;
    }

    if (dk === todayKey) {
      todayCuts++;
      todayRev += price;
    }
  }

  const barberRanking = Array.from(byBarber.values()).sort((a, b) => b.totalRev - a.totalRev);
  return { monthRev, monthCuts, todayCuts, todayRev, liveNow, pendingToday, byDay, byService, barberRanking };
}

// -----------------------------------------------------------------------------
// Renderizado general
// -----------------------------------------------------------------------------
function renderAll() {
  const stats = computeStats();
  const todayKey = getBogotaTodayISO();

  const activeAgendaToday = state.citasMes.filter(
    (c) => getBogotaDateKey(c.inicio) === todayKey && ["pendiente", "confirmada", "en_atencion"].includes(c.estado),
  ).length;
  document.getElementById("badge-agenda").textContent = String(activeAgendaToday);
  document.getElementById("badge-live").textContent = String(stats.liveNow);

  const pct = Math.min(100, Math.round((stats.monthCuts / GOAL_CUTS_MONTH) * 100));
  document.getElementById("sidebar-goal-pct").textContent = `${pct}%`;
  document.getElementById("sidebar-goal-count").textContent = String(stats.monthCuts);
  document.getElementById("sidebar-goal-bar").style.width = `${pct}%`;

  renderOverview(stats);
  renderAnalytics(stats);
  renderLive();
  renderBarbers(stats);
  renderCortesTable();
  renderServices();
  renderClients();
  renderHorariosSitio();
  renderErrors();
  renderPolicies();
}

function renderOverview(stats) {
  document.getElementById("kpi-month-rev").textContent = formatShortCOP(stats.monthRev);
  document.getElementById("kpi-month-cuts").textContent = String(stats.monthCuts);
  document.getElementById("kpi-month-cuts-sub").textContent = `${stats.todayCuts} hoy`;
  document.getElementById("kpi-today-cuts").textContent = String(stats.todayCuts);
  document.getElementById("kpi-today-rev").textContent = `${formatShortCOP(stats.todayRev)} hoy`;
  document.getElementById("kpi-live-now").textContent = String(stats.liveNow);
  document.getElementById("kpi-active-pending").textContent = `${stats.pendingToday} pendientes hoy`;

  const topEl = document.getElementById("top-barbers-list");
  if (stats.barberRanking.length === 0) {
    topEl.innerHTML = `<p class="text-xs text-slate-400">Sin barberos registrados.</p>`;
  } else {
    topEl.innerHTML = stats.barberRanking.map((row) => {
      const b = row.barbero;
      const meta = ESTADO_META[b.estado_actual] || ESTADO_META.fuera_de_turno;
      const photo = BARBER_PHOTOS[b.slug] || b.foto_url || "";
      const avatar = photo
        ? `<img src="${esc(photo)}" alt="${esc(b.nombre_publico)}" class="w-11 h-11 rounded-xl object-cover border border-slate-700" />`
        : `<div class="w-11 h-11 rounded-xl bg-blue-500/20 border border-blue-500/30 flex items-center justify-center text-xs font-black text-blue-300">${esc(b.nombre_publico.slice(0, 2).toUpperCase())}</div>`;

      return `
        <div class="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#070B12]/80 border border-slate-800/80">
          <div class="flex items-center gap-3 min-w-0">
            ${avatar}
            <div class="min-w-0">
              <div class="text-sm font-bold text-white truncate">${esc(b.nombre_publico)}</div>
              <div class="flex items-center gap-1.5 text-[11px] text-slate-400">
                <span class="w-1.5 h-1.5 rounded-full ${meta.dot}"></span>
                <span>${row.cutsMonth} cortes · ${row.cutsToday} hoy</span>
              </div>
            </div>
          </div>
          <span class="text-xs font-bold px-2.5 py-1 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/30 shrink-0">${formatShortCOP(row.totalRev)}</span>
        </div>`;
    }).join("");
  }

  const liveCitas = state.citasMes.filter((c) => c.estado === "en_atencion");
  const ovLive = document.getElementById("overview-live-list");
  if (liveCitas.length === 0) {
    ovLive.innerHTML = `<div class="col-span-full text-sm text-slate-400 py-4 text-center border border-dashed border-slate-800 rounded-xl">Ningún cliente en atención en este momento.</div>`;
  } else {
    ovLive.innerHTML = liveCitas.map((c) => renderLiveCard(c)).join("");
    bindAppointmentActions(ovLive);
  }

  renderOverviewChart(stats);
}

function renderOverviewChart(stats) {
  const canvas = document.getElementById("overview-chart");
  if (!canvas || !window.Chart) return;
  if (overviewChart) overviewChart.destroy();
  const ctx = canvas.getContext("2d");

  if (state.chartMode === "days") {
    const { daysInMonth, yearMonth } = getMonthRangeISO(state.selectedYearMonth);
    const labels = [];
    const values = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${yearMonth}-${String(d).padStart(2, "0")}`;
      labels.push(String(d));
      values.push(stats.byDay.get(key) || 0);
    }

    const grad = ctx.createLinearGradient(0, 0, 0, 290);
    grad.addColorStop(0, "rgba(13, 124, 255, 0.38)");
    grad.addColorStop(1, "rgba(13, 124, 255, 0.01)");

    overviewChart = new Chart(ctx, {
      type: "line",
      data: {
        labels,
        datasets: [{
          label: "Ingresos (COP)",
          data: values,
          borderColor: "#3B9BFF",
          backgroundColor: grad,
          borderWidth: 2.5,
          fill: true,
          tension: 0.35,
          pointRadius: 2.5,
          pointHoverRadius: 6,
          pointBackgroundColor: "#0D7CFF",
          pointBorderColor: "#fff",
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (i) => formatCOP(i.raw) } } },
        scales: {
          x: { grid: { color: "rgba(148,163,184,0.06)" }, ticks: { color: "#94A3B8", font: { size: 11 } } },
          y: { grid: { color: "rgba(148,163,184,0.08)" }, ticks: { color: "#94A3B8", font: { size: 11 }, callback: (v) => "$" + Math.round(Number(v) / 1000) + "k" } },
        },
      },
    });
  } else {
    overviewChart = new Chart(ctx, {
      type: "bar",
      data: {
        labels: stats.barberRanking.map((r) => r.barbero.nombre_publico.split(" ")[0]),
        datasets: [{
          label: "Ingresos del mes (COP)",
          data: stats.barberRanking.map((r) => r.totalRev),
          backgroundColor: ["rgba(13,124,255,0.85)", "rgba(59,155,255,0.75)", "rgba(245,183,0,0.8)", "rgba(16,185,129,0.75)"],
          borderRadius: 10,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (i) => formatCOP(i.raw) } } },
        scales: {
          x: { grid: { display: false }, ticks: { color: "#CBD5E1" } },
          y: { grid: { color: "rgba(148,163,184,0.08)" }, ticks: { color: "#94A3B8", callback: (v) => "$" + Math.round(Number(v) / 1000) + "k" } },
        },
      },
    });
  }
}

function renderAnalytics(stats) {
  const tbody = document.getElementById("analytics-table-body");
  tbody.innerHTML = stats.barberRanking.map((r) => {
    const meta = ESTADO_META[r.barbero.estado_actual] || ESTADO_META.fuera_de_turno;
    return `
      <tr class="hover:bg-slate-800/30">
        <td class="py-3 pr-4 font-bold text-white">${esc(r.barbero.nombre_publico)}</td>
        <td class="py-3 px-3"><span class="inline-flex items-center gap-1.5 text-xs ${meta.text}"><span class="w-1.5 h-1.5 rounded-full ${meta.dot}"></span>${meta.label}</span></td>
        <td class="py-3 px-3 text-slate-200 font-semibold">${r.cutsToday}</td>
        <td class="py-3 px-3 text-slate-200 font-semibold">${r.cutsMonth}</td>
        <td class="py-3 px-3 text-slate-300">${formatShortCOP(r.revCitas)}</td>
        <td class="py-3 px-3 text-slate-300">${formatShortCOP(r.revWalkIn)}</td>
        <td class="py-3 pl-3 text-right font-black text-blue-300">${formatShortCOP(r.totalRev)}</td>
      </tr>`;
  }).join("");

  if (!window.Chart) return;
  const ctxB = document.getElementById("analytics-barber-chart")?.getContext("2d");
  if (ctxB) {
    if (analyticsBarberChart) analyticsBarberChart.destroy();
    analyticsBarberChart = new Chart(ctxB, {
      type: "bar",
      data: {
        labels: stats.barberRanking.map((r) => r.barbero.nombre_publico.split(" ")[0]),
        datasets: [
          { label: "Citas", data: stats.barberRanking.map((r) => r.revCitas), backgroundColor: "#0D7CFF", borderRadius: 6 },
          { label: "Walk-in", data: stats.barberRanking.map((r) => r.revWalkIn), backgroundColor: "#F5B700", borderRadius: 6 },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: "#CBD5E1" } } },
        scales: {
          x: { stacked: true, ticks: { color: "#94A3B8" }, grid: { display: false } },
          y: { stacked: true, ticks: { color: "#94A3B8", callback: (v) => "$" + Math.round(v / 1000) + "k" }, grid: { color: "rgba(148,163,184,0.08)" } },
        },
      },
    });
  }

  const ctxS = document.getElementById("analytics-service-chart")?.getContext("2d");
  if (ctxS) {
    if (analyticsServiceChart) analyticsServiceChart.destroy();
    const sLabels = Array.from(stats.byService.keys());
    const sVals = Array.from(stats.byService.values());
    analyticsServiceChart = new Chart(ctxS, {
      type: "doughnut",
      data: {
        labels: sLabels.length ? sLabels : ["Sin datos"],
        datasets: [{
          data: sVals.length ? sVals : [1],
          backgroundColor: ["#0D7CFF", "#3B9BFF", "#F5B700", "#10B981", "#8B5CF6", "#F43F5E"],
          borderWidth: 0,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: "bottom", labels: { color: "#CBD5E1", boxWidth: 12 } } },
      },
    });
  }
}

// -----------------------------------------------------------------------------
// Agenda y Turnos (todos los meses/años + reprogramación exclusiva Admin)
// -----------------------------------------------------------------------------
function renderAgenda() {
  const barberVal = document.getElementById("filter-barber").value;
  const statusVal = document.getElementById("filter-status").value;

  const filtered = state.agendaCitas.filter((c) => {
    if (barberVal !== "all" && String(c.barbero_id) !== barberVal) return false;
    if (statusVal !== "all" && c.estado !== statusVal) return false;
    const hay = `${c.perfiles?.nombre_completo} ${c.perfiles?.correo} ${c.barberos?.nombre_publico} ${c.servicios?.nombre} ${c.codigo_reserva}`;
    return matchesSearch(hay);
  });

  const list = document.getElementById("agenda-list");
  if (filtered.length === 0) {
    list.innerHTML = `<div class="studio-card rounded-2xl p-8 text-center text-sm text-slate-400">No hay citas para los filtros seleccionados.</div>`;
    return;
  }

  list.innerHTML = filtered.map((c) => {
    const dk = getBogotaDateKey(c.inicio);
    const badge = CITA_BADGE[c.estado] || CITA_BADGE.pendiente;
    return `
      <div class="studio-card rounded-2xl p-4 sm:p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div class="flex flex-wrap items-center gap-4 min-w-0">
          <div class="px-3 py-2 rounded-xl bg-[#070B12] border border-slate-800 text-center min-w-[100px]">
            <div class="text-sm font-black text-white">${formatIsoTimeBogota(c.inicio)}</div>
            <div class="text-[10px] text-slate-400 font-semibold">${dk}</div>
          </div>
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-sm font-bold text-white">${esc(c.perfiles?.nombre_completo || "Cliente")}</span>
              <span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${badge}">${CITA_LABEL[c.estado] || c.estado}</span>
            </div>
            <div class="text-xs text-slate-400 mt-1">
              ${esc(c.servicios?.nombre || "Servicio")} · <span class="text-blue-300 font-semibold">${esc(c.barberos?.nombre_publico || "Barbero")}</span> · ${formatCOP(c.precio_acordado_cop)}
            </div>
            <div class="text-[11px] text-slate-500 mt-0.5">Código: <code class="text-slate-300">${esc(c.codigo_reserva || c.id)}</code></div>
          </div>
        </div>
        <div class="flex flex-wrap gap-2">
          <button data-reschedule="${c.id}" class="px-3 py-1.5 rounded-lg bg-blue-500/15 border border-blue-500/40 text-xs font-bold text-blue-300 hover:bg-blue-500/25">Reprogramar</button>
          ${c.estado !== "en_atencion" && ["pendiente", "confirmada"].includes(c.estado)
            ? `<button data-set-state="${c.id}:en_atencion" class="px-3 py-1.5 rounded-lg bg-sky-500/15 border border-sky-500/40 text-xs font-bold text-sky-300 hover:bg-sky-500/25">En atención</button>` : ""}
          ${c.estado !== "completada" && c.estado !== "cancelada"
            ? `<button data-set-state="${c.id}:completada" class="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25">Finalizar</button>` : ""}
          ${["pendiente", "confirmada", "en_atencion"].includes(c.estado)
            ? `<button data-set-state="${c.id}:no_asistio" class="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-600 text-xs font-bold text-slate-300 hover:border-slate-400">No asistió</button>
               <button data-set-state="${c.id}:cancelada" class="px-3 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-xs font-bold text-rose-300 hover:bg-rose-500/25">Cancelar</button>` : ""}
        </div>
      </div>`;
  }).join("");

  bindAppointmentActions(list);
}

function bindAppointmentActions(container) {
  container.querySelectorAll("[data-set-state]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const [id, newState] = btn.dataset.setState.split(":");
      const { error } = await supabase
        .from("citas")
        .update({ estado: newState, actualizado_en: new Date().toISOString() })
        .eq("id", id);
      if (error) showToast("Error actualizando cita: " + error.message, true);
      else {
        showToast(`Cita marcada como ${CITA_LABEL[newState] || newState}.`);
        await loadAllData();
      }
    });
  });

  container.querySelectorAll("[data-reschedule]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.reschedule;
      let cita = state.agendaCitas.find((c) => String(c.id) === id) || state.citasMes.find((c) => String(c.id) === id);
      if (!cita) {
        const { data } = await supabase.from("citas").select(CITAS_SELECT).eq("id", id).maybeSingle();
        cita = data;
      }
      if (!cita) return;
      document.getElementById("res-cita-id").value = cita.id;
      document.getElementById("res-duracion").value = cita.servicios?.duracion_minutos || 30;
      document.getElementById("res-barbero").value = cita.barbero_id;
      document.getElementById("res-fecha").value = getBogotaDateKey(cita.inicio);
      const t = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Bogota", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(cita.inicio));
      document.getElementById("res-hora").value = t;
      document.getElementById("reschedule-info").textContent =
        `${cita.perfiles?.nombre_completo || "Cliente"} · ${cita.servicios?.nombre || "Servicio"} (${cita.codigo_reserva || cita.id})`;
      openModal("modal-reschedule");
    });
  });
}

// -----------------------------------------------------------------------------
// En vivo
// -----------------------------------------------------------------------------
function renderLiveCard(c) {
  return `
    <div class="rounded-2xl p-4 bg-[#070B12] border border-blue-500/35 flex flex-col justify-between gap-3">
      <div>
        <div class="flex items-center justify-between gap-2">
          <span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/40">En corte · ${formatIsoTimeBogota(c.inicio)}</span>
          <span class="text-xs font-bold text-slate-400">${esc(c.codigo_reserva || c.id)}</span>
        </div>
        <div class="text-sm font-black text-white mt-2.5">${esc(c.perfiles?.nombre_completo || "Cliente")}</div>
        <div class="text-xs text-slate-400 mt-0.5">Con <span class="text-blue-300 font-bold">${esc(c.barberos?.nombre_publico || "Barbero")}</span> · ${esc(c.servicios?.nombre || "Servicio")}</div>
      </div>
      <div class="flex gap-2">
        <button data-set-state="${c.id}:completada" class="flex-1 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25">Finalizar</button>
        <button data-set-state="${c.id}:cancelada" class="px-3 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-xs font-bold text-rose-300">Cancelar</button>
      </div>
    </div>`;
}

function renderLive() {
  const liveGrid = document.getElementById("live-cuts-grid");
  const liveCitas = state.citasMes.filter((c) => c.estado === "en_atencion");
  if (liveCitas.length === 0) {
    liveGrid.innerHTML = `<div class="col-span-full text-sm text-slate-400 py-6 text-center border border-dashed border-slate-800 rounded-xl">No hay cortes en atención en este momento.</div>`;
  } else {
    liveGrid.innerHTML = liveCitas.map((c) => renderLiveCard(c)).join("");
    bindAppointmentActions(liveGrid);
  }

  const controls = document.getElementById("live-barber-controls");
  controls.innerHTML = state.barberos.map((b) => {
    const meta = ESTADO_META[b.estado_actual] || ESTADO_META.fuera_de_turno;
    return `
      <div class="rounded-2xl p-4 bg-[#070B12] border border-slate-800 space-y-3">
        <div class="flex items-center justify-between">
          <div>
            <div class="text-sm font-bold text-white">${esc(b.nombre_publico)}</div>
            <div class="text-[11px] ${meta.text} font-semibold flex items-center gap-1.5 mt-0.5">
              <span class="w-1.5 h-1.5 rounded-full ${meta.dot}"></span> ${meta.label}
            </div>
          </div>
          <span class="text-[11px] px-2 py-0.5 rounded-full ${b.activo ? "bg-emerald-500/10 text-emerald-300" : "bg-rose-500/10 text-rose-300"}">${b.activo ? "Activo" : "Inactivo"}</span>
        </div>
        <div class="grid grid-cols-3 gap-2">
          ${BARBERO_ESTADOS.map((st) => `
            <button data-barber-status="${b.id}:${st.key}" class="py-1.5 px-2 rounded-lg text-[11px] font-bold border flex items-center justify-center gap-1.5 transition ${
              b.estado_actual === st.key
                ? "bg-blue-500/20 border-blue-500 text-white"
                : "bg-[#0B1018] border-slate-800 text-slate-400 hover:border-slate-600"
            }">
              <span class="w-1.5 h-1.5 rounded-full ${st.dot}"></span>${st.label}
            </button>`).join("")}
        </div>
      </div>`;
  }).join("");

  controls.querySelectorAll("[data-barber-status]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const [id, status] = btn.dataset.barberStatus.split(":");
      const { error } = await supabase
        .from("barberos")
        .update({ estado_actual: status, estado_actualizado_en: new Date().toISOString() })
        .eq("id", id);
      if (error) showToast("Error cambiando estado: " + error.message, true);
      else {
        showToast("Estado actualizado en vivo.");
        await loadAllData();
      }
    });
  });
}

// -----------------------------------------------------------------------------
// Barberos y cortes realizados
// -----------------------------------------------------------------------------
async function invokeManageStaff(payload) {
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData?.session?.access_token;
  if (!accessToken) {
    return { ok: false, error: "Tu sesión de admin expiró. Vuelve a iniciar sesión." };
  }

  const { data, error } = await supabase.functions.invoke("admin-manage-staff", {
    body: payload,
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (error) {
    let detail = error.message;
    try {
      if (error.context && typeof error.context.json === "function") {
        const body = await error.context.json();
        detail = body?.error || body?.message || detail;
      }
    } catch {
      // ignora
    }
    return { ok: false, error: detail };
  }
  if (!data?.ok) return { ok: false, error: data?.error || "Error gestionando usuario." };
  return { ok: true, message: data.message };
}

function renderBarbers(stats) {
  const grid = document.getElementById("barbers-grid");
  const staffById = new Map(state.staffPerfiles.map((p) => [p.id, p]));

  grid.innerHTML = stats.barberRanking.map((r) => {
    const b = r.barbero;
    const p = b.perfil_id ? staffById.get(b.perfil_id) : null;
    const photo = BARBER_PHOTOS[b.slug] || b.foto_url || "";
    const meta = ESTADO_META[b.estado_actual] || ESTADO_META.fuera_de_turno;
    const rolBadge = p?.rol === "admin"
      ? `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/40">Admin</span>`
      : `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-400/40">Barbero</span>`;
    const isBanned = p ? p.activo === false : !b.activo;

    return `
      <div class="studio-card rounded-2xl p-5 space-y-4">
        <div class="flex items-start gap-3">
          ${photo
            ? `<img src="${esc(photo)}" alt="${esc(b.nombre_publico)}" class="w-14 h-14 rounded-2xl object-cover border border-slate-700" />`
            : `<div class="w-14 h-14 rounded-2xl bg-blue-500/20 border border-blue-500/30 flex items-center justify-center font-black text-blue-300">${esc(b.nombre_publico.slice(0, 2).toUpperCase())}</div>`}
          <div class="flex-1 min-w-0">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-base font-bold text-white truncate">${esc(b.nombre_publico)}</span>
              ${rolBadge}
            </div>
            <div class="text-xs text-slate-400 truncate">${esc(p?.correo || "Sin correo vinculado")}</div>
            <div class="text-[11px] text-slate-500">${esc(p?.telefono || "Sin teléfono")} · <span class="${meta.text} font-semibold">${meta.label}</span></div>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-2 text-center">
          <div class="p-2.5 rounded-xl bg-[#070B12] border border-slate-800">
            <div class="text-xs text-slate-400">Cortes mes</div>
            <div class="text-lg font-black text-white">${r.cutsMonth}</div>
          </div>
          <div class="p-2.5 rounded-xl bg-[#070B12] border border-slate-800">
            <div class="text-xs text-slate-400">Ingresos mes</div>
            <div class="text-sm font-black text-blue-300 mt-1">${formatShortCOP(r.totalRev)}</div>
          </div>
        </div>
        <div class="flex gap-2">
          <button data-edit-barber="${b.id}" class="flex-1 py-2 rounded-xl bg-blue-500/15 border border-blue-500/40 text-xs font-bold text-blue-300 hover:bg-blue-500/25">Editar / Cuenta</button>
          <button data-toggle-barber="${b.id}:${isBanned ? 1 : 0}" class="px-3 py-2 rounded-xl text-xs font-bold border transition ${
            !isBanned
              ? "bg-rose-500/10 border-rose-500/40 text-rose-300 hover:bg-rose-500/20"
              : "bg-emerald-500/10 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/20"
          }">${!isBanned ? "Vetar" : "Activar"}</button>
        </div>
      </div>`;
  }).join("");

  grid.querySelectorAll("[data-edit-barber]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const b = state.barberos.find((x) => String(x.id) === btn.dataset.editBarber);
      if (!b) return;
      const p = b.perfil_id ? staffById.get(b.perfil_id) : null;
      document.getElementById("modal-barber-title").textContent = `Editar: ${b.nombre_publico}`;
      document.getElementById("brb-id").value = b.id;
      document.getElementById("brb-perfil-id").value = b.perfil_id || "";
      document.getElementById("brb-rol").value = p?.rol || "barbero";
      document.getElementById("brb-activo").value = (p ? p.activo !== false : b.activo) ? "true" : "false";
      document.getElementById("brb-nombre").value = b.nombre_publico || "";
      document.getElementById("brb-telefono").value = p?.telefono || "";
      document.getElementById("brb-correo").value = p?.correo || "";
      document.getElementById("brb-password").value = "";
      document.getElementById("brb-password").required = false;
      document.getElementById("brb-pass-label").textContent = "Nueva contraseña (opcional)";
      document.getElementById("brb-slug").value = b.slug || "";
      document.getElementById("brb-tg").value = b.telegram_chat_id || "";
      document.getElementById("brb-bio").value = b.biografia || "";
      document.getElementById("wrap-brb-also-barber").classList.add("hidden");
      openModal("modal-barber");
    });
  });

  grid.querySelectorAll("[data-toggle-barber]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const [id, next] = btn.dataset.toggleBarber.split(":");
      const activate = next === "1";
      if (!activate && !confirm("¿Vetar a este barbero? Se bloqueará su inicio de sesión y se ocultará de la web.")) return;
      const b = state.barberos.find((x) => String(x.id) === id);
      const res = await invokeManageStaff({
        action: "update",
        barberoId: Number(id),
        perfilId: b?.perfil_id || null,
        activo: activate,
      });
      if (!res.ok) showToast("Error: " + res.error, true);
      else {
        showToast(activate ? "Barbero activado y desbloqueado." : "Barbero vetado y ocultado.");
        await loadAllData();
      }
    });
  });
}

function renderCortesTable() {
  const filterVal = document.getElementById("filter-cortes-barber")?.value || "all";
  const rows = state.cortesMes.filter((cr) => {
    if (filterVal !== "all" && String(cr.barbero_id) !== filterVal) return false;
    return matchesSearch(`${cr.nombre_corte} ${cr.barberos?.nombre_publico}`);
  });

  const tbody = document.getElementById("cortes-table-body");
  if (!tbody) return;
  if (rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="py-5 text-center text-xs text-slate-400">No hay cortes registrados este mes.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map((cr) => `
    <tr class="hover:bg-slate-800/30">
      <td class="py-2.5 pr-3 text-xs text-slate-300">${getBogotaDateKey(cr.realizado_en)} · ${formatIsoTimeBogota(cr.realizado_en)}</td>
      <td class="py-2.5 px-3 text-xs font-semibold text-white">${esc(cr.barberos?.nombre_publico || "Barbero")}</td>
      <td class="py-2.5 px-3 text-xs text-slate-300">${esc(cr.nombre_corte)}</td>
      <td class="py-2.5 px-3 text-xs font-bold text-emerald-300">${formatShortCOP(cr.precio_cobrado_cop)}</td>
      <td class="py-2.5 pl-3 text-right">
        <button data-delete-corte="${cr.id}" class="px-2.5 py-1 rounded-lg bg-rose-500/15 border border-rose-500/40 text-[11px] font-bold text-rose-300 hover:bg-rose-500/25">Quitar</button>
      </td>
    </tr>`).join("");

  tbody.querySelectorAll("[data-delete-corte]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("¿Seguro que quieres quitar este corte del registro?")) return;
      const { error } = await supabase.from("cortes_realizados").delete().eq("id", btn.dataset.deleteCorte);
      if (error) showToast("Error quitando corte: " + error.message, true);
      else {
        showToast("Corte eliminado.");
        await loadAllData();
      }
    });
  });
}

// -----------------------------------------------------------------------------
// Servicios / Cortes (CON FOTO)
// -----------------------------------------------------------------------------
function renderServices() {
  const grid = document.getElementById("services-grid");
  const filtered = state.servicios.filter((s) => matchesSearch(`${s.nombre} ${s.descripcion}`));

  grid.innerHTML = filtered.map((s) => {
    const photo = getServicePhoto(s);
    return `
      <div class="studio-card rounded-2xl overflow-hidden flex flex-col justify-between">
        <div>
          <div class="h-40 w-full bg-[#070B12] relative overflow-hidden">
            ${photo
              ? `<img src="${esc(photo)}" alt="${esc(s.nombre)}" class="w-full h-full object-cover" />`
              : `<div class="w-full h-full flex items-center justify-center text-xs text-slate-500">Sin foto del corte</div>`}
            <span class="absolute top-3 right-3 text-[11px] font-bold px-2.5 py-0.5 rounded-full backdrop-blur-md ${s.activo ? "bg-emerald-500/25 text-emerald-200 border border-emerald-400/40" : "bg-rose-500/25 text-rose-200 border border-rose-400/40"}">${s.activo ? "Activo" : "Oculto"}</span>
          </div>
          <div class="p-5">
            <h3 class="text-base font-bold text-white">${esc(s.nombre)}</h3>
            <p class="text-xs text-slate-400 mt-1">${esc(s.descripcion || "Sin descripción")}</p>
            <div class="flex items-center gap-3 mt-3">
              <span class="text-lg font-black text-blue-300">${formatShortCOP(s.precio_cop)}</span>
              <span class="text-xs text-slate-400">· ${s.duracion_minutos} min</span>
            </div>
          </div>
        </div>
        <div class="px-5 pb-5 flex gap-2">
          <button data-edit-srv="${s.id}" class="flex-1 py-2 rounded-xl bg-slate-800 border border-slate-700 text-xs font-bold text-white hover:border-blue-500">Editar / Foto</button>
          <button data-toggle-srv="${s.id}:${s.activo ? 0 : 1}" class="px-3 py-2 rounded-xl border text-xs font-bold ${
            s.activo ? "bg-amber-500/10 border-amber-500/40 text-amber-300" : "bg-emerald-500/10 border-emerald-500/40 text-emerald-300"
          }">${s.activo ? "Ocultar" : "Activar"}</button>
          <button data-delete-srv="${s.id}" title="Eliminar definitivamente" class="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs font-bold text-rose-300 hover:bg-rose-500/25">Eliminar</button>
        </div>
      </div>`;
  }).join("");

  grid.querySelectorAll("[data-edit-srv]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const s = state.servicios.find((x) => String(x.id) === btn.dataset.editSrv);
      if (!s) return;
      document.getElementById("modal-service-title").textContent = "Editar corte / servicio";
      document.getElementById("srv-id").value = s.id;
      document.getElementById("srv-nombre").value = s.nombre;
      document.getElementById("srv-desc").value = s.descripcion || "";
      document.getElementById("srv-precio").value = s.precio_cop;
      document.getElementById("srv-duracion").value = s.duracion_minutos;
      document.getElementById("srv-foto-file").value = "";
      const photoUrl = s.foto_url || "";
      document.getElementById("srv-foto-url").value = photoUrl;
      const preview = document.getElementById("srv-foto-preview");
      const showSrc = photoUrl || getServicePhoto(s);
      if (showSrc) {
        preview.src = showSrc;
        preview.classList.remove("hidden");
      } else {
        preview.classList.add("hidden");
      }
      openModal("modal-service");
    });
  });

  grid.querySelectorAll("[data-toggle-srv]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const [id, next] = btn.dataset.toggleSrv.split(":");
      const { error } = await supabase.from("servicios").update({ activo: next === "1" }).eq("id", id);
      if (error) showToast("Error: " + error.message, true);
      else {
        showToast(next === "1" ? "Corte reactivado." : "Corte ocultado de la web.");
        await loadAllData();
      }
    });
  });

  grid.querySelectorAll("[data-delete-srv]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.deleteSrv;
      const srv = state.servicios.find((x) => String(x.id) === id);
      const nombre = srv?.nombre || "este corte";
      if (!confirm(`¿Eliminar definitivamente "${nombre}" de la base de datos y de la vista del cliente?`)) return;

      const { error } = await supabase.from("servicios").delete().eq("id", id);
      if (error) {
        if (error.code === "23503" || String(error.message).toLowerCase().includes("foreign key")) {
          showToast("No se puede eliminar porque tiene citas históricas. Usa 'Ocultar' para quitarlo de la web.", true);
        } else {
          showToast("Error eliminando corte: " + error.message, true);
        }
        return;
      }
      showToast(`"${nombre}" eliminado permanentemente.`);
      await loadAllData();
    });
  });
}

// -----------------------------------------------------------------------------
// Clientes y Vetos (FICHA COMPLETA + EDICIÓN)
// -----------------------------------------------------------------------------
async function applyUserBan(userId, ban) {
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData?.session?.access_token;
  if (!accessToken) {
    return { ok: false, error: "Tu sesión de admin expiró. Vuelve a iniciar sesión." };
  }

  const { data, error } = await supabase.functions.invoke("admin-ban-user", {
    body: { userId, ban },
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (error) {
    let detail = error.message;
    try {
      if (error.context && typeof error.context.json === "function") {
        const body = await error.context.json();
        detail = body?.error || body?.message || detail;
      }
    } catch {
      // ignora si no es JSON
    }
    return { ok: false, error: detail };
  }
  if (!data?.ok) {
    return { ok: false, error: data?.error || "No se pudo actualizar el bloqueo en Auth." };
  }
  return { ok: true, message: data.message };
}

function renderClients() {
  const list = state.clientes.filter((cl) => matchesSearch(`${cl.nombre_completo} ${cl.correo} ${cl.telefono || ""}`));
  document.getElementById("clients-count").textContent = `${list.length} clientes`;

  const tbody = document.getElementById("clients-table-body");
  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="py-6 text-center text-xs text-slate-400">No se encontraron clientes.</td></tr>`;
    return;
  }

  tbody.innerHTML = list.map((cl) => {
    const stat = state.citasCountByClient.get(cl.id) || { total: 0, bad: 0 };
    const isActive = cl.activo !== false;
    return `
      <tr class="hover:bg-slate-800/30">
        <td class="py-3 pr-3">
          <div class="font-bold text-white">${esc(cl.nombre_completo)}</div>
          <div class="text-[11px] text-slate-500">${esc(cl.telefono || "Sin teléfono")} · ${esc(cl.proveedor_auth || "google")}</div>
        </td>
        <td class="py-3 px-3 text-xs text-slate-300">${esc(cl.correo)}</td>
        <td class="py-3 px-3 text-slate-200 font-semibold">${stat.total}</td>
        <td class="py-3 px-3 ${stat.bad > 0 ? "text-rose-300 font-bold" : "text-slate-400"}">${stat.bad}</td>
        <td class="py-3 px-3">
          <span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
            isActive ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300" : "bg-rose-500/15 border-rose-500/40 text-rose-300"
          }">${isActive ? "Activo" : "Vetado"}</span>
        </td>
        <td class="py-3 pl-3 text-right">
          <div class="inline-flex gap-1.5">
            <button data-open-client="${cl.id}" class="px-3 py-1.5 rounded-lg bg-blue-500/15 border border-blue-500/40 text-xs font-bold text-blue-300 hover:bg-blue-500/25">Ver / Editar</button>
            <button data-toggle-ban="${cl.id}:${isActive ? 0 : 1}" class="px-2.5 py-1.5 rounded-lg border text-xs font-bold ${
              isActive
                ? "bg-rose-500/15 border-rose-500/40 text-rose-300 hover:bg-rose-500/25"
                : "bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25"
            }">${isActive ? "Vetar" : "Activar"}</button>
          </div>
        </td>
      </tr>`;
  }).join("");

  tbody.querySelectorAll("[data-open-client]").forEach((btn) => {
    btn.addEventListener("click", () => openClientDetail(btn.dataset.openClient));
  });

  tbody.querySelectorAll("[data-toggle-ban]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const [id, next] = btn.dataset.toggleBan.split(":");
      const ban = next === "0";
      if (ban && !confirm("¿Vetar a este usuario? Se bloqueará su inicio de sesión y acceso hasta que lo desbloquees.")) return;
      const res = await applyUserBan(id, ban);
      if (!res.ok) showToast("Error aplicando veto: " + res.error, true);
      else {
        showToast(res.message || (ban ? "Usuario vetado en Auth y plataforma." : "Usuario desbloqueado."));
        await loadAllData();
      }
    });
  });
}

async function openClientDetail(clientId) {
  const cl = state.clientes.find((x) => x.id === clientId);
  if (!cl) return;

  const avatarEl = document.getElementById("cli-avatar");
  if (cl.foto_url) {
    avatarEl.innerHTML = `<img src="${esc(cl.foto_url)}" alt="" class="w-full h-full object-cover" />`;
  } else {
    avatarEl.textContent = (cl.nombre_completo || "CL").slice(0, 2).toUpperCase();
  }

  document.getElementById("cli-title").textContent = cl.nombre_completo || "Cliente";
  document.getElementById("cli-meta").textContent = `Registro: ${formatDateTimeBogota(cl.creado_en)} · Acceso: ${cl.proveedor_auth || "google"}`;
  document.getElementById("cli-id").value = cl.id;
  document.getElementById("cli-nombre").value = cl.nombre_completo || "";
  document.getElementById("cli-telefono").value = cl.telefono || "";
  document.getElementById("cli-correo").value = cl.correo || "";
  document.getElementById("cli-activo").value = cl.activo === false ? "false" : "true";
  document.getElementById("cli-extra-info").textContent = `ID: ${cl.id} · Última actualización: ${formatDateTimeBogota(cl.actualizado_en)}`;

  const historyEl = document.getElementById("cli-history-list");
  historyEl.innerHTML = `<p class="text-xs text-slate-400">Cargando historial completo...</p>`;
  openModal("modal-client");

  const { data, error } = await supabase
    .from("citas")
    .select(CITAS_SELECT)
    .eq("cliente_id", cl.id)
    .order("inicio", { ascending: false });

  if (error) {
    historyEl.innerHTML = `<p class="text-xs text-rose-400">Error cargando historial: ${esc(error.message)}</p>`;
    return;
  }

  const citas = data || [];
  const done = citas.filter((c) => c.estado === "completada");
  const bad = citas.filter((c) => ["cancelada", "no_asistio"].includes(c.estado));
  const spent = done.reduce((acc, c) => acc + (Number(c.precio_acordado_cop) || 0), 0);

  document.getElementById("cli-stat-total").textContent = String(citas.length);
  document.getElementById("cli-stat-done").textContent = String(done.length);
  document.getElementById("cli-stat-bad").textContent = String(bad.length);
  document.getElementById("cli-stat-spent").textContent = formatShortCOP(spent);

  if (citas.length === 0) {
    historyEl.innerHTML = `<p class="text-xs text-slate-400 py-3 text-center border border-dashed border-slate-800 rounded-xl">Este cliente aún no tiene citas registradas.</p>`;
    return;
  }

  historyEl.innerHTML = citas.map((c) => {
    const badge = CITA_BADGE[c.estado] || CITA_BADGE.pendiente;
    return `
      <div class="p-3 rounded-xl bg-[#070B12] border border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div class="text-xs font-bold text-white">${getBogotaDateKey(c.inicio)} · ${formatIsoTimeBogota(c.inicio)} — ${esc(c.servicios?.nombre || "Servicio")}</div>
          <div class="text-[11px] text-slate-400">Barbero: ${esc(c.barberos?.nombre_publico || "Barbero")} · ${formatShortCOP(c.precio_acordado_cop)} · <code>${esc(c.codigo_reserva || c.id)}</code></div>
        </div>
        <div class="flex items-center gap-2">
          <span class="text-[10px] font-bold px-2 py-0.5 rounded-full border ${badge}">${CITA_LABEL[c.estado] || c.estado}</span>
          <button type="button" data-reschedule="${c.id}" class="px-2.5 py-1 rounded-lg bg-blue-500/15 border border-blue-500/40 text-[10px] font-bold text-blue-300">Reprogramar</button>
        </div>
      </div>`;
  }).join("");

  bindAppointmentActions(historyEl);
}

// -----------------------------------------------------------------------------
// Horarios del Local (apertura y cierre)
// -----------------------------------------------------------------------------
function renderHorariosSitio() {
  const wrap = document.getElementById("horarios-sitio-list");
  if (!wrap) return;

  const map = new Map();
  for (const h of state.horariosSitio) map.set(Number(h.dia_semana), h);

  wrap.innerHTML = DIAS_SEMANA.map((label, dayIdx) => {
    const row = map.get(dayIdx) || { dia_semana: dayIdx, abierto: dayIdx !== 0, hora_apertura: "09:00:00", hora_cierre: "20:00:00" };
    const openVal = row.hora_apertura ? String(row.hora_apertura).slice(0, 5) : "09:00";
    const closeVal = row.hora_cierre ? String(row.hora_cierre).slice(0, 5) : "20:00";
    return `
      <div class="rounded-xl p-3.5 bg-[#070B12] border border-slate-800 flex flex-wrap items-center justify-between gap-3" data-day-row="${dayIdx}">
        <label class="flex items-center gap-3 min-w-[140px] cursor-pointer">
          <input type="checkbox" data-h-open="${dayIdx}" class="w-4 h-4 accent-blue-500" ${row.abierto ? "checked" : ""} />
          <span class="text-sm font-bold text-white">${label}</span>
        </label>
        <div class="flex items-center gap-2">
          <div>
            <span class="text-[10px] uppercase text-slate-500 block">Abre</span>
            <input type="time" data-h-start="${dayIdx}" value="${openVal}" ${row.abierto ? "" : "disabled"} class="h-9 px-2.5 rounded-lg bg-[#0B1018] border border-slate-700 text-xs text-white disabled:opacity-40" />
          </div>
          <span class="text-slate-500 mt-4">—</span>
          <div>
            <span class="text-[10px] uppercase text-slate-500 block">Cierra</span>
            <input type="time" data-h-end="${dayIdx}" value="${closeVal}" ${row.abierto ? "" : "disabled"} class="h-9 px-2.5 rounded-lg bg-[#0B1018] border border-slate-700 text-xs text-white disabled:opacity-40" />
          </div>
        </div>
      </div>`;
  }).join("");

  wrap.querySelectorAll("[data-h-open]").forEach((chk) => {
    chk.addEventListener("change", () => {
      const idx = chk.dataset.hOpen;
      const disabled = !chk.checked;
      wrap.querySelector(`[data-h-start="${idx}"]`).disabled = disabled;
      wrap.querySelector(`[data-h-end="${idx}"]`).disabled = disabled;
    });
  });
}

// -----------------------------------------------------------------------------
// Políticas
// -----------------------------------------------------------------------------

// -----------------------------------------------------------------------------
// Reportes de Errores / Tareas del Admin
// -----------------------------------------------------------------------------
function renderErrors() {
  const pendingCount = state.reportesError.filter((r) => r.estado === "pendiente").length;
  const badge = document.getElementById("badge-errors");
  if (badge) {
    badge.textContent = String(pendingCount);
    badge.classList.toggle("hidden", pendingCount === 0);
  }

  const wrap = document.getElementById("errors-list");
  if (!wrap) return;

  const statusFilter = document.getElementById("filter-error-status")?.value || "all";
  const rows = state.reportesError.filter((r) => {
    if (statusFilter !== "all" && r.estado !== statusFilter) return false;
    return matchesSearch(`${r.codigo} ${r.mensaje} ${r.ruta_url} ${r.usuario_correo || ""}`);
  });

  if (rows.length === 0) {
    wrap.innerHTML = `<div class="studio-card rounded-2xl p-8 text-center text-sm text-slate-400">No hay errores reportados ${statusFilter !== "all" ? "con ese estado" : "por ahora"}.</div>`;
    return;
  }

  const stMeta = {
    pendiente: { label: "Pendiente", cls: "bg-rose-500/15 border-rose-500/40 text-rose-300" },
    en_revision: { label: "En revisión", cls: "bg-amber-500/15 border-amber-500/40 text-amber-300" },
    resuelto: { label: "Resuelto", cls: "bg-emerald-500/15 border-emerald-500/40 text-emerald-300" },
  };

  wrap.innerHTML = rows.map((r) => {
    const m = stMeta[r.estado] || stMeta.pendiente;
    return `
      <div class="studio-card rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div class="space-y-1.5 min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-xs font-black px-2.5 py-0.5 rounded-lg bg-blue-500/20 text-blue-300 border border-blue-500/40">Error ${esc(r.codigo || "404")}</span>
            <span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${m.cls}">${m.label}</span>
            <span class="text-[11px] text-slate-400">${formatDateTimeBogota(r.creado_en)}</span>
          </div>
          <div class="text-sm font-bold text-white">${esc(r.mensaje || "Sin descripción")}</div>
          <div class="text-xs text-slate-400 break-all">Página: <code class="text-slate-200">${esc(r.ruta_url || "Desconocida")}</code></div>
          <div class="text-[11px] text-slate-500">Usuario: ${esc(r.usuario_correo || "Invitado")}</div>
        </div>
        <div class="flex flex-wrap gap-2 shrink-0">
          ${r.estado !== "en_revision" && r.estado !== "resuelto"
            ? `<button data-err-state="${r.id}:en_revision" class="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-xs font-bold text-amber-300 hover:bg-amber-500/25">En revisión</button>` : ""}
          ${r.estado !== "resuelto"
            ? `<button data-err-state="${r.id}:resuelto" class="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25">Marcar resuelto</button>` : ""}
          <button data-err-del="${r.id}" class="px-3 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-xs font-bold text-rose-300 hover:bg-rose-500/25">Eliminar</button>
        </div>
      </div>`;
  }).join("");

  wrap.querySelectorAll("[data-err-state]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const [id, estado] = btn.dataset.errState.split(":");
      const patch = { estado, resuelto_en: estado === "resuelto" ? new Date().toISOString() : null };
      const { error } = await supabase.from("reportes_error").update(patch).eq("id", id);
      if (error) showToast("Error actualizando tarea: " + error.message, true);
      else {
        showToast(estado === "resuelto" ? "Error marcado como resuelto." : "Error en revisión.");
        await loadAllData();
      }
    });
  });

  wrap.querySelectorAll("[data-err-del]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("¿Eliminar este reporte de error?")) return;
      const { error } = await supabase.from("reportes_error").delete().eq("id", btn.dataset.errDel);
      if (error) showToast("Error eliminando: " + error.message, true);
      else {
        showToast("Reporte eliminado.");
        await loadAllData();
      }
    });
  });
}

function renderPolicies() {
  if (!state.politicas) return;
  document.getElementById("pol-horas").value = state.politicas.horas_minimas_cancelacion ?? 2;
  document.getElementById("pol-texto").value = state.politicas.texto_terminos ?? "";
}

// -----------------------------------------------------------------------------
// Exportar Excel (.xlsx real con SheetJS)
// -----------------------------------------------------------------------------
function exportExcel() {
  if (!window.XLSX) {
    showToast("No se cargó la librería de Excel. Revisa tu conexión.", true);
    return;
  }

  const stats = computeStats();
  const { yearMonth } = getMonthRangeISO(state.selectedYearMonth);

  const resumenRows = stats.barberRanking.map((r) => ({
    Barbero: r.barbero.nombre_publico,
    Estado: ESTADO_META[r.barbero.estado_actual]?.label || r.barbero.estado_actual,
    "Cortes Hoy": r.cutsToday,
    "Cortes Mes": r.cutsMonth,
    "Ingresos Citas (COP)": r.revCitas,
    "Ingresos Walk-In (COP)": r.revWalkIn,
    "Total Mes (COP)": r.totalRev,
  }));

  const citasRows = state.citasMes.map((c) => ({
    Codigo: c.codigo_reserva || c.id,
    Fecha: getBogotaDateKey(c.inicio),
    Hora: formatIsoTimeBogota(c.inicio),
    Cliente: c.perfiles?.nombre_completo || "",
    Correo: c.perfiles?.correo || "",
    Barbero: c.barberos?.nombre_publico || "",
    Servicio: c.servicios?.nombre || "",
    Estado: CITA_LABEL[c.estado] || c.estado,
    "Precio (COP)": Number(c.precio_acordado_cop) || 0,
  }));

  const walkInRows = state.cortesMes.map((cr) => ({
    Fecha: getBogotaDateKey(cr.realizado_en),
    Hora: formatIsoTimeBogota(cr.realizado_en),
    Barbero: cr.barberos?.nombre_publico || "",
    Corte: cr.nombre_corte,
    "Precio (COP)": Number(cr.precio_cobrado_cop) || 0,
    Notas: cr.notas_tecnicas || "",
  }));

  const wb = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(resumenRows), "Resumen_Mes");
  window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(citasRows), "Citas_Mes");
  window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.json_to_sheet(walkInRows), "Cortes_WalkIn");
  window.XLSX.writeFile(wb, `BARBERLAB_Ingresos_${yearMonth}.xlsx`);
  showToast(`Excel BARBERLAB_Ingresos_${yearMonth}.xlsx descargado.`);
}

// -----------------------------------------------------------------------------
// Navegación y eventos
// -----------------------------------------------------------------------------
function switchTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll(".tab-panel").forEach((el) => el.classList.add("hidden"));
  document.getElementById(`tab-${tab}`)?.classList.remove("hidden");

  document.querySelectorAll("#sidebar-nav .nav-item").forEach((btn) => {
    const active = btn.dataset.tab === tab;
    btn.classList.toggle("active", active);
    btn.classList.toggle("text-slate-400", !active);
  });

  document.getElementById("sidebar").classList.add("-translate-x-full");
  document.getElementById("sidebar-backdrop").classList.add("hidden");
}

function updateAgendaFilterVisibility() {
  const mode = document.getElementById("filter-mode").value;
  document.getElementById("wrap-filter-date").classList.toggle("hidden", mode !== "day");
  document.getElementById("wrap-filter-month").classList.toggle("hidden", mode !== "month");
  document.getElementById("wrap-filter-range").classList.toggle("hidden", mode !== "range");
}

function bindEvents() {
  document.querySelectorAll("#sidebar-nav .nav-item").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });
  document.querySelectorAll("[data-goto]").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.goto));
  });
  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
  });

  document.getElementById("btn-menu").addEventListener("click", () => {
    document.getElementById("sidebar").classList.remove("-translate-x-full");
    document.getElementById("sidebar-backdrop").classList.remove("hidden");
  });
  document.getElementById("sidebar-backdrop").addEventListener("click", () => {
    document.getElementById("sidebar").classList.add("-translate-x-full");
    document.getElementById("sidebar-backdrop").classList.add("hidden");
  });

  // Selector global de mes/año
  document.getElementById("global-month").addEventListener("change", async (e) => {
    state.selectedYearMonth = e.target.value || getBogotaCurrentYearMonth();
    await loadAllData();
    showToast(`Mostrando métricas de ${state.selectedYearMonth}.`);
  });

  // Buscador global
  document.getElementById("global-search").addEventListener("input", (e) => {
    state.search = e.target.value.trim().toLowerCase();
    renderAgenda();
    renderServices();
    renderClients();
    renderCortesTable();
    renderErrors();
  });

  // Filtros agenda (cualquier mes/año)
  document.getElementById("filter-mode").addEventListener("change", () => {
    updateAgendaFilterVisibility();
    loadAgendaCitas();
  });
  ["filter-date", "filter-month", "filter-from", "filter-to"].forEach((id) => {
    document.getElementById(id).addEventListener("change", loadAgendaCitas);
  });
  ["filter-barber", "filter-status"].forEach((id) => {
    document.getElementById(id).addEventListener("change", renderAgenda);
  });
  document.getElementById("filter-cortes-barber").addEventListener("change", renderCortesTable);
  document.getElementById("filter-error-status")?.addEventListener("change", renderErrors);

  // Gráfica modo días vs barberos
  document.getElementById("chart-mode-days").addEventListener("click", (e) => {
    state.chartMode = "days";
    e.target.className = "px-3 py-1.5 rounded-lg text-xs font-bold bg-[#0D7CFF] text-white";
    document.getElementById("chart-mode-barbers").className = "px-3 py-1.5 rounded-lg text-xs font-bold text-slate-400 hover:text-white";
    renderOverviewChart(computeStats());
  });
  document.getElementById("chart-mode-barbers").addEventListener("click", (e) => {
    state.chartMode = "barbers";
    e.target.className = "px-3 py-1.5 rounded-lg text-xs font-bold bg-[#0D7CFF] text-white";
    document.getElementById("chart-mode-days").className = "px-3 py-1.5 rounded-lg text-xs font-bold text-slate-400 hover:text-white";
    renderOverviewChart(computeStats());
  });

  document.getElementById("btn-export-excel").addEventListener("click", exportExcel);
  document.getElementById("btn-export-excel-2").addEventListener("click", exportExcel);
  document.getElementById("btn-refresh").addEventListener("click", () => loadAllData().then(() => showToast("Datos actualizados.")));

  document.getElementById("btn-logout").addEventListener("click", async () => {
    await supabase.auth.signOut();
    window.location.href = "../../index.html";
  });

  // Modales rápidos
  const openNewService = () => {
    document.getElementById("modal-service-title").textContent = "Nuevo corte / servicio";
    document.getElementById("srv-id").value = "";
    document.getElementById("form-service").reset();
    document.getElementById("srv-duracion").value = 30;
    document.getElementById("srv-foto-preview").classList.add("hidden");
    openModal("modal-service");
  };
  document.getElementById("btn-quick-service").addEventListener("click", openNewService);
  document.getElementById("btn-new-service-2").addEventListener("click", openNewService);
  document.getElementById("btn-new-barber").addEventListener("click", () => {
    document.getElementById("form-barber").reset();
    document.getElementById("modal-barber-title").textContent = "Crear cuenta de barbero / admin";
    document.getElementById("brb-id").value = "";
    document.getElementById("brb-perfil-id").value = "";
    document.getElementById("brb-rol").value = "barbero";
    document.getElementById("brb-activo").value = "true";
    document.getElementById("brb-password").required = true;
    document.getElementById("brb-pass-label").textContent = "Contraseña (obligatoria)";
    document.getElementById("wrap-brb-also-barber").classList.add("hidden");
    openModal("modal-barber");
  });

  document.getElementById("brb-rol").addEventListener("change", (e) => {
    const isNew = !document.getElementById("brb-id").value;
    document.getElementById("wrap-brb-also-barber").classList.toggle("hidden", !(isNew && e.target.value === "admin"));
  });

  // Vista previa foto de corte
  document.getElementById("srv-foto-file").addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const preview = document.getElementById("srv-foto-preview");
    preview.src = URL.createObjectURL(file);
    preview.classList.remove("hidden");
  });
  document.getElementById("srv-foto-url").addEventListener("input", (e) => {
    const val = e.target.value.trim();
    const preview = document.getElementById("srv-foto-preview");
    if (val) {
      preview.src = val;
      preview.classList.remove("hidden");
    } else {
      preview.classList.add("hidden");
    }
  });

  // Reprogramar cita (Exclusivo Admin)
  document.getElementById("form-reschedule").addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = document.getElementById("res-cita-id").value;
    const barberoId = Number(document.getElementById("res-barbero").value);
    const fecha = document.getElementById("res-fecha").value;
    const hora = document.getElementById("res-hora").value;
    const durMin = Number(document.getElementById("res-duracion").value) || 30;

    const inicio = new Date(`${fecha}T${hora}:00-05:00`);
    const fin = new Date(inicio.getTime() + durMin * 60000);

    const { error } = await supabase
      .from("citas")
      .update({
        barbero_id: barberoId,
        inicio: inicio.toISOString(),
        fin: fin.toISOString(),
        actualizado_en: new Date().toISOString(),
      })
      .eq("id", id);

    if (error) showToast("No se pudo reprogramar: " + error.message, true);
    else {
      closeModal("modal-reschedule");
      showToast(`Turno reprogramado para ${fecha} a las ${hora}.`);
      await loadAllData();
    }
  });

  // Guardar servicio (con subida opcional de foto a Storage cortes-galeria)
  document.getElementById("form-service").addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = document.getElementById("srv-id").value;
    const file = document.getElementById("srv-foto-file").files?.[0];
    let fotoUrl = document.getElementById("srv-foto-url").value.trim();

    if (file) {
      const ext = file.name.split(".").pop() || "jpg";
      const filePath = `servicios/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
      const { error: upErr } = await supabase.storage.from("cortes-galeria").upload(filePath, file, { upsert: true });
      if (upErr) {
        showToast("Error subiendo foto: " + upErr.message, true);
        return;
      }
      const { data: pub } = supabase.storage.from("cortes-galeria").getPublicUrl(filePath);
      fotoUrl = pub.publicUrl;
    }

    const payload = {
      nombre: document.getElementById("srv-nombre").value.trim(),
      descripcion: document.getElementById("srv-desc").value.trim(),
      precio_cop: Number(document.getElementById("srv-precio").value),
      duracion_minutos: Number(document.getElementById("srv-duracion").value),
    };
    if (fotoUrl) payload.foto_url = fotoUrl;

    let res = id
      ? await supabase.from("servicios").update(payload).eq("id", id)
      : await supabase.from("servicios").insert({ ...payload, activo: true });

    // Si aún no existe la columna foto_url en servicios, avisa con claridad
    if (res.error && String(res.error.message).includes("foto_url")) {
      showToast("Agrega la columna foto_url en Supabase SQL (te la dejé en el chat).", true);
      return;
    }

    if (res.error) showToast("Error guardando corte: " + res.error.message, true);
    else {
      closeModal("modal-service");
      showToast(id ? "Corte y foto actualizados." : "Nuevo corte agregado.");
      await loadAllData();
    }
  });

  // Guardar edición de cliente desde ficha completa
  document.getElementById("form-client-edit").addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = document.getElementById("cli-id").value;
    const prev = state.clientes.find((c) => c.id === id);
    const nextActivo = document.getElementById("cli-activo").value === "true";

    const payload = {
      nombre_completo: document.getElementById("cli-nombre").value.trim(),
      telefono: document.getElementById("cli-telefono").value.trim() || null,
      actualizado_en: new Date().toISOString(),
    };
    const { error } = await supabase.from("perfiles").update(payload).eq("id", id);
    if (error) {
      showToast("Error guardando cliente: " + error.message, true);
      return;
    }

    if (prev && (prev.activo !== false) !== nextActivo) {
      const banRes = await applyUserBan(id, !nextActivo);
      if (!banRes.ok) {
        showToast("Datos guardados, pero falló el bloqueo en Auth: " + banRes.error, true);
        return;
      }
    }

    showToast("Información del cliente actualizada.");
    await loadAllData();
    closeModal("modal-client");
  });

  // Crear o editar barbero / admin (via Edge Function admin-manage-staff)
  document.getElementById("form-barber").addEventListener("submit", async (e) => {
    e.preventDefault();
    const barberoId = document.getElementById("brb-id").value;
    const perfilId = document.getElementById("brb-perfil-id").value;
    const btn = document.getElementById("btn-save-barber");
    btn.disabled = true;

    const payload = {
      action: barberoId ? "update" : "create",
      barberoId: barberoId ? Number(barberoId) : null,
      perfilId: perfilId || null,
      rol: document.getElementById("brb-rol").value,
      activo: document.getElementById("brb-activo").value === "true",
      nombre: document.getElementById("brb-nombre").value.trim(),
      telefono: document.getElementById("brb-telefono").value.trim(),
      correo: document.getElementById("brb-correo").value.trim(),
      password: document.getElementById("brb-password").value,
      slug: document.getElementById("brb-slug").value.trim(),
      telegram_chat_id: document.getElementById("brb-tg").value.trim(),
      biografia: document.getElementById("brb-bio").value.trim(),
      agregar_como_barbero: document.getElementById("brb-also-barber").checked,
    };

    const res = await invokeManageStaff(payload);
    btn.disabled = false;

    if (!res.ok) {
      showToast("Error: " + res.error, true);
      return;
    }

    closeModal("modal-barber");
    showToast(res.message || "Barbero guardado correctamente.");
    await loadAllData();
  });

  // Guardar horarios de apertura y cierre del local
  document.getElementById("form-horarios-sitio").addEventListener("submit", async (e) => {
    e.preventDefault();
    const rows = [];
    for (let dayIdx = 0; dayIdx <= 6; dayIdx++) {
      const abierto = document.querySelector(`[data-h-open="${dayIdx}"]`).checked;
      const start = document.querySelector(`[data-h-start="${dayIdx}"]`).value;
      const end = document.querySelector(`[data-h-end="${dayIdx}"]`).value;
      if (abierto && (!start || !end || start >= end)) {
        showToast(`Revisa el horario de ${DIAS_SEMANA[dayIdx]}: la hora de apertura debe ser menor a la de cierre.`, true);
        return;
      }
      rows.push({
        dia_semana: dayIdx,
        abierto,
        hora_apertura: abierto ? `${start}:00` : null,
        hora_cierre: abierto ? `${end}:00` : null,
        actualizado_en: new Date().toISOString(),
      });
    }

    const { error } = await supabase.from("horarios_sitio").upsert(rows, { onConflict: "dia_semana" });
    if (error) showToast("Error guardando horarios: " + error.message, true);
    else {
      showToast("Horarios de apertura y cierre guardados.");
      await loadAllData();
    }
  });

  // Guardar políticas
  document.getElementById("form-politicas").addEventListener("submit", async (e) => {
    e.preventDefault();
    const { error } = await supabase.from("politicas_cancelacion").upsert({
      id: 1,
      horas_minimas_cancelacion: Number(document.getElementById("pol-horas").value),
      texto_terminos: document.getElementById("pol-texto").value.trim(),
    });
    if (error) showToast("Error: " + error.message, true);
    else showToast("Políticas actualizadas.");
  });
}

// -----------------------------------------------------------------------------
// Inicio
// -----------------------------------------------------------------------------
(async function init() {
  const admin = await requireAdmin();
  if (!admin) return;
  state.admin = admin;

  const firstName = (admin.nombre_completo || "Admin").split(" ")[0];
  state.selectedYearMonth = getBogotaCurrentYearMonth();

  document.getElementById("page-title").textContent = `${getGreeting()}, ${firstName}`;
  document.getElementById("admin-name").textContent = admin.nombre_completo || "Admin";
  document.getElementById("admin-email").textContent = admin.correo || "";
  document.getElementById("admin-avatar").textContent = firstName.slice(0, 2).toUpperCase();

  document.getElementById("global-month").value = state.selectedYearMonth;
  document.getElementById("filter-date").value = getBogotaTodayISO();
  document.getElementById("filter-month").value = state.selectedYearMonth;
  document.getElementById("filter-from").value = getMonthRangeISO(state.selectedYearMonth).startDate;
  document.getElementById("filter-to").value = getMonthRangeISO(state.selectedYearMonth).endDate;

  bindEvents();
  updateAgendaFilterVisibility();
  await loadAllData();

  // Notificación en vivo cuando llega un nuevo reporte de error desde 404.html
  supabase
    .channel("admin-errors")
    .on("postgres_changes", { event: "*", schema: "public", table: "reportes_error" }, async (payload) => {
      await loadAllData();
      if (payload.eventType === "INSERT") {
        showToast(`Nuevo error reportado (${payload.new?.codigo || "404"}).`);
      }
    })
    .subscribe();
})();

