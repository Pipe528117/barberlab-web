import { supabase, IS_SUPABASE_CONFIGURED } from "../config/supabase.js";
import {
  formatCOP,
  formatTime12,
  formatIsoTimeBogota,
  formatIsoDateBogota,
  nextValidDateISO,
  ESTADO_META,
  MOTIVO_LABELS,
} from "../utils/format.js";

const DEFAULT_POLITICA = {
  horas_minimas_cancelacion: 2,
  texto_terminos:
    "Puedes cancelar o reprogramar tu cita sin costo hasta 2 horas antes de la hora reservada. Si cancelas después de ese límite, comunícate directamente con BARBERLAB por WhatsApp.",
};

const SERVICE_IMAGE_BY_NAME = {
  "Corte Clásico": "./assets/img/corte-clasico.jpg",
  "Corte + Fade": "./assets/img/corte-fade.jpg",
  "Barba y Perfilado": "./assets/img/barba-perfilado.jpg",
  "Combo Completo": "./assets/img/combo-completo.jpg",
};

const BARBER_IMAGE_BY_SLUG = {
  "santiago-castellanos": "./assets/img/barbero-santiago.jpg",
  "walcott-capera": "./assets/img/barbero-walcott.jpg",
  "juan-tello": "./assets/img/barbero-juan.jpg",
};

function getBarberPhoto(b) {
  if (!b) return "./assets/img/barbero-santiago.jpg";
  if (b.foto_url) return b.foto_url;
  if (b.slug && BARBER_IMAGE_BY_SLUG[b.slug]) return BARBER_IMAGE_BY_SLUG[b.slug];
  const n = (b.nombre_publico || "").toLowerCase();
  if (n.includes("walcott")) return "./assets/img/barbero-walcott.jpg";
  if (n.includes("juan")) return "./assets/img/barbero-juan.jpg";
  return "./assets/img/barbero-santiago.jpg";
}

function getBogotaHour24(isoStr) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Bogota",
    hour: "2-digit",
    hour12: false,
  }).formatToParts(new Date(isoStr));
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  return h === 24 ? 0 : h;
}

function formatDayCardLabel(dateIso) {
  const [y, m, d] = dateIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const weekday = new Intl.DateTimeFormat("es-CO", { weekday: "short", timeZone: "UTC" })
    .format(dt)
    .replace(".", "");
  const month = new Intl.DateTimeFormat("es-CO", { month: "short", timeZone: "UTC" })
    .format(dt)
    .replace(".", "");
  return {
    weekday: weekday.charAt(0).toUpperCase() + weekday.slice(1),
    dayNum: String(d),
    month: month.charAt(0).toUpperCase() + month.slice(1),
    full: new Intl.DateTimeFormat("es-CO", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }).format(dt),
  };
}

function getBogotaDateISO(offsetDays = 0) {
  const now = new Date();
  const bogota = new Date(now.toLocaleString("en-US", { timeZone: "America/Bogota" }));
  bogota.setDate(bogota.getDate() + offsetDays);
  const y = bogota.getFullYear();
  const m = String(bogota.getMonth() + 1).padStart(2, "0");
  const d = String(bogota.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const state = {
  servicios: [],
  barberos: [],
  politica: { ...DEFAULT_POLITICA },
  citas: [],
  selectedSlotIso: null,
  currentSlots: [],
  timeFilter: "all",
  cancelTargetId: null,
  user: null,
};

const PENDING_BOOKING_KEY = "barberlab_pending_booking";

function getUserDisplayName(user = state.user) {
  if (!user) return "";
  return (
    user.user_metadata?.full_name ||
    user.user_metadata?.name ||
    user.email?.split("@")[0] ||
    "Cliente"
  );
}

function getUserFirstName(user = state.user) {
  const full = getUserDisplayName(user).trim();
  return full ? full.split(/\s+/)[0] : "Cliente";
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.add("hidden"), 4000);
}

function updateUserUI() {
  const btnLoginNav = document.getElementById("btn-login-nav");
  const navUserPill = document.getElementById("nav-user-pill");
  const navUserName = document.getElementById("nav-user-name");

  const btnLoginMobile = document.getElementById("btn-login-mobile");
  const mobileUserPill = document.getElementById("mobile-user-pill");
  const mobileUserName = document.getElementById("mobile-user-name");

  if (state.user) {
    const firstName = getUserFirstName();
    const fullName = getUserDisplayName();

    if (btnLoginNav) {
      btnLoginNav.classList.remove("sm:inline-flex");
      btnLoginNav.classList.add("hidden");
    }
    if (navUserPill) {
      navUserPill.classList.remove("hidden");
      navUserPill.classList.add("inline-flex");
    }
    if (navUserName) navUserName.textContent = `Hola, ${firstName}`;

    if (btnLoginMobile) btnLoginMobile.classList.add("hidden");
    if (mobileUserPill) {
      mobileUserPill.classList.remove("hidden");
      mobileUserPill.classList.add("flex");
    }
    if (mobileUserName) mobileUserName.textContent = `Hola, ${fullName}`;
  } else {
    if (btnLoginNav) {
      btnLoginNav.classList.remove("hidden");
      btnLoginNav.classList.add("sm:inline-flex");
    }
    if (navUserPill) {
      navUserPill.classList.add("hidden");
      navUserPill.classList.remove("inline-flex");
    }

    if (btnLoginMobile) btnLoginMobile.classList.remove("hidden");
    if (mobileUserPill) {
      mobileUserPill.classList.add("hidden");
      mobileUserPill.classList.remove("flex");
    }
  }
}

function updateBadges() {
  const activas = state.citas.filter((c) => !["cancelada", "no_asistio", "completada"].includes(c.estado)).length;
  ["badge-citas-count", "badge-citas-mobile"].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = String(activas);
    el.classList.toggle("hidden", activas === 0);
  });
}

