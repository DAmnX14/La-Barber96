/*
 * LA BARBER — Capa de datos y utilidades compartidas.
 * Usa Supabase si está configurado; si no, un modo demo con localStorage.
 */
(function () {
  "use strict";

  const cfg = window.LA_BARBER_CONFIG || {};
  const hasSupabase = Boolean(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && window.supabase);
  const DEFAULT_TZ = "America/Argentina/Buenos_Aires";

  /* ------------------------------------------------------------------ */
  /* Utilidades de fecha y hora                                           */
  /* ------------------------------------------------------------------ */

  const pad = (n) => String(n).padStart(2, "0");
  const toHHMM = (t) => String(t || "").slice(0, 5);
  const toMinutes = (hhmm) => {
    const [h, m] = toHHMM(hhmm).split(":").map(Number);
    return h * 60 + m;
  };
  const fromMinutes = (min) => {
    const m = ((min % 1440) + 1440) % 1440;
    return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  };

  /*
   * La jornada de atención va de 06:00 a 06:00 del día siguiente.
   * Un turno a las 00:30 de la fecha "sábado" es la madrugada del domingo:
   * pertenece a la noche del sábado.
   */
  const DAY_START = 6 * 60;
  /** Minutos dentro de la jornada (00:30 -> 1470). */
  const jornadaMin = (hhmm) => {
    const m = toMinutes(hhmm);
    return m < DAY_START ? m + 1440 : m;
  };
  const isAfterMidnight = (hhmm) => toMinutes(hhmm) < DAY_START;
  /** Minutos de cierre de una franja (si cierra a las 02:00, son 26:00). */
  const rangeEnd = (open, close) => (toMinutes(close) <= toMinutes(open) ? toMinutes(close) + 1440 : toMinutes(close));
  const byJornada = (a, b) => (a.date === b.date ? jornadaMin(a.time) - jornadaMin(b.time) : a.date.localeCompare(b.date));

  /** Fecha y hora actuales en la zona horaria del negocio. */
  function nowInTz(tz) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz || DEFAULT_TZ,
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date());
    const get = (t) => parts.find((p) => p.type === t).value;
    return { date: `${get("year")}-${get("month")}-${get("day")}`, minutes: Number(get("hour")) * 60 + Number(get("minute")) };
  }

  /**
   * Jornada actual del negocio: entre las 00:00 y las 06:00 todavía es la
   * noche del día anterior (minutes puede valer más de 1440).
   */
  function businessNow(tz) {
    const n = nowInTz(tz);
    if (n.minutes < DAY_START) return { date: addDays(n.date, -1), minutes: n.minutes + 1440 };
    return n;
  }

  /** "2026-12-18" -> Date local (mediodía, para evitar saltos de horario). */
  const parseDate = (s) => {
    const [y, m, d] = s.split("-").map(Number);
    return new Date(y, m - 1, d, 12);
  };
  const toISODate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const addDays = (s, n) => {
    const d = parseDate(s);
    d.setDate(d.getDate() + n);
    return toISODate(d);
  };

  const fmtLong = (s) => {
    const txt = parseDate(s).toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    return txt.charAt(0).toUpperCase() + txt.slice(1);
  };
  const fmtShort = (s) => {
    const txt = parseDate(s).toLocaleDateString("es-AR", { weekday: "short", day: "numeric", month: "short" });
    return txt.charAt(0).toUpperCase() + txt.slice(1);
  };

  /** Todos los horarios posibles de una fecha según la configuración. */
  function slotsForDate(config, dateStr) {
    const weekday = parseDate(dateStr).getDay();
    const step = Number(config.slotMinutes) || 30;
    const out = [];
    config.hours
      .filter((h) => Number(h.weekday) === weekday)
      .forEach((h) => {
        const end = rangeEnd(h.open, h.close);
        for (let t = toMinutes(h.open); t + step <= end; t += step) out.push(fromMinutes(t));
      });
    return [...new Set(out)].sort((a, b) => jornadaMin(a) - jornadaMin(b));
  }

  /** "00:30 hs (madrugada del domingo 20)" o "10:30 hs". */
  function timeLabel(dateStr, time) {
    if (!isAfterMidnight(time)) return `${time} hs`;
    const next = parseDate(addDays(dateStr, 1)).toLocaleDateString("es-AR", { weekday: "long", day: "numeric" });
    return `${time} hs (madrugada del ${next})`;
  }

  const money = (n) => "$" + Number(n || 0).toLocaleString("es-AR", { maximumFractionDigits: 0 });

  /** Precio de una selección de servicios (aplica la promo si eligió todos). */
  function priceFor(config, names) {
    const list = (config.services || []).filter((sv) => names.includes(sv.name));
    const regular = list.reduce((a, sv) => a + Number(sv.price), 0);
    const all = (config.services || []).length;
    const promo = config.promoPrice != null && all > 1 && list.length === all;
    return { regular, total: promo ? Number(config.promoPrice) : regular, promo, names: list.map((sv) => sv.name) };
  }

  const escapeHtml = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  const onlyDigits = (s) => String(s || "").replace(/\D/g, "");

  const waLink = (number, text) =>
    `https://wa.me/${onlyDigits(number)}?text=${encodeURIComponent(text)}`;

  const ERRORS = {
    NOMBRE_INVALIDO: "Ingresá tu nombre y apellido.",
    TELEFONO_INVALIDO: "Ingresá un número de teléfono válido.",
    HORARIO_PASADO: "Ese horario ya pasó. Elegí otro, por favor.",
    FECHA_FUERA_DE_RANGO: "Esa fecha todavía no está habilitada para reservas.",
    FECHA_BLOQUEADA: "Ese día no hay atención. Elegí otra fecha.",
    HORARIO_BLOQUEADO: "Ese horario no está disponible. Elegí otro.",
    FUERA_DE_HORARIO: "Ese horario está fuera del horario de atención.",
    SERVICIO_INVALIDO: "Elegí al menos un servicio.",
    DEMASIADOS_TURNOS: "Ya tenés varios turnos solicitados. Escribinos por WhatsApp si necesitás otro.",
    HORARIO_OCUPADO: "¡Uy! Alguien acaba de reservar ese horario. Elegí otro, por favor.",
  };
  function friendlyError(err) {
    const msg = String((err && (err.message || err.error_description)) || err || "");
    const code = Object.keys(ERRORS).find((k) => msg.includes(k));
    if (code) return { code, message: ERRORS[code] };
    if (/Invalid login credentials/i.test(msg)) return { code: "LOGIN", message: "Email o contraseña incorrectos." };
    if (/Failed to fetch|NetworkError|network/i.test(msg)) return { code: "RED", message: "No hay conexión. Revisá tu internet e intentá de nuevo." };
    return { code: "ERROR", message: "Ocurrió un error inesperado. Intentá de nuevo en unos segundos." };
  }

  /* ------------------------------------------------------------------ */
  /* Adaptador Supabase                                                   */
  /* ------------------------------------------------------------------ */

  function supabaseStore() {
    const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, storageKey: "labarber-admin" },
    });
    const check = ({ data, error }) => {
      if (error) throw error;
      return data;
    };
    const mapAppt = (a) => ({ ...a, time: toHHMM(a.time) });

    return {
      demo: false,
      async getConfig() {
        const [settings, hours, blocked, services] = await Promise.all([
          sb.from("settings").select("*").eq("id", 1).single().then(check),
          sb.from("working_hours").select("*").order("weekday").order("open_time").then(check),
          sb.from("blocked_dates").select("*").order("date").then(check),
          sb.from("services").select("*").eq("active", true).order("position").order("id")
            .then(({ data, error }) => (error ? [] : data)), // compatible con una base sin servicios
        ]);
        return {
          whatsapp: settings.whatsapp,
          slotMinutes: settings.slot_minutes,
          daysAhead: settings.days_ahead,
          timezone: settings.timezone || DEFAULT_TZ,
          hours: hours.map((h) => ({ weekday: h.weekday, open: toHHMM(h.open_time), close: toHHMM(h.close_time) })),
          blockedDates: blocked.map((b) => ({ date: b.date, reason: b.reason || "" })),
          services: services.map((sv) => ({ name: sv.name, price: sv.price })),
          promoPrice: settings.promo_price ?? null,
        };
      },
      async getBlockedSlots(from, to) {
        const rows = await sb.from("blocked_slots").select("*").gte("date", from).lte("date", to).then(check);
        return rows.map((r) => ({ date: r.date, time: toHHMM(r.time) }));
      },
      async getTakenSlots(from, to) {
        const rows = await sb.rpc("get_taken_slots", { p_from: from, p_to: to }).then(check);
        return (rows || []).map((r) => ({ date: r.date, time: toHHMM(r.time) }));
      },
      async createAppointment({ date, time, name, phone, services }) {
        const args = { p_date: date, p_time: time, p_name: name, p_phone: phone };
        if (services && services.length) args.p_services = services;
        return sb.rpc("create_appointment", args).then(check);
      },

      /* ---- Administración ---- */
      async getSession() {
        const { data } = await sb.auth.getSession();
        if (!data.session) return null;
        const isAdmin = await sb.rpc("is_admin").then(check);
        return { email: data.session.user.email, isAdmin: Boolean(isAdmin) };
      },
      async signIn(email, password) {
        await sb.auth.signInWithPassword({ email, password }).then(check);
        return this.getSession();
      },
      async signOut() {
        await sb.auth.signOut();
      },
      async listAppointments(from, to) {
        let q = sb.from("appointments").select("*").order("date").order("time");
        if (from) q = q.gte("date", from);
        if (to) q = q.lte("date", to);
        return (await q.then(check)).map(mapAppt).sort(byJornada);
      },
      async setStatus(id, status) {
        await sb.from("appointments").update({ status }).eq("id", id).then(check);
      },
      async saveSettings({ whatsapp, slotMinutes, daysAhead }) {
        await sb.from("settings")
          .update({ whatsapp: onlyDigits(whatsapp), slot_minutes: slotMinutes, days_ahead: daysAhead })
          .eq("id", 1).then(check);
      },
      async saveServices(services, promoPrice) {
        await sb.from("settings").update({ promo_price: promoPrice }).eq("id", 1).then(check);
        await sb.from("services").delete().gte("id", 0).then(check);
        if (services.length) {
          await sb.from("services")
            .insert(services.map((sv, i) => ({ name: sv.name, price: sv.price, position: i + 1 })))
            .then(check);
        }
      },
      async saveHours(hours) {
        await sb.from("working_hours").delete().gte("weekday", 0).then(check);
        if (hours.length) {
          await sb.from("working_hours")
            .insert(hours.map((h) => ({ weekday: h.weekday, open_time: h.open, close_time: h.close })))
            .then(check);
        }
      },
      async addBlockedDate(date, reason) {
        await sb.from("blocked_dates").upsert({ date, reason: reason || null }).then(check);
      },
      async removeBlockedDate(date) {
        await sb.from("blocked_dates").delete().eq("date", date).then(check);
      },
      async addBlockedSlot(date, time) {
        await sb.from("blocked_slots").upsert({ date, time }).then(check);
      },
      async removeBlockedSlot(date, time) {
        await sb.from("blocked_slots").delete().eq("date", date).eq("time", time).then(check);
      },
    };
  }

  /* ------------------------------------------------------------------ */
  /* Adaptador DEMO (localStorage)                                        */
  /* ------------------------------------------------------------------ */

  function demoStore() {
    const KEY = "labarber-demo-v3";
    const seed = () => {
      const hours = [];
      for (let d = 1; d <= 6; d++) {
        hours.push({ weekday: d, open: "09:00", close: "14:00" }, { weekday: d, open: "15:00", close: "02:00" });
      }
      return {
        settings: { whatsapp: "5491100000000", slotMinutes: 30, daysAhead: 30, timezone: DEFAULT_TZ, promoPrice: 17000 },
        services: [{ name: "Corte", price: 14000 }, { name: "Barba", price: 5000 }, { name: "Perfilado de cejas", price: 4000 }],
        hours, blockedDates: [], blockedSlots: [], appointments: [],
      };
    };
    const load = () => {
      try { return JSON.parse(localStorage.getItem(KEY)) || seed(); } catch { return seed(); }
    };
    const save = (db) => localStorage.setItem(KEY, JSON.stringify(db));
    const delay = (v) => new Promise((r) => setTimeout(() => r(v), 150));
    const fail = (code) => { throw new Error(code); };
    const SESSION = "labarber-demo-session";

    return {
      demo: true,
      async getConfig() {
        const db = load();
        return delay({ ...db.settings, hours: db.hours, blockedDates: db.blockedDates, services: db.services || [] });
      },
      async getBlockedSlots(from, to) {
        return delay(load().blockedSlots.filter((b) => b.date >= from && b.date <= to));
      },
      async getTakenSlots(from, to) {
        return delay(load().appointments
          .filter((a) => a.status !== "cancelado" && a.date >= from && a.date <= to)
          .map((a) => ({ date: a.date, time: a.time })));
      },
      async createAppointment({ date, time, name, phone, services }) {
        const db = load();
        const cfgAll = { ...db.settings, services: db.services || [] };
        const pr = priceFor(cfgAll, services || []);
        if (cfgAll.services.length && (!services || !services.length || pr.names.length !== new Set(services).size)) fail("SERVICIO_INVALIDO");
        const s = db.settings;
        const now = businessNow(s.timezone);
        name = String(name || "").trim().replace(/\s+/g, " ");
        const digits = onlyDigits(phone);
        if (name.length < 3 || name.length > 80) fail("NOMBRE_INVALIDO");
        if (digits.length < 8 || digits.length > 15) fail("TELEFONO_INVALIDO");
        if (date < now.date || (date === now.date && jornadaMin(time) <= now.minutes)) fail("HORARIO_PASADO");
        if (date > addDays(now.date, s.daysAhead)) fail("FECHA_FUERA_DE_RANGO");
        if (db.blockedDates.some((b) => b.date === date)) fail("FECHA_BLOQUEADA");
        if (db.blockedSlots.some((b) => b.date === date && b.time === time)) fail("HORARIO_BLOQUEADO");
        if (!slotsForDate({ ...s, hours: db.hours }, date).includes(time)) fail("FUERA_DE_HORARIO");
        if (db.appointments.some((a) => a.date === date && a.time === time && a.status !== "cancelado")) fail("HORARIO_OCUPADO");
        const id = (crypto.randomUUID && crypto.randomUUID()) || String(Date.now());
        db.appointments.push({ id, date, time, name, phone: String(phone).replace(/[^0-9+]/g, ""), services: pr.names.join(" + ") || null, total: cfgAll.services.length ? pr.total : null, status: "pendiente", created_at: new Date().toISOString() });
        save(db);
        return delay(id);
      },

      async getSession() {
        return sessionStorage.getItem(SESSION) ? { email: "demo@labarber", isAdmin: true } : null;
      },
      async signIn(email, password) {
        if (password !== "demo") fail("Invalid login credentials");
        sessionStorage.setItem(SESSION, "1");
        return this.getSession();
      },
      async signOut() { sessionStorage.removeItem(SESSION); },
      async listAppointments(from, to) {
        return delay(load().appointments
          .filter((a) => (!from || a.date >= from) && (!to || a.date <= to))
          .sort(byJornada));
      },
      async setStatus(id, status) {
        const db = load();
        const a = db.appointments.find((x) => x.id === id);
        if (!a) return;
        if (status !== "cancelado" &&
            db.appointments.some((x) => x.id !== id && x.date === a.date && x.time === a.time && x.status !== "cancelado")) {
          fail("HORARIO_OCUPADO");
        }
        a.status = status;
        save(db);
        return delay();
      },
      async saveSettings({ whatsapp, slotMinutes, daysAhead }) {
        const db = load();
        Object.assign(db.settings, { whatsapp: onlyDigits(whatsapp), slotMinutes, daysAhead });
        save(db);
        return delay();
      },
      async saveHours(hours) {
        const db = load(); db.hours = hours; save(db); return delay();
      },
      async saveServices(services, promoPrice) {
        const db = load(); db.services = services; db.settings.promoPrice = promoPrice; save(db); return delay();
      },
      async addBlockedDate(date, reason) {
        const db = load();
        db.blockedDates = db.blockedDates.filter((b) => b.date !== date).concat({ date, reason: reason || "" })
          .sort((a, b) => a.date.localeCompare(b.date));
        save(db); return delay();
      },
      async removeBlockedDate(date) {
        const db = load(); db.blockedDates = db.blockedDates.filter((b) => b.date !== date); save(db); return delay();
      },
      async addBlockedSlot(date, time) {
        const db = load();
        if (!db.blockedSlots.some((b) => b.date === date && b.time === time)) db.blockedSlots.push({ date, time });
        save(db); return delay();
      },
      async removeBlockedSlot(date, time) {
        const db = load();
        db.blockedSlots = db.blockedSlots.filter((b) => !(b.date === date && b.time === time));
        save(db); return delay();
      },
    };
  }

  window.LaBarber = {
    store: hasSupabase ? supabaseStore() : demoStore(),
    util: {
      pad, toHHMM, toMinutes, fromMinutes, nowInTz, businessNow, parseDate, toISODate, addDays,
      money, priceFor, DAY_START, jornadaMin, isAfterMidnight, rangeEnd, byJornada, timeLabel,
      fmtLong, fmtShort, slotsForDate, escapeHtml, onlyDigits, waLink, friendlyError,
    },
  };
})();
