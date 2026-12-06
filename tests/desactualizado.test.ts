// Rechazar clientes desactualizados — fase 3.5, opcion 3 (2026-12-06)
// Los POST de /sync comparan el lastSyncedTimestamp del body (la fecha global del cliente:
// "ultima vez que sincronice con el servidor") con house.lastSyncedTimestamp.
import { beforeEach, describe, expect, it } from 'vitest'
import { api, bearer, cliente, registrar, DIRECCION } from './helpers.js'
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

const arriendo = (arrendatario = 'John Doe') => ({
    fechaDePago: '2025-09-01T00:00:00',
    direccion: DIRECCION,
    arrendatario,
    valor: 1500000,
})

// POST directo, sin la fecha automatica del helper cliente()
const postCrudo = (token: string, ruta: string, body: object) => api().post(ruta).set(bearer(token)).send(body)

const casa = async () => (await House.findOne())!

let token: string

beforeEach(async () => {
    ({ token } = await registrar())
})

describe('requireUpToDate', () => {
    it('en una casa que nunca se sincronizo, el primer POST pasa aunque no traiga fecha', async () => {
        const res = await postCrudo(token, '/sync/Ahorros', { ahorros: [ahorro('1')] })
        expect(res.status).toBe(200)
    })

    it('responde 409 CLIENTE_DESACTUALIZADO si el cliente no manda fecha y la casa ya tiene datos', async () => {
        const primero = await postCrudo(token, '/sync/Ahorros', { ahorros: [ahorro('1')] })
        const res = await postCrudo(token, '/sync/Ahorros', { ahorros: [ahorro('2')] })

        expect(res.status).toBe(409)
        expect(res.body).toMatchObject({
            code: 'CLIENTE_DESACTUALIZADO',
            lastSyncedTimestamp: primero.body.lastSyncedTimestamp.house,
        })
        // No se aplico nada del push rechazado
        expect((await casa()).ahorros.map(a => a._id)).toEqual(['1'])
    })

    it('responde 409 si la fecha del cliente es anterior a la de la casa', async () => {
        await postCrudo(token, '/sync/Ahorros', { ahorros: [ahorro('1')] })
        const res = await postCrudo(token, '/sync/Ahorros', { ahorros: [ahorro('2')], lastSyncedTimestamp: '2025-01-01T00:00:00.000Z' })

        expect(res.status).toBe(409)
        expect(res.body.code).toBe('CLIENTE_DESACTUALIZADO')
    })

    it('pasa si el cliente manda la fecha de la casa que recibio en la respuesta anterior', async () => {
        const primero = await postCrudo(token, '/sync/Ahorros', { ahorros: [ahorro('1')] })
        const res = await postCrudo(token, '/sync/Ahorros', { ahorros: [ahorro('2')], lastSyncedTimestamp: primero.body.lastSyncedTimestamp.house })

        expect(res.status).toBe(200)
    })

    it.each([
        ['/sync/Ahorros', { ahorros: [ahorro('2')] }],
        ['/sync/Facturas', { tipoFactura: [factura('Luz')] }],
        ['/sync/Recibos', { tipo: 'Arriendo', recibos: [] }],
        ['/sync/Arriendo', { arriendo: arriendo() }],
    ])('aplica a %s', async (ruta, body) => {
        await postCrudo(token, '/sync/Ahorros', { ahorros: [ahorro('1')] })
        const res = await postCrudo(token, ruta, body)

        expect(res.status).toBe(409)
        expect(res.body.code).toBe('CLIENTE_DESACTUALIZADO')
    })

    it('un body invalido responde 400 antes que el chequeo de fecha', async () => {
        await postCrudo(token, '/sync/Ahorros', { ahorros: [ahorro('1')] })
        const res = await postCrudo(token, '/sync/Ahorros', { ahorros: 'no-es-arreglo' })

        expect(res.status).toBe(400)
    })

    it('las rutas GET no se bloquean (son las que usa el cliente para ponerse al dia)', async () => {
        await postCrudo(token, '/sync/Ahorros', { ahorros: [ahorro('1')] })

        for (const ruta of ['/sync/last-sync', '/sync/Ahorros', '/sync/Facturas', '/sync/Recibos?tipo=Facturas', '/sync/Arriendo']) {
            expect((await api().get(ruta).set(bearer(token))).status).toBe(200)
        }
    })
})

describe('hook del lado cliente: 409 -> descargar -> reintentar', () => {
    it('si otro usuario de la casa sincronizo despues, el push se rechaza hasta descargar', async () => {
        const { token: tokenOtro } = await registrar('otro', DIRECCION)
        const yo = cliente(token)
        const otro = cliente(tokenOtro)

        await yo.post('/sync/Ahorros', { ahorros: [ahorro('1')] })
        await otro.get('/sync/Ahorros')
        await otro.post('/sync/Ahorros', { ahorros: [ahorro('2')] })

        // Mi fecha quedo vieja: el otro usuario cambio la casa despues
        const rechazado = await yo.post('/sync/Ahorros', { ahorros: [ahorro('3')] })
        expect(rechazado.status).toBe(409)
        expect(rechazado.body.code).toBe('CLIENTE_DESACTUALIZADO')

        // Hook: descargo (y recibo la fecha nueva de la casa) y reintento
        const descarga = await yo.get('/sync/Ahorros')
        expect(descarga.body.ahorros.map((a: { _id: string }) => a._id)).toEqual(['1', '2'])
        const reintento = await yo.post('/sync/Ahorros', { ahorros: [ahorro('3')] })

        expect(reintento.status).toBe(200)
        expect((await casa()).ahorros.map(a => a._id)).toEqual(['1', '2', '3'])
    })

    it('un usuario nuevo no puede sobrescribir el arriendo de la casa sin descargar antes', async () => {
        await cliente(token).post('/sync/Arriendo', { arriendo: arriendo('John Doe') })
        const { token: tokenNuevo } = await registrar('nuevo', DIRECCION)

        const res = await cliente(tokenNuevo).post('/sync/Arriendo', { arriendo: arriendo('Dato erroneo') })

        expect(res.status).toBe(409)
        expect(res.body.code).toBe('CLIENTE_DESACTUALIZADO')
        expect((await casa()).arriendo.arrendatario).toBe('John Doe')
    })
})
