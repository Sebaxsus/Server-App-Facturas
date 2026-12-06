# No lo puedo creer.

## TODO'S [ ]

- [x] Implementar en la ruta `sync/recibos` la distinción de **"Facturas"** y **"Arriendo"**, ya que **Arriendo** no posee un `tipoFacturaId`. (Ya se maneja con el tipo de Factura ID .-.)
- [ ] Implementar la dependencia `Bonjour` que usa `mDNS` para poder exponer en el servicio **DNS** de el **Router Local la IP** de el servidor usando el nombre de host.
  - Esbozo agregado 2026-09-17, sin implementar — solo para no perder el diseño antes de arrancar:
    no bloquea las pruebas del 2026-09-18, ya que el cliente hoy apunta a `"localhost"` hardcodeado
    (`ConexionServer("localhost", null, "3000")`).
    - **Servidor**: instalar `bonjour-service` (mantenido; el paquete `bonjour` original está sin
      mantenimiento) y anunciar el servicio en `src/server.ts` al arrancar, después de que
      `app.listen()` confirme el `PORT` real en uso — algo como
      `new Bonjour().publish({ name: 'app-facturas', type: 'http', port: PORT, host: <nombre-de-host> })`.
      Reutilizar `getLocalIPAddress()` (`src/utils/utils.ts`) solo para logging/diagnóstico, no
      para el anuncio en sí (`bonjour-service` ya resuelve la IP real de la interfaz).
    - **Cliente**: ya tiene la dependencia `bonjour` instalada pero sin conectar (ver
      `Mi_Primer_Electron/Doc/CONTRATO_SERVIDOR.md`, sección Conexión). Cambiar
      `ConexionServer` para que, si no hay una IP guardada localmente (primera conexión o
      cambio de red), resuelva el host vía `bonjour.find({ type: 'http' })` antes de caer al
      fallback `"localhost"`; cachear la IP resuelta para no depender de mDNS en cada arranque.
    - **Nombre de host a anunciar**: decidir si se usa un nombre fijo (`app-facturas.local`) o
      configurable por env — pendiente de decisión, no asumir todavía.
    - **Riesgo a validar**: mDNS no cruza subredes/VLANs y algunos routers domésticos lo filtran
      por defecto — probar en la red real antes de depender de esto como único mecanismo de
      descubrimiento; mantener `"localhost"`/IP fija como fallback manual.
  - (Resuelto 2026-12-06 del lado del servidor: `src/network/mdns.ts` con `bonjour-service`. El
    nombre quedó configurable por env, `MDNS_NAME`, default `app-facturas`. Se anuncia con un tipo
    propio `_app-facturas._tcp` en vez de `http`. Falta el cliente; ver Fase 5 en la revisión del
    2026-12-06.)
- [x] Implementar Mock's con Mongo en Memoria usando la lib `mongodb-memory-server`.
      (Resuelto 2026-12-06: `tests/setup.ts` levanta un mongod en memoria por archivo de test.)
- [x] Implementar testing usando `Jest`.
      (Resuelto 2026-12-06 con Vitest en vez de Jest, por decisión del autor — ver la revisión del
      2026-12-06. `npm test`.)

## TODO's Scheme >

- [ ] Añadir el campo cuenta contrato para facturas y manejarlo en todos los archivos a los que afecte.

## TODO's Auth

- [ ] Hacer un método `update` para actualizar o cambiar la contraseña, dirección o usuario; Esto con el fin de utilizar el campo Timestamp.

## Hallazgos de la revisión del 2026-09-04

> Detalle completo de cada uno en `Doc/ESTADO_ACTUAL.md`, sección 5. Checklist accionable, sin
> tocar los ítems previos de este archivo.

- [x] `server.ts`: `MONGO_URI` se lee de `.env` pero nunca se usa — la conexión a Mongo está
      hardcodeada a `mongodb://localhost/appCuentas`.
      (Resuelto 2026-12-06: se usa `MONGO_URI` con `dbName: MONGO_DB_NAME`, default
      `appCuentas`.)
- [x] `server.ts`: eliminar o montar `src/routes/ping.ts` (`pingRouter`) — hoy es código muerto,
      nunca se importa; `server.ts` usa su propia ruta `/ping` inline con otra forma de respuesta.
      (Resuelto 2026-12-06: se monta; ver Fase 6 de la revisión del 2026-12-06.)
- [x] `authMiddleware.ts`: quitar el `console.log` que imprime el JWT crudo recibido (reactivado
      en el working tree actual) — riesgo de exponer credenciales en logs.
      (Nota 2026-09-25: migrado a `logger.debug()` — ya no aparece en consola en arranque normal,
      pero sigue quedando en texto plano en `logs/app.log`. El pendiente de eliminarlo sigue
      abierto.)
      (Resuelto 2026-12-06: se eliminaron los logs del header `Authorization` y del token.)
