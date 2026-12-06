import { beforeEach, describe, expect, it } from 'vitest'
import jwt from 'jsonwebtoken'
import { api, bearer, registrar, DIRECCION } from './helpers.js'
import { User } from '../src/schemas/Mongo/User.js'
import { House } from '../src/schemas/Mongo/House.js'

const ahorro = (_id: string, timestamp: string, monto = 50000) => ({
    _id,
    movimiento: 'Ingreso',
    fecha: '2025-08-18T13:25',
    monto,
    usuario: 'Sebas',
    timestamp,
})

const factura = (tipo: string) => ({
    tipo,
    empresa: `Empresa ${tipo}`,
    paginaDePago: `http://pago${tipo.toLowerCase()}.com`,
    fechaDeLlegada: '2025-08-15T00:00:00',
    bimestral: false,
    timestamp: "2025-08-01T00:00:00.000Z",
})

const recibo = (_id: string, tipoFacturaId: string, comprobanteId = 'id-de-cdn') => ({
    _id,
    tipoFacturaId,
    fechaDePago: '2025-07-15T00:00:00',
    estado: 'Pagado',
    comprobanteId,
    timestamp: '2025-08-18T14:30:00.000Z',
})

const arriendo = (direccion = DIRECCION) => ({
    fechaDePago: '2025-09-01T00:00:00',
    direccion,
    arrendatario: 'John Doe',
    valor: 1500000,
})

let token: string

beforeEach(async () => {
    ({ token } = await registrar())
})

const casa = async () => (await House.findOne())!

describe('authToken + validateDoc (cadena de middleware de /sync)', () => {
    it('responde 400 sin header Authorization', async () => {
        const res = await api().get('/sync/last-sync')
        expect(res.status).toBe(400)
    })

    it('responde 401 si el esquema no es Bearer', async () => {
        const res = await api().get('/sync/last-sync').set('Authorization', `Basic ${token}`)
        expect(res.status).toBe(401)
    })

    it('responde 498 con un token invalido', async () => {
        const res = await api().get('/sync/last-sync').set(bearer('no-es-un-jwt'))
        expect(res.status).toBe(498)
    })

    it('responde 401 si se usa el refreshToken como token de acceso', async () => {
        const { refreshToken } = await registrar('otro', 'otra casa')
        const res = await api().get('/sync/last-sync').set(bearer(refreshToken))
        expect(res.status).toBe(401)
    })

    it('responde 404 si el usuario del token ya no existe', async () => {
        await User.deleteMany({})
        const res = await api().get('/sync/last-sync').set(bearer(token))
        expect(res.status).toBe(404)
    })

    it('rechaza un token firmado con el secreto hardcodeado viejo', async () => {
        const user = await User.findOne()
        const viejo = jwt.sign({ userId: user!._id }, 'putoDotEnv&PutoTS', { expiresIn: '1h' })
        const res = await api().get('/sync/last-sync').set(bearer(viejo))
        expect(res.status).toBe(498)
    })
})

describe('GET /sync/last-sync', () => {
    it('devuelve null si la casa nunca se sincronizo', async () => {
        const res = await api().get('/sync/last-sync').set(bearer(token))
        expect(res.status).toBe(200)
        expect(res.body).toEqual({ lastSyncedTimestamp: null })
    })

    it('devuelve la fecha de la ultima sincronizacion de la casa', async () => {
        await api().post('/sync/Ahorros').set(bearer(token)).send({ ahorros: [ahorro('1', '2025-08-18T14:30:00.000Z')] })

        const res = await api().get('/sync/last-sync').set(bearer(token))
        expect(res.status).toBe(200)
        expect(new Date(res.body.lastSyncedTimestamp).getTime()).not.toBeNaN()
    })
})

