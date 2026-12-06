// (2026-12-06) Fase 4: limite de intentos para las rutas de /auth.
//
// Implementacion propia y en memoria (sin dependencias): el servidor corre en la red local de la
// casa con pocos clientes, asi que un contador por IP en un Map alcanza. Si algun dia se
// levantan varias instancias del servidor habria que moverlo a Redis (o usar
// express-rate-limit con un store compartido).
//
// Ventana fija: cada clave (IP) tiene un contador que se reinicia cuando pasa `ventanaMs`
// desde el primer intento contado. Al llegar a `max`, responde 429 hasta que termine la ventana.
import type { Request, Response, NextFunction } from "express"
import { logger } from "../utils/logger.js"

export const DEMASIADOS_INTENTOS = "DEMASIADOS_INTENTOS"

interface OpcionesLimite {
    nombre: string,          // Para el log
    ventanaMs: number,
    max: number,
    // true: solo cuentan las respuestas con error (>= 400), p.ej. un login con password mala.
    // Un intento exitoso no suma, asi un usuario normal nunca se bloquea.
    soloFallidos?: boolean,
    clave?: (req: Request) => string,
}

interface Contador {
    intentos: number,
    reinicio: number, // epoch ms en que termina la ventana
}

// Todos los limitadores creados, para poder vaciarlos entre tests
const limitadores: Array<Map<string, Contador>> = []

// Evita que el Map crezca sin limite si llegan muchas IPs distintas
const MAX_CLAVES = 1000

export const rateLimit = ({ nombre, ventanaMs, max, soloFallidos = false, clave = (req) => req.ip ?? 'desconocida' }: OpcionesLimite) => {
    const contadores = new Map<string, Contador>()
    limitadores.push(contadores)

    const contar = (key: string) => {
        const ahora = Date.now()
        const actual = contadores.get(key)
        if (!actual || actual.reinicio <= ahora) {
            if (contadores.size >= MAX_CLAVES) {
                for (const [k, c] of contadores) if (c.reinicio <= ahora) contadores.delete(k)
            }
            contadores.set(key, { intentos: 1, reinicio: ahora + ventanaMs })
        } else {
            actual.intentos++
        }
    }

    return (req: Request, res: Response, next: NextFunction) => {
        const key = clave(req)
        const actual = contadores.get(key)
        const ahora = Date.now()

        if (actual && actual.reinicio > ahora && actual.intentos >= max) {
            const retryAfter = Math.ceil((actual.reinicio - ahora) / 1000)
            logger.warn("rateLimit", `${nombre}: limite alcanzado para ${key}`)
            res.setHeader('Retry-After', String(retryAfter))
            return res.status(429).json({
                message: `Demasiados intentos. Vuelva a intentar en ${retryAfter} segundos.`,
                code: DEMASIADOS_INTENTOS,
                retryAfter,
            })
        }

        if (soloFallidos) {
            res.on('finish', () => {
                if (res.statusCode >= 400) contar(key)
            })
        } else {
            contar(key)
        }
        next()
    }
}

// Solo para tests: vacia todos los contadores
export const resetRateLimits = () => {
    for (const contadores of limitadores) contadores.clear()
}