- [x] `authMiddleware.ts`: el error `498` devuelve el objeto de error completo de `jsonwebtoken`
      en el body — evaluar si conviene un mensaje genérico en vez de exponer el error interno.
      (Resuelto 2026-09-17: ahora responde un mensaje genérico y solo loguea `err` server-side.)
- [x] `authMiddleware.ts`: el middleware no valida el esquema del header `Authorization` (acepta
      `Basic`, `Bearer`, o cualquier palabra) — validar que sea `Bearer` explícitamente. (Resuelto
      2026-09-17.)
- [x] `auth.ts`: quitar los `console.log` que imprimen el password en texto plano en registro y
      login.
      (Nota 2026-09-25: migrados a `logger.debug()` — ya no aparecen en consola en arranque
      normal, pero siguen en texto plano en `logs/app.log`. El pendiente de eliminarlos del todo
      sigue abierto.)
      (Resuelto 2026-12-06: ya no se loguea el password.)
- [x] `auth.ts`: quitar el `console.log` que imprime `JWT_SECRET` al arrancar el módulo.
      (Nota 2026-09-25: mismo caso, migrado a `logger.debug()`, sigue en texto plano en el
      archivo de log.)
      (Resuelto 2026-12-06: ya no se loguea el secreto.)
- [x] `auth.ts`: validar que `direccion` exista en el body **antes** de llamar
      `direccion.toLowerCase()`, para devolver un `400` claro en vez de caer al `catch` genérico.
      (Resuelto 2026-12-06.)
- [x] `authMiddleware.ts` / `auth.ts` / `server.ts`: reemplazar el fallback hardcodeado de
      `JWT_SECRET` (`"putoDotEnv&PutoTS"`, repetido en los tres archivos) por un valor generado o
      por hacer que el servidor falle explícitamente si la env var no carga.
      (Causa raíz encontrada 2026-09-25: en ESM real (`tsc` + `node`, lo que usa `npm start`),
      los módulos importados estáticamente — `auth.ts`, `authMiddleware.ts` — se ejecutan
      **antes** que el cuerpo de `server.ts`, así que su `const JWT_SECRET = process.env...`
      corre antes de que `dotenv.config()` llegue a ejecutarse, y siempre cae al fallback
      hardcodeado. Confirmado con el propio `.env` del proyecto: define un valor distinto al
      hardcodeado y aun así nunca se usa. Fix recomendado: mover `dotenv.config()` a un archivo
      bootstrap separado que haga `await import('./app.js')` — el `import()` dinámico no se
      hoistea como los `import` estáticos, así que garantiza el orden correcto. Esto también
      explica por qué `ts-node-dev --esm` nunca fue realmente ESM: `--esm` no es una opción real
      de `ts-node-dev` (no aparece en sus flags reconocidos, `node_modules/ts-node-dev/lib/bin.js`)
      — siempre corrió vía su hook CJS (`require()` transpilado), donde el orden textual sí se
      respeta, por eso el bug no se notaba en `npm run dev` hasta que Node 24 empezó a rechazar
      ese `require()` sobre un archivo que resuelve como ESM por el `"type": "module"` del
      `package.json`.)
      (Resuelto 2026-12-06: en vez del bootstrap con `import()` dinámico se creó
      `src/config/env.ts`, que carga el `.env` y es importado por cada módulo que necesita una
      variable — la dependencia explícita garantiza el orden y también sirve para los tests.
      `JWT_SECRET` es obligatoria: sin ella el servidor no arranca.)
- [x] `documentValidation.ts`: unificar las dos queries separadas a `User.findById` por request
      en una sola.
      (Resuelto 2026-12-06.)
- [x] `sync.ts`: corregir el typo "Arreindo" en el mensaje de éxito de `/sync/Recibos` (debería
      variar según `tipo`, no estar copiado del handler de `/Arriendo`). (Resuelto 2026-09-17: el
      mensaje ahora es `` `Sincronización de Recibos (${tipo}) completada` ``.)
- [x] `sync.ts`: migrar la validación de body de `/sync/Facturas` y `/sync/Recibos` a un
      middleware dedicado (TODO ya existente en el código, sin resolver).
      (Resuelto 2026-12-06: `validateBody()` en `src/middleware/bodyValidation.ts`, para las
      cuatro rutas `POST` de `/sync`. Responde `400 { message, errors }`.)
- [x] `sync.ts`: implementar el retorno de `savedReciboIds` al cliente en `/sync/Recibos` (TODO
      ya existente en el código, variable dejada comentada). (Resuelto 2026-09-17: la respuesta
      ahora incluye `ids: recibos.map(r => r._id)`.)
- [x] `sync.ts`: `/sync/Recibos` asume que todo el batch de recibos pertenece a la misma factura
      tomando solo `recibos[0]?.tipoFacturaId` — validar explícitamente que todos coincidan, o
      rechazar el batch si no.
      (Resuelto 2026-12-06: con `tipo: "Facturas"` el batch se rechaza con `400` si mezcla
      `tipoFacturaId`.)
