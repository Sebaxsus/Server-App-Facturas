# Estado Actual del Proyecto

> Fotografía puntual del backend tomada el **2026-09-04**, hecha releyendo todo el código y la
> documentación existente (excepto `node_modules/` y `dist/`, fuera de alcance). No es un
> documento vivo: si el código cambia, esto puede quedar desactualizado — para reglas de cómo
> mantenerlo, ver `CLAUDE.md` en la raíz del proyecto.
>
> Los bugs puntuales listados aquí están también como tareas accionables en `Doc/TODO.md`, bajo
> el encabezado "Hallazgos de la revisión del 2026-09-04". Este documento da la vista de
> arquitectura y panorama general; `TODO.md` da el checklist de trabajo. Para el contrato
> técnico de endpoints/esquemas, ver `Doc/CONTRATO_SERVIDOR.md`.
>
> **Actualizado 2026-09-17**: se implementaron 3 features que bloqueaban probar la comunicación
> cliente-servidor por primera vez (refresh token, ahorros personales, confirmación de recibos
> sincronizados por id) y se corrigieron algunos de los bugs menores de auth/sync listados en la
> sección 5 — ver `Doc/TODO.md`, sección "Hallazgos de la revisión del 2026-09-17", para el
> detalle de qué se marcó como resuelto.
>
> **Actualizado 2026-09-25**: se implementó un logger personalizado (`src/utils/logger.ts`,
> singleton, worker_thread propio, rotación de `logs/app.log` al arrancar) que reemplaza todos
> los `console.log`/`console.error` del código fuente — ver sección 3 y `Doc/TODO.md`, sección
> "Hallazgos de la revisión del 2026-09-25".
>
> **Actualizado 2026-09-25 (2)**: se separó el almacenamiento de archivos de Mongo — nuevo
> gateway `/cdn` (reverse proxy hacia un servicio interno de archivos, `src/fileServer/`) y
> rename de `Recibo.comprobante` a `comprobanteId`. Ver sección 3 y `Doc/TODO.md`.
>
> **Actualizado 2026-12-06**: se retomó el proyecto con un plan de desarrollo por fases (ver
> `Doc/TODO.md`, sección "Hallazgos de la revisión del 2026-12-06"). Fase 0: se cerró el trabajo
> que había quedado a medias en `/sync/Recibos` para aceptar recibos de Arriendo (respondía
> `500`) y se corrigió la validación de `direccion` en `/auth/register`. Decisiones tomadas:
> Vitest (no Jest) para testing, `lastSyncedTimestamp` de `House` y sus sub-documentos lo genera
> siempre el servidor, y el código comentado se conserva como historial.
>
> **Actualizado 2026-12-06 (2)**: fase 1. Las variables de entorno se centralizaron en
> `src/config/env.ts` (resuelve el `JWT_SECRET` que siempre caía al valor hardcodeado),
> `JWT_SECRET` pasó a ser obligatoria, Mongo usa `MONGO_URI` + `MONGO_DB_NAME`, se eliminaron los
> logs con password/token/secreto, `npm run dev` pasó de `ts-node-dev` (no funcionaba con Node 24)
> a `tsx`, y `Test/API.http` ya no tiene tokens reales.
>
> **Actualizado 2026-12-06 (3)**: fase 2. Hay tests automatizados (Vitest + supertest +
> `mongodb-memory-server`, `npm test`). La app Express se separó del arranque (`src/app.ts` vs.
> `src/server.ts`) y el logger no escribe a disco cuando `NODE_ENV=test`. Los tests encontraron
> dos bugs nuevos, ver sección 5.
>
> **Actualizado 2026-12-06 (4)**: fase 3. Nuevo middleware `validateBody()`
> (`src/middleware/bodyValidation.ts`) en las cuatro rutas `POST` de `/sync`: un body inválido
> responde `400 { message, errors }` en vez de `500`. `/sync/Recibos` rechaza batches que mezclan
> `tipoFacturaId`; los `lastSyncedTimestamp` de `House`, `tipoFactura[]` y `arriendo` los genera
> siempre el servidor; `/sync/Arriendo` responde `200`; `validateDoc` hace una sola query al
> usuario. Los tests encontraron que una factura existente nunca se actualiza (sección 5).
>
> **Actualizado 2026-12-06 (5)**: `TipoFactura` tiene `timestamp` y las facturas existentes ya se
> pueden actualizar (cambio de contrato: el cliente tiene que mandar `timestamp`). Queda sin
> resolver el riesgo de que un usuario nuevo de la casa sobrescriba facturas con datos erróneos
> (sección 4).
>
> **Actualizado 2026-12-06 (6)**: fase 3.5, opción 1. Rutas de descarga (pull), un `GET` por
> colección: `/sync/Ahorros?type=`, `/sync/Facturas`, `/sync/Recibos?tipo=`, `/sync/Arriendo`.
>
> **Actualizado 2026-12-06 (7)**: fase 3.5, opción 2. `POST /sync/Facturas` exige el `_id` para
> sobrescribir una factura existente; si no viene o no coincide, rechaza el lote completo con
> `409 { code: "CONFLICTO_FACTURAS", conflictos }`. Un usuario nuevo de la casa ya no puede
> sobrescribir facturas sin haberlas descargado antes. Falta la opción 3.
>
> **Actualizado 2026-12-06 (8)**: fase 3.5, opción 3. Nuevo middleware `requireUpToDate`
> (`src/middleware/upToDate.ts`) en las cuatro rutas `POST` de `/sync`: si el
> `lastSyncedTimestamp` del body (la fecha global del cliente) falta o es anterior a la de la casa,
> responde `409 { code: "CLIENTE_DESACTUALIZADO" }`, que el cliente usa como hook para descargar y
> reintentar. Con esto la fase 3.5 queda completa del lado del servidor.
>
> **Actualizado 2026-12-06 (9)**: fase 4.
> - `TipoFactura.REFERENCIA` (cuenta contrato, `String` opcional, default `""`). Antes
>   Mongoose descartaba en silencio la que mandaba el cliente.
> - Nuevas rutas `GET /auth/me`, `PATCH /auth/me` (cambiar username, password y/o dirección,
>   pidiendo la password actual) y `POST /auth/logout` (cierra la sesión en todos los dispositivos).
> - Revocación de tokens con `User.tokenVersion` (campo `tv` en los tokens): logout o cambio de
>   password invalidan los tokens anteriores (`401` en `/auth/refresh`, `498` en `/sync` y `/cdn`).
>   `/auth/refresh` ahora también verifica que el usuario siga existiendo.
> - Límite de intentos por IP en `/auth/login`, `/auth/register`, `/auth/refresh` y
>   `PATCH /auth/me` (`src/middleware/rateLimit.ts`, en memoria, `429 DEMASIADOS_INTENTOS`).
>
> **Actualizado 2026-12-06 (10)**: fase 5. El servidor se anuncia en la red local por mDNS
> (`src/network/mdns.ts`, librería `bonjour-service`): servicio `_app-facturas._tcp.local` y
> host `app-facturas.local`. Configurable con `MDNS_ENABLED` y `MDNS_NAME`. Probado en la red
> real: un cliente con bonjour lo encuentra y Windows resuelve `http://app-facturas.local:3000`.
>
> **Actualizado 2026-12-06 (11)**: fase 6 y `npm audit`.
> - `/ping` se sirve desde `src/routes/ping.ts` (antes era código muerto y la ruta vivía inline
>   en `app.ts`). Misma respuesta que antes más `db: "up" | "down"`, y `Cache-Control: no-store`.
> - `src/models/` (carpetas vacías) se deja como está, por decisión del autor.
> - `npm audit fix` y actualización de `mongoose` 8.18.0 → 8.24.12 y `multer` 2.0.2 → 2.5.0
>   (misma versión mayor; siguen fijadas a una versión exacta). `npm audit`: 0 vulnerabilidades.
>   Con el cambio de `mongoose` hubo que tipar `IFile` como `Document<string>`.
> - Nuevos tests de `/cdn` (`tests/cdn.test.ts`).

