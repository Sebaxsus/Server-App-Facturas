# Contrato del Servidor (fuente autoritativa)

> **Estado: fotografía verificada contra el código fuente real.**
> Este documento describe el comportamiento **real** de este backend tal como está implementado
> hoy, reconstruido leyendo `src/server.ts`, `src/routes/*.ts`, `src/middleware/*.ts`,
> `src/schemas/Mongo/*.ts` y `src/interfaces/*.ts` — no a partir de `README.md` ni de
> `Doc/TODO.md`, que pueden estar desactualizados.
>
> **Última actualización:** 2026-09-17 — se implementó refresh token (`POST /auth/refresh`),
> sincronización de ahorros personales (`type` en `POST /sync/Ahorros`), y confirmación de
> recibos sincronizados por id (`ids` en la respuesta de `POST /sync/Recibos`), tras reconciliar
> contra `Mi_Primer_Electron/Doc/CONTRATO_SERVIDOR.md`. Fotografía original: 2026-09-04.
>
> **Actualizado 2026-09-25**: se separó el almacenamiento de archivos de Mongo — nuevo gateway
> `POST /cdn` / `GET /cdn/:id` (reverse proxy hacia un servicio interno de archivos) y rename de
> `Recibo.comprobante` a `Recibo.comprobanteId`. Ver sección "Almacenamiento de archivos".
>
> Es la contraparte autoritativa de
> `Mi_Primer_Electron/Doc/CONTRATO_SERVIDOR.md` (el contrato que el **cliente** asume). Ese
> documento no se modifica desde aquí; la sección [Reconciliación](#reconciliación-con-las-preguntas-abiertas-del-cliente)
> responde sus 5 preguntas abiertas solo en este archivo. Si cambia algo de lo descrito aquí,
> hay que reconciliarlo manualmente con ese documento.

## Cómo usar este archivo

Antes de implementar o modificar cualquier funcionalidad del cliente que dependa de este
servidor (autenticación, sincronización, esquema de datos), leer este archivo para saber qué
expone y qué espera el servidor **hoy**. Si se modifica el servidor, actualizar primero este
documento y luego evaluar si el cambio rompe algo del lado del cliente.

## Conexión

- El servidor escucha en `HOST = "0.0.0.0"` (todas las interfaces de red locales), puerto
  `PORT` (variable de entorno, default `3000` si no está definida) — `src/server.ts`.
- No hay URL de producción ni descubrimiento por nombre de host. **Actualizado 2026-12-06**:
  la conexión a Mongo ya usa `MONGO_URI` (default `mongodb://localhost:27017`) con la base
  `MONGO_DB_NAME` (default `appCuentas`, pasada como opción `dbName` de mongoose). Todas las
  variables de entorno se leen en `src/config/env.ts`; `JWT_SECRET` es obligatoria y el servidor
  no arranca sin ella (ya no hay secreto de respaldo en el código). ~~El soporte mDNS/Bonjour para exponer el servidor por nombre en la red local
  (`getLocalIPAddress()` en `src/utils/utils.ts`) existe pero no está conectado a nada — sigue
  pendiente en `Doc/TODO.md`.~~ **Implementado 2026-12-06**, ver "Descubrimiento en la red local"
  abajo.
- CORS (`src/middleware/cors.ts`): solo acepta los orígenes `http://localhost:5173` y
  `http://localhost/`, hardcodeados (no configurables por env). Permite requests sin header
  `origin` (same-origin/llamadas locales tipo curl o el propio cliente Electron vía `axios`
  desde el proceso principal, que no manda `origin`).

### `GET /ping` — check de conexión (actualizado 2026-12-06, fase 6)

`src/routes/ping.ts`. Sin token, sin límite de intentos, sin consultas a la base: pensado para
que el cliente lo llame por polling.

```json
200 { "message": "Pong!, Servidor Online", "health": "up", "db": "up" | "down" }
```

- `message` y `health` son los mismos de antes (`pingServer()` del cliente los muestra).
- **`db` es nuevo**: `"down"` si el servidor está en línea pero sin conexión a MongoDB. En ese
  caso las rutas de `/auth` y `/sync` van a fallar, así que el cliente no debería intentar
  sincronizar. Responde `200` igual: el servidor está en línea.
- Responde con `Cache-Control: no-store` para que ningún intermediario guarde la respuesta.

### Descubrimiento en la red local (mDNS / Bonjour) — nuevo 2026-12-06, fase 5

`src/network/mdns.ts` (librería `bonjour-service`). Cuando `listen()` ya está escuchando, el
servidor se anuncia en la red local de dos formas:

| Mecanismo | Valor | Cómo lo usa el cliente |
| --- | --- | --- |
| Servicio DNS-SD | Tipo `_app-facturas._tcp.local`, nombre `MDNS_NAME` | Con la librería `bonjour`/`bonjour-service`: `find({ type: 'app-facturas' })`. Cada servicio encontrado trae `port`, `addresses` (IPv4) y `txt`. |
| Nombre de host | `<MDNS_NAME>.local` (default `app-facturas.local`) | Directamente como URL: `http://app-facturas.local:3000`. Funciona sin librerías en equipos con resolver mDNS (Windows 10+, macOS, Linux con avahi). |

- **Tipo de servicio**: `app-facturas` es fijo (parte del contrato). Es un tipo propio y no
  `_http._tcp`, para que el cliente no encuentre impresoras o routers que también anuncian http.
- **TXT**: `{ app: "server-app-facturas", ping: "/ping" }`. El cliente puede usar `app` para
  confirmar que es este servidor y `ping` como ruta de prueba.
- **Solo IPv4**. Se anuncian las IPv4 de **todas** las interfaces no internas, incluidas las
  virtuales (Hyper-V, WSL, VPN). En la prueba del 2026-12-06 el servidor anunció tres IPs
  (`192.168.40.6`, `192.168.56.1`, `172.27.192.1`) y solo la primera es la de la red de la casa.
  **El cliente tiene que probar cada IP con `GET /ping`** (con timeout corto) y quedarse con la
  primera que responda.
- **Variables de entorno**: `MDNS_ENABLED` (default `true`; `'false'` lo apaga) y `MDNS_NAME`
  (default `app-facturas`). Si hay dos servidores en la misma red, cada uno necesita un
  `MDNS_NAME` distinto: el segundo con el mismo nombre no se anuncia.
- **Si mDNS falla** (puerto 5353 ocupado, red sin multicast), el error se loguea como `WARN` y el
  servidor sigue funcionando por IP.
- Al apagar el servidor (`SIGINT`/`SIGTERM`) se envía el "goodbye" de mDNS para que los
  clientes olviden el servicio enseguida.
- **Limitaciones**: mDNS no cruza subredes ni VLANs, y algunos routers lo filtran (p. ej. con
  "aislamiento de clientes" en el Wi-Fi de invitados). En Windows, el firewall tiene que permitir
  `node.exe` en el perfil de red **Privada**. El cliente debe:
  1. usar la última IP que funcionó (guardada localmente);
  2. si no responde, buscar por mDNS;
  3. si tampoco, pedir una IP manual (o caer a `localhost`).

## Autenticación

Todas las rutas viven bajo `/auth` (`src/routes/auth.ts`).

| Endpoint | Método | Body esperado | Respuesta éxito | Respuesta error |
| --- | --- | --- | --- | --- |
| `/auth/register` | POST | `{ username, password, direccion }` (password en **texto plano**) | `201` `{ message, token, refreshToken, lastSyncedTimestamp }` | `400` si falta algún campo; `409` si `username` ya existe; `500` genérico en cualquier otro fallo |
| `/auth/login` | POST | `{ username, password }` (password en **texto plano**) | `200` `{ token, refreshToken, lastSyncedTimestamp: user.lastSyncedTimestamp }` | `401` "Credenciales invalidas" (mensaje genérico, no distingue usuario inexistente de password incorrecta) |
| `/auth/refresh` | POST | `{ refreshToken }` | `200` `{ token, refreshToken }` (rota ambos) | `400` si falta `refreshToken`; `401` si es inválido/expirado, si no es un token de tipo `refresh`, **si el usuario ya no existe o si el token fue revocado** (nuevo 2026-12-06) |
| `/auth/me` | GET | — (requiere `Authorization: Bearer`) | `200` `{ username, direccion, lastSyncedTimestamp }` | `404` si el usuario no existe; `498` si la sesión fue revocada. **Nuevo 2026-12-06** |
| `/auth/me` | PATCH | `{ currentPassword, username?, password?, direccion? }` (requiere `Authorization: Bearer`) | `200` `{ message, username, direccion, cambioDeCasa, token?, refreshToken? }` | `400` `{ message, errors }`; `401` si `currentPassword` no es correcta; `409` si el `username` ya existe; `498` si la sesión fue revocada. **Nuevo 2026-12-06** |
| `/auth/logout` | POST | — (requiere `Authorization: Bearer`) | `200` `{ message }` | `498` si la sesión ya estaba revocada. **Nuevo 2026-12-06** |

`/auth/register`, `/auth/login`, `/auth/refresh` y `PATCH /auth/me` tienen **límite de intentos**
(ver más abajo); al pasarse responden `429`.

Detalles relevantes para el cliente:

- `direccion` se normaliza a minúsculas server-side antes de buscar/crear la `House` asociada.
  Si ya existe una `House` con esa `direccion`, el nuevo usuario se vincula a ella (mecanismo de
  "hogar compartido" entre varios usuarios); si no existe, se crea una `House` nueva.
- El password se hashea server-side con `bcrypt` (`SALT = 10`) — el cliente **nunca** debe
  mandar un hash propio, siempre el password en claro (confirma la duda de diseño documentada
  en el lado cliente sobre pre-hashing).
- El JWT de acceso generado en register y login tiene payload `{ userId }`, firmado con
  `JWT_SECRET` (env) y `expiresIn: '1h'`. Ambos endpoints devuelven además `refreshToken`
  (payload `{ userId, type: 'refresh' }`, mismo `JWT_SECRET`, `expiresIn: '7d'`) — **implementado
  2026-09-17**. **Sigue sin existir** logout ni invalidación real (el refresh token es
  stateless, no se guarda en BD, así que no se puede revocar antes de su expiración), ni roles.
- `POST /auth/refresh` verifica el `refreshToken`, exige que su payload tenga `type === 'refresh'`
  (si se le manda un token de acceso normal, lo rechaza con `401`), y devuelve un `token` de
  acceso nuevo junto con un `refreshToken` nuevo (rotación simple, sin lista de revocación).
- ~~No hay rate limiting ni protección contra fuerza bruta en ninguno de los tres endpoints.~~
  **Resuelto 2026-12-06**, ver "Límite de intentos" más abajo.
- `/auth/authenticate` **no existe** en el servidor (ver reconciliación, pregunta 2).

#### Sesiones y revocación (nuevo 2026-12-06, fase 4)

- Cada usuario tiene un `tokenVersion` (número, empieza en `0`). Los dos tokens llevan esa
  versión en el campo `tv` del payload: access `{ userId, tv }`, refresh
  `{ userId, type: 'refresh', tv }`. Los tokens emitidos antes de este cambio no traen `tv` y
  se tratan como versión `0`, así que siguen sirviendo hasta que expiren.
- `POST /auth/logout` y un cambio de password en `PATCH /auth/me` incrementan
  `tokenVersion`. Desde ese momento **todos** los tokens anteriores del usuario, en todos sus
  dispositivos, dejan de servir:
  - el refresh token → `401` en `/auth/refresh` ("refreshToken revocado, inicie sesion de nuevo");
  - el access token → `498` en todas las rutas de `/sync/*` y `/cdn/*` (las dos pasan por
    `validateDoc`) y en `/auth/me`/`/auth/logout` ("La sesion fue cerrada (cambio de
    password o logout). Inicie sesion de nuevo.").
  El cliente ya trata `498` como "token inválido"; si al intentar `/auth/refresh` recibe
  `401`, tiene que pedir login.
- El logout es **global**: no hay forma de cerrar la sesión de un solo dispositivo (haría falta
  guardar los refresh tokens en BD).

#### `PATCH /auth/me` — actualizar los datos del usuario (nuevo 2026-12-06, fase 4)

- `currentPassword` es obligatorio siempre, y al menos uno de `username`, `password`,
  `direccion`. Cada campo que se mande tiene que ser texto no vacío; los errores vienen en
  `errors`, igual que en `/sync`.
- **`username`**: si ya lo usa otro usuario → `409` "El usuario ya existe".
- **`password`**: se hashea, se revocan todas las sesiones y la respuesta trae `token` y
  `refreshToken` nuevos para que este dispositivo siga conectado. **El cliente tiene que
  reemplazar los tokens que tenga guardados por estos.** Si no se cambia la password, la
  respuesta no trae tokens y los actuales siguen sirviendo.
- **`direccion`**: se normaliza a minúsculas. Si es distinta de la actual, el usuario pasa a
  la casa con esa dirección (se crea si no existe) y la respuesta trae `cambioDeCasa: true`.
  - Ahorros de casa, facturas, recibos y arriendo **se quedan en la casa anterior**. Los
    ahorros personales (`user.ahorros`) viajan con el usuario.
  - `user.lastSyncedTimestamp` vuelve a `null`.
  - **El cliente tiene que descartar sus datos locales de casa** y descargarlos de nuevo con
    los `GET /sync/...` y guardar la fecha que devuelvan. Si sube los datos de la casa
    anterior a una casa nueva que nunca se sincronizó, el servidor los acepta (el chequeo de
    cliente desactualizado no aplica a una casa sin sincronizar).
  - El mismo token sigue sirviendo: `validateDoc` lee el `houseId` del usuario en cada
    request, así que las rutas de `/sync` ya apuntan a la casa nueva.

#### Límite de intentos (nuevo 2026-12-06, fase 4)

`src/middleware/rateLimit.ts`: contador en memoria por IP, ventana fija.

| Ruta | Límite | Qué cuenta |
| --- | --- | --- |
| `POST /auth/login` | 10 cada 15 min | Solo intentos fallidos (respuesta `>= 400`). Los logins exitosos no suman. |
| `POST /auth/register` | 10 por hora | Todos los intentos. |
| `POST /auth/refresh` | 30 cada 15 min | Solo intentos fallidos. |
| `PATCH /auth/me` | 10 cada 15 min | Solo intentos fallidos (p. ej. `currentPassword` incorrecta). |

- Al llegar al límite, **cualquier** intento (incluso con la password correcta) responde `429`
  `{ message, code: "DEMASIADOS_INTENTOS", retryAfter }` con el header `Retry-After` (en
  segundos), hasta que termine la ventana.
- Los contadores viven en memoria: se reinician al reiniciar el servidor.

### Middleware de autenticación (`src/middleware/authMiddleware.ts`)

Aplica a todas las rutas de `/sync/*` (no a `/auth/*`, que no lo requiere, ni a `/ping`).

- Header esperado: `Authorization: Bearer <token>`. **Implementado 2026-09-17**: el middleware
  ahora valida explícitamente que el esquema sea `Bearer` — cualquier otro esquema (`Basic`, o
  ausente) responde `401`.
- Si falta el header → `400` `{ message: "Asegurese de estar enviando el encabezado de
  Autorizacion" }`.
- Si el esquema no es `Bearer` → `401` `{ message: "Esquema de autorizacion invalido, se esperaba
  'Bearer'" }` (**nuevo 2026-09-17**).
- Si falta el token tras el split → `401` `{ message: "Asegurese que se esta enviando el token"
  }`.
- Si `jwt.verify` falla (expirado o inválido) → `498` `{ message: "Token invalido o expirado" }`
  — **cambiado 2026-09-17**: antes exponía el objeto de error interno de `jsonwebtoken` en el
  body; ahora solo se loguea server-side (`console.error`) y el cliente recibe un mensaje
  genérico.
- Si el token decodifica con `type === 'refresh'` → `401` (**nuevo 2026-09-17**: evita que un
  `refreshToken` se use para autenticar contra `/sync/*`, ya que comparte `JWT_SECRET` y también
  trae `userId` en el payload).
- Si es válido, inyecta `req.user = { userId, tokenVersion }` (`tokenVersion` = `tv` del
  token, `0` si no lo trae; **nuevo 2026-12-06**) y continúa.

### Middleware de resolución de casa (`src/middleware/documentValidation.ts`)

Se ejecuta después de `authToken` en todas las rutas de `/sync/*`. Busca el `houseId` del
usuario autenticado y lo inyecta en `req.user`, dejando `req.user = { userId, houseId }` para
los handlers.

- Si no hay `userId` en `req.user` (no debería pasar tras `authToken`) → `401`.
- Si el usuario no tiene `houseId` asignado → `404` "No cuenta con una casa registrada a su
  usuario, Porfavor registre una!.".
- Si el usuario o la casa referenciada no existen en base de datos → `404` con mensaje
  específico por entidad.
- **Nuevo 2026-12-06**: si el `tv` del token no coincide con `user.tokenVersion` (sesión
  revocada por logout o cambio de password) → `498` "La sesion fue cerrada (cambio de password
  o logout). Inicie sesion de nuevo.".