- [x] `sync.ts`: decidir y unificar quién genera `tipoFactura[].lastSyncedTimestamp` en
      `/sync/Recibos` (hoy a veces lo pone el cliente, rompiendo la regla de "servidor siempre
      genera lastSyncedTimestamp de House" que se sigue en el resto de rutas).
      (Resuelto 2026-12-06: lo genera siempre el servidor, también el de `arriendo`; el del
      cliente se ignora.)
- [x] `sync.ts`: confirmar si la respuesta de `/sync/Arriendo` debe ser `200`/`syncedCount: null`
      o `201`/`syncedCount: 1` (cambiado en el working tree sin commitear) y dejarlo consistente.
      (Resuelto 2026-12-06: `200` con `syncedCount: 1`, como el resto de rutas de sync.)
- [x] `Test/API.http`: corregir el ejemplo de `/sync/last-sync` que usa `Authorization: Basic`
      en vez de `Bearer`.
      (Resuelto 2026-12-06.)
- [x] `Test/API.http`: agregar el campo `valor` (requerido por el schema) al payload de prueba
      de `/sync/Arriendo`.
      (Resuelto 2026-12-06.)
- [x] `Test/API.http`: quitar los tokens JWT reales embebidos como ejemplo y reemplazarlos por
      placeholders.
      (Resuelto 2026-12-06: el token se toma de la respuesta del login con variables de REST
      Client.)
- [ ] Añadir el campo `REFERENCIA` a `TipoFacturaSchema`/`TipoFactura` — pendiente también del
      lado cliente, ver `Doc/CONTRATO_SERVIDOR.md`.
- [ ] Limpiar bloques de código muerto comentado (diseños abandonados) en
      `documentValidation.ts`, `authInterface.ts`, `interfaces.ts`, `House.ts`, `User.ts` y el
      endpoint genérico `POST /sync` comentado en `sync.ts` — conservar solo si se quiere el
      historial visual de intentos, o mover a un commit de referencia y limpiar el archivo activo.

## Hallazgos de la revisión del 2026-09-17

> Detectados al reconciliar contra `Mi_Primer_Electron/Doc/CONTRATO_SERVIDOR.md` (actualizado ese
> mismo día), que ya asume features del lado cliente que el servidor no tenía. Implementados en la
> misma sesión — detalle en `Doc/CONTRATO_SERVIDOR.md` y `Doc/ESTADO_ACTUAL.md`.

- [x] Implementar `POST /auth/refresh` y devolver `refreshToken` en `/auth/register` y
      `/auth/login` (JWT stateless, `type: 'refresh'`, expira en `7d`, mismo `JWT_SECRET`). Se
      agregó también el chequeo en `authToken` que rechaza un `refreshToken` usado como token de
      acceso en `/sync/*`.
- [x] Agregar campo `type: 'personal' | 'casa'` al body de `POST /sync/Ahorros` para poder
      sincronizar `User.ahorros` (personales) además de `House.ahorros` (compartidos). Default
      `'casa'` si el cliente no manda el campo.

## Hallazgos de la revisión del 2026-09-25

> Disparado por la primera prueba manual de integración cliente-servidor: la consola quedaba
> inundada de trazas de debug (JWT completo incluido) y no había ninguna persistencia de logs.
> Detalle completo en `Doc/ESTADO_ACTUAL.md`.

- [x] Implementar un logger personalizado en `src/utils/logger.ts` (singleton, no se pueden crear
      dos instancias) con niveles `TRACE, DEBUG, INFO, WARN, ERROR, CRITICAL`, color ANSI por
      nivel en consola, timestamp con fecha y hora, formato
      `[LEVEL] dd/MM/YYYY-HH:mm Title - Message`, y reemplazar todos los `console.log`/
      `console.error` activos del código fuente (30 llamadas, en `server.ts`, `utils.ts`,
      `auth.ts`, `sync.ts`, `authMiddleware.ts`, `documentValidation.ts`, `cors.ts`).
- [x] Persistencia a disco en `logs/app.log` corriendo en un `worker_thread` dedicado
      (`src/utils/loggerWorker.mjs`) para que el hilo principal del servidor nunca se bloquee por
      I/O de logs — el hilo principal hace `postMessage` (no bloquea) y el worker escribe
      `appendFileSync` en su propio hilo, en el orden exacto en que llegan los mensajes.
- [x] Rotación de logs al arrancar el servidor: si ya existe `logs/app.log`, se renombra a
      `logs/app.log.old` (sobrescribiendo el anterior) y arranca un `app.log` nuevo.
- [x] Ciclo de vida del proceso: se agregaron manejadores de `SIGINT`/`SIGTERM` en `server.ts`
      (no existían) que esperan a que el worker del logger termine de escribir lo pendiente
      (`logger.shutdown()`) antes de cerrar Mongo y salir del proceso.
- [x] Modo `--log` (scripts `npm run dev:log` / `npm run start:log`): en arranque normal solo se
      ven en consola los niveles `WARN`/`ERROR`/`CRITICAL` (red de seguridad); con `--log` se ven
      también `TRACE`/`DEBUG`/`INFO`. En ambos casos todo se escribe siempre al archivo.

## Hallazgos de la revisión del 2026-09-25 (2)

> Separación de responsabilidades BD-Archivos: `comprobante` viajaba embebido en el JSON de
> `/sync/Recibos` sin ninguna validación real (en la práctica el cliente ni siquiera manda
> base64, manda una ruta local — `saveComprobante()` del lado cliente nunca se terminó de
> implementar). Detalle completo en `Doc/ESTADO_ACTUAL.md` y `Doc/CONTRATO_SERVIDOR.md`.

- [x] Separar el almacenamiento de archivos de Mongo: dos servidores Express dentro del mismo
      proceso — `src/fileServer/fileServer.ts` (interno, `127.0.0.1:FILE_SERVER_PORT`, solo
      guarda/lee bytes en `uploads/` vía `multer`, por fin usado) y el gateway público
      `src/routes/files.ts` montado en `/cdn`, que hace de **reverse proxy** real
      (`http-proxy-middleware`, nueva dependencia) hacia el servicio interno, autenticado con
      `authToken`/`validateDoc` igual que `/sync/*`.
- [x] Nueva colección Mongo `File` (`src/schemas/Mongo/File.ts`) para la metadata (`houseId`,
      `ownerUserId`, `mimetype`, `originalName`, `size`) — genérica, no atada a "recibo",
      pensada para reusarse también en foto de perfil u otros adjuntos a futuro.
- [x] Rename `Recibo.comprobante` → `comprobanteId` (`src/schemas/Mongo/SubSchema.ts`,
      `src/interfaces/interfaces.ts`) — ahora es el `id` que devuelve `POST /cdn`, no un
      base64/ruta local. `src/routes/sync.ts` no necesitó cambios, ya trataba ese campo como
      opaco dentro de `syncCollection()`.
- [ ] **Pendiente en el cliente (`Mi_Primer_Electron`, no se toca desde este repo)**: hoy manda
      una ruta local absoluta en `comprobante`/`comprobanteId` porque `saveComprobante()`
      (`Modules/UI-utils.js`) nunca implementó la subida real. Falta: leer los bytes del archivo
      (hoy `window.fsUtils.selectFile()` solo devuelve la ruta, no el contenido), armar un
      `multipart/form-data` contra `POST /cdn` con el `Authorization: Bearer` ya existente, y usar
      el `id` de la respuesta como `comprobanteId` al sincronizar.
## Hallazgos de la revisión del 2026-12-06

> Retoma del proyecto tras la pausa. Se armó un plan de desarrollo por fases a partir de los
> pendientes de este archivo. Decisiones del autor en esta sesión:
>
> - Testing con **Vitest** en vez de Jest (el proyecto es ESM puro y Vitest no necesita
>   configuración extra para ESM + TypeScript). Reemplaza la elección de `Jest` del TODO original.
> - `lastSyncedTimestamp` de `House` y de sus sub-documentos (`tipoFactura[]`) lo genera
>   **siempre el servidor**. Resuelve la duda del ítem "decidir y unificar quién genera
>   `tipoFactura[].lastSyncedTimestamp`" de la revisión del 2026-09-04 (falta implementarlo,
>   fase 3).
> - El código comentado (diseños abandonados) **se conserva** como historial visual. El ítem de
>   limpieza de la revisión del 2026-09-04 queda descartado por decisión del autor.