## 1. Arquitectura

Backend en **Node/TypeScript** (ESM puro, `module: nodenext`), Express 5 + Mongoose 8, sin
capas de `controllers/`/`services/` separadas — la lógica de negocio vive directamente en los
handlers de `src/routes/`. Diseñado como "Server as Source of Truth" para un cliente Electron
local-first (`Mi_Primer_Electron`, repo separado).

### Punto de entrada — `src/server.ts`

Importa la configuración de `src/config/env.ts` (**desde 2026-12-06**; antes llamaba
`dotenv.config()` en su propio cuerpo, que en ESM se ejecutaba después de los módulos importados —
el bloque viejo quedó comentado como historial). Usa `PORT`, `MONGO_URI` y `MONGO_DB_NAME` (y desde
la fase 5, `MDNS_ENABLED`/`MDNS_NAME`: al terminar `listen()` llama a `startMdns()` y al apagar a
`stopMdns()`), arma la app Express (`json()`, `corsMiddleware()`), conecta a Mongo, monta los
routers `/auth` y `/sync`, expone `GET /ping` (desde 2026-12-06 en `src/routes/ping.ts`; antes inline), y responde `404` genérico para cualquier
otra ruta.

### Estructura de `src/`

```
src/
├── server.ts                # Punto de entrada: conecta a Mongo, listen(), servicio de archivos, señales
├── app.ts                   # App Express (middlewares + rutas) sin efectos secundarios, la importan los tests
├── config/
│   └── env.ts               # Carga el .env y exporta JWT_SECRET (obligatoria), PORT, MONGO_URI, MONGO_DB_NAME, FILE_SERVER_PORT
├── interfaces/
│   ├── authInterface.ts     # AuthRequest, DocRequest, SyncRequest<T>
│   └── interfaces.ts        # MovimientoAhorro, Recibo, TipoFactura, Arriendo, UserData, HouseData
├── middleware/
│   ├── authMiddleware.ts    # authToken: valida JWT
│   ├── bodyValidation.ts    # validateBody / validateQuery: valida body y query de /sync (400 { message, errors })
│   ├── upToDate.ts          # requireUpToDate: 409 CLIENTE_DESACTUALIZADO si el cliente no descargó los últimos cambios
│   ├── rateLimit.ts         # rateLimit: límite de intentos por IP en /auth (429 DEMASIADOS_INTENTOS)
│   ├── cors.ts              # corsMiddleware: orígenes permitidos
│   └── documentValidation.ts # validateDoc: resuelve houseId, valida existencia en BD
├── routes/
│   ├── auth.ts              # POST /register, POST /login (montado bajo /auth)
│   ├── ping.ts               # GET /ping — montado en app.ts desde 2026-12-06 (antes código muerto)
│   └── sync.ts               # GET /last-sync, POST /Ahorros, /Facturas, /Recibos, /Arriendo
├── schemas/Mongo/
│   ├── House.ts
│   ├── User.ts
│   └── SubSchema.ts          # Sub-schemas embebidos
├── network/
│   └── mdns.ts              # startMdns/stopMdns: anuncio mDNS (_app-facturas._tcp, app-facturas.local) — fase 5
└── utils/
    └── utils.ts               # getLocalIPAddress() — desde 2026-12-06 se usa en mdns.ts (solo para el log)
```

