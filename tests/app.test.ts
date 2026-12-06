import { describe, expect, it } from 'vitest'
import { api } from './helpers.js'

describe('app', () => {
    it('GET /ping responde que el servidor esta en linea', async () => {
        const res = await api().get('/ping')
        expect(res.status).toBe(200)
        expect(res.body).toEqual({ message: 'Pong!, Servidor Online', health: 'up' })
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