describe('POST /sync/Ahorros', () => {
    it('por defecto sincroniza los ahorros de la casa', async () => {
        const res = await api().post('/sync/Ahorros').set(bearer(token)).send({
            ahorros: [ahorro('1', '2025-08-18T14:30:00.000Z'), ahorro('2', '2025-08-18T21:30:52.463Z')],
        })

        expect(res.status).toBe(200)
        expect(res.body.syncedCount).toBe(2)
        expect((await casa()).ahorros).toHaveLength(2)
        expect((await User.findOne())!.ahorros).toHaveLength(0)
    })

    it('con type "personal" sincroniza los ahorros del usuario', async () => {
        const res = await api().post('/sync/Ahorros').set(bearer(token)).send({
            type: 'personal',
            ahorros: [ahorro('1', '2025-08-18T14:30:00.000Z')],
        })

        expect(res.status).toBe(200)
        expect((await User.findOne())!.ahorros).toHaveLength(1)
        expect((await casa()).ahorros).toHaveLength(0)
    })

    it('un item con timestamp mas reciente sobrescribe al guardado; uno mas viejo se ignora', async () => {
        await api().post('/sync/Ahorros').set(bearer(token)).send({ ahorros: [ahorro('1', '2025-08-18T14:30:00.000Z', 100)] })

        const masViejo = await api().post('/sync/Ahorros').set(bearer(token)).send({ ahorros: [ahorro('1', '2025-08-01T00:00:00.000Z', 200)] })
        expect(masViejo.body.syncedCount).toBe(0)
        expect((await casa()).ahorros[0]!.monto).toBe(100)

        const masNuevo = await api().post('/sync/Ahorros').set(bearer(token)).send({ ahorros: [ahorro('1', '2025-09-01T00:00:00.000Z', 300)] })
        expect(masNuevo.body.syncedCount).toBe(1)
        expect((await casa()).ahorros[0]!.monto).toBe(300)
    })

    it('guarda el lastSyncedTimestamp del cliente en el usuario', async () => {
        const res = await api().post('/sync/Ahorros').set(bearer(token)).send({
            ahorros: [],
            lastSyncedTimestamp: '2025-08-18T14:30:00.000Z',
        })

        expect(res.status).toBe(200)
        expect(res.body.lastSyncedTimestamp.user).toBe('2025-08-18T14:30:00.000Z')
    })

    it('responde 400 si falta ahorros', async () => {
        const res = await api().post('/sync/Ahorros').set(bearer(token)).send({})
        expect(res.status).toBe(400)
    })
})

describe('POST /sync/Facturas', () => {
    it('guarda los tipos de factura y devuelve el mapeo [tipo, _id]', async () => {
        const res = await api().post('/sync/Facturas').set(bearer(token)).send({ tipoFactura: [factura('Gas'), factura('Agua')] })

        expect(res.status).toBe(200)
        expect(res.body.syncedCount).toBe(2)
        const facturas = (await casa()).tipoFactura
        expect(res.body.ids).toEqual(facturas.map(f => [f.tipo, f._id.toString()]))
    })

    it('no duplica una factura con el mismo tipo', async () => {
        const primera = await api().post('/sync/Facturas').set(bearer(token)).send({ tipoFactura: [factura('Gas')] })
        const gas = primera.body.ids[0][1]
        // Desde la fase 3.5 la factura existente se reenvia con su _id (sin _id seria un 409)
        await api().post('/sync/Facturas').set(bearer(token)).send({ tipoFactura: [{ ...factura('Gas'), _id: gas }, factura('Luz')] })

        expect((await casa()).tipoFactura.map(f => f.tipo)).toEqual(['Gas', 'Luz'])
    })

    it('responde 400 si falta tipoFactura', async () => {
        const res = await api().post('/sync/Facturas').set(bearer(token)).send({})
        expect(res.status).toBe(400)
    })

    // Antes de la fase 3 llegaba hasta el save() de Mongoose y respondia 500
    it('responde 400 si a una factura le falta un campo requerido', async () => {
        const { bimestral, ...sinBimestral } = factura('Gas')
        const res = await api().post('/sync/Facturas').set(bearer(token)).send({ tipoFactura: [sinBimestral] })
        expect(res.status).toBe(400)
    })
})