### Fase 0 — Cerrar el trabajo sin commitear

- [x] `sync.ts` `/sync/Recibos`: con `tipo: "Arriendo"` respondía `500`, porque `FacturaIndex`
      quedaba en `-1` y se intentaba actualizar `house.tipoFactura[-1].lastSyncedTimestamp`.
      Ahora la búsqueda y la actualización de `tipoFactura` solo pasan con `tipo: "Facturas"`.
- [x] `sync.ts` `/sync/Recibos`: validar que `tipo` sea `"Facturas"` o `"Arriendo"` (`400` si
      no) — antes un `tipo` inválido o ausente escribía en `house["recibosundefined"]`. Validar
      también que `recibos` sea un array (`recibos.map()` en la respuesta fallaba si no lo era).
- [x] `sync.ts` `/sync/Arriendo`: los dos `console.log` agregados durante el debug pasaron a
      `logger.trace()` (y ya no se loguea `req.body` completo).
- [x] `auth.ts` `/auth/register`: quitar `req.body` del log de registro (lo agregaba dos veces,
      junto con el password).

### Fase 1 — Arranque y seguridad

- [x] Archivo bootstrap que ejecute `dotenv.config()` y luego `await import()` del servidor
      (causa raíz del `JWT_SECRET` hardcodeado, ver revisión del 2026-09-04).
      (Resuelto 2026-12-06 con `src/config/env.ts` en vez de un bootstrap, ver ítem del
      2026-09-04.)