Tests automatizados en `tests/` (**desde 2026-12-06**, Vitest + supertest + `mongodb-memory-server`,
`npm test`); `Test/API.http` sigue para pruebas manuales con REST Client. El
directorio `dist/` es el espejo compilado de `src/` (fuera de alcance de esta revisión).

### Cadena de middleware en rutas de sync

`authToken` (valida JWT, inyecta `req.user.userId`) → `validateDoc` (resuelve `houseId` desde
`User`, valida existencia de `User`/`House` en BD, inyecta `req.user.houseId`) → handler de la
ruta. `/auth/*` y `/ping` no pasan por ningún middleware de autenticación.

## 2. Inventario de endpoints

| Ruta | Método | Middleware | Estado |
| --- | --- | --- | --- |
| `/auth/register` | POST | `rateLimit` (desde 2026-12-06) | Funcional, con bugs menores (ver sección 5) |
| `/auth/login` | POST | `rateLimit` (desde 2026-12-06) | Funcional |
| `/auth/refresh` | POST | `rateLimit` (desde 2026-12-06) | Funcional — **nuevo 2026-09-17**; desde 2026-12-06 rechaza tokens revocados |
| `/auth/me` | GET | `authToken` | Funcional — **nuevo 2026-12-06** |
| `/auth/me` | PATCH | `rateLimit`, `authToken` | Funcional — **nuevo 2026-12-06**, cambia username/password/dirección |
| `/auth/logout` | POST | `authToken` | Funcional — **nuevo 2026-12-06**, revoca todas las sesiones del usuario |
| `/sync/last-sync` | GET | `authToken`, `validateDoc` | Funcional |
| `/sync/Ahorros`, `/sync/Facturas`, `/sync/Recibos?tipo=`, `/sync/Arriendo` | GET | `authToken`, `validateQuery`, `validateDoc` | Funcional — **nuevo 2026-12-06**, rutas de descarga (pull) |
| `/sync/Ahorros` | POST | `authToken`, `validateBody`, `validateDoc`, `requireUpToDate` | Funcional |
| `/sync/Facturas` | POST | `authToken`, `validateBody`, `validateDoc`, `requireUpToDate` | Funcional (validación de body desde 2026-12-06) |
| `/sync/Recibos` | POST | `authToken`, `validateBody`, `validateDoc`, `requireUpToDate` | Funcional (validación de body y del batch desde 2026-12-06) |
| `/sync/Arriendo` | POST | `authToken`, `validateBody`, `validateDoc`, `requireUpToDate` | Funcional |
| `/cdn` | POST | `authToken`, `validateDoc` | Funcional — **nuevo 2026-09-25**, reverse proxy hacia `src/fileServer/` |
| `/cdn/:id` | GET | `authToken`, `validateDoc` | Funcional — **nuevo 2026-09-25**, valida propiedad por `houseId` |
| ~~`/ping` (inline en `server.ts`)~~ | GET | ninguno | Reemplazado el 2026-12-06 por `src/routes/ping.ts` (quedó comentado en `app.ts`) |
| `/ping` (`src/routes/ping.ts`) | GET | ninguno | Funcional — **montado desde 2026-12-06**; check de conexión por polling del cliente, informa `db: "up" \| "down"` |
| `/search` | — | — | Nunca implementado, solo un comentario `// app.use('/search')` en `server.ts` |
| cualquier otra ruta | * | catch-all | `404 { message: 'Revise la ruta usada, Route Not Found 404!' }` |