async function checkIfUserBanned(user) {
  if (!IS_SUPABASE_CONFIGURED || !supabase || !user) return false;
  const { data: perfil, error } = await supabase
    .from("perfiles")
    .select("activo, correo, rol")
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    console.warn("No se pudo verificar estado de cuenta:", error.message);
    return false;
  }

  // Nunca bloquear al admin aunque se pruebe accidentalmente
  if (perfil && perfil.rol !== "admin" && perfil.activo === false) {
    sessionStorage.removeItem(PENDING_BOOKING_KEY);
    const correo = encodeURIComponent(perfil.correo || user.email || "");
    window.location.href = `./bloqueado.html?correo=${correo}`;
    return true;
  }
  return false;
}

async function loadInitialData() {
  if (!IS_SUPABASE_CONFIGURED) {
    const notice = document.getElementById("config-banner");
    if (notice) notice.classList.remove("hidden");
    state.servicios = [
      { id: 1, nombre: "Corte Clásico", descripcion: "Corte tradicional a tijera y máquina.", duracion_minutos: 30, precio_cop: 25000 },
      { id: 2, nombre: "Corte + Fade", descripcion: "Degradado limpio con terminado a navaja.", duracion_minutos: 30, precio_cop: 32000 },
      { id: 3, nombre: "Barba y Perfilado", descripcion: "Diseño de barba con toalla caliente.", duracion_minutos: 30, precio_cop: 20000 },
      { id: 4, nombre: "Combo Completo", descripcion: "Corte + Fade + Barba + Perfilado.", duracion_minutos: 30, precio_cop: 48000 },
    ];
    state.barberos = [
      { id: 1, nombre_publico: "Santiago Castellanos", slug: "santiago-castellanos", biografia: "Barbero & Administrador", estado_efectivo_ahora: "disponible", hoy_almuerzo_inicio: "12:30", hoy_almuerzo_fin: "13:30" },
      { id: 2, nombre_publico: "Walcott Stiven Capera Pérez", slug: "walcott-capera", biografia: "Barbero", estado_efectivo_ahora: "disponible", hoy_almuerzo_inicio: "13:30", hoy_almuerzo_fin: "14:30" },
      { id: 3, nombre_publico: "Juan Tello", slug: "juan-tello", biografia: "Barbero", estado_efectivo_ahora: "disponible", hoy_almuerzo_inicio: "14:30", hoy_almuerzo_fin: "15:30" },
    ];
    renderServicios();
    renderBarberos();
    updateBadges();
    return;
  }

  // Sesión actual
  const { data: sessionData } = await supabase.auth.getSession();
  state.user = sessionData?.session?.user || null;
  if (state.user && (await checkIfUserBanned(state.user))) return;
  updateUserUI();

  supabase.auth.onAuthStateChange(async (_event, session) => {
    state.user = session?.user || null;
    if (state.user && (await checkIfUserBanned(state.user))) return;
    updateUserUI();
    await loadMyAppointments();
  });

  // Cargar servicios, barberos y políticas en paralelo
  const [srvRes, barbRes, polRes] = await Promise.all([
    supabase.from("servicios").select("*").eq("activo", true).order("id"),
    supabase.from("v_barberos_estado_publico").select("*").order("id"),
    supabase.from("politicas_cancelacion").select("*").eq("id", 1).maybeSingle(),
  ]);

  if (srvRes.error) console.error("Error cargando servicios:", srvRes.error);
  if (barbRes.error) console.error("Error cargando barberos:", barbRes.error);
  if (polRes.error) console.error("Error cargando políticas:", polRes.error);

  if (srvRes.data) state.servicios = srvRes.data;
  if (barbRes.data) state.barberos = barbRes.data;
  if (polRes.data) state.politica = polRes.data;

  renderServicios();
  renderBarberos();
  await loadMyAppointments();

  // Si el usuario volvió de Google OAuth con una reserva pendiente, abrir el modal directo
  if (state.user) {
    const rawPending = sessionStorage.getItem(PENDING_BOOKING_KEY);
    if (rawPending) {
      sessionStorage.removeItem(PENDING_BOOKING_KEY);
      try {
        const opts = JSON.parse(rawPending);
        showToast(`¡Bienvenido, ${getUserFirstName()}! Ya puedes agendar tu cita.`);
        openBookingModal(opts || {});
      } catch {
        openBookingModal();
      }
    }
  }

  // Tiempo real: si Santiago/Walcott/Juan cambian estado en Telegram o Web, se actualiza aquí solo
  supabase
    .channel("barberlab-public")
    .on("postgres_changes", { event: "*", schema: "public", table: "barberos" }, async () => {
      const { data } = await supabase.from("v_barberos_estado_publico").select("*").order("id");
      if (data) {
        state.barberos = data;
        renderBarberos();
      }
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "servicios" }, async () => {
      const { data } = await supabase.from("servicios").select("*").eq("activo", true).order("id");
      if (data) {
        state.servicios = data;
        renderServicios();
      }
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "citas" }, async () => {
      if (state.user) await loadMyAppointments();
    })
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "perfiles" }, async (payload) => {
      if (state.user && payload?.new?.id === state.user.id) {
        await checkIfUserBanned(state.user);
      }
    })
    .subscribe();
}