- [x] El servidor no arranca si falta `JWT_SECRET` (quitar el fallback de los tres archivos).
- [x] Usar `MONGO_URI` en `mongoose.connect()`.
- [x] Eliminar los logs de password, JWT y `JWT_SECRET` (también del archivo `logs/app.log`).
      (Los logs viejos en `logs/app.log` / `app.log.old` desaparecen solos con la rotación al
      arrancar dos veces.)
- [x] Revisar los scripts `dev`/`dev:log` (`--esm` no es un flag real de `ts-node-dev`).
      (Resuelto 2026-12-06: el autor instaló `tsx` y desinstaló `ts-node-dev`; `npm run dev:log`
      arranca y conecta a Mongo.)
      (2026-12-06: los scripts ya usan `tsx watch`; se confirmó que `ts-node-dev` fallaba con
      Node 24 (`Must use import to load ES Module`). Falta instalar `tsx` y desinstalar
      `ts-node-dev`: `npm uninstall ts-node-dev && npm install -D tsx`.)
- [x] Corregir `Test/API.http` (tokens reales, `Basic` → `Bearer`, campo `valor` en Arriendo).

### Fase 2 — Testing (Vitest + `mongodb-memory-server`)

- [x] Instalar Vitest, `mongodb-memory-server` y `supertest`; agregar el script `npm test`.
      (Los instaló el autor; quedaron en `dependencies` en vez de `devDependencies`, ver abajo.)
- [x] Separar la creación de la app Express del `listen()` para poder testearla sin levantar el
      servidor.
- [x] Tests de integración de `/auth/*` y `/sync/*` con el comportamiento actual.
      (2026-12-06: 43 tests en `tests/` — `app.test.ts`, `auth.test.ts`, `sync.test.ts`. Los bugs
      conocidos están escritos como `it.fails`: cuando se corrijan, Vitest avisa y hay que
      cambiarlos a `it`. `/cdn` todavía no tiene tests porque necesita levantar el servicio
      interno de archivos.)
      (2026-12-06, más tarde: `/cdn` ya tiene tests, `tests/cdn.test.ts`, con el servicio
      interno en el puerto 4199.)

**Hallazgos de la fase 2** (encontrados al escribir los tests):

- [x] `RecibosSchema.comprobanteId` es `required`: un recibo sin comprobante (por ejemplo uno
      `Pendiente`, o el segundo ejemplo de `Test/API.http` con `comprobanteId: ""`) hace fallar
      el `save()` y `/sync/Recibos` responde `500`. Falta decidir si debe ser opcional. Test:
      "acepta un recibo sin comprobante" (`it.fails`).
      (Resuelto 2026-12-06, decisión del autor: un recibo solo puede ir sin comprobante si recién
      se generó y está `Pendiente` o `Por llegar`; al pagarse solo cambia su estado a `Pagado` y
      ahí se le agrega el comprobante. `comprobanteId` ahora es `required` solo con
      `estado: 'Pagado'`. Un `Pagado` sin comprobante sigue respondiendo `500` en vez de `400`
      hasta la fase 3 — test `it.fails` "responde 400 si un recibo Pagado no trae comprobante".)
- [ ] El cliente usa `"Por llegar"` (`Types/types.js`) y `"Por Llegar"` (`Modules/Utils.js`) para el
      mismo estado. El servidor compara sin mayúsculas, pero conviene unificarlo del lado cliente
      antes de validar `estado` con un enum en la fase 3.
- [x] Un campo requerido faltante en el body (por ejemplo `bimestral` en `/sync/Facturas`, que
      tampoco está en los ejemplos de `Test/API.http`) llega hasta Mongoose y responde `500` en
      vez de `400`. Se resuelve con el middleware de validación de la fase 3. Test: "responde 400
      si a una factura le falta un campo requerido" (`it.fails`).
      (Resuelto 2026-12-06 en la fase 3: `validateBody()` responde `400 { message, errors }`.)
- [x] `package.json`: `vitest`, `supertest` y `mongodb-memory-server` quedaron en
      `dependencies`; deberían ir en `devDependencies`. Falta también `@types/supertest` (los
      tests se ejecutan igual, pero el editor marca el import) y seguir con `tsx` (ver fase 1):
      `npm uninstall ts-node-dev && npm install -D tsx vitest supertest mongodb-memory-server @types/supertest`.
      (Resuelto 2026-12-06 por el autor.)
- [ ] Tests de `/cdn` (subida y descarga a través del reverse proxy).

### Fase 3 — Consistencia de sync

- [x] Middleware de validación de body para `/sync/Facturas` y `/sync/Recibos`.
- [x] `/sync/Recibos`: validar que todos los recibos del batch tengan el mismo `tipoFacturaId`.
- [x] `tipoFactura[].lastSyncedTimestamp` generado siempre por el servidor (decisión de arriba).
- [x] Unificar la respuesta de `/sync/Arriendo` (`200` vs. `201`).
- [x] `documentValidation.ts`: una sola query a `User.findById`.

**Hallazgos de la fase 3:**