## 3. Hecho vs. pendiente (nivel de features)

**Hecho:**
- Registro/login con JWT (`expiresIn: '1h'`), hash de password con bcrypt.
- Modelo de "hogar compartido": varios usuarios pueden vincularse a la misma `House` por
  `direccion`.
- Sincronización incremental por colección (`Ahorros`, `Facturas`, `Recibos`, `Arriendo`) con
  resolución de conflictos por `timestamp` a nivel de item (`syncCollection()`).
- Distinción de recibos de `Facturas` vs. `Arriendo` en `/sync/Recibos` vía el parámetro `tipo`
  (ítem ya marcado como hecho en `Doc/TODO.md`).
- CORS básico restringido a los orígenes de desarrollo conocidos.
- **Refresh token (2026-09-17)**: `POST /auth/refresh` con JWT stateless de renovación
  (`type: 'refresh'`, `7d`), devuelto también por `/auth/register` y `/auth/login`. `authToken`
  rechaza un `refreshToken` usado como token de acceso.
- **Ahorros personales (2026-09-17)**: `POST /sync/Ahorros` distingue `type: 'personal'` (sincroniza
  `User.ahorros`) de `type: 'casa'`/default (sincroniza `House.ahorros`, comportamiento previo).
- **Confirmación de recibos sincronizados por id (2026-09-17)**: `POST /sync/Recibos` devuelve
  `ids` con los ids del batch entrante, para que el cliente marque esos recibos como `synced`.
