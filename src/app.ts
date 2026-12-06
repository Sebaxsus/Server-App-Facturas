// App Express sin efectos secundarios: no conecta a Mongo, no hace listen() y no levanta
// el servicio de archivos. Eso lo hace src/server.ts. Separarlo permite que los tests
// (Vitest + supertest) importen la app con una base en memoria sin levantar el servidor.
// (2026-12-06, fase 2 — antes todo esto vivia en server.ts)
import express from "express"
import { json, type Request, type Response } from "express"

// Routers
import syncRouter from "./routes/sync.js"
import authRouter from './routes/auth.js'
import filesRouter from './routes/files.js'
import pingRouter from './routes/ping.js'
// Middleware
import { corsMiddleware } from './middleware/cors.js'

const app = express()

app.disable('x-powered-by')
app.use(json())
app.use(corsMiddleware())

// Rutas

// Ruta de Autenticacion
app.use('/auth', authRouter)

// Ruta de Busqueda
// app.use('/search')

// Ruta de Sincronizacion
app.use('/sync', syncRouter)

// Ruta "CDN": gateway autenticado que hace de reverse proxy hacia el servicio interno
// de archivos (src/fileServer.ts), separando responsabilidades BD (Mongo) - Archivos (disco)
app.use('/cdn', filesRouter)

// Ruta verificacion servidor Online
// app.get("/ping", (_req: Request, res: Response) => {
//     res.status(200).json({
//         message: 'Pong!, Servidor Online',
//         health: 'up',
//     })
// })
// (2026-12-06) Fase 6: /ping se movio a src/routes/ping.ts (check de conexion por polling del cliente)
app.use(pingRouter)

app.use((_req, res) => {
    res.status(404).json({message: 'Revise la ruta usada, Route Not Found 404!'})
})

export { app }
export default app