## Esquemas de datos (MongoDB / Mongoose)

Dos colecciones principales, relacionadas por referencia (`houseId`), no por embedding entre
ellas. Cada `House` embebe sus propias sub-colecciones de datos financieros.

### `House` (`src/schemas/Mongo/House.ts`)

| Campo | Tipo | Notas |
| --- | --- | --- |
| `direccion` | `String` | `required`, `unique`, indexado. Se usa como clave de negocio para vincular usuarios a un mismo hogar. |
| `ahorros` | `[MovimientoAhorroSchema]` | Array embebido. |
| `tipoFactura` | `[TipoFacturaSchema]` | Array embebido. |
| `arriendo` | `ArriendoSchema` | Objeto único embebido (no array). |
| `recibosFacturas` | `[RecibosSchema]` | Array embebido. |
| `recibosArriendo` | `[RecibosSchema]` | Array embebido — misma sub-schema que `recibosFacturas`, colección separada. |
| `lastSyncedTimestamp` | `Date \| null` | Setter que parsea string ISO → `Date`; default `null`. Siempre lo escribe el **servidor** (fecha actual) en cada sync exitoso, nunca el cliente. |

### `User` (`src/schemas/Mongo/User.ts`)

| Campo | Tipo | Notas |
| --- | --- | --- |
| `username` | `String` | `required`, `unique`. |
| `passwordHash` | `String` | `required`. Hash bcrypt, nunca el password en claro. |
| `houseId` | `ObjectId` (ref `House`) | `required`, indexado. |
| `ahorros` | `[MovimientoAhorroSchema]` | Array embebido, **personal del usuario** (distinto del `ahorros` de `House`). |
| `tokenVersion` | `Number` | Default `0`. **Nuevo 2026-12-06**: versión de sesión, va en el campo `tv` de los tokens; se incrementa con logout o cambio de password (ver "Sesiones y revocación"). |
| `lastSyncedTimestamp` | `Date \| null` | Mismo setter que en `House`. A diferencia de `House`, este campo lo escribe con el timestamp que **envía el cliente** (o `null` si no lo manda) — no lo genera el servidor. |