- **Logger personalizado (2026-09-25)**: `src/utils/logger.ts` (singleton, no se pueden crear dos
  instancias) reemplaza todos los `console.log`/`console.error` del código fuente. Niveles
  `TRACE, DEBUG, INFO, WARN, ERROR, CRITICAL` con color ANSI en consola y formato
  `[LEVEL] dd/MM/YYYY-HH:mm Title - Message`. La escritura a disco (`logs/app.log`) corre en un
  `worker_thread` dedicado (`src/utils/loggerWorker.mjs`) para no bloquear el hilo principal —
  el orden de escritura queda garantizado por la entrega FIFO de mensajes al worker. El archivo
  rota a `logs/app.log.old` cada vez que arranca el servidor. En arranque normal solo se ven en
  consola `WARN`/`ERROR`/`CRITICAL`; con `npm run dev:log` / `start:log` se ven todos los niveles.
  Se agregaron manejadores de `SIGINT`/`SIGTERM` en `server.ts` (no existían) que esperan a que
  el worker termine de escribir lo pendiente (`logger.shutdown()`) antes de cerrar Mongo y salir.
- **Almacenamiento de archivos separado de Mongo, "CDN" interno (2026-09-25)**: por fin se usa
  `multer` (instalado desde antes, nunca usado). Dos servidores Express dentro del mismo proceso:
  `src/fileServer/fileServer.ts` (interno, sin Mongo, atado a `127.0.0.1:FILE_SERVER_PORT` default
  `4100`, solo guarda/lee bytes en `uploads/`) y el gateway público `src/routes/files.ts` montado
  en `/cdn`, que reusa `authToken`/`validateDoc` y hace de **reverse proxy** (`http-proxy-middleware`,
  nueva dependencia) hacia el servicio interno — el Express principal nunca toca el disco
  directamente. La metadata (`houseId`, `ownerUserId`, `mimetype`, `originalName`, `size`) vive en
  una nueva colección Mongo `File` (`src/schemas/Mongo/File.ts`), genérica (no atada a "recibo").
  `Recibo.comprobante` se renombró a `comprobanteId` (ahora referencia un `File._id`, no un
  base64/ruta) — **`sync.ts` no necesitó cambios**, ya trataba ese campo como opaco.

**Pendiente (a nivel de feature, no bugs puntuales — ver `Doc/TODO.md` para el detalle):**
- ~~Soporte mDNS/Bonjour para exponer el servidor por nombre de host en la red local
  (`getLocalIPAddress()` existe pero no está conectado a nada).~~ — **resuelto 2026-12-06**
  (`src/network/mdns.ts`). Falta el lado del cliente.
- ~~Testing automatizado~~ — **resuelto 2026-12-06** (Vitest). ~~Falta cubrir `/cdn`.~~ También
  cubierto el 2026-12-06 (`tests/cdn.test.ts`).
- ~~Endpoint `update` en Auth para cambiar password/dirección/usuario.~~ — **resuelto
  2026-12-06** (`PATCH /auth/me`).
