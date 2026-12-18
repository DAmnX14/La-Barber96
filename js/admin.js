/*
 * LA BARBER — Panel privado de administración
 */
(function () {
  "use strict";

  const { store, util: U } = window.LaBarber;
  const $ = (s, root) => (root || document).querySelector(s);
  const $$ = (s, root) => Array.from((root || document).querySelectorAll(s));
  const esc = U.escapeHtml;

  const DAYS = [
    { n: 1, name: "Lunes" }, { n: 2, name: "Martes" }, { n: 3, name: "Miércoles" },
    { n: 4, name: "Jueves" }, { n: 5, name: "Viernes" }, { n: 6, name: "Sábado" }, { n: 0, name: "Domingo" },
  ];

  const ICON_WA = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 0 0 4.74 1.21h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2zm4.52 11.99c-.25-.12-1.47-.72-1.69-.81-.23-.08-.39-.12-.56.12-.16.25-.64.81-.78.97-.14.17-.29.19-.54.06-.25-.12-1.05-.39-1.99-1.23-.74-.66-1.23-1.47-1.38-1.72-.14-.25-.02-.38.11-.51.11-.11.25-.29.37-.43s.17-.25.25-.41c.08-.17.04-.31-.02-.43s-.56-1.34-.76-1.84c-.2-.48-.41-.42-.56-.43h-.48c-.17 0-.43.06-.66.31-.23.25-.86.85-.86 2.07 0 1.22.89 2.4 1.01 2.56.12.17 1.75 2.67 4.23 3.74.59.26 1.05.41 1.41.52.59.19 1.13.16 1.56.1.48-.07 1.47-.6 1.67-1.18.21-.58.21-1.07.14-1.18-.06-.11-.22-.17-.47-.29z"/></svg>';
  const ICON_TEL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>';

  const state = {
    config: null,
    today: null,
    tab: "turnos",
    view: "dia",
    day: null,
    filter: "activos",
    appts: [],
    hoursDraft: [],
  };

  if (store.demo) $("#demo-banner").hidden = false;

  /* ------------------------------------------------------------ */
  /* Utilidades                                                     */
  /* ------------------------------------------------------------ */

  let toastTimer;
  function toast(msg, isError) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.toggle("error", Boolean(isError));
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 3000);
  }
  const fail = (err) => {
    console.error(err);
    toast(U.friendlyError(err).message, true);
  };

  function refreshToday() {
    state.today = U.businessNow(state.config && state.config.timezone).date;
  }

  /** Número para wa.me: si es argentino sin código de país, se lo agrega. */
  function waNumberForClient(phone) {
    let d = U.onlyDigits(phone);
    if (String(phone).trim().startsWith("+")) return d;
    if (d.startsWith("0")) d = d.slice(1);
    if (d.length === 10) return "549" + d;
    return d;
  }

  function clientMessage(a) {
    const when = `${U.fmtLong(a.date)} a las ${U.timeLabel(a.date, a.time)}`;
    const first = a.name.split(" ")[0];
    if (a.status === "confirmado") return `Hola ${first}, tu turno en LA BARBER para el ${when} está CONFIRMADO${a.services ? ` (${a.services}${a.total != null ? `, ${U.money(a.total)}` : ""})` : ""}. ¡Te esperamos!`;
    if (a.status === "cancelado") return `Hola ${first}, te escribimos de LA BARBER: lamentablemente no podemos tomar tu turno del ${when}. Si querés, reservá otro horario desde nuestra página.`;
    return `Hola ${first}, te escribimos de LA BARBER por tu turno del ${when}.`;
  }

  /* ------------------------------------------------------------ */
  /* Sesión                                                         */
  /* ------------------------------------------------------------ */

  async function boot() {
    let session = null;
    try { session = await store.getSession(); } catch (err) { console.error(err); }
    if (session && session.isAdmin) return showPanel();
    if (session && !session.isAdmin) {
      await store.signOut();
      showLogin("Este usuario no tiene permisos de administrador.");
      return;
    }
    showLogin();
  }

  function showLogin(error) {
    $("#view-panel").hidden = true;
    $("#view-login").hidden = false;
    const box = $("#login-error");
    box.hidden = !error;
    box.textContent = error || "";
    if (store.demo) $("#login-email").value = "demo@labarber";
  }

  $("#login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("#login-btn");
    btn.disabled = true;
    btn.textContent = "Ingresando…";
    try {
      const s = await store.signIn($("#login-email").value.trim(), $("#login-pass").value);
      if (!s || !s.isAdmin) {
        await store.signOut();
        showLogin("Este usuario no tiene permisos de administrador.");
      } else {
        $("#login-pass").value = "";
        showPanel();
      }
    } catch (err) {
      showLogin(U.friendlyError(err).message);
    } finally {
      btn.disabled = false;
      btn.textContent = "Ingresar";
    }
  });

  $("#logout").addEventListener("click", async () => {
    await store.signOut();
    showLogin();
  });

  async function showPanel() {
    $("#view-login").hidden = true;
    $("#view-panel").hidden = false;
    try {
      state.config = await store.getConfig();
    } catch (err) {
      fail(err);
      return;
    }
    refreshToday();
    state.day = state.today;
    const initial = (location.hash || "").slice(1);
    selectTab($$(".tab").some((t) => t.dataset.tab === initial) ? initial : "turnos");
  }

  /* ------------------------------------------------------------ */
  /* Pestañas                                                       */
  /* ------------------------------------------------------------ */

  function selectTab(tab) {
    state.tab = tab;
    $$(".tab").forEach((t) => {
      t.classList.toggle("active", t.dataset.tab === tab);
      t.setAttribute("aria-selected", t.dataset.tab === tab);
    });
    $$(".tab-panel").forEach((p) => { p.hidden = p.dataset.panel !== tab; });
    history.replaceState(null, "", "#" + tab);
    window.scrollTo(0, 0);
    ({ turnos: loadAppointments, clientes: loadClients, precios: renderServicesEditor, horarios: renderHours, bloqueos: renderBlocks, ajustes: renderSettings })[tab]();
  }
  $$(".tab").forEach((t) => t.addEventListener("click", () => selectTab(t.dataset.tab)));

  /* ------------------------------------------------------------ */
  /* Turnos                                                         */
  /* ------------------------------------------------------------ */

  async function loadAppointments() {
    refreshToday();
    $$(".seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.view === state.view));
    $$("#status-filter .chip").forEach((c) => c.classList.toggle("active", c.dataset.status === state.filter));
    $("#day-nav").hidden = state.view !== "dia";
    $("#day-input").value = state.day;
    $("#day-label").textContent = state.day === state.today ? "Hoy · " + U.fmtShort(state.day) : U.fmtLong(state.day);

    const list = $("#appt-list");
    list.innerHTML = '<div class="spinner"></div>';
    try {
      const [fromToday, dayAppts] = await Promise.all([
        store.listAppointments(state.today, null),
        state.view === "dia" ? store.listAppointments(state.day, state.day) : Promise.resolve(null),
      ]);
      state.appts = state.view === "dia" ? dayAppts : fromToday;
      renderStats(fromToday);
      renderAppointments();
    } catch (err) {
      list.innerHTML = "";
      fail(err);
    }
  }

  function renderStats(fromToday) {
    const today = fromToday.filter((a) => a.date === state.today && a.status !== "cancelado");
    const pending = fromToday.filter((a) => a.status === "pendiente");
    const upcoming = fromToday.filter((a) => a.status !== "cancelado");
    $("#stats").innerHTML = `
      <div class="stat"><b>${today.length}</b><span>Turnos hoy</span></div>
      <div class="stat"><b>${pending.length}</b><span>Por confirmar</span></div>
      <div class="stat"><b>${upcoming.length}</b><span>Próximos</span></div>`;
    const badge = $("#badge-pend");
    badge.hidden = !pending.length;
    badge.textContent = pending.length;
  }

  function renderAppointments() {
    const f = state.filter;
    const items = state.appts.filter((a) =>
      f === "todos" ? true : f === "activos" ? a.status !== "cancelado" : a.status === f
    );
    const list = $("#appt-list");
    if (!items.length) {
      list.innerHTML = `<div class="empty"><strong>Sin turnos</strong>${state.view === "dia" ? "No hay turnos para este día con este filtro." : "No hay próximos turnos con este filtro."}</div>`;
      return;
    }
    const groups = {};
    items.forEach((a) => (groups[a.date] = groups[a.date] || []).push(a));
    list.innerHTML = Object.keys(groups).sort().map((date) => `
      <div class="date-group">
        ${state.view === "proximos" ? `<h3 class="date-group-title">${date === state.today ? "Hoy · " : ""}${esc(U.fmtLong(date))}</h3>` : ""}
        ${groups[date].map(apptCard).join("")}
      </div>`).join("");
  }

  function apptCard(a) {
    const created = a.created_at ? new Date(a.created_at).toLocaleString("es-AR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) : "";
    const actions = [];
    if (a.status === "pendiente") actions.push(`<button class="btn btn-sm btn-ok" data-act="confirmado" data-id="${a.id}">Confirmar</button>`);
    if (a.status !== "cancelado") actions.push(`<button class="btn btn-sm btn-danger" data-act="cancelado" data-id="${a.id}">Cancelar</button>`);
    if (a.status === "cancelado") actions.push(`<button class="btn btn-sm btn-ghost" data-act="pendiente" data-id="${a.id}">Reactivar</button>`);
    actions.push(`<a class="btn btn-sm btn-wa-sm" target="_blank" rel="noopener" href="${esc(U.waLink(waNumberForClient(a.phone), clientMessage(a)))}">Avisar por WhatsApp</a>`);
    return `
      <article class="appt ${a.status}">
        <div class="appt-time">${a.time}<small>${U.isAfterMidnight(a.time) ? "hs · madrug." : "hs"}</small></div>
        <div>
          <div class="appt-name">${esc(a.name)}<span class="status ${a.status}">${a.status}</span></div>
          ${a.services ? `<div class="appt-service">${esc(a.services)}${a.total != null ? `<b>${U.money(a.total)}</b>` : ""}</div>` : ""}
          <div class="appt-phone"><a href="tel:${esc(a.phone)}">${esc(a.phone)}</a>${created ? ` · pedido ${esc(created)}` : ""}</div>
          <div class="appt-actions">${actions.join("")}</div>
        </div>
      </article>`;
  }

  $("#appt-list").addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    const status = btn.dataset.act;
    const appt = state.appts.find((a) => a.id === btn.dataset.id);
    if (status === "cancelado" && !confirm(`¿Cancelar el turno de ${appt ? appt.name : "este cliente"}? El horario quedará libre.`)) return;
    btn.disabled = true;
    try {
      await store.setStatus(btn.dataset.id, status);
      toast(status === "confirmado" ? "Turno confirmado. Podés avisarle por WhatsApp." : status === "cancelado" ? "Turno cancelado." : "Turno reactivado.");
      await loadAppointments();
    } catch (err) {
      btn.disabled = false;
      if (/HORARIO_OCUPADO|duplicate|unique/i.test(String(err && err.message))) toast("Ese horario ya tiene otro turno activo.", true);
      else fail(err);
    }
  });

  $$(".seg-btn").forEach((b) => b.addEventListener("click", () => {
    state.view = b.dataset.view;
    if (state.view === "dia") state.day = state.day || state.today;
    loadAppointments();
  }));
  $$("#status-filter .chip").forEach((c) => c.addEventListener("click", () => {
    state.filter = c.dataset.status;
    $$("#status-filter .chip").forEach((x) => x.classList.toggle("active", x === c));
    renderAppointments();
  }));
  $("#day-prev").addEventListener("click", () => { state.day = U.addDays(state.day, -1); loadAppointments(); });
  $("#day-next").addEventListener("click", () => { state.day = U.addDays(state.day, 1); loadAppointments(); });
  $("#day-input").addEventListener("change", (e) => { if (e.target.value) { state.day = e.target.value; loadAppointments(); } });

  // Actualización automática cada minuto mientras se ven los turnos
  setInterval(() => {
    if (!$("#view-panel").hidden && state.tab === "turnos" && document.visibilityState === "visible") loadAppointments();
  }, 60000);

  /* ---- Exportar a Excel ---- */

  const DAY_NAMES = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
  const STATUS_LABEL = { pendiente: "Pendiente", confirmado: "Confirmado", cancelado: "Cancelado" };

  function exportRange(kind) {
    refreshToday();
    const [y, m] = state.today.split("-").map(Number);
    const first = (yy, mm) => `${yy}-${U.pad(mm)}-01`;
    const last = (yy, mm) => `${yy}-${U.pad(mm)}-${U.pad(new Date(yy, mm, 0).getDate())}`;
    if (kind === "proximos") return { from: state.today, to: null, label: "proximos" };
    if (kind === "mes") return { from: first(y, m), to: last(y, m), label: `${y}-${U.pad(m)}` };
    if (kind === "mes-anterior") {
      const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
      return { from: first(py, pm), to: last(py, pm), label: `${py}-${U.pad(pm)}` };
    }
    return { from: null, to: null, label: "todos" };
  }

  $("#export-xlsx").addEventListener("click", async () => {
    const btn = $("#export-xlsx");
    btn.disabled = true;
    try {
      const range = exportRange($("#export-range").value);
      const withCanceled = $("#export-canceled").checked;
      const list = (await store.listAppointments(range.from, range.to))
        .filter((a) => withCanceled || a.status !== "cancelado");
      if (!list.length) {
        toast("No hay turnos para descargar con ese filtro.", true);
        return;
      }
      const columns = [
        { title: "Fecha", width: 12, type: "date" },
        { title: "Día", width: 11 },
        { title: "Horario", width: 18 },
        { title: "Cliente", width: 26 },
        { title: "Teléfono", width: 16 },
        { title: "Servicio", width: 36 },
        { title: "Precio", width: 11, type: "money" },
        { title: "Estado", width: 12 },
        { title: "Pedido el", width: 17 },
      ];
      const rows = list.map((a) => [
        a.date,
        DAY_NAMES[U.parseDate(a.date).getDay()],
        U.isAfterMidnight(a.time) ? `${a.time} (madrugada)` : a.time,
        a.name,
        a.phone,
        a.services || "",
        a.total ?? "",
        STATUS_LABEL[a.status] || a.status,
        a.created_at ? new Date(a.created_at).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) : "",
      ]);
      const active = list.filter((a) => a.status !== "cancelado");
      const sum = active.reduce((acc, a) => acc + (Number(a.total) || 0), 0);
      const footer = ["", "", "", `${active.length} turno${active.length === 1 ? "" : "s"} activo${active.length === 1 ? "" : "s"}`, "", "Total (sin cancelados)", sum, "", ""];
      const blob = window.LaBarberXlsx.build({ sheetName: "Turnos", columns, rows, footer });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `la-barber-turnos-${range.label}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      toast(`Excel descargado: ${list.length} turno${list.length === 1 ? "" : "s"}.`);
    } catch (err) {
      fail(err);
    } finally {
      btn.disabled = false;
    }
  });

  /* ------------------------------------------------------------ */
  /* Clientes                                                       */
  /* ------------------------------------------------------------ */

  let clients = [];

  async function loadClients() {
    const list = $("#client-list");
    list.innerHTML = '<div class="spinner"></div>';
    try {
      const all = await store.listAppointments(null, null);
      refreshToday();
      const map = new Map();
      all.forEach((a) => {
        const k = U.onlyDigits(a.phone).slice(-10) || a.phone;
        const c = map.get(k) || { name: a.name, phone: a.phone, total: 0, done: 0, canceled: 0, last: null, next: null, history: [] };
        c.name = a.name; // nombre más reciente
        c.total++;
        if (a.status === "cancelado") c.canceled++;
        else if (a.date < state.today) { c.done++; c.last = !c.last || a.date > c.last ? a.date : c.last; }
        else if (!c.next || a.date + a.time < c.next) c.next = a.date + " " + a.time;
        c.history.push(a);
        map.set(k, c);
      });
      clients = [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "es"));
      renderClients();
    } catch (err) {
      list.innerHTML = "";
      fail(err);
    }
  }

  function renderClients() {
    const q = $("#client-search").value.trim().toLowerCase();
    const qd = U.onlyDigits(q);
    const items = clients.filter((c) => !q || c.name.toLowerCase().includes(q) || (qd && U.onlyDigits(c.phone).includes(qd)));
    const list = $("#client-list");
    if (!items.length) {
      list.innerHTML = `<div class="empty"><strong>${clients.length ? "Sin resultados" : "Todavía no hay clientes"}</strong>${clients.length ? "Probá con otra búsqueda." : "Aparecerán acá cuando reserven su primer turno."}</div>`;
      return;
    }
    list.innerHTML = `<p class="muted small" style="margin-bottom:6px">${items.length} cliente${items.length === 1 ? "" : "s"}</p>` + items.map((c, i) => {
      const meta = [
        `${c.total} turno${c.total === 1 ? "" : "s"}`,
        c.next ? `próximo: ${U.fmtShort(c.next.slice(0, 10))} ${c.next.slice(11)} hs` : null,
        c.last ? `último: ${U.fmtShort(c.last)}` : null,
        c.canceled ? `${c.canceled} cancelado${c.canceled === 1 ? "" : "s"}` : null,
      ].filter(Boolean).join(" · ");
      return `
        <div class="client">
          <div style="min-width:0">
            <div class="client-name">${esc(c.name)}</div>
            <div class="client-meta">${esc(c.phone)}</div>
            <div class="client-meta">${esc(meta)}</div>
            <details class="client-history"><summary>Ver historial</summary>
              ${c.history.slice().sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)).map((h) =>
                `<div>${esc(U.fmtShort(h.date))} · ${h.time} hs <span class="status ${h.status}">${h.status}</span></div>`).join("")}
            </details>
          </div>
          <div class="client-actions">
            <a class="icon-btn" href="tel:${esc(c.phone)}" aria-label="Llamar a ${esc(c.name)}">${ICON_TEL}</a>
            <a class="icon-btn" target="_blank" rel="noopener" href="https://wa.me/${waNumberForClient(c.phone)}" aria-label="WhatsApp de ${esc(c.name)}" data-i="${i}">${ICON_WA}</a>
          </div>
        </div>`;
    }).join("");
  }
  $("#client-search").addEventListener("input", renderClients);

  /* ------------------------------------------------------------ */
  /* Servicios y precios                                            */
  /* ------------------------------------------------------------ */

  let svcDraft = [];

  function renderServicesEditor() {
    svcDraft = (state.config.services || []).map((sv) => ({ ...sv }));
    const promo = state.config.promoPrice;
    $("#promo-on").checked = promo != null;
    $("#promo-price").value = promo != null ? promo : "";
    drawServices();
  }

  function drawServices() {
    $("#services-editor").innerHTML = svcDraft.length
      ? svcDraft.map((sv, i) => `
        <div class="svc-row">
          <input class="input" type="text" maxlength="60" value="${esc(sv.name)}" data-i="${i}" data-f="name" aria-label="Nombre del servicio" placeholder="Servicio">
          <div class="svc-price"><span>$</span><input class="input" type="number" inputmode="numeric" min="0" step="500" value="${esc(sv.price)}" data-i="${i}" data-f="price" aria-label="Precio"></div>
          <button class="icon-btn" type="button" data-del="${i}" aria-label="Quitar servicio">✕</button>
        </div>`).join("")
      : '<p class="muted small">Sin servicios: los clientes reservan sin elegir servicio.</p>';
    updatePromoHelp();
  }

  function updatePromoHelp() {
    const on = $("#promo-on").checked;
    $("#promo-field").hidden = !on;
    const sum = svcDraft.reduce((a, sv) => a + (Number(sv.price) || 0), 0);
    const promo = Number($("#promo-price").value) || 0;
    $("#promo-help").textContent = svcDraft.length > 1
      ? `Todos por separado suman ${U.money(sum)}${promo && promo < sum ? ` · el cliente ahorra ${U.money(sum - promo)}` : ""}.`
      : "La promo necesita al menos dos servicios.";
  }

  $("#services-editor").addEventListener("input", (e) => {
    const t = e.target;
    if (t.dataset.i === undefined) return;
    svcDraft[Number(t.dataset.i)][t.dataset.f] = t.dataset.f === "price" ? t.value : t.value;
    updatePromoHelp();
  });
  $("#services-editor").addEventListener("click", (e) => {
    const d = e.target.closest("[data-del]");
    if (!d) return;
    svcDraft.splice(Number(d.dataset.del), 1);
    drawServices();
  });
  $("#add-service").addEventListener("click", () => {
    svcDraft.push({ name: "", price: "" });
    drawServices();
    const inputs = $$("#services-editor input[data-f=name]");
    inputs[inputs.length - 1].focus();
  });
  $("#promo-on").addEventListener("change", updatePromoHelp);
  $("#promo-price").addEventListener("input", updatePromoHelp);

  $("#save-services").addEventListener("click", async () => {
    const list = svcDraft
      .map((sv) => ({ name: String(sv.name || "").trim().replace(/\s+/g, " "), price: Math.round(Number(sv.price)) }))
      .filter((sv) => sv.name || sv.price);
    if (list.some((sv) => sv.name.length < 2)) return toast("Cada servicio necesita un nombre.", true);
    if (list.some((sv) => !Number.isFinite(sv.price) || sv.price < 0)) return toast("Revisá los precios: tienen que ser números.", true);
    if (new Set(list.map((sv) => sv.name.toLowerCase())).size !== list.length) return toast("Hay dos servicios con el mismo nombre.", true);
    let promo = null;
    if ($("#promo-on").checked) {
      promo = Math.round(Number($("#promo-price").value));
      if (!Number.isFinite(promo) || promo <= 0) return toast("Poné el precio de la promo o desactivala.", true);
    }
    const btn = $("#save-services");
    btn.disabled = true;
    try {
      await store.saveServices(list, promo);
      state.config = await store.getConfig();
      renderServicesEditor();
      toast("Precios guardados.");
    } catch (err) {
      fail(err);
    } finally {
      btn.disabled = false;
    }
  });

  /* ------------------------------------------------------------ */
  /* Horarios de atención                                           */
  /* ------------------------------------------------------------ */

  function renderHours() {
    const c = state.config;
    ensureOption($("#set-slot"), c.slotMinutes, `${c.slotMinutes} minutos`);
    ensureOption($("#set-days"), c.daysAhead, `${c.daysAhead} días`);
    $("#set-slot").value = String(c.slotMinutes);
    $("#set-days").value = String(c.daysAhead);
    state.hoursDraft = c.hours.map((h) => ({ ...h }));
    drawHours();
  }

  function ensureOption(select, value, label) {
    if (![...select.options].some((o) => o.value === String(value))) {
      const o = document.createElement("option");
      o.value = String(value);
      o.textContent = label;
      select.appendChild(o);
    }
  }

  function drawHours() {
    $("#hours-editor").innerHTML = DAYS.map((d) => {
      const ranges = state.hoursDraft.map((h, idx) => ({ ...h, idx })).filter((h) => h.weekday === d.n)
        .sort((a, b) => a.open.localeCompare(b.open));
      const open = ranges.length > 0;
      return `
        <div class="day-row">
          <div class="day-row-head">
            <span class="day-row-name">${d.name}</span>
            <label class="switch"><span>${open ? "Abierto" : "Cerrado"}</span>
              <input type="checkbox" data-toggle="${d.n}" ${open ? "checked" : ""}><span class="track"></span>
            </label>
          </div>
          ${open ? `
            <div class="ranges">
              ${ranges.map((r) => `
                <div class="range">
                  <input class="input" type="time" step="300" value="${r.open}" data-idx="${r.idx}" data-field="open" aria-label="Desde">
                  <span>a</span>
                  <input class="input" type="time" step="300" value="${r.close}" data-idx="${r.idx}" data-field="close" aria-label="Hasta">
                  <button class="icon-btn" type="button" data-remove="${r.idx}" aria-label="Quitar franja">✕</button>
                </div>`).join("")}
            </div>
            <button class="link-btn add-range" type="button" data-add="${d.n}">+ Agregar franja</button>` : ""}
        </div>`;
    }).join("");
  }

  $("#hours-editor").addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.toggle !== undefined) {
      const wd = Number(t.dataset.toggle);
      if (t.checked) state.hoursDraft.push({ weekday: wd, open: "10:00", close: "20:00" });
      else state.hoursDraft = state.hoursDraft.filter((h) => h.weekday !== wd);
      drawHours();
    } else if (t.dataset.idx !== undefined) {
      state.hoursDraft[Number(t.dataset.idx)][t.dataset.field] = t.value;
    }
  });
  $("#hours-editor").addEventListener("click", (e) => {
    const add = e.target.closest("[data-add]");
    const rem = e.target.closest("[data-remove]");
    if (add) {
      const wd = Number(add.dataset.add);
      const last = state.hoursDraft.filter((h) => h.weekday === wd)
        .sort((a, b) => U.rangeEnd(b.open, b.close) - U.rangeEnd(a.open, a.close))[0];
      const lastEnd = last ? U.rangeEnd(last.open, last.close) : 10 * 60;
      if (lastEnd >= 24 * 60 + U.DAY_START - 30) return toast("Ese día ya está cubierto hasta la madrugada.", true);
      const start = U.fromMinutes(lastEnd);
      const end = U.fromMinutes(Math.min(lastEnd + 180, 24 * 60 + U.DAY_START));
      state.hoursDraft.push({ weekday: wd, open: start, close: end });
      drawHours();
    } else if (rem) {
      state.hoursDraft.splice(Number(rem.dataset.remove), 1);
      drawHours();
    }
  });

  $("#save-hours").addEventListener("click", async () => {
    const hours = state.hoursDraft.filter((h) => h.open && h.close);
    // Jornada de 06:00 a 06:00: una franja puede cerrar después de medianoche (ej. 15:00 a 02:00).
    const dayName = (wd) => DAYS.find((d) => d.n === wd).name;
    const badOpen = hours.find((h) => U.toMinutes(h.open) < U.DAY_START);
    if (badOpen) return toast(`Revisá el ${dayName(badOpen.weekday)}: las franjas deben empezar desde las 06:00. Los horarios de madrugada se cargan como cierre de la franja de la noche (ej. 15:00 a 02:00).`, true);
    const bad = hours.find((h) => h.close === h.open || (h.close < h.open && U.toMinutes(h.close) > U.DAY_START));
    if (bad) return toast(`Revisá el ${dayName(bad.weekday)}: la hora de cierre debe ser posterior a la de apertura (se puede cerrar después de medianoche, hasta las 06:00).`, true);
    for (const d of DAYS) {
      const r = hours.filter((h) => h.weekday === d.n).sort((a, b) => U.toMinutes(a.open) - U.toMinutes(b.open));
      for (let i = 1; i < r.length; i++) {
        if (U.toMinutes(r[i].open) < U.rangeEnd(r[i - 1].open, r[i - 1].close)) return toast(`Las franjas del ${d.name} se superponen.`, true);
      }
    }
    const btn = $("#save-hours");
    btn.disabled = true;
    try {
      const slotMinutes = Number($("#set-slot").value);
      const daysAhead = Number($("#set-days").value);
      await store.saveSettings({ whatsapp: state.config.whatsapp, slotMinutes, daysAhead });
      await store.saveHours(hours);
      state.config = await store.getConfig();
      renderHours();
      toast("Horarios guardados.");
    } catch (err) {
      fail(err);
    } finally {
      btn.disabled = false;
    }
  });

  /* ------------------------------------------------------------ */
  /* Bloqueos                                                       */
  /* ------------------------------------------------------------ */

  async function renderBlocks() {
    refreshToday();
    $("#bd-date").min = state.today;
    $("#bs-date").min = state.today;
    if (!$("#bs-date").value) $("#bs-date").value = state.today;
    try {
      state.config = await store.getConfig();
    } catch (err) { fail(err); }
    drawBlockedDates();
    drawBlockSlots();
  }

  function drawBlockedDates() {
    const items = state.config.blockedDates.filter((b) => b.date >= state.today);
    $("#blocked-dates").innerHTML = items.length
      ? items.map((b) => `
          <div class="blocked-item">
            <div><strong style="color:var(--cream)">${esc(U.fmtLong(b.date))}</strong>${b.reason ? `<div class="muted small">${esc(b.reason)}</div>` : ""}</div>
            <button class="btn btn-sm btn-ghost" data-unblock-date="${b.date}">Desbloquear</button>
          </div>`).join("")
      : '<p class="muted small">No hay días bloqueados.</p>';
  }

  $("#block-date-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const date = $("#bd-date").value;
    if (!date) return;
    try {
      const active = (await store.listAppointments(date, date)).filter((a) => a.status !== "cancelado");
      if (active.length && !confirm(`Ese día tiene ${active.length} turno(s) activo(s). Se bloqueará el día igualmente; recordá avisarles. ¿Continuar?`)) return;
      await store.addBlockedDate(date, $("#bd-reason").value.trim());
      $("#bd-date").value = "";
      $("#bd-reason").value = "";
      toast("Día bloqueado.");
      await renderBlocks();
    } catch (err) { fail(err); }
  });

  $("#blocked-dates").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-unblock-date]");
    if (!b) return;
    try {
      await store.removeBlockedDate(b.dataset.unblockDate);
      toast("Día desbloqueado.");
      await renderBlocks();
    } catch (err) { fail(err); }
  });

  async function drawBlockSlots() {
    const date = $("#bs-date").value;
    const box = $("#block-slots");
    if (!date) { box.innerHTML = ""; return; }
    if (state.config.blockedDates.some((b) => b.date === date)) {
      box.innerHTML = '<div class="empty"><strong>Día bloqueado completo</strong>Desbloquealo arriba para gestionar horarios puntuales.</div>';
      return;
    }
    const slots = U.slotsForDate(state.config, date);
    if (!slots.length) {
      box.innerHTML = '<div class="empty"><strong>Sin atención</strong>Ese día está cerrado según los horarios de atención.</div>';
      return;
    }
    box.innerHTML = '<div class="spinner"></div>';
    try {
      const [blocked, appts] = await Promise.all([store.getBlockedSlots(date, date), store.listAppointments(date, date)]);
      const bset = new Set(blocked.map((b) => b.time));
      const taken = new Map(appts.filter((a) => a.status !== "cancelado").map((a) => [a.time, a]));
      box.innerHTML = `<div class="slots">${slots.map((t) => {
        if (taken.has(t)) return `<button class="slot is-taken" type="button" disabled title="${esc(taken.get(t).name)}">${t}</button>`;
        const isB = bset.has(t);
        return `<button class="slot${isB ? " is-blocked" : ""}" type="button" data-slot="${t}" data-blocked="${isB}" aria-pressed="${isB}">${t}</button>`;
      }).join("")}</div>`;
    } catch (err) {
      box.innerHTML = "";
      fail(err);
    }
  }

  $("#bs-date").addEventListener("change", drawBlockSlots);
  $("#block-slots").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-slot]");
    if (!b) return;
    const date = $("#bs-date").value;
    b.disabled = true;
    try {
      if (b.dataset.blocked === "true") await store.removeBlockedSlot(date, b.dataset.slot);
      else await store.addBlockedSlot(date, b.dataset.slot);
      await drawBlockSlots();
    } catch (err) {
      b.disabled = false;
      fail(err);
    }
  });

  /* ------------------------------------------------------------ */
  /* WhatsApp y QR                                                  */
  /* ------------------------------------------------------------ */

  const publicUrl = () => {
    const u = new URL("./", location.href);
    u.hash = "";
    u.search = "";
    return u.href;
  };

  function renderSettings() {
    $("#set-wa").value = state.config.whatsapp || "";
    updateWaTest();
    const saved = localStorage.getItem("labarber-qr-url");
    $("#qr-url").value = saved || publicUrl();
    drawQR();
  }

  function updateWaTest() {
    $("#wa-test").href = U.waLink($("#set-wa").value, "Prueba del sistema de turnos de LA BARBER");
  }
  $("#set-wa").addEventListener("input", updateWaTest);

  $("#wa-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const num = U.onlyDigits($("#set-wa").value);
    if (num.length < 10 || num.length > 15) return toast("Revisá el número: debe incluir código de país y de área.", true);
    try {
      await store.saveSettings({ whatsapp: num, slotMinutes: state.config.slotMinutes, daysAhead: state.config.daysAhead });
      state.config.whatsapp = num;
      $("#set-wa").value = num;
      toast("Número de WhatsApp guardado.");
    } catch (err) { fail(err); }
  });

  let qr = null;
  function drawQR() {
    const url = $("#qr-url").value.trim() || publicUrl();
    qr = window.qrcode(0, "M");
    qr.addData(url);
    qr.make();
    $("#qr-code").innerHTML = qr.createSvgTag({ cellSize: 6, margin: 0, scalable: true });
  }
  $("#qr-url").addEventListener("input", () => {
    const v = $("#qr-url").value.trim();
    if (v && v !== publicUrl()) localStorage.setItem("labarber-qr-url", v);
    else localStorage.removeItem("labarber-qr-url");
    drawQR();
  });

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  $("#qr-download").addEventListener("click", async () => {
    if (!qr) drawQR();
    const W = 1200, H = 1700;
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const g = cv.getContext("2d");
    g.fillStyle = "#05060c";
    g.fillRect(0, 0, W, H);
    g.strokeStyle = "rgba(232,223,201,0.45)";
    g.lineWidth = 3;
    g.strokeRect(40, 40, W - 80, H - 80);
    g.strokeStyle = "rgba(232,223,201,0.2)";
    g.strokeRect(56, 56, W - 112, H - 112);

    try {
      const logo = await loadImage("assets/logo-la-barber.png");
      const lw = 520, lh = lw * (logo.height / logo.width);
      g.drawImage(logo, (W - lw) / 2, 90, lw, lh);
    } catch (_) { /* sin logo */ }

    const n = qr.getModuleCount();
    const size = 760, cell = size / n, x0 = (W - size) / 2, y0 = 720;
    g.fillStyle = "#e8dfc9";
    g.fillRect(x0 - 40, y0 - 40, size + 80, size + 80);
    g.fillStyle = "#05060c";
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (qr.isDark(r, c)) g.fillRect(Math.floor(x0 + c * cell), Math.floor(y0 + r * cell), Math.ceil(cell), Math.ceil(cell));
      }
    }
    g.fillStyle = "#e8dfc9";
    g.textAlign = "center";
    g.font = "500 54px Oswald, 'Arial Narrow', sans-serif";
    g.fillText("ESCANEÁ Y RESERVÁ TU TURNO", W / 2, y0 + size + 130);

    const a = document.createElement("a");
    a.download = "la-barber-qr-reservas.png";
    a.href = cv.toDataURL("image/png");
    a.click();
  });

  $("#qr-print").addEventListener("click", () => window.print());

  boot();
})();