describe('POST /sync/Recibos', () => {
    const crearFactura = async (tipo = 'Gas') => {
        const res = await api().post('/sync/Facturas').set(bearer(token)).send({ tipoFactura: [factura(tipo)] })
        return res.body.ids[0][1] as string
    }

    it('con tipo "Facturas" guarda los recibos y devuelve sus ids', async () => {
        const facturaId = await crearFactura()
        const res = await api().post('/sync/Recibos').set(bearer(token)).send({
            tipo: 'Facturas',
            recibos: [recibo('r1', facturaId), recibo('r2', facturaId)],
        })

        expect(res.status).toBe(200)
        expect(res.body.ids).toEqual(['r1', 'r2'])
        const house = await casa()
        expect(house.recibosFacturas).toHaveLength(2)
        expect(house.tipoFactura[0]!.lastSyncedTimestamp).not.toBeNull()
    })

    it('con tipo "Arriendo" guarda los recibos sin necesitar un tipoFactura (fase 0)', async () => {
        const arriendoRes = await api().post('/sync/Arriendo').set(bearer(token)).send({ arriendo: arriendo() })
        const res = await api().post('/sync/Recibos').set(bearer(token)).send({
            tipo: 'Arriendo',
            recibos: [recibo('a1', arriendoRes.body.id)],
        })

        expect(res.status).toBe(200)
        const house = await casa()
        expect(house.recibosArriendo).toHaveLength(1)
        expect(house.recibosFacturas).toHaveLength(0)
    })

    it('responde 400 si tipo no es "Facturas" ni "Arriendo"', async () => {
        const res = await api().post('/sync/Recibos').set(bearer(token)).send({ tipo: 'Otro', recibos: [] })
        expect(res.status).toBe(400)
    })

    it('responde 400 si recibos no es un array', async () => {
        const res = await api().post('/sync/Recibos').set(bearer(token)).send({ tipo: 'Facturas', recibos: { _id: 'r1' } })
        expect(res.status).toBe(400)
    })

    it('responde 400 si el tipoFacturaId no existe en la casa', async () => {
        await crearFactura()
        const res = await api().post('/sync/Recibos').set(bearer(token)).send({
            tipo: 'Facturas',
            recibos: [recibo('r1', '000000000000000000000000')],
        })
        expect(res.status).toBe(400)
    })

    // Regla (2026-12-06): el comprobante solo es obligatorio si el recibo esta Pagado.
    it.each(['Pendiente', 'Por llegar', 'Por Llegar'])('acepta un recibo "%s" sin comprobante', async (estado) => {
        const facturaId = await crearFactura()
        const res = await api().post('/sync/Recibos').set(bearer(token)).send({
            tipo: 'Facturas',
            recibos: [{ ...recibo('r1', facturaId, ''), estado }],
        })
        expect(res.status).toBe(200)
    })

    it('un recibo pendiente que se paga se actualiza con su comprobante', async () => {
        const facturaId = await crearFactura()
        await api().post('/sync/Recibos').set(bearer(token)).send({
            tipo: 'Facturas',
            recibos: [{ ...recibo('r1', facturaId, ''), estado: 'Pendiente', timestamp: '2025-08-01T00:00:00.000Z' }],
        })
        const res = await api().post('/sync/Recibos').set(bearer(token)).send({
            tipo: 'Facturas',
            recibos: [{ ...recibo('r1', facturaId, 'id-de-cdn'), estado: 'Pagado', timestamp: '2025-08-15T00:00:00.000Z' }],
        })

        expect(res.status).toBe(200)
        const [guardado] = (await casa()).recibosFacturas
        expect(guardado).toMatchObject({ _id: 'r1', estado: 'Pagado', comprobanteId: 'id-de-cdn' })
    })

    it('no guarda un recibo Pagado sin comprobante', async () => {
        const facturaId = await crearFactura()
        const res = await api().post('/sync/Recibos').set(bearer(token)).send({
            tipo: 'Facturas',
            recibos: [{ ...recibo('r1', facturaId, ''), estado: 'Pagado' }],
        })
        expect(res.ok).toBe(false)
        expect((await casa()).recibosFacturas).toHaveLength(0)
    })

    // Antes de la fase 3 llegaba hasta el save() de Mongoose y respondia 500
    it('responde 400 si un recibo Pagado no trae comprobante', async () => {
        const facturaId = await crearFactura()
        const res = await api().post('/sync/Recibos').set(bearer(token)).send({
            tipo: 'Facturas',
            recibos: [{ ...recibo('r1', facturaId, ''), estado: 'Pagado' }],
        })
        expect(res.status).toBe(400)
    })
})

describe('POST /sync/Arriendo', () => {
    it('guarda el arriendo de la casa y devuelve su id', async () => {
        const res = await api().post('/sync/Arriendo').set(bearer(token)).send({ arriendo: arriendo() })

        expect(res.status).toBe(200)
        const house = await casa()
        expect(res.body.id).toBe(house.arriendo._id!.toString())
        expect(house.arriendo.valor).toBe(1500000)
    })

    it('acepta la direccion sin importar mayusculas', async () => {
        const res = await api().post('/sync/Arriendo').set(bearer(token)).send({ arriendo: arriendo(DIRECCION.toUpperCase()) })
        expect(res.status).toBe(200)
    })

    it('responde 409 si la direccion no coincide con la de la casa', async () => {
        const res = await api().post('/sync/Arriendo').set(bearer(token)).send({ arriendo: arriendo('otra direccion') })
        expect(res.status).toBe(409)
    })

    it('responde 400 si falta arriendo', async () => {
        const res = await api().post('/sync/Arriendo').set(bearer(token)).send({})
        expect(res.status).toBe(400)
    })
})