Método de instancia: `user.comparePassword(password)` → `bcrypt.compare(password,
this.passwordHash)`.

### Sub-schemas (`src/schemas/Mongo/SubSchema.ts`)

| Sub-schema | `_id` | Campos | Quién genera `_id` |
| --- | --- | --- | --- |
| `MovimientoAhorroSchema` | `String`, `required`, `_id: false` | `movimiento`, `fecha`, `usuario` (todos `String` `required`), `monto` (`Number` `required`), `timestamp` (`String` `required`, indexado) | **Cliente** (UUID generado localmente) |
| `RecibosSchema` | `String`, `required`, `_id: false` | `tipoFacturaId`, `fechaDePago`, `timestamp` (todos `String` `required`), `comprobanteId` (`String`, renombrado 2026-09-25, antes `comprobante`; **desde 2026-12-06 solo es `required` si `estado` es `'Pagado'`**, sin distinguir mayúsculas — un recibo `'Pendiente'` o `'Por llegar'` puede ir sin comprobante), `estado` (`String`, default `'Pendiente'`, valores que usa el cliente: `'Pagado' | 'Pendiente' | 'Por llegar'`) | **Cliente** (UUID) |
| `TipoFacturaSchema` | ObjectId autogenerado, `_id: true` | `tipo`, `empresa`, `paginaDePago`, `fechaDeLlegada` (todos `String` `required`), `bimestral` (`Boolean` `required`), `timestamp` (`String` ISO, default `null`; **nuevo 2026-12-06**, no es `required` en el schema porque las facturas viejas no lo tienen, pero la validación de body lo exige), `REFERENCIA` (`String`, default `""`; **nuevo 2026-12-06**, número de referencia / cuenta contrato con la empresa, opcional, mismo nombre en mayúsculas que usa el cliente), `lastSyncedTimestamp` (`Date`, setter ISO→Date, default `null`) | **Servidor** (Mongo `ObjectId`) |
| `ArriendoSchema` | ObjectId autogenerado, `_id: true` | `fechaDePago`, `direccion`, `arrendatario` (todos `String` `required`), `valor` (`Number` `required`), `lastSyncedTimestamp` (`Date`, mismo setter) | **Servidor** (Mongo `ObjectId`) |

