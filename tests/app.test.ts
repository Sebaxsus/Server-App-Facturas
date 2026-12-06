import { describe, expect, it, vi } from 'vitest'
import { api } from './helpers.js'

describe('app', () => {
    it('GET /ping responde que el servidor esta en linea', async () => {
        const res = await api().get('/ping')
        expect(res.status).toBe(200)
        // (2026-12-06) Fase 6: se agrego db con el estado de la conexion a Mongo
        expect(res.body).toEqual({ message: 'Pong!, Servidor Online', health: 'up', db: 'up' })
    })

    it('GET /ping no se cachea (el cliente lo usa por polling) y no pide token', async () => {
        const res = await api().get('/ping')
        expect(res.headers['cache-control']).toBe('no-store')
    })

    it('GET /ping informa db: "down" si Mongo esta desconectado, pero responde 200', async () => {
        const mongoose = (await import('mongoose')).default
        const estado = vi.spyOn(mongoose.connection, 'readyState', 'get').mockReturnValue(mongoose.ConnectionStates.disconnected)
        try {
            const res = await api().get('/ping')
            expect(res.status).toBe(200)
            expect(res.body).toMatchObject({ health: 'up', db: 'down' })
        } finally {
            estado.mockRestore()
        }
    })

    it('una ruta desconocida responde 404', async () => {
        const res = await api().get('/no-existe')
        expect(res.status).toBe(404)
    })

    it('no expone el header x-powered-by', async () => {
        const res = await api().get('/ping')
        expect(res.headers['x-powered-by']).toBeUndefined()
    })
})
