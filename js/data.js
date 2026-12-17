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
  const fromMinutes = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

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
      .sort((a, b) => toMinutes(a.open) - toMinutes(b.open))
      .forEach((h) => {
        const end = toMinutes(h.close);
        for (let t = toMinutes(h.open); t + step <= end; t += step) out.push(fromMinutes(t));
      });
    return [...new Set(out)].sort();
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
        const [settings, hours, blocked] = await Promise.all([
          sb.from("settings").select("*").eq("id", 1).single().then(check),
          sb.from("working_hours").select("*").order("weekday").order("open_time").then(check),
          sb.from("blocked_dates").select("*").order("date").then(check),
        ]);
        return {
          whatsapp: settings.whatsapp,
          slotMinutes: settings.slot_minutes,
          daysAhead: settings.days_ahead,
          timezone: settings.timezone || DEFAULT_TZ,
          hours: hours.map((h) => ({ weekday: h.weekday, open: toHHMM(h.open_time), close: toHHMM(h.close_time) })),
          blockedDates: blocked.map((b) => ({ date: b.date, reason: b.reason || "" })),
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
      async createAppointment({ date, time, name, phone }) {
        return sb.rpc("create_appointment", { p_date: date, p_time: time, p_name: name, p_phone: phone }).then(check);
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
        return (await q.then(check)).map(mapAppt);
      },
      async setStatus(id, status) {
        await sb.from("appointments").update({ status }).eq("id", id).then(check);
      },
      async saveSettings({ whatsapp, slotMinutes, daysAhead }) {
        await sb.from("settings")
          .update({ whatsapp: onlyDigits(whatsapp), slot_minutes: slotMinutes, days_ahead: daysAhead })
          .eq("id", 1).then(check);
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
    const KEY = "labarber-demo-v1";
    const seed = () => {
      const hours = [];
      for (let d = 2; d <= 6; d++) {
        hours.push({ weekday: d, open: "10:00", close: "13:00" }, { weekday: d, open: "16:00", close: "20:30" });
      }
      return {
        settings: { whatsapp: "5491100000000", slotMinutes: 30, daysAhead: 30, timezone: DEFAULT_TZ },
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
        return delay({ ...db.settings, hours: db.hours, blockedDates: db.blockedDates });
      },
      async getBlockedSlots(from, to) {
        return delay(load().blockedSlots.filter((b) => b.date >= from && b.date <= to));
      },
      async getTakenSlots(from, to) {
        return delay(load().appointments
          .filter((a) => a.status !== "cancelado" && a.date >= from && a.date <= to)
          .map((a) => ({ date: a.date, time: a.time })));
      },
      async createAppointment({ date, time, name, phone }) {
        const db = load();
        const s = db.settings;
        const now = nowInTz(s.timezone);
        name = String(name || "").trim().replace(/\s+/g, " ");
        const digits = onlyDigits(phone);
        if (name.length < 3 || name.length > 80) fail("NOMBRE_INVALIDO");
        if (digits.length < 8 || digits.length > 15) fail("TELEFONO_INVALIDO");
        if (date < now.date || (date === now.date && toMinutes(time) <= now.minutes)) fail("HORARIO_PASADO");
        if (date > addDays(now.date, s.daysAhead)) fail("FECHA_FUERA_DE_RANGO");
        if (db.blockedDates.some((b) => b.date === date)) fail("FECHA_BLOQUEADA");
        if (db.blockedSlots.some((b) => b.date === date && b.time === time)) fail("HORARIO_BLOQUEADO");
        if (!slotsForDate({ ...s, hours: db.hours }, date).includes(time)) fail("FUERA_DE_HORARIO");
        if (db.appointments.some((a) => a.date === date && a.time === time && a.status !== "cancelado")) fail("HORARIO_OCUPADO");
        const id = (crypto.randomUUID && crypto.randomUUID()) || String(Date.now());
        db.appointments.push({ id, date, time, name, phone: String(phone).replace(/[^0-9+]/g, ""), status: "pendiente", created_at: new Date().toISOString() });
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
          .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)));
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
      pad, toHHMM, toMinutes, fromMinutes, nowInTz, parseDate, toISODate, addDays,
      fmtLong, fmtShort, slotsForDate, escapeHtml, onlyDigits, waLink, friendlyError,
    },
  };
})();