- [x] `/sync/Facturas`: una factura que ya existe nunca se actualiza. `syncCollection` compara
      `timestamp`, pero `TipoFactura` no tiene ese campo (`new Date(undefined)` es `Invalid
      Date` y la comparación siempre da `false`), así que editar por ejemplo la empresa se
      ignora sin error (`syncedCount: 0`). Hay que decidir cómo versionar las facturas: agregar
      `timestamp` a `TipoFactura` (y al cliente) o comparar de otra forma. Test `it.fails` en
      `tests/fase3.test.ts`.
      (Resuelto 2026-12-06, decisión del autor: `TipoFactura` tiene `timestamp` (fecha ISO,
      obligatorio en el body). Una factura existente se actualiza si el entrante es más reciente,
      conservando su `_id` y su `lastSyncedTimestamp`. Ver `Doc/CONTRATO_SERVIDOR.md`.)
- [ ] **Pendiente en el cliente (`Mi_Primer_Electron`)**: agregar `timestamp` al tipo `Factura`
      (`Types/types.js`), actualizarlo cada vez que se edita una factura y mandarlo en
      `/sync/Facturas`. Hasta entonces el servidor responde `400` a todas sus facturas.
- [ ] **Pendiente en el cliente (`Mi_Primer_Electron`), fase 3.5 opción 2**: mandar el `_id` de
      la factura al actualizarla (hoy `sincronizacionIncremental.js` no lo incluye) y manejar el
      `409` con `code: "CONFLICTO_FACTURAS"`: descargar (`GET /sync/Facturas`) o adoptar
      `conflictos[].servidor` y reintentar.
