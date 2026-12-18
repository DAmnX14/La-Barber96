# LA BARBER — Sistema de gestión de turnos

Página oficial de reservas de **LA BARBER**. El cliente escanea el QR, elige día y horario, carga sus datos y envía la solicitud al WhatsApp del negocio. El dueño gestiona todo desde un panel privado.

- **Reservas (pública):** `index.html`
- **Panel del dueño (privado):** `admin.html`

## Cómo funciona

| Parte | Tecnología | Costo |
|---|---|---|
| Página web | HTML, CSS y JavaScript sin dependencias de compilación, publicada en **GitHub Pages** | Gratis |
| Base de datos y acceso del dueño | **Supabase** (PostgreSQL + autenticación) | Gratis (plan Free) |
| Confirmación | Enlace `wa.me` con el mensaje armado | Gratis |

Sin Supabase configurado, la página funciona en **modo demostración**: los turnos se guardan solo en el navegador. Es útil para ver el diseño. Para entrar al panel en ese modo, la contraseña es `demo`.

---

## Puesta en marcha (una sola vez, unos 15 minutos)

### 1. Crear la base de datos en Supabase

1. Crear una cuenta en <https://supabase.com> y un proyecto nuevo (región: São Paulo, la más cercana a Argentina).
2. Abrir **SQL Editor** → **New query**, pegar todo el contenido de [`supabase/schema.sql`](supabase/schema.sql) y presionar **Run**.
3. Crear el usuario del dueño: **Authentication → Users → Add user → Create new user**, con su email y una contraseña segura (marcar *Auto Confirm User*).
4. Darle permiso de administrador: en **SQL Editor** ejecutar, con su email:
   ```sql
   insert into public.admins (user_id)
     select id from auth.users where email = 'dueño@ejemplo.com'
     on conflict do nothing;
   ```
5. Recomendado: **Authentication → Sign In / Providers → Email**, desactivar **Allow new users to sign up**, para que nadie más pueda crearse una cuenta.

### 2. Conectar la página

En **Project Settings → API**, copiar *Project URL* y la clave *anon public*, y pegarlas en [`js/config.js`](js/config.js):

```js
window.LA_BARBER_CONFIG = {
  SUPABASE_URL: "https://xxxxxxxx.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOi...",
};
```

La clave *anon* es pública por diseño. Los datos de los clientes quedan protegidos por las reglas de seguridad de la base (solo el administrador puede leer nombres y teléfonos).

### 3. Publicar la página (dirección permanente)

En GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, rama `main`, carpeta `/ (root)` → **Save**.

En uno o dos minutos la página queda en:

- Reservas: `https://damnx14.github.io/La-Barber96/`
- Panel: `https://damnx14.github.io/La-Barber96/admin.html`

Más adelante se puede usar un dominio propio (por ejemplo `labarber.com.ar`) desde la misma pantalla de Pages.

### 4. Configurar desde el panel

Entrar a `admin.html` con el email y la contraseña del dueño, y:

1. **WhatsApp y QR:** cargar el número del negocio (ej. `5491123456789`) y tocar *Probar enlace*.
2. **Horarios:** días, franjas, duración de cada turno y cuántos días hacia adelante se puede reservar.
   Viene cargado de **lunes a sábado de 09:00 a 14:00 y de 15:00 a 02:00** (turnos cada 30 minutos: el último de la mañana a las 13:30 y el último de la noche a la 01:30).
3. **WhatsApp y QR:** *Descargar QR* (cartel listo para imprimir) o *Imprimir cartel*.

---

## Funciones

**Clientes**
- Pantalla de inicio con el logo, bienvenida, botón **SACAR TURNO** y lista de precios.
- Calendario visual: días sin atención, bloqueados o completos aparecen deshabilitados.
- Horarios agrupados en mañana, tarde y noche; los ocupados aparecen tachados.
- Aviso de puntualidad: llegar 10 a 15 minutos antes; tolerancia de 10 minutos, después el turno se cancela.
- Servicio: Corte, Barba, Perfilado de cejas o la promo con los tres; muestra el total.
- Datos: nombre y apellido, teléfono (se recuerdan para la próxima reserva).
- Resumen tipo ticket y botón **CONFIRMAR TURNO POR WHATSAPP**, que reserva el horario y abre WhatsApp con el mensaje listo.
- **Seña del 40 %** del total elegido (redondeada a $100), con los datos para transferir (alias con botón *Copiar*, titular y cuenta), incluidos también en el mensaje de WhatsApp.
  Se cambian en `js/config.js` (`SENA` con `PORCENTAJE`, `LLEGADA_ANTES`, `TOLERANCIA_MIN`); con el alias vacío no se pide seña.

**Dueño (panel privado)**
- Turnos por día y próximos, con filtros por estado (pendiente, confirmado, cancelado).
- Confirmar, cancelar o reactivar turnos, y avisar al cliente por WhatsApp con un mensaje armado.
- Listado de clientes con historial, búsqueda, llamada y WhatsApp directos.
- Descarga de los turnos en Excel (próximos, este mes, mes anterior o todos), con servicio, precio, estado y total.
- Servicios, precios y promo editables (pestaña **Precios**).
- Horarios de atención por día, con varias franjas.
- Bloqueo de días completos (feriados, vacaciones) y de horarios puntuales.
- Número de WhatsApp del negocio y generador de QR.

**Reglas que aplica la base de datos**
- Un solo turno activo por fecha y horario: dos clientes no pueden reservar lo mismo, aunque lo intenten a la vez.
- No se aceptan horarios pasados, fuera del horario de atención ni en días u horarios bloqueados.
- Un turno cancelado libera el horario.
- Horarios después de medianoche: la jornada va de 06:00 a 06:00. Un turno a las 00:30 elegido para el sábado es la madrugada del domingo, y así se lo indica al cliente y en el mensaje de WhatsApp.
- Máximo 3 turnos activos a futuro por teléfono (evita reservas falsas en masa).

## Que la base de datos no se pause

En el plan gratis, Supabase pausa el proyecto después de una semana sin uso.
Para evitarlo, `netlify/functions/keep-alive.mjs` es una función programada de
Netlify que hace una consulta liviana a la base **todos los días a las 09:00**
(hora de Argentina). Se activa sola al publicar en Netlify; no hay que configurar nada.

Para comprobar que corre: en Netlify, **Logs → Functions → keep-alive**
(ahí aparece `keep-alive: 200` cada día). Si alguna vez el proyecto igual
apareciera pausado, se reactiva desde supabase.com con **Restore**, sin perder datos.

## Estructura

```
index.html            Página pública de reservas
admin.html            Panel privado
css/styles.css        Estilos e identidad visual
css/admin.css         Estilos del panel
js/config.js          Conexión con Supabase
js/data.js            Acceso a datos (Supabase o modo demo) y utilidades
js/app.js             Lógica de reservas
js/admin.js           Lógica del panel
supabase/schema.sql   Tablas, reglas y funciones de la base de datos
netlify/functions/    Tarea diaria que mantiene activa la base (ver abajo)
netlify.toml          Configuración de Netlify
assets/               Logo original e íconos
vendor/               supabase-js 2.x y qrcode-generator (MIT), incluidos localmente
```

## Probar localmente

```bash
python3 -m http.server 8000
# abrir http://localhost:8000
```
