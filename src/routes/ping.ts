import { Router, type Request, type Response, type NextFunction } from "express"
import mongoose from "mongoose"

export const pingRouter = Router()

// pingRouter.get("/ping", (req: Request, res: Response, next: NextFunction) => {
//     res.json({ message: "Pong" })
// })
// (2026-12-06) Fase 6: este router ahora si se monta en src/app.ts (antes era codigo muerto y
// /ping vivia inline en app.ts). El cliente lo usa para un check de conexion por polling
// (pingServer() en sincronizacionIncremental.js), asi que:
//  - conserva la respuesta que ya lee el cliente: { message, health }
//  - agrega `db` ("up" | "down") con el estado de la conexion a Mongo, sin hacer consultas
//  - no se cachea (Cache-Control: no-store) y no pide token
pingRouter.get("/ping", (_req: Request, res: Response, _next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store')
    res.status(200).json({
        message: 'Pong!, Servidor Online',
        health: 'up',
        db: mongoose.connection.readyState === mongoose.ConnectionStates.connected ? 'up' : 'down',
    })
})

export default pingRouter