Ninguno de los schemas usa la opción `timestamps: true` de Mongoose — todos los campos de fecha
son manejados manualmente por la aplicación.

~~**No existe** ningún campo `REFERENCIA` en `TipoFacturaSchema` (ver reconciliación, pregunta 4).~~
**Actualizado 2026-12-06**: `REFERENCIA` ya existe en `TipoFacturaSchema` (ver tabla de arriba y
`POST /sync/Facturas`).
`Recibo` no distingue semánticamente `fechaDePago` de `timestamp` más allá de guardarlos como
`String` — el servidor no valida ni interpreta su significado (ver reconciliación, pregunta 5).

> **Cambio de contrato 2026-09-25**: `Recibo.comprobante` (base64/ruta local, sin validar) se
> renombró a `Recibo.comprobanteId` — ahora es el `id` devuelto por `POST /cdn` (ver sección
> siguiente), no el archivo en sí. **`Mi_Primer_Electron` debe actualizarse**: hoy manda una ruta
> local absoluta en ese campo (su `saveComprobante()` nunca llegó a implementar la subida real) —
> con este cambio, el flujo correcto es subir primero el archivo a `POST /cdn` y usar el `id` que
> devuelve como `comprobanteId` al llamar `POST /sync/Recibos`.

## Almacenamiento de archivos — "CDN" interno (`src/routes/files.ts`, `src/fileServer/`)

Los archivos (comprobantes, y a futuro cualquier otro adjunto) ya no viajan embebidos en el JSON
de sync — se suben aparte a un gateway autenticado que hace de **reverse proxy** hacia un segundo
servidor Express interno dedicado solo a guardar/leer bytes en disco (`src/fileServer/fileServer.ts`,
puerto `FILE_SERVER_PORT`, default `4100`, atado a `127.0.0.1`, nunca expuesto a la red). El
Express principal nunca toca el disco directamente.

| Ruta | Método | Auth | Body / Params | Respuesta |
| --- | --- | --- | --- | --- |
| `/cdn` | POST | `authToken` + `validateDoc` | `multipart/form-data`, campo `file` (jpg/jpeg/png/webp/pdf, máx. 5MB) | `201 { id, url }` |
| `/cdn/:id` | GET | `authToken` + `validateDoc` | — | Bytes del archivo, `Content-Type` según el `mimetype` guardado en Mongo |

- `POST /cdn` reescribe el path a `/store` en el servicio interno; cuando responde `201`, el
  gateway crea la metadata en Mongo (colección `File`, `src/schemas/Mongo/File.ts`: `_id` = mismo
  id que el archivo en disco, `houseId`, `ownerUserId`, `mimetype`, `originalName`, `size`) y
  recién ahí responde al cliente real con `{ id, url: '/cdn/' + id }`.
- `GET /cdn/:id` primero resuelve `File.findById(id)`: `404` si no existe, `403` si
  `file.houseId` no coincide con `req.user.houseId` — solo entonces hace de proxy hacia
  `GET /retrieve/:id` en el servicio interno, sobreescribiendo el header `Content-Type` de la
  respuesta con el `mimetype` guardado en Mongo (el servicio interno no sabe qué tipo de archivo
  es, solo bytes).
- El schema `File` es genérico (no atado a "recibo") — pensado para reusarse también en foto de
  perfil u otros adjuntos a futuro.

## Flujo de sincronización (`src/routes/sync.ts`)