- ~~Campo `REFERENCIA` / "cuenta contrato" en `Factura` (no existe en el schema del servidor).~~
  — **resuelto 2026-12-06**.
- ~~Logout / invalidación real de tokens (el refresh token implementado el 2026-09-17 es
  stateless — no hay lista de revocación ni forma de invalidarlo antes de su expiración de `7d`)~~
  — **resuelto 2026-12-06** con `tokenVersion` (el logout es global, no por dispositivo).
  Roles/permisos siguen sin existir.
- ~~Rate limiting / protección contra fuerza bruta en `/auth/login`, `/auth/register` y
  `/auth/refresh`.~~ — **resuelto 2026-12-06** (contador en memoria por IP; si algún día hay
  varias instancias del servidor, hay que moverlo a un store compartido).
- ~~Middleware dedicado de validación de body para `/sync/Facturas` y `/sync/Recibos`~~ —
  **resuelto 2026-12-06** (`validateBody()`, para las cuatro rutas `POST` de `/sync`).

## 4. Decisiones de diseño sin resolver

- ~~**`MONGO_URI` declarada pero ignorada**: se lee de env en `server.ts` pero la conexión real
  usa un string hardcodeado (`mongodb://localhost/appCuentas`). Cualquier valor puesto en
  `.env` para `MONGO_URI` no tiene efecto hoy.~~ — **resuelto 2026-12-06**: se usa `MONGO_URI`
  con `dbName: MONGO_DB_NAME` (default `appCuentas`, para no cambiar de base si la URI no trae
  el nombre).
- **Quién genera `lastSyncedTimestamp`**: la regla general es que `house.lastSyncedTimestamp`
  siempre lo pone el servidor y `user.lastSyncedTimestamp` siempre lo manda el cliente — pero en
  `/sync/Recibos`, el campo `tipoFactura[i].lastSyncedTimestamp` a veces toma la fecha del
  cliente si viene en el body. El propio autor deja un comentario reconociendo la confusión:
  *"Esto me pone a pensar que como el server es el 'Indicador de Verdad Absoluta' El server
  siempre deberia ser el que crea la fecha de lastSyncTimestamp."* **Decidido 2026-12-06**: lo
  genera siempre el servidor; **implementado 2026-12-06** (también para `arriendo`).
- **Sobrescritura de facturas por un usuario nuevo** (señalado por el autor, 2026-12-06): la
  resolución por `timestamp` (last-write-wins) no sabe si los datos son correctos. Un usuario que
  se registra en una casa existente y crea una factura con el mismo `tipo` la sobrescribe para
  toda la casa. De fondo, no hay ninguna ruta para descargar los datos de la casa. Opciones en
  `Doc/CONTRATO_SERVIDOR.md`. **Sin resolver**; el 2026-12-06 se decidió implementar las tres
  opciones (rutas de descarga, exigir `_id` para sobrescribir, rechazar clientes desactualizados),
  ver "Fase 3.5" en `Doc/TODO.md`. Opciones 1 y 2 implementadas el 2026-12-06: el caso del usuario
  nuevo ya está cubierto (`409` si sube una factura existente sin su `_id`); falta la opción 3.
  **Resuelto del lado del servidor el 2026-12-06** con la opción 3 (`409 CLIENTE_DESACTUALIZADO`);
  falta adaptar el cliente.
- **`JWT_SECRET` con fallback hardcodeado inseguro**: `process.env.JWT_SECRET || "putoDotEnv&PutoTS"`,
  repetido de forma idéntica en `server.ts`, `authMiddleware.ts` y `auth.ts`. Si la variable de
  entorno no carga (el propio autor documenta que tuvo problemas de carga de `dotenv` en algunos
  archivos), el servidor sigue funcionando pero con un secreto público visible en el código
  fuente. **Resuelto 2026-12-06**: sin fallback; `src/config/env.ts` hace fallar el arranque si
  falta.

## 5. Bugs e inconsistencias conocidas