async function loadMyAppointments() {
  if (!IS_SUPABASE_CONFIGURED || !state.user) {
    state.citas = [];
    updateBadges();
    return;
  }
  const { data, error } = await supabase
    .from("citas")
    .select("id, codigo_reserva, inicio, fin, estado, precio_acordado_cop, categoria_cancelacion, detalle_cancelacion, barberos(nombre_publico), servicios(nombre)")
    .eq("cliente_id", state.user.id)
    .order("inicio", { ascending: false });

  if (!error && data) {
    state.citas = data;
    updateBadges();
  }
}

function renderServicios() {
  const grid = document.getElementById("services-grid");
  grid.innerHTML = state.servicios
    .map((s) => {
      const imgUrl = s.foto_url || s.imagen_url || SERVICE_IMAGE_BY_NAME[s.nombre] || "./assets/img/corte-clasico.jpg";
      return `
      <article class="service-card rounded-xl overflow-hidden flex flex-col h-full">
        <div class="relative aspect-[4/3] w-full overflow-hidden bg-[#05080E]">
          <img src="${imgUrl}" alt="${s.nombre}" class="w-full h-full object-cover object-center transition-transform duration-500 hover:scale-105" />
          <div class="absolute inset-0 bg-gradient-to-t from-[#090D16] via-transparent to-transparent"></div>
          <span class="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-black/70 border border-blue-500/40 text-[11px] font-semibold text-white backdrop-blur-sm">
            ${s.duracion_minutos} min
          </span>
        </div>
        <div class="p-5 flex flex-col flex-1 justify-between">
          <div>
            <h3 class="text-lg font-bold text-white">${s.nombre}</h3>
            <p class="text-xs text-[#9BA6BC] mt-1.5 leading-relaxed">${s.descripcion || ""}</p>
          </div>
          <div class="mt-4 pt-3 border-t border-blue-500/20 flex items-center justify-between">
            <span class="text-[11px] uppercase tracking-wider text-slate-400">Tarifa</span>
            <span class="text-base font-extrabold text-[#0D7CFF]">${formatCOP(s.precio_cop)}</span>
          </div>
        </div>
      </article>`;
    })
    .join("");
  if (window.lucide) window.lucide.createIcons();
}

function renderBarberos() {
  const grid = document.getElementById("barbers-grid");
  grid.innerHTML = state.barberos
    .map((b) => {
      const meta = ESTADO_META[b.estado_efectivo_ahora] || ESTADO_META.disponible;
      const isAvailable = b.estado_efectivo_ahora === "disponible";
      const initials = b.nombre_publico.split(" ").slice(0, 2).map((p) => p[0]).join("").toUpperCase();
      const lunchText =
        b.hoy_almuerzo_inicio && b.hoy_almuerzo_fin
          ? `Almuerzo: ${formatTime12(b.hoy_almuerzo_inicio)} – ${formatTime12(b.hoy_almuerzo_fin)}`
          : "Sin almuerzo programado hoy";

      return `
        <div class="service-card rounded-2xl p-6 flex flex-col justify-between gap-4">
          <div class="flex items-start justify-between gap-3">
            <img src="${getBarberPhoto(b)}" alt="${b.nombre_publico}" class="w-16 h-16 rounded-full object-cover border-2 border-[#0D7CFF]/60 shadow-[0_0_16px_rgba(13,124,255,0.25)] shrink-0" />
            <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-bold ${meta.border} ${meta.text}">
              <span class="w-2 h-2 rounded-full ${meta.dot}"></span>
              ${isAvailable ? "Disponible" : meta.label}
            </span>
          </div>
          <div>
            <h3 class="text-lg font-bold text-white leading-snug">${b.nombre_publico}</h3>
            <p class="mt-1 text-sm text-[#9BA6BC]">${b.biografia || "Barbero profesional"}</p>
          </div>
          <div class="pt-3 border-t border-blue-500/15 text-xs text-slate-400 flex items-center gap-1.5">
            <i data-lucide="utensils" class="w-3.5 h-3.5 text-[#0D7CFF]"></i>
            <span>${lunchText}</span>
          </div>
        </div>`;
    })
    .join("");
  if (window.lucide) window.lucide.createIcons();
}