Router montado en `/sync`. **Todas** las rutas usan la cadena de middleware
`authToken → validateDoc`, por lo que requieren `Authorization` válido y un usuario con
`houseId` resuelto.

**Validación de body (desde 2026-12-06)**: las rutas `POST` agregan `validateBody(...)`
(`src/middleware/bodyValidation.ts`) entre ambos: `authToken → validateBody → validateDoc`. Los
errores de autenticación siguen respondiendo primero (`400`/`401`/`498`); después, un body inválido
responde **`400 { message, errors: string[] }`**, con un error por campo, por ejemplo
`"recibos[0].comprobanteId: es obligatorio si el estado es Pagado"`. Antes un campo faltante o
con el tipo equivocado llegaba hasta el `save()` de Mongoose y la ruta respondía `500`.

**Clientes desactualizados (desde 2026-12-06, fase 3.5 opción 3)**: después de `validateDoc`,
las rutas `POST` pasan por `requireUpToDate` (`src/middleware/upToDate.ts`). Cadena completa:
`authToken → validateBody → validateDoc → requireUpToDate → handler`.

- El `lastSyncedTimestamp` del body es la **fecha global del cliente**: "la última vez que
  sincronicé con el servidor, por cualquier motivo" (en el cliente vive al nivel más alto de
  `LocalFiles.json`). Es el mismo valor que el servidor guarda en `user.lastSyncedTimestamp`.
- Si la casa ya tiene una fecha de sincronización (`house.lastSyncedTimestamp` no es `null`) y la
  fecha del cliente **falta, es `null` o es anterior**, no se aplica el push y responde:

  ```json
  409 {
    "message": "Hay cambios en el servidor que este cliente no tiene. Descargue los datos (GET /sync/...) y vuelva a intentar.",
    "code": "CLIENTE_DESACTUALIZADO",
    "lastSyncedTimestamp": "<fecha de la casa>"
  }
  ```
- Si la casa nunca se sincronizó (`null`), cualquier push pasa.
- **Hook del lado cliente**: al recibir `code: "CLIENTE_DESACTUALIZADO"`, el cliente descarga los
  datos con las rutas `GET` (ver "Rutas de descarga"), guarda la fecha que devuelven y reintenta.
  También puede comprobarlo antes de subir: si su fecha es anterior a la de `GET /sync/last-sync`,
  está atrasado.
- **Obligación del cliente**: después de **cada** sincronización exitosa tiene que reemplazar su
  fecha global por la fecha de la casa de la respuesta (`lastSyncedTimestamp.house` en los `POST`,
  `lastSyncedTimestamp` en los `GET`). Si no, su propio push lo deja "desactualizado" y el
  siguiente responde `409`.
- Aplica a las cuatro rutas `POST`; las `GET` no se bloquean (son las que usa para ponerse al día).
  Un body inválido responde `400` antes que este chequeo.

- En todas las rutas, `lastSyncedTimestamp` es opcional en la validación; si viene tiene que ser
  una fecha ISO válida o `null` (pero ver "Clientes desactualizados": sin él, un push a una casa
  que ya tiene datos responde `409`). **Corregido 2026-12-06**: un `null` ahora se guarda como `null` en
  `user.lastSyncedTimestamp` (antes `new Date(null)` guardaba `1970-01-01`).
- **Regla de timestamps (decidida 2026-12-06)**: todos los `lastSyncedTimestamp` de `House` y de
  sus sub-documentos (`tipoFactura[]`, `arriendo`) los genera **siempre el servidor**; el que
  mande el cliente se ignora. Solo `user.lastSyncedTimestamp` guarda la fecha del cliente.

Modelo general: sincronización **pull + push por colección separada** — no existe un único
endpoint que sincronice todo junto (hubo un intento, ver `Doc/ESTADO_ACTUAL.md`, descartado a
favor de rutas específicas por tipo de dato).

### `GET /sync/last-sync`

- No requiere body.
- Devuelve `200 { lastSyncedTimestamp }` — es el `lastSyncedTimestamp` de la **casa** (`House`),
  como valor plano (`Date` o `null`), **no** como `{ house, user }`.
- `404` si la casa no existe.
- Es la ruta que el cliente debería consultar antes de decidir si hace un PULL completo
  (el servidor es la fuente de verdad, según el modelo documentado en `README.md`).

### Rutas de descarga (PULL) — `GET /sync/{Ahorros,Facturas,Recibos,Arriendo}`

> **Nuevo 2026-12-06** (fase 3.5, opción 1). Hasta ahora el cliente solo podía subir datos; no
> había forma de descargar lo que ya estaba en el servidor. Un cliente nuevo (por ejemplo, el de
> un usuario que se acaba de registrar en una casa existente) o desactualizado descarga primero
> los datos de la casa y después sube sus cambios. Es la base para resolver el "Riesgo conocido"
> de `POST /sync/Facturas`.

Un `GET` por colección, igual que el push. Cadena de middleware: `authToken → validateQuery →
validateDoc` (los mismos códigos de error de autenticación que las rutas `POST`; un parámetro
inválido responde `400 { message, errors }`). **Solo leen**: no modifican ninguna fecha de
sincronización.

En todas, `lastSyncedTimestamp` es la fecha de la última sincronización de la **casa**
(`house.lastSyncedTimestamp`, `Date` o `null`), como valor plano igual que en
`GET /sync/last-sync` — no `{ user, house }` como en las respuestas de los `POST`. El cliente
puede guardarla como "hasta aquí estoy al día".

| Ruta | Parámetros | Respuesta `200` |
| --- | --- | --- |
| `GET /sync/Ahorros` | `?type=casa` (default) o `?type=personal`; otro valor → `400` | `{ type, ahorros: MovimientoAhorro[], lastSyncedTimestamp }` — `casa`: `House.ahorros`; `personal`: `User.ahorros` del usuario del token (los de otros usuarios de la casa no se ven). |
| `GET /sync/Facturas` | — | `{ tipoFactura: TipoFactura[], lastSyncedTimestamp }` — cada factura con su `_id` (para `tipoFacturaId` de los recibos), `timestamp` y `lastSyncedTimestamp`. |
| `GET /sync/Recibos` | `?tipo=Facturas` o `?tipo=Arriendo`, **obligatorio**; si falta u otro valor → `400` | `{ tipo, recibos: Recibo[], lastSyncedTimestamp }` — `house.recibosFacturas` o `house.recibosArriendo`. |
| `GET /sync/Arriendo` | — | `{ arriendo: Arriendo | null, lastSyncedTimestamp }` — `null` si la casa no tiene arriendo; incluye su `_id` (el `tipoFacturaId` de los recibos de arriendo). |

