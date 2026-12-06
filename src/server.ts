// import dotenv from 'dotenv'
// Cargando las variables de entorno antes de importar cualquier
// Dependencia o Modulo,
//
// Ya que asi me aseguro que esten cargadas antes de entrar a cualquier
// Otra dependencia o Modulo que necesite las ENV
// Spoiler -> En TS no sirve si no se Transpila el Code en lugar de Compilar
// a JS 😡
// dotenv.config()

// const PORT = process.env.PORT || 3000
// const MONGO_URI = process.env.MONGO_URI || ""
// const JWT_SECRET = process.env.JWT_SECRET || "putoDotEnv&PutoTS"

// if (!JWT_SECRET) {
//     throw new Error('JWT_SECRET debe ser definida y cargada correctamente como variable de entorno')
// }

// (2026-12-06) Lo de arriba no funcionaba en ESM: los import estaticos se evaluan antes que
// este cuerpo, asi que auth.ts y authMiddleware.ts leian JWT_SECRET antes de dotenv.config().
// Ahora todo lo de entorno vive en src/config/env.ts, que carga el .env y valida JWT_SECRET
// (el servidor no arranca si falta).
// import { PORT, MONGO_URI, MONGO_DB_NAME } from './config/env.js'
import { PORT, MONGO_URI, MONGO_DB_NAME, MDNS_ENABLED, MDNS_NAME } from './config/env.js'

// Constante para escuchar en todas las IPs locales disponibles 0 - 255
const HOST = "0.0.0.0" //getLocalIPAddress() || all posible hosts

import mongoose from "mongoose"

// (2026-12-06) La app Express (middlewares y rutas) se movio a src/app.ts para poder
// testearla sin hacer listen() ni conectar a la base real. Aqui solo queda el arranque.
import app from './app.js'
import { logger } from './utils/logger.js'
import { startFileServer } from './fileServer/fileServer.js'
import { startMdns, stopMdns } from './network/mdns.js'

// Driver a MongoDB
// mongoose.connect('mongodb://localhost/appCuentas')
mongoose.connect(MONGO_URI, { dbName: MONGO_DB_NAME })
.then(() => {
    logger.info('MongoDB', `Conectado a MongoDB, base: ${MONGO_DB_NAME}`)
}).catch(err => {
    logger.critical('MongoDB', 'Error al conectarse con MongoDB, Error:', err)
})

// Rutas -> ver src/app.ts

app.listen(PORT, () => {
    logger.info('Server', `Server RESTFUL Online. Escuchando en el puerto ${PORT}. Direccion http://${HOST}:${PORT}`)
    // (2026-12-06) Fase 5: se anuncia en la red local solo cuando el puerto ya esta escuchando
    if (MDNS_ENABLED) {
        startMdns({ port: PORT, name: MDNS_NAME })
    } else {
        logger.info('mDNS', 'Anuncio mDNS desactivado (MDNS_ENABLED=false)')
    }
})

// Servicio interno de archivos (mismo proceso, puerto aparte, solo 127.0.0.1) — ver
// src/fileServer/fileServer.ts. El Express principal lo alcanza via reverse proxy en /cdn.
startFileServer()

// Ciclo de vida del proceso: al apagar el servidor (Ctrl+C u orden del sistema),
// se espera a que el worker del logger termine de escribir lo pendiente antes de
// cerrar la conexion a Mongo y salir.
const shutdown = async (signal: string) => {
    logger.info('Shutdown', `Señal ${signal} recibida, apagando servidor...`)
    // (2026-12-06) Fase 5: avisa en la red que el servicio se va (goodbye de mDNS)
    await stopMdns()
    await logger.shutdown()
    await mongoose.disconnect()
    process.exit(0)
}

process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))

// Export para los test
// export default app
// (2026-12-06) Los tests importan src/app.ts: importar este archivo arrancaria el servidor.