function populateBookingSelects() {
  document.getElementById("book-service").innerHTML = state.servicios
    .map((s) => `<option value="${s.id}">${s.nombre} — ${formatCOP(s.precio_cop)}</option>`)
    .join("");

  document.getElementById("book-barber").innerHTML = state.barberos
    .map((b) => `<option value="${b.id}">${b.nombre_publico}</option>`)
    .join("");
}

function updateBookingCardsUI() {
  const srvId = Number(document.getElementById("book-service").value);
  const barbId = Number(document.getElementById("book-barber").value);
  const srv = state.servicios.find((s) => s.id === srvId) || state.servicios[0];
  const barb = state.barberos.find((b) => b.id === barbId) || state.barberos[0];

  if (srv) {
    document.getElementById("book-service-img").src =
      srv.imagen_url || SERVICE_IMAGE_BY_NAME[srv.nombre] || "./assets/img/corte-clasico.jpg";
    document.getElementById("book-summary-dur").textContent = `${srv.duracion_minutos} min`;
    const priceText = formatCOP(srv.precio_cop);
    document.getElementById("book-summary-price").textContent = priceText;
    document.getElementById("book-total-price").textContent = priceText;
    document.getElementById("btn-confirm-text").textContent = `Confirmar cita — ${priceText}`;
  }

  if (barb) {
    document.getElementById("book-barber-img").src = getBarberPhoto(barb);
    document.getElementById("book-barber-bio").textContent = barb.biografia || "Barbero profesional";
    const meta = ESTADO_META[barb.estado_efectivo_ahora] || ESTADO_META.disponible;
    const statusEl = document.getElementById("book-barber-status");
    statusEl.textContent = barb.estado_efectivo_ahora === "disponible" ? "Disponible" : meta.label;
    statusEl.className = `text-[11px] px-2 py-0.5 rounded-full border font-semibold ${meta.border} ${meta.text}`;
  }

  updateBookingSummaryLine();
}

function updateBookingSummaryLine() {
  const srvId = Number(document.getElementById("book-service").value);
  const barbId = Number(document.getElementById("book-barber").value);
  const dateVal = document.getElementById("book-date").value;
  const srv = state.servicios.find((s) => s.id === srvId) || state.servicios[0];
  const barb = state.barberos.find((b) => b.id === barbId) || state.barberos[0];
  const line = document.getElementById("book-summary-line");
  const dot2 = document.getElementById("step-dot-2");
  const dot3 = document.getElementById("step-dot-3");

  if (dot2) {
    dot2.className = dateVal
      ? "w-3 h-3 rounded-full border-2 border-[#0D7CFF] bg-[#0D7CFF]"
      : "w-3 h-3 rounded-full border-2 border-[#475569]";
  }
  if (dot3) {
    dot3.className = state.selectedSlotIso
      ? "w-3 h-3 rounded-full border-2 border-amber-400 bg-amber-400"
      : "w-3 h-3 rounded-full border-2 border-[#475569]";
  }

  if (!srv || !barb) return;
  if (!state.selectedSlotIso) {
    line.textContent = `${srv.nombre} · ${srv.duracion_minutos} min · ${barb.nombre_publico} · Elige una hora`;
    return;
  }
  const dayInfo = formatDayCardLabel(dateVal);
  line.textContent = `${srv.nombre} · ${srv.duracion_minutos} min · ${barb.nombre_publico} · ${dayInfo.weekday} ${dayInfo.dayNum} ${dayInfo.month}, ${formatIsoTimeBogota(state.selectedSlotIso)}`;
}

function renderDayCards() {
  const wrap = document.getElementById("book-day-cards");
  const dateInput = document.getElementById("book-date");
  const monthLabel = document.getElementById("book-month-label");

  const days = [0, 1, 2].map((offset) => getBogotaDateISO(offset));
  if (!dateInput.value || !days.includes(dateInput.value)) {
    const suggested = nextValidDateISO();
    dateInput.value = days.includes(suggested) ? suggested : days[0];
  }

  const [y, m] = dateInput.value.split("-").map(Number);
  const monthName = new Intl.DateTimeFormat("es-CO", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, 15))
  );
  if (monthLabel) {
    monthLabel.textContent = `3. Selecciona la fecha (${monthName.charAt(0).toUpperCase() + monthName.slice(1)} · máx. 3 días)`;
  }

  wrap.innerHTML = days
    .map((iso, idx) => {
      const info = formatDayCardLabel(iso);
      const active = iso === dateInput.value;
      const badge = idx === 0 ? "Hoy" : idx === 1 ? "Mañana" : info.month;
      return `
        <button type="button" data-day-iso="${iso}" class="day-card ${active ? "active" : ""} relative rounded-xl py-3 px-2 text-center cursor-pointer">
          ${active ? `<span class="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-amber-400 text-[#0F1623] flex items-center justify-center"><i data-lucide="check" class="w-3 h-3"></i></span>` : ""}
          <span class="block text-[11px] font-semibold ${active ? "text-slate-100" : "text-slate-400"}">${info.weekday}</span>
          <span class="block text-xl font-black leading-tight text-white mt-0.5">${info.dayNum}</span>
          <span class="block text-[10px] mt-0.5 ${active ? "text-amber-300 font-semibold" : "text-slate-500"}">${badge}</span>
        </button>`;
    })
    .join("");

  wrap.querySelectorAll("[data-day-iso]").forEach((btn) => {
    btn.addEventListener("click", () => {
      dateInput.value = btn.dataset.dayIso;
      renderDayCards();
      refreshSlots();
    });
  });
  if (window.lucide) window.lucide.createIcons();
}

