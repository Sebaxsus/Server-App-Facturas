// Rutas de descarga (PULL) — fase 3.5, opcion 1 (2026-12-06)
import { beforeEach, describe, expect, it } from 'vitest'
import { api, bearer, registrar, DIRECCION } from './helpers.js'
import { House } from '../src/schemas/Mongo/House.js'

const ahorro = (_id: string) => ({
    _id,
    movimiento: 'Ingreso',
    fecha: '2025-08-18T13:25',
    monto: 50000,
    usuario: 'Sebas',
    timestamp: '2025-08-18T14:30:00.000Z',
})

const factura = (tipo: string) => ({
    tipo,
    empresa: `Empresa ${tipo}`,
    paginaDePago: 'http://pago.com',
    fechaDeLlegada: '2025-08-15T00:00:00',
    bimestral: false,
    timestamp: '2025-08-01T00:00:00.000Z',
})

const recibo = (_id: string, tipoFacturaId: string) => ({
    _id,
    tipoFacturaId,
    fechaDePago: '2025-07-15T00:00:00',
    estado: 'Pagado',
    comprobanteId: 'id-de-cdn',
    timestamp: '2025-08-18T14:30:00.000Z',
})

const arriendo = {
    fechaDePago: '2025-09-01T00:00:00',
    direccion: DIRECCION,
    arrendatario: 'John Doe',
    valor: 1500000,
}

let token: string

beforeEach(async () => {
    ({ token } = await registrar())
})

const get = (ruta: string, t = token) => api().get(ruta).set(bearer(t))
const post = (ruta: string, body: object, t = token) => api().post(ruta).set(bearer(t)).send(body)

describe('autenticacion de las rutas GET', () => {
    it.each(['/sync/Ahorros', '/sync/Facturas', '/sync/Recibos?tipo=Facturas', '/sync/Arriendo'])('%s exige token', async (ruta) => {
        expect((await api().get(ruta)).status).toBe(400)
        expect((await api().get(ruta).set(bearer('token-invalido'))).status).toBe(498)
    })
})

describe('GET /sync/Facturas', () => {
    it('devuelve una lista vacia y lastSyncedTimestamp null en una casa nueva', async () => {
        const res = await get('/sync/Facturas')

        expect(res.status).toBe(200)
        expect(res.body).toEqual({ tipoFactura: [], lastSyncedTimestamp: null })
    })

    it('devuelve las facturas con su _id y timestamp, y la fecha de sync de la casa', async () => {
        const push = await post('/sync/Facturas', { tipoFactura: [factura('Gas'), factura('Luz')] })
        const res = await get('/sync/Facturas')

        expect(res.status).toBe(200)
        expect(res.body.tipoFactura).toHaveLength(2)
        expect(res.body.tipoFactura.map((f: { tipo: string, _id: string }) => [f.tipo, f._id])).toEqual(push.body.ids)
        expect(res.body.tipoFactura[0]).toMatchObject({ ...factura('Gas'), lastSyncedTimestamp: null })
        expect(res.body.lastSyncedTimestamp).toBe(push.body.lastSyncedTimestamp.house)
    })

    it('un usuario nuevo de la misma casa descarga las facturas que ya existen', async () => {
        await post('/sync/Facturas', { tipoFactura: [factura('Gas')] })
        const { token: tokenNuevo } = await registrar('nuevo', DIRECCION)

        const res = await get('/sync/Facturas', tokenNuevo)

        expect(res.status).toBe(200)
        expect(res.body.tipoFactura.map((f: { tipo: string }) => f.tipo)).toEqual(['Gas'])
    })

    it('no devuelve las facturas de otra casa', async () => {
        await post('/sync/Facturas', { tipoFactura: [factura('Gas')] })
        const { token: otraCasa } = await registrar('vecino', 'otra direccion')

        const res = await get('/sync/Facturas', otraCasa)
        expect(res.body.tipoFactura).toEqual([])
    })

    it('el _id descargado sirve para subir recibos de esa factura', async () => {
        await post('/sync/Facturas', { tipoFactura: [factura('Gas')] })
        const { token: tokenNuevo } = await registrar('nuevo', DIRECCION)

        const [gas] = (await get('/sync/Facturas', tokenNuevo)).body.tipoFactura
        const res = await post('/sync/Recibos', { tipo: 'Facturas', recibos: [recibo('r1', gas._id)] }, tokenNuevo)

        expect(res.status).toBe(200)
    })

    it('descargar no modifica la fecha de sincronizacion de la casa', async () => {
        await post('/sync/Facturas', { tipoFactura: [factura('Gas')] })
        const antes = (await House.findOne())!.lastSyncedTimestamp

        await get('/sync/Facturas')

        expect((await House.findOne())!.lastSyncedTimestamp).toEqual(antes)
    })
})