- [ ] **Bug en el cliente (`Mi_Primer_Electron`)**: `sincronizacionIncremental.js` (~línea 500) arma
      las facturas a sincronizar con `Facturas.map(...)` en vez de `filter`, así que las facturas
      ya sincronizadas se mandan como `undefined` dentro de `tipoFactura`. Antes de la fase 3 el
      servidor respondía `500`; desde la fase 3 responde `400` ("`tipoFactura[i]`: debe ser un
      objeto").
- [x] **Riesgo señalado por el autor (2026-12-06), falta decidir la solución**: con last-write-wins
      por `timestamp`, una persona que crea una cuenta en una casa que ya existe puede crear
      localmente una factura con el mismo `tipo` y datos erróneos; su `timestamp` es más reciente y
      sobrescribe la de toda la casa. La causa de fondo es que no existe ninguna ruta para
      descargar los datos de la casa (solo `GET /sync/last-sync`). Opciones en
      `Doc/CONTRATO_SERVIDOR.md` (sección `POST /sync/Facturas`, "Riesgo conocido"): rutas de
      descarga, exigir el `_id` para sobrescribir una factura existente (`409` si no viene), o
      rechazar clientes desactualizados.
      (2026-12-06: el autor decidió implementar las tres, ver "Fase 3.5". Con las opciones 1 y 2
      el caso del usuario nuevo ya está cubierto; falta la opción 3.)
      (Resuelto del lado del servidor el 2026-12-06 con las tres opciones. Falta adaptar el
      cliente, ver "Coordinar con el cliente" en la Fase 3.5.)
- [x] `lastSyncedTimestamp: null` del cliente se guardaba como `1970-01-01` (`new Date(null)`).
      Corregido 2026-12-06: ahora queda `null`.
- [x] `Test/API.http`: los ejemplos de facturas no tenían `bimestral` (ahora la validación lo
      exige). Corregido 2026-12-06.

### Fase 3.5 — Descarga de datos y control de conflictos

> Agregada al plan el 2026-12-06 por decisión del autor, para resolver el riesgo de que un usuario
> nuevo de la casa sobrescriba facturas con datos erróneos (ver "Riesgo conocido" en
> `Doc/CONTRATO_SERVIDOR.md`, sección `POST /sync/Facturas`). Se implementan las tres opciones,
> en este orden: la 3 depende de la 1, porque el cliente necesita de dónde descargar. Cada una
> cambia el contrato: actualizar `Doc/CONTRATO_SERVIDOR.md` y avisar al cliente.

- [x] **1. Rutas de descarga (pull).** Hoy el único `GET` es `/sync/last-sync` (solo una fecha);
      un cliente nuevo o desactualizado no puede partir de lo que ya está en el servidor.
  - [x] Decidir la forma: un `GET` por colección, igual que el push (`GET /sync/Facturas`,
        `/sync/Ahorros?type=personal|casa`, `/sync/Recibos?tipo=Facturas|Arriendo`,
        `/sync/Arriendo`), o un solo `GET /sync/pull` con todo. Opcional a futuro: `?since=<fecha>`
        para descargar solo lo que cambió.
        (Decidido 2026-12-06: un `GET` por colección. `?since=` queda pendiente a futuro.)
  - [x] Cada respuesta incluye `house.lastSyncedTimestamp`, para que el cliente lo guarde como
        "hasta aquí estoy al día" (lo usa la opción 3).
  - [x] Tests y contrato. (2026-12-06: `tests/pull.test.ts`, sección "Rutas de descarga" en
        `Doc/CONTRATO_SERVIDOR.md`.)
  - [ ] (Futuro) `?since=<fecha>` para descargar solo lo que cambió.
- [x] **2. Exigir el `_id` para sobrescribir una factura existente.** En `/sync/Facturas`, una
      factura sin `_id` cuyo `tipo` ya existe en la casa no sobrescribe: responde `409` con la
      versión del servidor, y el cliente la adopta. Con `_id` (solo lo tiene quien ya sincronizó
      o descargó la factura) se aplica la comparación por `timestamp` de siempre. Ataca justo el
      caso del usuario nuevo.
  - [x] Decidir si un `409` rechaza todo el batch (atómico, más simple) o se aplican las
        facturas sin conflicto y se informan las que chocaron. (Decidido 2026-12-06: se rechaza
        el lote completo.)
  - [x] Decidir qué pasa si el `_id` no coincide con la factura de ese `tipo` (`409` o `400`).
        (Decidido 2026-12-06: `409`, igual si trae `_id` y ese `tipo` no existe.)
  - [x] Formato propuesto: `409 { message, conflictos: [{ tipo, servidor: TipoFactura }] }`.
        (Implementado como `409 { message, code: "CONFLICTO_FACTURAS", conflictos: [{ tipo,
        motivo: "SIN_ID" | "ID_NO_COINCIDE", servidor }] }`.)
  - [ ] Evaluar si la misma regla aplica a otras colecciones (en ahorros y recibos el `_id` lo
        genera el cliente, así que el choque por "mismo dato, distinto origen" no se da igual).
        (2026-12-06: por ahora solo facturas. El arriendo tiene el mismo riesgo — un solo objeto
        por casa que se sobrescribe completo — y queda para evaluar junto con la opción 3.)
  - [x] Tests y contrato. (2026-12-06: `tests/fase3.test.ts`, sección "Conflictos" de
        `POST /sync/Facturas` en `Doc/CONTRATO_SERVIDOR.md`.)
- [x] **3. Rechazar clientes desactualizados.** Si el cliente sube cambios sin haber descargado
      los últimos de la casa (su "hasta aquí estoy al día" es anterior a
      `house.lastSyncedTimestamp`), responder `409` en vez de aplicar el push.
  - [x] **Uso como hook de sincronización del lado cliente** (idea del autor): el `409` lleva un
        código fijo, por ejemplo `{ code: "CLIENTE_DESACTUALIZADO", lastSyncedTimestamp }`, que el
        cliente detecta para disparar automáticamente un pull (opción 1) y reintentar el push.
        También se puede usar como comprobación preventiva: `GET /sync/last-sync` ya devuelve la
        fecha de la casa, así que el cliente puede compararla antes de subir y hacer pull si está
        atrasado.
  - [x] Ojo: `house.lastSyncedTimestamp` también cambia con los pushes del propio cliente. Después
        de cada push el cliente tiene que guardar el `lastSyncedTimestamp.house` que devuelve la
        respuesta (ya viene en todas las rutas `POST`); si no, quedaría "desactualizado" con sus
        propios cambios.
  - [x] Decidir de dónde sale la fecha del cliente: el `lastSyncedTimestamp` del body (hoy se
        guarda en `user.lastSyncedTimestamp`) o un campo nuevo, y si se aplica como middleware a
        todas las rutas `POST` de `/sync`.
        (Decidido 2026-12-06: el `lastSyncedTimestamp` del body, que es la fecha global del
        cliente — "última vez que sincronicé con el servidor", al nivel más alto de
        `LocalFiles.json` — y que el servidor guarda en `user.lastSyncedTimestamp`. Middleware
        `requireUpToDate` en las cuatro rutas `POST`.)
  - [x] Tests y contrato. (2026-12-06: `tests/desactualizado.test.ts`, y el helper `cliente()` de
        `tests/helpers.ts` simula un cliente que guarda la fecha de cada respuesta.)
- [ ] Coordinar con el cliente (`Mi_Primer_Electron`): flujo pull → push, manejo de los dos
      `409` y guardado de `house.lastSyncedTimestamp`. Detalle de lo que encontré en el cliente
      (2026-12-06):
  - [ ] **Comparación invertida**: `sincronizacionIncremental.js` (líneas ~361, ~489, ~797) hace
        `if (new Date(lastSyncedTimestamp) >= new Date(serverLastSyncedTimestamp))` y responde "El
        servidor tiene datos más recientes", pero esa condición se cumple cuando el cliente **está
        al día**. Debería ser `<`.
  - [ ] `syncRecibos` no actualiza la fecha global con la respuesta (la línea ~733 está
        comentada): después de subir recibos, el siguiente push respondería `409`.
  - [ ] Actualizar la fecha global también después de cada `GET` de descarga.
  - [ ] Manejar `409 CLIENTE_DESACTUALIZADO` (descargar y reintentar) y
        `409 CONFLICTO_FACTURAS` (adoptar `conflictos[].servidor`).

### Fase 4 — Features

- [x] Campo `REFERENCIA` / cuenta contrato en `TipoFactura` (coordinar con el cliente).
      (Resuelto 2026-12-06: `String` opcional, default `""`, mismo nombre que usa el cliente.)
- [x] Endpoint de actualización de usuario (password, dirección, username).
      (Resuelto 2026-12-06: `PATCH /auth/me`, pide `currentPassword`. También `GET /auth/me`.)
- [x] Rate limiting en `/auth/*`.
      (Resuelto 2026-12-06: `src/middleware/rateLimit.ts`, en memoria por IP, sin dependencias.)
- [x] (Opcional) Revocación de refresh tokens / logout.
      (Resuelto 2026-12-06: `User.tokenVersion` + `POST /auth/logout`. El logout cierra todas
      las sesiones del usuario; cerrar solo un dispositivo requeriría guardar los refresh tokens.)
- [ ] Coordinar con el cliente (`Mi_Primer_Electron`), en otra sesión:
  - [ ] Mandar `REFERENCIA` en cada factura (ya está en `LocalFiles.json`, falta en el typedef
        `Factura` de `Types/types.js`). Si se omite al actualizar, el servidor la deja en `""`.
  - [ ] Pantalla o flujo para `PATCH /auth/me`: guardar los tokens nuevos si se cambió la
        password; si `cambioDeCasa` es `true`, descartar los datos locales de la casa y
        descargarlos de nuevo.
  - [ ] Botón de logout (`POST /auth/logout`) y manejar `401` en `/auth/refresh` como
        "sesión revocada, pedir login".
  - [ ] Manejar `429 DEMASIADOS_INTENTOS` en el login (mostrar `retryAfter`).

### Fase 5 — Red local

- [x] Bonjour/mDNS (ver el esbozo del 2026-09-17 en la sección de TODOs originales).
      (Resuelto 2026-12-06: `src/network/mdns.ts`. Servicio `_app-facturas._tcp.local` y host
      `app-facturas.local`, variables `MDNS_ENABLED` y `MDNS_NAME`. Probado en la red real.)
- [ ] Coordinar con el cliente (`Mi_Primer_Electron`), en otra sesión:
  - [ ] Reemplazar el paquete `bonjour` (sin mantenimiento) por `bonjour-service`.
  - [ ] En `ConexionServer`: usar la última IP guardada; si no responde, buscar con
        `find({ type: 'app-facturas' })`, probar cada IP de `addresses` con `GET /ping` y guardar
        la primera que responda; si nada funciona, pedir IP manual o usar `localhost`.
        Alternativa sin librería: probar `http://app-facturas.local:3000`.
  - [ ] Al terminar la búsqueda, llamar a `destroy()` y no cerrar el proceso en el mismo tick:
        en la prueba del 2026-12-06, `destroy()` seguido de `process.exit()` provocó un
        `Assertion failed` de libuv en Windows.
- [x] `npm audit` (2026-12-06) reporta vulnerabilidades altas y críticas en dependencias que ya
      estaban antes de la fase 5 (`mongoose`, `multer`, `body-parser`, `path-to-regexp`,
      `proxy-addr`, `jws`, `http-proxy-middleware`, `picomatch`). Probar `npm audit fix` (sin
      `--force`) y ejecutar los tests; `mongoose` y `multer` piden `--force` (cambio de versión
      mayor), revisarlos aparte.
      (Resuelto 2026-12-06: `npm audit fix` + `mongoose` 8.24.12 y `multer` 2.5.0 instalados con
      `--save-exact`. Corrección: no eran cambios de versión mayor; `audit fix` pedía `--force`
      solo porque `package.json` los fija a una versión exacta. `npm audit`: 0 vulnerabilidades.)

### Fase 6 — Limpieza

- [x] Montar o eliminar `src/routes/ping.ts`.
      (Resuelto 2026-12-06: se monta, porque el cliente lo usa para un check de conexión por
      polling. Conserva `{ message, health }` y agrega `db`; ver `CONTRATO_SERVIDOR.md`.)
- [x] Carpetas vacías en `src/models/` (`Mongo`, `Redis`, `Sql`).
      (2026-12-06: no se tocan, por decisión del autor.)
- [ ] Coordinar con el cliente (`Mi_Primer_Electron`), en otra sesión:
  - [ ] Bug en `pingServer()` (`Modules/sincronizacionIncremental.js`, ~línea 159): el `catch`
        usa `res.status`, pero `res` no existe en ese bloque, así que cuando el servidor no
        responde lanza un `ReferenceError` en vez de devolver `success: false`. Tampoco hay que
        asumir que `error.errors` existe.
  - [ ] Usar `db` de `/ping`: no intentar sincronizar si es `"down"`.
  - [ ] El tipo `PingResponse` de `Types/types.js` declara `success` como `number`, pero es
        `boolean`.
