/*
 * LA BARBER — Página pública de reservas
 */
(function () {
  "use strict";

  const { store, util } = window.LaBarber;
  const U = util;
  const $ = (sel) => document.querySelector(sel);

  const state = {
    config: null,
    today: null,        // "YYYY-MM-DD" en la zona horaria del negocio
    nowMin: 0,
    maxDate: null,
    taken: new Set(),   // "fecha|hora"
    blocked: new Set(), // "fecha|hora"
    month: null,        // Date (día 1 del mes visible)
    date: null,
    time: null,
    name: "",
    phone: "",
    loading: false,
    lastSubmit: null,   // evita crear dos veces la misma solicitud
  };

  const ROUTES = { "": "home", "#reservar": 1, "#datos": 2, "#confirmar": 3, "#listo": "done" };
  const HASH_OF = { 1: "#reservar", 2: "#datos", 3: "#confirmar", done: "#listo" };

  if (store.demo) $("#demo-banner").hidden = false;

  /* ------------------------------------------------------------ */
  /* Utilidades de interfaz                                         */
  /* ------------------------------------------------------------ */

  let toastTimer;
  function toast(msg, isError) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.toggle("error", Boolean(isError));
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
  }

  const key = (d, t) => `${d}|${t}`;

  function refreshNow() {
    const tz = (state.config && state.config.timezone) || undefined;
    const n = U.businessNow(tz);
    state.today = n.date;
    state.nowMin = n.minutes;
    if (state.config) state.maxDate = U.addDays(state.today, Number(state.config.daysAhead) || 30);
  }

  /** Horarios de una fecha con su estado. */
  function slotsInfo(date) {
    const blockedDay = state.config.blockedDates.some((b) => b.date === date);
    return U.slotsForDate(state.config, date).map((time) => {
      let reason = null;
      if (blockedDay) reason = "blocked";
      else if (date === state.today && U.jornadaMin(time) <= state.nowMin) reason = "past";
      else if (state.blocked.has(key(date, time))) reason = "blocked";
      else if (state.taken.has(key(date, time))) reason = "taken";
      return { time, available: !reason, reason };
    });
  }

  function dayStatus(date) {
    if (date < state.today || date > state.maxDate) return "off";
    if (state.config.blockedDates.some((b) => b.date === date)) return "off";
    const slots = slotsInfo(date);
    if (!slots.length) return "off";
    return slots.some((s) => s.available) ? "available" : "full";
  }

  /* ------------------------------------------------------------ */
  /* Carga de datos                                                 */
  /* ------------------------------------------------------------ */

  async function loadAvailability() {
    refreshNow();
    const [taken, blocked] = await Promise.all([
      store.getTakenSlots(state.today, state.maxDate),
      store.getBlockedSlots(state.today, state.maxDate),
    ]);
    state.taken = new Set(taken.map((t) => key(t.date, t.time)));
    state.blocked = new Set(blocked.map((t) => key(t.date, t.time)));
  }

  let loadPromise = null;
  function ensureLoaded(force) {
    if (state.config && !force) return Promise.resolve(true);
    if (loadPromise && !force) return loadPromise;
    loadPromise = doLoad().finally(() => { loadPromise = null; });
    return loadPromise;
  }

  async function doLoad() {
    state.loading = true;
    $("#cal-grid").innerHTML = '<div class="spinner" style="grid-column:1/-1"></div>';
    try {
      state.config = await store.getConfig();
      refreshNow();
      await loadAvailability();
      if (!state.month) {
        const d = U.parseDate(state.today);
        state.month = new Date(d.getFullYear(), d.getMonth(), 1, 12);
      }
      $("#config-error").hidden = true;
      return true;
    } catch (err) {
      console.error(err);
      const box = $("#config-error");
      box.textContent = "No pudimos cargar los horarios. " + U.friendlyError(err).message;
      box.hidden = false;
      $("#cal-grid").innerHTML = "";
      return false;
    } finally {
      state.loading = false;
    }
  }

  /* ------------------------------------------------------------ */
  /* Calendario                                                     */
  /* ------------------------------------------------------------ */

  const DOW = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"];

  function renderCalendar() {
    const m = state.month;
    const year = m.getFullYear();
    const month = m.getMonth();
    const monthTxt = m.toLocaleDateString("es-AR", { month: "long", year: "numeric" });
    $("#cal-month").textContent = monthTxt.charAt(0).toUpperCase() + monthTxt.slice(1);

    const first = U.parseDate(state.today);
    const last = U.parseDate(state.maxDate);
    $("#cal-prev").disabled = year === first.getFullYear() && month === first.getMonth();
    $("#cal-next").disabled = year === last.getFullYear() && month === last.getMonth();

    const html = DOW.map((d) => `<div class="cal-dow" role="columnheader">${d}</div>`);
    const offset = (new Date(year, month, 1).getDay() + 6) % 7; // semana empieza el lunes
    for (let i = 0; i < offset; i++) html.push('<div class="cal-empty"></div>');

    const daysInMonth = new Date(year, month + 1, 0).getDate();
    for (let day = 1; day <= daysInMonth; day++) {
      const date = `${year}-${U.pad(month + 1)}-${U.pad(day)}`;
      const st = dayStatus(date);
      const classes = ["cal-day"];
      if (st === "available") classes.push("available");
      if (st === "full") classes.push("full");
      if (date === state.today) classes.push("today");
      if (date === state.date) classes.push("selected");
      const label = U.fmtLong(date) + (st === "available" ? "" : st === "full" ? ", sin horarios libres" : ", sin atención");
      html.push(
        `<button type="button" class="${classes.join(" ")}" data-date="${date}" ${st === "available" ? "" : "disabled"}
          aria-label="${label}" aria-pressed="${date === state.date}">${day}</button>`
      );
    }
    $("#cal-grid").innerHTML = html.join("");
  }

  const nextDayName = (date) =>
    U.parseDate(U.addDays(date, 1)).toLocaleDateString("es-AR", { weekday: "long" });

  function renderSlots() {
    const box = $("#slots");
    if (!state.date) {
      $("#slots-title").textContent = "Horarios";
      box.innerHTML = '<div class="empty"><strong>Elegí una fecha</strong>para ver los horarios disponibles.</div>';
      return;
    }
    $("#slots-title").textContent = U.fmtShort(state.date);
    const slots = slotsInfo(state.date);
    if (!slots.some((s) => s.available)) {
      box.innerHTML = '<div class="empty"><strong>Sin horarios libres</strong>Probá con otra fecha.</div>';
      return;
    }
    const groups = [
      { label: "Mañana", items: slots.filter((s) => U.jornadaMin(s.time) < 14 * 60) },
      { label: "Tarde", items: slots.filter((s) => U.jornadaMin(s.time) >= 14 * 60 && U.jornadaMin(s.time) < 19 * 60) },
      { label: "Noche", items: slots.filter((s) => U.jornadaMin(s.time) >= 19 * 60 && U.jornadaMin(s.time) < 24 * 60) },
      { label: "Después de medianoche · madrugada del " + nextDayName(state.date), items: slots.filter((s) => U.jornadaMin(s.time) >= 24 * 60) },
    ].filter((g) => g.items.length);

    box.innerHTML = groups.map((g) => `
      <div class="slots-group">
        <p class="slots-label">${g.label}</p>
        <div class="slots">
          ${g.items.map((s) => `
            <button type="button" class="slot${s.time === state.time ? " selected" : ""}" data-time="${s.time}"
              ${s.available ? "" : "disabled"} aria-pressed="${s.time === state.time}"
              aria-label="${s.time} ${s.available ? "disponible" : "no disponible"}">${s.time}</button>`).join("")}
        </div>
      </div>`).join("");
  }

  function updateStep1Bar() {
    const ok = Boolean(state.date && state.time);
    $("#to-step-2").disabled = !ok;
    $("#hint-1").innerHTML = ok
      ? `<strong>${U.escapeHtml(U.fmtShort(state.date))} · ${U.escapeHtml(U.timeLabel(state.date, state.time))}</strong>`
      : state.date ? "Ahora elegí un horario" : "Seleccioná fecha y horario";
  }

  $("#cal-grid").addEventListener("click", async (e) => {
    const btn = e.target.closest(".cal-day");
    if (!btn || btn.disabled) return;
    state.date = btn.dataset.date;
    state.time = null;
    renderCalendar();
    renderSlots();
    updateStep1Bar();
    // Actualiza disponibilidad en segundo plano por si otro cliente reservó.
    try {
      await loadAvailability();
      renderCalendar();
      renderSlots();
    } catch (_) { /* se mantiene la información ya cargada */ }
    if (window.matchMedia("(max-width: 700px)").matches) {
      $("#slots-card").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });

  $("#slots").addEventListener("click", (e) => {
    const btn = e.target.closest(".slot");
    if (!btn || btn.disabled) return;
    state.time = btn.dataset.time;
    renderSlots();
    updateStep1Bar();
  });

  $("#cal-prev").addEventListener("click", () => {
    state.month = new Date(state.month.getFullYear(), state.month.getMonth() - 1, 1, 12);
    renderCalendar();
  });
  $("#cal-next").addEventListener("click", () => {
    state.month = new Date(state.month.getFullYear(), state.month.getMonth() + 1, 1, 12);
    renderCalendar();
  });

  $("#to-step-2").addEventListener("click", () => go(2));

  /* ------------------------------------------------------------ */
  /* Paso 2: datos                                                  */
  /* ------------------------------------------------------------ */

  const STORAGE_CLIENT = "labarber-cliente";
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_CLIENT) || "null");
    if (saved) { state.name = saved.name || ""; state.phone = saved.phone || ""; }
  } catch (_) { /* sin datos guardados */ }

  function validateData(showErrors) {
    const name = $("#in-name").value.trim().replace(/\s+/g, " ");
    const phone = $("#in-phone").value.trim();
    const digits = U.onlyDigits(phone);
    const errName = name.length < 3 ? "Ingresá tu nombre y apellido." : !/\S+\s+\S+/.test(name) ? "Ingresá también tu apellido." : "";
    const errPhone = digits.length < 8 || digits.length > 15 ? "Ingresá un teléfono válido (al menos 8 números)." : "";
    if (showErrors) {
      $("#err-name").textContent = errName;
      $("#err-phone").textContent = errPhone;
      $("#in-name").classList.toggle("invalid", Boolean(errName));
      $("#in-phone").classList.toggle("invalid", Boolean(errPhone));
    }
    return { ok: !errName && !errPhone, name, phone };
  }

  ["#in-name", "#in-phone"].forEach((sel) =>
    $(sel).addEventListener("input", () => {
      if ($(sel).classList.contains("invalid")) validateData(true);
    })
  );

  function submitData() {
    const v = validateData(true);
    if (!v.ok) {
      (($("#in-name").classList.contains("invalid") && $("#in-name")) || $("#in-phone")).focus();
      return;
    }
    state.name = v.name;
    state.phone = v.phone;
    try { localStorage.setItem(STORAGE_CLIENT, JSON.stringify({ name: v.name, phone: v.phone })); } catch (_) { /* opcional */ }
    go(3);
  }
  $("#to-step-3").addEventListener("click", submitData);
  $("#form-data").addEventListener("submit", (e) => { e.preventDefault(); submitData(); });

  /* ------------------------------------------------------------ */
  /* Paso 3: revisión y WhatsApp                                    */
  /* ------------------------------------------------------------ */

  function buildMessage() {
    return [
      "Hola, quiero solicitar un turno en LA BARBER.",
      "",
      `Nombre: ${state.name}`,
      `Teléfono: ${state.phone}`,
      `Fecha: ${U.fmtLong(state.date)}`,
      `Horario: ${U.timeLabel(state.date, state.time)}`,
      "",
      "¡Espero la confirmación del turno!",
    ].join("\n");
  }

  function renderSummary() {
    $("#r-name").textContent = state.name;
    $("#r-phone").textContent = state.phone;
    $("#r-date").textContent = U.fmtLong(state.date);
    $("#r-time").textContent = U.timeLabel(state.date, state.time);
    $("#submit-error").hidden = true;
  }

  document.querySelectorAll("[data-goto]").forEach((b) =>
    b.addEventListener("click", () => go(Number(b.dataset.goto)))
  );

  $("#btn-whatsapp").addEventListener("click", async () => {
    const btn = $("#btn-whatsapp");
    const label = btn.querySelector("span");
    const fingerprint = [state.date, state.time, state.name, U.onlyDigits(state.phone)].join("|");
    const url = U.waLink(state.config.whatsapp, buildMessage());

    if (state.lastSubmit !== fingerprint) {
      btn.disabled = true;
      label.textContent = "Reservando…";
      try {
        await store.createAppointment({ date: state.date, time: state.time, name: state.name, phone: state.phone });
        state.lastSubmit = fingerprint;
      } catch (err) {
        console.error(err);
        const fe = U.friendlyError(err);
        const box = $("#submit-error");
        box.textContent = fe.message;
        box.hidden = false;
        if (["HORARIO_OCUPADO", "HORARIO_BLOQUEADO", "HORARIO_PASADO", "FECHA_BLOQUEADA", "FUERA_DE_HORARIO", "FECHA_FUERA_DE_RANGO"].includes(fe.code)) {
          state.time = null;
          try { await ensureLoaded(true); } catch (_) { /* ignorar */ }
          toast(fe.message, true);
          go(1);
        }
        return;
      } finally {
        btn.disabled = false;
        label.textContent = "Confirmar turno por WhatsApp";
      }
    }

    $("#d-name").textContent = state.name.split(" ")[0];
    $("#d-when").textContent = `${U.fmtLong(state.date)} a las ${U.timeLabel(state.date, state.time)}`;
    $("#d-wa").href = url;
    go("done");
    const win = window.open(url, "_blank", "noopener");
    if (!win) window.location.href = url;
  });

  $("#d-home").addEventListener("click", (e) => {
    e.preventDefault();
    state.date = null;
    state.time = null;
    state.lastSubmit = null;
    history.replaceState(null, "", location.pathname + location.search);
    route();
  });

  /* ------------------------------------------------------------ */
  /* Navegación                                                     */
  /* ------------------------------------------------------------ */

  function go(step) {
    const hash = HASH_OF[step];
    if (location.hash === hash) route();
    else location.hash = hash;
  }

  function setStepper(step) {
    document.querySelectorAll(".steps li").forEach((li) => {
      const n = Number(li.dataset.step);
      li.classList.toggle("active", n === step);
      li.classList.toggle("done", step === "done" || n < step);
    });
    $(".steps").hidden = step === "done";
  }

  async function route() {
    let view = ROUTES[location.hash] ?? "home";

    // Protecciones: no se puede saltar pasos
    if ((view === 2 || view === 3) && !(state.date && state.time)) view = 1;
    if (view === 3 && !state.name) view = 2;
    if (view === "done" && !state.lastSubmit) view = state.date ? 3 : 1;
    if (HASH_OF[view] && location.hash !== HASH_OF[view] && view !== "home") {
      history.replaceState(null, "", HASH_OF[view]);
    }

    const isHome = view === "home";
    $("#view-home").hidden = !isHome;
    $("#view-booking").hidden = isHome;
    $("#btn-back").style.visibility = view === "done" ? "hidden" : "visible";
    ["1", "2", "3", "done"].forEach((s) => { $(`#step-${s}`).hidden = String(view) !== s; });
    if (isHome) return;

    setStepper(view);
    window.scrollTo(0, 0);
    const section = $(`#step-${view}`);
    section.classList.remove("fade-in");
    void section.offsetWidth;
    section.classList.add("fade-in");

    if (view === 1) {
      if (await ensureLoaded()) {
        refreshNow();
        try { await loadAvailability(); } catch (_) { /* usa lo ya cargado */ }
        if (state.date && dayStatus(state.date) !== "available") { state.date = null; state.time = null; }
        if (state.time && !slotsInfo(state.date).find((s) => s.time === state.time && s.available)) state.time = null;
        renderCalendar();
        renderSlots();
        updateStep1Bar();
      }
    } else if (view === 2) {
      $("#in-name").value = state.name;
      $("#in-phone").value = state.phone;
      $("#hint-2").innerHTML = `<strong>${U.escapeHtml(U.fmtShort(state.date))} · ${U.escapeHtml(U.timeLabel(state.date, state.time))}</strong>`;
      if (!state.name) setTimeout(() => $("#in-name").focus(), 250);
    } else if (view === 3) {
      renderSummary();
    }
  }

  $("#btn-back").addEventListener("click", () => {
    const view = ROUTES[location.hash];
    if (view === 3) go(2);
    else if (view === 2) go(1);
    else { history.replaceState(null, "", location.pathname + location.search); route(); }
  });

  window.addEventListener("hashchange", route);
  route();

  // Precarga los datos mientras el cliente está en la pantalla principal.
  ensureLoaded().catch(() => {});
})();