- Pendiente a futuro (no implementado): `?since=<fecha>` para descargar solo lo que cambió.
- Una casa nueva responde listas vacías y `lastSyncedTimestamp: null`.

### `POST /sync/Ahorros`

- Body: `{ ahorros: MovimientoAhorro[], type?: 'personal' | 'casa', lastSyncedTimestamp? }`.
- **Nuevo 2026-09-17**: el campo `type` decide contra qué colección se sincroniza. `type:
  'casa'` (o si no se manda, es el default — compatible con clientes que aún no envían el campo)
  aplica `syncCollection` sobre `House.ahorros`. `type: 'personal'` aplica `syncCollection` sobre
  `User.ahorros` en su lugar (colección que existía en el esquema pero que ningún endpoint tocaba
  hasta ahora).
- Validación (`ahorrosValidator`): cada ahorro necesita `_id`, `movimiento`, `fecha`, `usuario`,
  `timestamp` (texto no vacío) y `monto` (número o string numérico); `type`, si viene, tiene que
  ser `"personal"` o `"casa"`.
- Valida `ahorros` (400 si falta/no es array), `userId` (401), `houseId` (404), existencia de
  `User`/`House` en BD (404).
- Aplica `syncCollection(coleccionDestino, ahorros, syncedCount, "_id")`, donde
  `coleccionDestino` es `house.ahorros` o `user.ahorros` según `type` (ver más abajo la lógica de
  `syncCollection`).
- `house.lastSyncedTimestamp = new Date()` (siempre fecha del **servidor**, en ambos casos de
  `type` — sigue siendo el gate que consulta `GET /sync/last-sync`, independiente de qué
  colección específica cambió).
- `user.lastSyncedTimestamp = lastSyncedTimestamp ? new Date(lastSyncedTimestamp) : null`
  (siempre lo que mande el **cliente**, o `null`).
- Respuesta `200 { message, syncedCount, lastSyncedTimestamp: { user, house } }` — aquí sí viene
  como objeto `{ user, house }`.

### `POST /sync/Facturas`

- Body: `{ tipoFactura: TipoFactura[], lastSyncedTimestamp? }`.
- Validación (`facturasValidator`): cada factura necesita `tipo`, `empresa`, `paginaDePago`,
  `fechaDeLlegada` (texto no vacío), `bimestral` (`boolean`) y **`timestamp`** (fecha ISO).
- **Cambio de contrato 2026-12-06 — `TipoFactura.timestamp`**: fecha ISO de la última
  modificación de la factura en el cliente, igual que en ahorros y recibos. **Es obligatorio**: una
  factura sin `timestamp` → `400`. El cliente (`Mi_Primer_Electron`, tipo `Factura` en
  `Types/types.js`) todavía no tiene este campo: hasta que lo mande, `/sync/Facturas` rechaza
  todas sus facturas.
- **Nuevo 2026-12-06 (fase 4) — `TipoFactura.REFERENCIA`**: número de referencia / cuenta
  contrato con la empresa. Opcional; si viene tiene que ser texto (puede ser `""`), si no → `400`.
  Se guarda como `""` cuando no viene. Al actualizar una factura se reemplaza completa: si el
  cliente omite `REFERENCIA`, queda en `""`. El cliente ya lo guarda en `LocalFiles.json` con
  este mismo nombre.
- **Desde 2026-12-06** se descarta el `lastSyncedTimestamp` que venga en cada factura (lo pone el
  servidor en `/sync/Recibos`); una factura nueva arranca con `null`.
- Aplica `syncCollection(house.tipoFactura, tipoFactura, syncedCount, "tipo")` — la propiedad
  única de comparación es `"tipo"`, no `"_id"` (porque el cliente no puede generar el `_id`, lo
  genera Mongo).
- Respuesta `200` incluye `ids: [[tipo, _id], ...]` — el mapeo `tipo → ObjectId` que el cliente
  necesita para poder referenciar la factura en `/sync/Recibos` después.
- Mismo patrón de timestamps que `Ahorros`.
- **Conflictos — hay que mandar el `_id` para actualizar (desde 2026-12-06, fase 3.5 opción 2)**.
  Cada factura del body puede traer `_id` (opcional, texto):

  | Factura entrante | En la casa | Resultado |
  | --- | --- | --- |
  | Sin `_id` (o `null`, `""`, `"null"`) | No existe ese `tipo` | Se crea (factura nueva, Mongo genera el `_id`). |
  | Sin `_id` | Ya existe ese `tipo` | **Conflicto `SIN_ID`.** |
  | Con `_id` | El `_id` es el de la factura de ese `tipo` | Actualización normal por `timestamp` (ver abajo). |
  | Con `_id` | El `_id` no coincide, o ese `tipo` no existe | **Conflicto `ID_NO_COINCIDE`.** |

  Si hay **cualquier** conflicto se rechaza **el lote completo** (no se guarda ninguna factura,
  tampoco las que no chocaban) y responde:

  ```json
  409 {
    "message": "Hay facturas en conflicto con las del servidor. Descargue las facturas (GET /sync/Facturas) y vuelva a intentar.",
    "code": "CONFLICTO_FACTURAS",
    "conflictos": [{ "tipo": "Gas", "motivo": "SIN_ID" | "ID_NO_COINCIDE", "servidor": TipoFactura | null }]
  }
  ```

  `servidor` es la versión guardada de esa factura (`null` si el `tipo` no existe), para que el
  cliente la adopte. El `_id` se obtiene en `ids` al crear la factura o con `GET /sync/Facturas`.
  Así, alguien que no conoce la versión del servidor (por ejemplo un usuario nuevo de la casa) no
  puede sobrescribirla solo por tener un `timestamp` más reciente. Los `_id` `null`, `""` y
  `"null"` cuentan como "sin `_id`" porque el cliente marca así las facturas sin sincronizar.