Cada uno tiene su checkbox correspondiente en `Doc/TODO.md`, sección "Hallazgos de la revisión
del 2026-09-04". Resumen por archivo:

- **`src/server.ts`**: ~~`MONGO_URI` leída de env pero nunca usada (conexión hardcodeada)~~
  (resuelto 2026-12-06); ruta
  `/search` comentada, nunca implementada; ~~existe un `pingRouter` en `src/routes/ping.ts` que
  nunca se monta (duplicado con distinta forma de respuesta respecto al `/ping` inline).~~
  (resuelto 2026-12-06: `pingRouter` se monta y reemplaza al `/ping` inline)
- **`src/middleware/authMiddleware.ts`**: el log que imprime el JWT crudo recibido — **nota
  2026-09-25**: migrado a `logger.debug()`, ya no aparece en consola en arranque normal, pero
  sigue en texto plano en `logs/app.log` — **resuelto 2026-12-06**: se eliminaron los logs del
  header y del token. ~~el
  error `498` devuelve el objeto de error completo de `jsonwebtoken` en el body~~ y ~~el
  middleware no valida el esquema del header `Authorization`~~ — **ambos resueltos 2026-09-17**:
  el `498` ahora responde un mensaje genérico (el error real solo se loguea server-side), y el
  esquema `Bearer` se valida explícitamente.
- **`src/routes/auth.ts`**: log que imprime `username`, `direccion` y **password en texto
  plano** tanto en registro como en login; `JWT_SECRET` logueado al arrancar el módulo — **nota
  2026-09-25**: ambos migrados a `logger.debug()`, ya no aparecen en consola en arranque normal,
  pero siguen en texto plano en `logs/app.log` — **resuelto 2026-12-06**: se dejó de loguear
  el password y el secreto. ~~Además, `direccion.toLowerCase()` se ejecuta antes de validar que `direccion` exista en
  el body (si viene `undefined`, lanza una excepción no controlada específicamente, cae al
  `catch` genérico de `500` en vez de dar un `400` claro)~~ — **resuelto 2026-12-06**: ahora se
  valida primero y se responde `400`.
- **`src/middleware/documentValidation.ts`**: ~~hace dos queries separadas a `User.findById` por
  request (una para resolver `houseId`, otra más adelante para validar existencia) — redundante
  pero funcional~~ — **resuelto 2026-12-06**, una sola query; contiene un bloque grande de código comentado que inyectaba `req.userData` y
  `req.houseData` completos, con nota explícita del autor: *"Aumenta complejidad Inutil
  Actualmente 😓 Perdi el tiempo :'("* — intento abandonado deliberadamente.
- **`src/routes/sync.ts`**:
  - Endpoint genérico `POST /sync` (desestructuraba `Ahorros`, `Facturas`, `Arriendo` juntos)
    dejado como código muerto comentado, reemplazado por rutas separadas por colección.
  - ~~El mensaje de éxito de `/sync/Recibos` dice literalmente "Sincronización de Información de
    **Arreindo** completada"~~ — **resuelto 2026-09-17**, ahora varía según `tipo`.
  - ~~Queda un TODO explícito sin resolver: migrar la validación de body a un middleware dedicado
    (en `/Facturas` y `/Recibos`)~~ — **resuelto 2026-12-06** (`validateBody()`). ~~Devolver `savedReciboIds` al cliente~~ — **resuelto
    2026-09-17**, la respuesta de `/sync/Recibos` ahora incluye `ids`.
  - `/sync/Recibos` asume que **todos** los recibos del batch pertenecen a la misma factura,
    determinándolo solo a partir de `recibos[0]?.tipoFacturaId`, sin validar el resto del array.
    **Resuelto 2026-12-06**: `validateBody()` rechaza con `400` un batch que mezcla `tipoFacturaId`.
  - `/sync/Arriendo` no valida `houseId` explícitamente antes de usarlo (a diferencia de las
    otras tres rutas) — funciona porque `validateDoc` ya lo garantiza antes de llegar al
    handler, pero es una inconsistencia de estilo.
  - ~~En el working tree actual (sin commitear), la respuesta de `/sync/Arriendo` cambió de `200`
    con `syncedCount: null` a `201` con `syncedCount: 1`.~~ — **resuelto 2026-12-06**: `200` con
    `syncedCount: 1`, como el resto de rutas de sync.
  - ~~**`/sync/Facturas` nunca actualiza una factura existente** (encontrado por los tests,
    2026-12-06): `syncCollection` compara `timestamp`, pero `TipoFactura` no tiene ese campo, así
    que la comparación siempre da `false` y el cambio se ignora sin error.~~ — **resuelto
    2026-12-06**: se agregó `TipoFactura.timestamp`.
