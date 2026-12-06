// Se ejecuta antes de cada archivo de test (ver vitest.config.ts).
//
// - Fija un JWT_SECRET de prueba ANTES de que se importe src/config/env.ts: dotenv no
//   sobreescribe variables que ya existen, asi que el .env real nunca se usa en los tests.
// - Levanta un mongod en memoria (mongodb-memory-server) por archivo de test, asi la base
//   real (appCuentas) nunca se toca y cada archivo arranca con una base limpia.
import { afterAll, afterEach, beforeAll } from 'vitest'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { resetRateLimits } from '../src/middleware/rateLimit.js'

process.env.JWT_SECRET = 'jwt-secret-de-prueba'
// (2026-12-06) Puerto propio para el servicio interno de archivos en tests/cdn.test.ts, para no
// chocar con un servidor de desarrollo que este usando el 4100
process.env.FILE_SERVER_PORT = '4199'

let mongod: MongoMemoryServer

beforeAll(async () => {
    mongod = await MongoMemoryServer.create()
    await mongoose.connect(mongod.getUri(), { dbName: 'test-app-facturas' })
})

// Cada test arranca con la base vacia (y con los limites de intentos de /auth en cero)
afterEach(async () => {
    resetRateLimits()
    const collections = await mongoose.connection.db?.collections() ?? []
    await Promise.all(collections.map(collection => collection.deleteMany({})))
})

afterAll(async () => {
    await mongoose.disconnect()
    await mongod?.stop()
})
