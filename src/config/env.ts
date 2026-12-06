import dotenv from 'dotenv'

// Unico modulo que carga el .env. Todo archivo que necesite una variable de entorno la
// importa desde aqui, asi dotenv.config() siempre se ejecuta ANTES de leerla.
//
// Por que no basta con el dotenv.config() en server.ts: en ESM los import estaticos se
// evaluan antes que el cuerpo del archivo que los importa, entonces auth.ts y
// authMiddleware.ts leian process.env.JWT_SECRET antes de que server.ts llegara a
// ejecutar dotenv.config() y siempre caian al fallback hardcodeado (ver Doc/TODO.md,
// revision del 2026-09-04). Al ser una dependencia explicita, el orden queda garantizado.
dotenv.config({ quiet: true })

const required = (name: string): string => {
    const value = process.env[name]
    if (!value) {
        throw new Error(`Falta la variable de entorno ${name}. Revisa el archivo .env (ver .env.example).`)
    }
    return value
}

// Sin fallback: si no carga, el servidor no arranca (antes usaba un secreto publico en el codigo).
export const JWT_SECRET = required('JWT_SECRET')

export const PORT = Number(process.env.PORT) || 3000
export const FILE_SERVER_PORT = Number(process.env.FILE_SERVER_PORT) || 4100

export const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017'
// La base se pasa aparte (opcion dbName de mongoose) para no depender de que MONGO_URI
// traiga el nombre: si la URI no lo trae, mongoose usaria la base "test".
export const MONGO_DB_NAME = process.env.MONGO_DB_NAME || 'appCuentas'

// (2026-12-06) Fase 5: anuncio mDNS en la red local (src/network/mdns.ts).
// MDNS_ENABLED=false lo apaga (p. ej. si la red no permite multicast).
export const MDNS_ENABLED = process.env.MDNS_ENABLED !== 'false'
// Nombre del servicio y del host: el servidor queda como <MDNS_NAME>.local
export const MDNS_NAME = process.env.MDNS_NAME || 'app-facturas'