- **`src/interfaces/authInterface.ts`** y **`src/interfaces/interfaces.ts`**: bloques de código
  muerto comentado con diseños descartados — interfaces `userData`/`houseData` completas (mismo
  intento abandonado que en `documentValidation.ts`), y una versión antigua de `UserData` con
  propiedades en mayúsculas (`Ahorros`, `Facturas`, `Arriendo`).
- **`src/schemas/Mongo/House.ts`** / **`User.ts`**: campos comentados de un diseño anterior
  (`houseId` como string manual, `usersId` como array, `userId` como string) — descartados a
  favor de dejar que Mongo autogenere `_id` y usar referencias (`ref`) reales entre colecciones.
- **`Test/API.http`**: un ejemplo usa `Authorization: Basic <token>` en vez de `Bearer` (funciona
  solo porque `authMiddleware.ts` no valida el esquema); el payload de prueba de `/sync/Arriendo`
  no incluye el campo `valor`, que el schema marca como `required` — probablemente fallaría si
  se ejecuta tal cual; contiene tokens JWT reales embebidos como ejemplo (ver sección 6).
- ~~**Sin dependencias de testing instaladas**~~ — **resuelto 2026-12-06** (Vitest).
- ~~**`RecibosSchema.comprobanteId` es `required`** (encontrado por los tests, 2026-12-06): un recibo
  sin comprobante hace fallar el `save()` y `/sync/Recibos` responde `500`.~~ — **resuelto
  2026-12-06**: solo es obligatorio si `estado` es `Pagado` (decisión del autor).
- ~~**Errores de validación de Mongoose responden `500`** (encontrado por los tests, 2026-12-06):
  un campo requerido faltante en el body (por ejemplo `bimestral` en `/sync/Facturas`) no se
  valida antes y termina en el `catch` genérico.~~ — **resuelto 2026-12-06** con `validateBody()`.
- ~~**`multer`** instalado en `package.json` pero no usado en ningún archivo de `src/`~~ —
  **resuelto 2026-09-25**: ahora se usa en `src/fileServer/fileServer.ts` para la subida real de
  archivos vía `POST /cdn`.

## 6. Verificación de datos sensibles

- `.env` no está trackeado por git (verificar que siga en `.gitignore` antes de cualquier
  commit futuro); `.env.example` sí está trackeado y solo contiene placeholders
  (`MONGO_URI`, `MONGO_DB_NAME`, `JWT_SECRET`, `PORT`, `FILE_SERVER_PORT`).
- `Test/API.http` contiene tokens JWT reales embebidos como ejemplo de request. No se determinó
  en esta revisión si siguen vigentes (los JWT expiran en 1h, por lo que probablemente ya no lo
  estén) — de todas formas, es una mala práctica dejar tokens reales en un archivo trackeado por
  git; queda como hallazgo en `Doc/TODO.md`. **Resuelto 2026-12-06**: el archivo toma el token
  de la respuesta del login (variables de REST Client). Los tokens viejos siguen en el historial
  de git, pero estaban firmados con el secreto hardcodeado y ya vencieron.