function renderSlotGroups() {
  const slotsWrap = document.getElementById("book-slots");
  if (!state.currentSlots || state.currentSlots.length === 0) {
    slotsWrap.innerHTML = `<div class="rounded-xl bg-[#141C2B] border border-[#263248] px-4 py-4 text-xs text-slate-400 text-center">No hay horarios libres para este día. Prueba otra fecha o barbero.</div>`;
    return;
  }

  const groups = {
    manana: { title: "Mañana", items: [] },
    tarde: { title: "Tarde", items: [] },
    noche: { title: "Noche", items: [] },
  };

  state.currentSlots.forEach((sl) => {
    const h = getBogotaHour24(sl.inicio);
    if (h < 12) groups.manana.items.push(sl);
    else if (h < 18) groups.tarde.items.push(sl);
    else groups.noche.items.push(sl);
  });

  const keys = state.timeFilter === "all" ? ["manana", "tarde", "noche"] : [state.timeFilter];
  const html = keys
    .filter((k) => groups[k].items.length > 0)
    .map((k) => {
      const buttons = groups[k].items
        .map((sl) => {
          const isSel = state.selectedSlotIso === sl.inicio;
          return `<button type="button" data-slot-iso="${sl.inicio}" class="slot-btn ${isSel ? "selected" : ""} rounded-lg py-2 px-2 text-xs text-slate-200">${formatIsoTimeBogota(sl.inicio)}</button>`;
        })
        .join("");
      return `
        <div>
          <span class="block text-[11px] font-bold text-slate-400 mb-2">${groups[k].title}</span>
          <div class="grid grid-cols-3 sm:grid-cols-6 gap-2">${buttons}</div>
        </div>`;
    })
    .join("");

  slotsWrap.innerHTML =
    html ||
    `<div class="rounded-xl bg-[#141C2B] border border-[#263248] px-4 py-3 text-xs text-slate-400 text-center">No hay horarios en esta franja. Prueba otra opción arriba.</div>`;

  slotsWrap.querySelectorAll("[data-slot-iso]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedSlotIso = btn.dataset.slotIso;
      renderSlotGroups();
      updateBookingSummaryLine();
      document.getElementById("book-error").classList.add("hidden");
    });
  });
}

async function refreshSlots() {
  const srvId = Number(document.getElementById("book-service").value);
  const barbId = Number(document.getElementById("book-barber").value);
  const dateVal = document.getElementById("book-date").value;
  const slotsWrap = document.getElementById("book-slots");
  const hint = document.getElementById("book-date-hint");

  updateBookingCardsUI();
  state.selectedSlotIso = null;
  state.currentSlots = [];
  if (!dateVal) return;

  const minDate = getBogotaDateISO(0);
  const maxDate = getBogotaDateISO(2);
  if (dateVal < minDate || dateVal > maxDate) {
    hint.textContent = `Solo puedes agendar entre hoy (${minDate}) y máximo 3 días (${maxDate}).`;
    renderSlotGroups();
    return;
  }

  if (!IS_SUPABASE_CONFIGURED) {
    hint.textContent = "Pega tu llave pública en js/config/supabase.js para consultar horarios reales.";
    slotsWrap.innerHTML = `<div class="text-xs text-amber-300 py-2">Falta configurar SUPABASE_ANON_KEY.</div>`;
    return;
  }

  slotsWrap.innerHTML = `<div class="text-xs text-slate-400 py-2">Consultando horarios libres...</div>`;
  const { data, error } = await supabase.rpc("obtener_espacios_disponibles", {
    p_barbero_id: barbId,
    p_fecha: dateVal,
    p_servicio_id: srvId,
    p_intervalo_min: 30,
  });

  if (error) {
    slotsWrap.innerHTML = `<div class="text-xs text-rose-400 py-2">${error.message}</div>`;
    return;
  }

  const dayInfo = formatDayCardLabel(dateVal);
  if (!data || data.length === 0) {
    hint.textContent = `Sin horarios disponibles para el ${dayInfo.full}.`;
    renderSlotGroups();
    updateBookingSummaryLine();
    return;
  }

  state.currentSlots = data;
  hint.textContent = `${data.length} horarios disponibles para el ${dayInfo.full}.`;
  renderSlotGroups();
  updateBookingSummaryLine();
}