- **Actualización de facturas (desde 2026-12-06)**: si ya existe una factura con el mismo `tipo`,
  el cliente manda su `_id` y el `timestamp` entrante es más reciente, se sobrescriben sus datos (`empresa`,
  `paginaDePago`, `fechaDeLlegada`, `bimestral`, `timestamp`) y cuenta en `syncedCount`. Se
  conservan su **`_id`** (los recibos lo referencian en `tipoFacturaId`) y su
  **`lastSyncedTimestamp`** (lo pone el servidor). Si el entrante es más viejo o igual, se ignora.
  Una factura guardada antes de este cambio (sin `timestamp`) se actualiza con cualquier entrante.
  Antes de este cambio una factura existente nunca se actualizaba.
- Cambiar el `tipo` no renombra la factura: como se compara por `tipo`, se crea una factura
  nueva y la vieja queda como estaba.

#### Riesgo conocido: un usuario nuevo puede sobrescribir las facturas de la casa

> **Sin resolver (2026-12-06), señalado por el autor.** La resolución es last-write-wins por
> `timestamp`: el servidor no sabe si los datos son correctos, solo cuál es más reciente.
>
> **Escenario:** una persona crea una cuenta con la dirección de una casa que ya existe (queda
> vinculada a esa `House`) y crea en su cliente, por ejemplo, la factura "Gas" con datos
> erróneos. Su `timestamp` es más reciente que el de la factura guardada, así que al sincronizar
> **sobrescribe la factura de toda la casa**. Lo mismo pasa con cualquier cliente que edite sin
> haber recibido antes los cambios de los demás. El test "RIESGO: un usuario nuevo de la misma
> casa sobrescribe la factura..." (`tests/fase3.test.ts`) documenta este comportamiento actual.
>
> **Causa de fondo:** el servidor no tiene ninguna ruta para que el cliente descargue los datos de
> la casa (el único `GET` es `/sync/last-sync`, que solo devuelve una fecha). Un cliente nuevo no
> puede partir de lo que ya está en el servidor; solo puede subir lo suyo. **Actualizado
> 2026-12-06**: implementadas las tres opciones. Un cliente que no conoce el `_id` de una factura
> no puede sobrescribirla (`409 CONFLICTO_FACTURAS`), y un cliente que no descargó los últimos
> cambios de la casa no puede subir nada (`409 CLIENTE_DESACTUALIZADO`), lo que también protege
> el arriendo.
>
> **Opciones para resolverlo** (pendiente de decisión, ver `Doc/TODO.md`):
>
> 1. **Rutas de descarga (pull)**, por ejemplo `GET /sync/Facturas`: un cliente nuevo o
>    desactualizado descarga primero los datos de la casa y después sube sus cambios. Hace falta
>    igual para que el servidor funcione como fuente de verdad. **Implementada 2026-12-06**, ver
>    "Rutas de descarga (PULL)".
> 2. **Solo puede actualizar quien ya conoce la factura**: para sobrescribir una factura existente
>    el cliente tendría que mandar su `_id` (que solo obtiene después de sincronizarla o
>    descargarla). Una factura sin `_id` cuyo `tipo` ya existe en la casa respondería `409` en vez
>    de sobrescribir, y el cliente adoptaría la del servidor. Ataca justo el caso del usuario nuevo.
>    **Implementada 2026-12-06**: rechaza el lote completo; un `_id` que no coincide también es
>    `409`. Ver "Conflictos" arriba.
> 3. **Rechazar clientes desactualizados**: si `user.lastSyncedTimestamp` es anterior a
>    `house.lastSyncedTimestamp`, responder `409` hasta que el cliente descargue los cambios.
>    Más general, pero afecta a todas las rutas y depende de la opción 1. El `409` llevaría un
>    código fijo (por ejemplo `"CLIENTE_DESACTUALIZADO"`) que el cliente puede usar como **hook**
>    para disparar automáticamente un pull y reintentar el push. **Implementada 2026-12-06** con el
>    `lastSyncedTimestamp` del body (la fecha global del cliente), en las cuatro rutas `POST`. Ver
>    "Clientes desactualizados" en "Flujo de sincronización".
>
> **Decidido 2026-12-06**: se implementan las tres opciones, en el orden 1 → 2 → 3. Están en el
> plan como "Fase 3.5" en `Doc/TODO.md`. **Las tres quedaron implementadas el mismo día.**

### `POST /sync/Recibos`

- Body: `{ recibos: Recibo[], tipo: "Arriendo" | "Facturas", lastSyncedTimestamp? }`.
- Cada `Recibo` (`RecibosSchema`, el `_id` lo genera el **cliente**):

  | Campo | Tipo | Obligatorio | Notas |
  | --- | --- | --- | --- |
  | `_id` | `string` | Sí | UUID generado por el cliente. |
  | `tipoFacturaId` | `string` | Sí | Con `tipo: "Facturas"`: el `_id` de la factura (de `ids` en `/sync/Facturas`). Con `tipo: "Arriendo"`: el `_id` del arriendo (`id` en `/sync/Arriendo`), así lo manda el cliente. |
  | `fechaDePago` | `string` | Sí | Fecha ISO. |
  | `timestamp` | `string` | Sí | Fecha ISO de la última modificación; `syncCollection` la usa para decidir qué versión gana. |
  | `estado` | `string` | No (default `'Pendiente'`) | `"Pagado"`, `"Pendiente"` o `"Por llegar"`, sin distinguir mayúsculas (el cliente usa también `"Por Llegar"`). Otro valor → `400`. |
  | `comprobanteId` | `string` | **Solo si `estado` es `"Pagado"`** | El `id` que devuelve `POST /cdn` (antes del 2026-09-25 se llamaba `comprobante`). **Desde 2026-12-06**: un recibo recién generado (`"Pendiente"` o `"Por llegar"`) puede ir sin comprobante (vacío o ausente); cuando se paga, el cliente manda el mismo `_id` con `estado: "Pagado"`, el `comprobanteId` y un `timestamp` más reciente. Un `"Pagado"` sin comprobante → `400`. La misma regla está en `RecibosSchema`. |

- El parámetro `tipo` selecciona la colección destino: `house.recibosArriendo` o
  `house.recibosFacturas` (acceso vía `house[\`recibos${tipo}\`]`). Tiene que ser exactamente
  `"Facturas"` o `"Arriendo"`, y `recibos` tiene que ser un arreglo; si no → `400`
  (**desde 2026-12-06**; antes un `tipo` inválido escribía en `house["recibosundefined"]`).