describe('GET /sync/Ahorros', () => {
    it('por defecto devuelve los ahorros de la casa', async () => {
        await post('/sync/Ahorros', { ahorros: [ahorro('casa-1')] })
        await post('/sync/Ahorros', { type: 'personal', ahorros: [ahorro('personal-1')] })

        const res = await get('/sync/Ahorros')

        expect(res.status).toBe(200)
        expect(res.body.type).toBe('casa')
        expect(res.body.ahorros.map((a: { _id: string }) => a._id)).toEqual(['casa-1'])
    })

    it('con ?type=personal devuelve solo los ahorros del usuario', async () => {
        await post('/sync/Ahorros', { ahorros: [ahorro('casa-1')] })
        await post('/sync/Ahorros', { type: 'personal', ahorros: [ahorro('personal-1')] })

        const res = await get('/sync/Ahorros?type=personal')

        expect(res.status).toBe(200)
        expect(res.body.type).toBe('personal')
        expect(res.body.ahorros.map((a: { _id: string }) => a._id)).toEqual(['personal-1'])
    })

    it('los ahorros personales de un usuario no los ve otro de la misma casa', async () => {
        await post('/sync/Ahorros', { type: 'personal', ahorros: [ahorro('personal-1')] })
        const { token: tokenNuevo } = await registrar('nuevo', DIRECCION)

        const res = await get('/sync/Ahorros?type=personal', tokenNuevo)
        expect(res.body.ahorros).toEqual([])
    })

    it('responde 400 con un type invalido', async () => {
        const res = await get('/sync/Ahorros?type=otro')

        expect(res.status).toBe(400)
        expect(res.body.errors).toEqual(['type: debe ser "personal" o "casa"'])
    })
})

describe('GET /sync/Recibos', () => {
    it('devuelve los recibos de la coleccion pedida', async () => {
        const [gas] = (await post('/sync/Facturas', { tipoFactura: [factura('Gas')] })).body.ids.map(([, id]: [string, string]) => id)
        await post('/sync/Recibos', { tipo: 'Facturas', recibos: [recibo('r1', gas)] })
        const { id: arriendoId } = (await post('/sync/Arriendo', { arriendo })).body
        await post('/sync/Recibos', { tipo: 'Arriendo', recibos: [recibo('a1', arriendoId)] })

        const facturas = await get('/sync/Recibos?tipo=Facturas')
        const arriendos = await get('/sync/Recibos?tipo=Arriendo')

        expect(facturas.status).toBe(200)
        expect(facturas.body.tipo).toBe('Facturas')
        expect(facturas.body.recibos).toEqual([recibo('r1', gas)])
        expect(arriendos.body.recibos.map((r: { _id: string }) => r._id)).toEqual(['a1'])
    })

    it.each(['/sync/Recibos', '/sync/Recibos?tipo=Otro'])('%s responde 400 (tipo obligatorio)', async (ruta) => {
        const res = await get(ruta)

        expect(res.status).toBe(400)
        expect(res.body.errors).toEqual(['tipo: es obligatorio y debe ser "Facturas" o "Arriendo"'])
    })
})

describe('GET /sync/Arriendo', () => {
    it('devuelve null si la casa no tiene arriendo', async () => {
        const res = await get('/sync/Arriendo')

        expect(res.status).toBe(200)
        expect(res.body).toEqual({ arriendo: null, lastSyncedTimestamp: null })
    })

    it('devuelve el arriendo con su _id', async () => {
        const push = await post('/sync/Arriendo', { arriendo })
        const res = await get('/sync/Arriendo')

        expect(res.status).toBe(200)
        expect(res.body.arriendo).toMatchObject({ ...arriendo, _id: push.body.id })
        expect(res.body.lastSyncedTimestamp).toBe(push.body.lastSyncedTimestamp.house)
    })
})