function openLoginModal(pendingOpts = null) {
  if (pendingOpts !== null) {
    try {
      sessionStorage.setItem(PENDING_BOOKING_KEY, JSON.stringify(pendingOpts));
    } catch {}
  }
  const hint = document.getElementById("login-context-hint");
  if (hint) {
    const parts = [];
    if (pendingOpts?.serviceId) {
      const s = state.servicios.find((x) => x.id === pendingOpts.serviceId);
      if (s) parts.push(`servicio: ${s.nombre}`);
    }
    if (pendingOpts?.barberId) {
      const b = state.barberos.find((x) => x.id === pendingOpts.barberId);
      if (b) parts.push(`barbero: ${b.nombre_publico.split(" ")[0]}`);
    }
    if (parts.length > 0) {
      hint.textContent = `Selección guardada (${parts.join(" · ")}). Al ingresar continúas directo a elegir hora.`;
      hint.classList.remove("hidden");
    } else {
      hint.classList.add("hidden");
    }
  }
  document.getElementById("modal-login").classList.remove("hidden");
  if (window.lucide) window.lucide.createIcons();
}

function openBookingModal(opts = {}) {
  if (IS_SUPABASE_CONFIGURED && !state.user) {
    openLoginModal(opts);
    return;
  }
  document.getElementById("form-booking").classList.remove("hidden");
  document.getElementById("booking-success").classList.add("hidden");
  document.getElementById("book-error").classList.add("hidden");
  document.getElementById("book-terms").checked = false;
  document.getElementById("book-terms-text").textContent = state.politica.texto_terminos;

  state.timeFilter = "all";
  document.querySelectorAll("[data-time-filter]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.timeFilter === "all");
  });

  populateBookingSelects();
  if (opts.serviceId) document.getElementById("book-service").value = String(opts.serviceId);
  if (opts.barberId) document.getElementById("book-barber").value = String(opts.barberId);

  const authWarn = document.getElementById("book-auth-status");
  if (state.user) {
    authWarn.textContent = `Reservando como: ${getUserDisplayName()} (${state.user.email})`;
    authWarn.className = "text-xs text-emerald-400 font-semibold";
  } else {
    authWarn.textContent = "Inicia sesión con Google antes de confirmar tu reserva.";
    authWarn.className = "text-xs text-amber-300";
  }

  renderDayCards();
  refreshSlots();
  document.getElementById("modal-booking").classList.remove("hidden");
  if (window.lucide) window.lucide.createIcons();
}

function renderMyAppointments() {
  const list = document.getElementById("my-appointments-list");
  document.getElementById("form-cancel").classList.add("hidden");
  state.cancelTargetId = null;

  if (!state.user) {
    list.innerHTML = `
      <div class="text-center py-8 space-y-3">
        <p class="text-sm text-slate-300">Inicia sesión con Google para ver tus citas.</p>
        <button id="btn-login-from-citas" type="button" class="btn-blue px-5 py-2.5 rounded-full text-xs font-bold text-white">Continuar con Google</button>
      </div>`;
    document.getElementById("btn-login-from-citas").addEventListener("click", signInWithGoogle);
    return;
  }

  if (state.citas.length === 0) {
    list.innerHTML = `<div class="text-center py-8 text-sm text-slate-300">Aún no tienes citas agendadas.</div>`;
    return;
  }

  list.innerHTML = state.citas
    .map((c) => {
      const canCancel = ["pendiente", "confirmada"].includes(c.estado);
      const isCancelled = c.estado === "cancelada";
      return `
        <div class="rounded-xl p-4 border ${isCancelled ? "border-slate-800 bg-[#070A10] opacity-80" : "border-blue-500/40 bg-[#0F1521]"} space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-black tracking-widest ${isCancelled ? "text-slate-400" : "text-[#0D7CFF]"}">${c.codigo_reserva || "#" + c.id}</span>
            <span class="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-800 text-slate-200">${c.estado}</span>
          </div>
          <div class="text-sm font-bold text-white">${c.servicios?.nombre || "Servicio"} — ${formatCOP(c.precio_acordado_cop)}</div>
          <div class="text-xs text-slate-300">Barbero: ${c.barberos?.nombre_publico || "Barbero"} · ${formatIsoDateBogota(c.inicio)} · ${formatIsoTimeBogota(c.inicio)}</div>
          ${
            isCancelled
              ? `<div class="text-xs text-rose-300">Motivo: ${MOTIVO_LABELS[c.categoria_cancelacion] || c.categoria_cancelacion || "Sin especificar"}${c.detalle_cancelacion ? " — " + c.detalle_cancelacion : ""}</div>`
              : canCancel
              ? `<div class="pt-2 flex justify-end">
                   <button type="button" data-cancel-id="${c.id}" class="px-3.5 py-1.5 rounded-full text-xs font-semibold border border-rose-500/50 text-rose-300 hover:bg-rose-600 hover:text-white transition-colors">
                     Cancelar cita
                   </button>
                 </div>`
              : ""
          }
        </div>`;
    })
    .join("");

  list.querySelectorAll("[data-cancel-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = state.citas.find((c) => String(c.id) === btn.dataset.cancelId);
      if (!target) return;
      state.cancelTargetId = target.id;
      document.getElementById("cancel-code").textContent = target.codigo_reserva || "#" + target.id;
      document.getElementById("cancel-reason").value = "";
      document.getElementById("cancel-detail").value = "";
      document.getElementById("cancel-error").classList.add("hidden");
      document.getElementById("form-cancel").classList.remove("hidden");
    });
  });
}