- **Desde 2026-12-06**, con `tipo: "Facturas"` todos los recibos del batch tienen que tener el
  **mismo `tipoFacturaId`**; si no → `400`. El servidor busca la factura con
  `recibos[0].tipoFacturaId`; si no la encuentra → `400` "No se encontro ese tipo de Factura en
  la Base de Datos!.".
- Con `tipo: "Arriendo"` no se busca ni se toca ninguna factura (**corregido 2026-12-06**: antes
  respondía `500` porque intentaba actualizar `tipoFactura[-1]`).
- Aplica `syncCollection(house[\`recibos${tipo}\`], recibos, syncedCount, "_id")`.
- Solo con `tipo: "Facturas"`: actualiza `house.tipoFactura[i].lastSyncedTimestamp` con la fecha
  del **servidor** (**desde 2026-12-06**; antes tomaba la del cliente si venía en el body).
- Respuesta `200 { message, syncedCount, ids, lastSyncedTimestamp: { user, house } }`.
  - `message` es `` `Sincronización de Recibos (${tipo}) completada` `` (**cambiado 2026-09-17**; antes
    decía "Sincronización de Información de Arreindo completada" para cualquier `tipo`).
  - `ids` es `recibos.map(r => r._id)` (**nuevo 2026-09-17**): todo id entrante del batch, ya que
    tras el merge de `syncCollection` cada id queda representado en la BD (porque se agregó, se
    actualizó, o porque la versión de BD era más reciente y se mantuvo). El cliente usa esta
    lista para marcar esos recibos locales como `synced`.

### `POST /sync/Arriendo`

- Body: `{ arriendo: Arriendo, lastSyncedTimestamp? }`.
- Validación (`arriendoValidator`): `fechaDePago`, `direccion`, `arrendatario` (texto no vacío) y
  `valor` (número o string numérico). Antes del 2026-12-06, un arriendo sin `direccion`
  respondía `500`.
- Valida que `arriendo.direccion` (case-insensitive) coincida con `house.direccion` → si no,
  `409` "Su dirección registrada no es la misma que la almacenada...".
- Sobrescribe `house.arriendo` completo (no usa `syncCollection`, porque es un objeto único, no
  una colección). **Desde 2026-12-06**, `arriendo.lastSyncedTimestamp` lo pone el servidor.
- Respuesta: `200 { message: "Sincronización de Información de Arriendo completada", syncedCount: 1,
  id, lastSyncedTimestamp: { user, house } }`. `id` es el `_id` del arriendo, que el cliente usa
  como `tipoFacturaId` de los recibos de arriendo. **Cambiado 2026-12-06**: antes respondía
  `201`; se unificó a `200` como el resto de rutas de sync, porque actualiza el arriendo de la
  casa en vez de crear un recurso nuevo.

### `syncCollection()` — resolución de conflictos

Función helper reutilizada por `Ahorros`, `Facturas` y `Recibos`. Por cada item entrante:

1. Busca un item existente en la colección de BD cuyo campo `propiedadUnica` (`"_id"` o
   `"tipo"` según la ruta) coincida.
2. Si existe: compara `timestamp` de BD vs. `timestamp` entrante (parseados a `Date`) — **si el
   entrante es más reciente, sobrescribe** el item completo. Si no, lo deja igual. Es
   last-write-wins **a nivel de item individual**, no a nivel de colección completa.
   **Desde 2026-12-06**: si el item de BD no tiene un `timestamp` válido, gana el entrante; y la
   función recibe `camposDelServidor`, campos que se conservan del item de BD al sobrescribirlo
   (`Facturas` usa `["_id", "lastSyncedTimestamp"]`; `Ahorros` y `Recibos`, ninguno).
3. Si no existe: lo agrega (`push`) a la colección.

Este es el mecanismo real de "Server as Source of Truth con resolución por timestamp" — pero
opera dato por dato, no como una regla global de "todo el house es más reciente o no".

## Reconciliación con las preguntas abiertas del cliente

Respuestas a las 5 preguntas de `Mi_Primer_Electron/Doc/CONTRATO_SERVIDOR.md` (solo documentadas
aquí; ese archivo no se modifica desde esta sesión):

1. **¿El servidor devuelve `lastSyncedTimestamp` como `{ house, user }`?** Depende del endpoint.
   `POST /sync/Ahorros|Facturas|Recibos` sí devuelven `{ lastSyncedTimestamp: { user, house } }`.
   `GET /sync/last-sync` devuelve un valor **plano** (solo el de la casa), no un objeto
   `{house, user}`. El cliente debe tratar ambos casos distinto.
2. **¿Existe `/auth/authenticate`?** No. Solo existen `POST /auth/register` y `POST
   /auth/login` bajo el prefijo `/auth`. El canal IPC `syncUtils.autenticate` del cliente,
   mencionado en su documento, no tiene contraparte real en este servidor — confirma que es
   código muerto/no conectado del lado cliente.
3. **¿El servidor espera password en texto plano?** Confirmado: sí, en ambos endpoints de
   `/auth`. El hash se genera server-side con bcrypt; el cliente nunca debe mandar un hash
   propio.
4. **¿Cómo maneja el servidor el campo `REFERENCIA` de `Factura`?** No lo maneja — el campo
   **no existe** en `TipoFacturaSchema` ni en la interfaz `TipoFactura` del servidor. Sigue
   pendiente de implementación server-side (relacionado con el TODO "cuenta contrato" en
   `Doc/TODO.md`).
   **Actualizado 2026-12-06**: implementado. `REFERENCIA` es un `String` opcional (default
   `""`) de cada factura; se sube en `POST /sync/Facturas` y se descarga en
   `GET /sync/Facturas`. Antes de este cambio Mongoose lo descartaba en silencio.
5. **¿El significado de `fechaDePago`/`timestamp` en `Recibo` coincide del lado servidor?** El
   servidor no tiene ninguna lógica que interprete el significado de estos dos campos — los
   persiste tal cual como `String`, sin validación semántica. No hay forma de confirmar desde el
   servidor cuál de los dos lados (cliente o servidor) tiene la interpretación "correcta"; la
   decisión de qué significan sigue siendo responsabilidad del cliente/negocio, no algo que el
   esquema del servidor imponga hoy.