async function signInWithGoogle() {
  if (!IS_SUPABASE_CONFIGURED) {
    showToast("Primero pega tu llave pública en js/config/supabase.js");
    return;
  }
  const redirectUrl = `${window.location.origin}${window.location.pathname}`;
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: redirectUrl },
  });
  if (error) showToast("Error al iniciar sesión con Google: " + error.message);
}

// Listeners
document.getElementById("btn-mobile-menu").addEventListener("click", () => {
  document.getElementById("mobile-menu").classList.toggle("hidden");
});
document.querySelectorAll(".mobile-nav-link").forEach((a) => {
  a.addEventListener("click", () => document.getElementById("mobile-menu").classList.add("hidden"));
});

["btn-reservar-nav", "btn-reservar-mobile"].forEach((id) => {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener("click", () => {
      document.getElementById("mobile-menu").classList.add("hidden");
      openBookingModal();
    });
  }
});

["btn-mis-citas-nav", "btn-mis-citas-mobile"].forEach((id) => {
  document.getElementById(id).addEventListener("click", async () => {
    document.getElementById("mobile-menu").classList.add("hidden");
    await loadMyAppointments();
    renderMyAppointments();
    document.getElementById("modal-my-appointments").classList.remove("hidden");
  });
});

const btnGS = document.getElementById("btn-google-signin"); if (btnGS) btnGS.addEventListener("click", signInWithGoogle);
document.getElementById("btn-modal-google-signin").addEventListener("click", signInWithGoogle);
document.getElementById("btn-close-login").addEventListener("click", () => {
  document.getElementById("modal-login").classList.add("hidden");
});

// Cambio entre pestañas Cliente (Google) y Barbero / Admin
function setLoginTab(tab) {
  const isStaff = tab === "staff";
  const tabCli = document.getElementById("tab-login-cliente");
  const tabStaff = document.getElementById("tab-login-staff");
  const panelCli = document.getElementById("panel-login-cliente");
  const panelStaff = document.getElementById("panel-login-staff");

  panelCli.classList.toggle("hidden", isStaff);
  panelStaff.classList.toggle("hidden", !isStaff);

  tabCli.className = isStaff
    ? "py-2 rounded-lg text-xs font-bold text-slate-400 hover:text-white transition-colors"
    : "py-2 rounded-lg text-xs font-bold bg-[#0D7CFF] text-white transition-colors";
  tabStaff.className = isStaff
    ? "py-2 rounded-lg text-xs font-bold bg-[#0D7CFF] text-white transition-colors"
    : "py-2 rounded-lg text-xs font-bold text-slate-400 hover:text-white transition-colors";
}

document.getElementById("tab-login-cliente").addEventListener("click", () => setLoginTab("cliente"));
document.getElementById("tab-login-staff").addEventListener("click", () => setLoginTab("staff"));

// Login interno para Barberos / Admin con correo y contraseña
document.getElementById("panel-login-staff").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errEl = document.getElementById("staff-login-error");
  errEl.classList.add("hidden");

  if (!IS_SUPABASE_CONFIGURED) {
    errEl.textContent = "Primero pega tu llave pública en js/config/supabase.js.";
    errEl.classList.remove("hidden");
    return;
  }

  const email = document.getElementById("staff-email").value.trim();
  const password = document.getElementById("staff-password").value;
  const submitBtn = document.getElementById("btn-staff-submit");
  submitBtn.disabled = true;
  submitBtn.textContent = "Verificando...";

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  submitBtn.disabled = false;
  submitBtn.textContent = "Ingresar al panel";

  if (error) {
    errEl.textContent = "Correo o contraseña incorrectos.";
    errEl.classList.remove("hidden");
    return;
  }

  // Verificar rol en usuarios / perfiles si existe
  const user = data.user;
  document.getElementById("modal-login").classList.add("hidden");
  showToast(`¡Bienvenido, ${getUserFirstName(user)}! Sesión de equipo iniciada.`);

  const { data: perfil } = await supabase
    .from("perfiles")
    .select("rol")
    .eq("id", user.id)
    .maybeSingle();

  if (perfil?.rol === "admin") {
    window.location.href = "./pages/admin/index.html";
  } else if (perfil?.rol === "barbero") {
    window.location.href = "./pages/barbero/panel.html";
  }
});
["btn-login-nav", "btn-login-mobile"].forEach((id) => {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener("click", () => {
      document.getElementById("mobile-menu").classList.add("hidden");
      openLoginModal(null);
    });
  }
});
["btn-logout", "btn-logout-mobile"].forEach((id) => {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener("click", async () => {
      if (!supabase) return;
      await supabase.auth.signOut();
      sessionStorage.removeItem(PENDING_BOOKING_KEY);
      document.getElementById("mobile-menu").classList.add("hidden");
      showToast("Sesión cerrada.");
    });
  }
});

document.getElementById("btn-close-booking").addEventListener("click", () => {
  document.getElementById("modal-booking").classList.add("hidden");
});
document.getElementById("btn-success-close").addEventListener("click", () => {
  document.getElementById("modal-booking").classList.add("hidden");
});
document.getElementById("btn-success-my-appointments").addEventListener("click", async () => {
  document.getElementById("modal-booking").classList.add("hidden");
  await loadMyAppointments();
  renderMyAppointments();
  document.getElementById("modal-my-appointments").classList.remove("hidden");
});
document.getElementById("btn-close-my-appointments").addEventListener("click", () => {
  document.getElementById("modal-my-appointments").classList.add("hidden");
});
document.getElementById("btn-cancel-abort").addEventListener("click", () => {
  document.getElementById("form-cancel").classList.add("hidden");
});

document.getElementById("btn-ver-politicas").addEventListener("click", () => {
  document.getElementById("policies-modal-text").textContent = state.politica.texto_terminos;
  document.getElementById("modal-policies").classList.remove("hidden");
});
document.getElementById("btn-close-policies").addEventListener("click", () => {
  document.getElementById("modal-policies").classList.add("hidden");
});
document.getElementById("btn-policies-close-ok").addEventListener("click", () => {
  document.getElementById("modal-policies").classList.add("hidden");
});

["book-service", "book-barber"].forEach((id) => {
  document.getElementById(id).addEventListener("change", refreshSlots);
});
document.querySelectorAll("[data-time-filter]").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.timeFilter = btn.dataset.timeFilter;
    document.querySelectorAll("[data-time-filter]").forEach((b) => {
      b.classList.toggle("active", b === btn);
    });
    renderSlotGroups();
  });
});

document.getElementById("form-booking").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errEl = document.getElementById("book-error");
  errEl.classList.add("hidden");

  if (!IS_SUPABASE_CONFIGURED) {
    errEl.textContent = "Configura tu llave pública en js/config/supabase.js para guardar citas reales.";
    errEl.classList.remove("hidden");
    return;
  }
  if (!state.user) {
    errEl.textContent = "Primero inicia sesión con Google para agendar tu cita.";
    errEl.classList.remove("hidden");
    return;
  }
  if (!state.selectedSlotIso) {
    errEl.textContent = "Por favor elige una hora disponible.";
    errEl.classList.remove("hidden");
    return;
  }

  const srvId = Number(document.getElementById("book-service").value);
  const barbId = Number(document.getElementById("book-barber").value);
  const notas = document.getElementById("book-notes").value.trim();

  const { data, error } = await supabase
    .from("citas")
    .insert({
      cliente_id: state.user.id,
      barbero_id: barbId,
      servicio_id: srvId,
      inicio: state.selectedSlotIso,
      notas_cliente: notas || null,
      acepto_terminos: true,
    })
    .select("id, codigo_reserva, inicio, precio_acordado_cop, barberos(nombre_publico), servicios(nombre)")
    .single();

  if (error) {
    errEl.textContent = error.message;
    errEl.classList.remove("hidden");
    return;
  }

  await loadMyAppointments();
  document.getElementById("success-code").textContent = data.codigo_reserva;
  document.getElementById("success-details").innerHTML = `
    <div><strong class="text-white">Cliente:</strong> ${getUserDisplayName()}</div>
    <div><strong class="text-white">Servicio:</strong> ${data.servicios?.nombre || "Servicio"}</div>
    <div><strong class="text-white">Barbero:</strong> ${data.barberos?.nombre_publico || "Barbero"}</div>
    <div><strong class="text-white">Fecha:</strong> ${formatIsoDateBogota(data.inicio)} · ${formatIsoTimeBogota(data.inicio)}</div>
    <div><strong class="text-white">Valor:</strong> ${formatCOP(data.precio_acordado_cop)}</div>`;
  document.getElementById("form-booking").classList.add("hidden");
  document.getElementById("booking-success").classList.remove("hidden");
  if (window.lucide) window.lucide.createIcons();
});

document.getElementById("form-cancel").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errEl = document.getElementById("cancel-error");
  errEl.classList.add("hidden");

  const reason = document.getElementById("cancel-reason").value;
  const detail = document.getElementById("cancel-detail").value.trim();

  if (!reason) {
    errEl.textContent = "Debes seleccionar un motivo para cancelar.";
    errEl.classList.remove("hidden");
    return;
  }

  const { error } = await supabase.rpc("cancelar_cita", {
    p_cita_id: state.cancelTargetId,
    p_categoria: reason,
    p_detalle: detail || null,
  });

  if (error) {
    errEl.textContent = error.message;
    errEl.classList.remove("hidden");
    return;
  }

  showToast("Cita cancelada y horario liberado.");
  await loadMyAppointments();
  renderMyAppointments();
});

loadInitialData();
if (window.lucide) window.lucide.createIcons();
