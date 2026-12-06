// Reglas agregadas en la fase 3 (2026-12-06): validacion de body, batch de recibos de un solo
// tipo de factura, lastSyncedTimestamp generado por el servidor y respuestas consistentes.
import { beforeEach, describe, expect, it } from 'vitest'
import { api, bearer, cliente, registrar, DIRECCION } from './helpers.js'
import { User } from '../src/schemas/Mongo/User.js'
import { House } from '../src/schemas/Mongo/House.js'

const FECHA_CLIENTE = '2025-01-01T00:00:00.000Z'

const factura = (tipo: string) => ({
    tipo,
    empresa: `Empresa ${tipo}`,
    paginaDePago: 'http://pago.com',
    fechaDeLlegada: '2025-08-15T00:00:00',
    bimestral: false,
    timestamp: "2025-08-01T00:00:00.000Z",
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

const casa = async () => (await House.findOne())!
const post = (ruta: string, body: object) => cliente(token).post(ruta, body)

const crearFacturas = async (...tipos: string[]) => {
    const res = await post('/sync/Facturas', { tipoFactura: tipos.map(factura) })
    return (res.body.ids as [string, string][]).map(([, id]) => id)
}

// Un instante "reciente" generado por el servidor (no la fecha vieja que mando el cliente)
const esReciente = (fecha: unknown) => Date.now() - new Date(fecha as string).getTime() < 60_000

describe('validacion de body (validateBody)', () => {
    it('responde 400 con la lista de errores', async () => {
        const res = await post('/sync/Ahorros', {
            ahorros: [{ _id: '1', movimiento: 'Ingreso', fecha: '2025-08-18', usuario: 'Sebas', timestamp: 'x', monto: 'mucho' }],
        })

        expect(res.status).toBe(400)
        expect(res.body.errors).toEqual(['ahorros[0].monto: es obligatorio y debe ser un numero'])
    })

    it('valida la autenticacion antes que el body', async () => {
        const res = await api().post('/sync/Ahorros').set(bearer('token-invalido')).send({})
        expect(res.status).toBe(498)
    })

    it.each([
        ['/sync/Ahorros', { ahorros: [], type: 'otro' }],
        ['/sync/Ahorros', { ahorros: 'no-es-arreglo' }],
        ['/sync/Facturas', { tipoFactura: [{ tipo: 'Gas' }] }],
        ['/sync/Recibos', { tipo: 'Facturas', recibos: [{ _id: 'r1' }] }],
        ['/sync/Recibos', { tipo: 'Facturas', recibos: [{ ...recibo('r1', 'x'), estado: 'Cancelado' }] }],
        ['/sync/Arriendo', { arriendo: { ...arriendo, direccion: undefined } }],
        ['/sync/Arriendo', { arriendo: { ...arriendo, valor: 'mucho' } }],
        ['/sync/Arriendo', { arriendo, lastSyncedTimestamp: 'no-es-fecha' }],
    ])('%s responde 400 con body invalido %j', async (ruta, body) => {
        const res = await post(ruta, body)
        expect(res.status).toBe(400)
        expect(res.body.errors.length).toBeGreaterThan(0)
    })

    it('acepta monto como string numerico (igual que el cast de Mongoose)', async () => {
        const res = await post('/sync/Ahorros', {
            ahorros: [{ _id: '1', movimiento: 'Ingreso', fecha: '2025-08-18', usuario: 'Sebas', timestamp: '2025-08-18T14:30:00.000Z', monto: '50000' }],
        })
        expect(res.status).toBe(200)
    })
})

describe('POST /sync/Recibos — batch de un solo tipo de factura', () => {
    it('responde 400 si los recibos del batch tienen distinto tipoFacturaId', async () => {
        const [gas, luz] = await crearFacturas('Gas', 'Luz')
        const res = await post('/sync/Recibos', { tipo: 'Facturas', recibos: [recibo('r1', gas!), recibo('r2', luz!)] })

        expect(res.status).toBe(400)
        expect((await casa()).recibosFacturas).toHaveLength(0)
    })
})

describe('lastSyncedTimestamp generado por el servidor', () => {
    it('/sync/Recibos: la fecha de la factura la pone el servidor; la del usuario es la del cliente', async () => {
        const [gas] = await crearFacturas('Gas')
        // Desde la opcion 3 de la fase 3.5 la fecha del cliente tiene que estar al dia con la de la
        // casa (antes este test mandaba una fecha vieja); el helper cliente() manda la que recibio.
        const fechaCliente = cliente(token).fecha
        const res = await post('/sync/Recibos', { tipo: 'Facturas', recibos: [recibo('r1', gas!)] })

        expect(res.status).toBe(200)
        expect(esReciente((await casa()).tipoFactura[0]!.lastSyncedTimestamp)).toBe(true)
        expect(res.body.lastSyncedTimestamp.user).toBe(fechaCliente)
    })

    it('/sync/Facturas: ignora el lastSyncedTimestamp que mande el cliente en cada factura', async () => {
        await post('/sync/Facturas', { tipoFactura: [{ ...factura('Gas'), lastSyncedTimestamp: FECHA_CLIENTE }] })
        expect((await casa()).tipoFactura[0]!.lastSyncedTimestamp).toBeNull()
    })

    it('/sync/Arriendo: la fecha del arriendo la pone el servidor', async () => {
        const res = await post('/sync/Arriendo', { arriendo: { ...arriendo, lastSyncedTimestamp: FECHA_CLIENTE } })

        expect(res.status).toBe(200)
        expect(esReciente((await casa()).arriendo.lastSyncedTimestamp)).toBe(true)
    })

    it('un lastSyncedTimestamp null del cliente queda null (antes se guardaba 1970-01-01)', async () => {
        const res = await post('/sync/Ahorros', { ahorros: [], lastSyncedTimestamp: null })

        expect(res.status).toBe(200)
        expect(res.body.lastSyncedTimestamp.user).toBeNull()
        expect((await User.findOne())!.lastSyncedTimestamp).toBeNull()
    })
})

describe('POST /sync/Arriendo — respuesta', () => {
    it('responde 200 con syncedCount 1, como el resto de rutas de sync', async () => {
        const res = await post('/sync/Arriendo', { arriendo })

        expect(res.status).toBe(200)
        expect(res.body).toMatchObject({ message: 'Sincronización de Información de Arriendo completada', syncedCount: 1 })
    })
})

describe('POST /sync/Facturas — timestamp (2026-12-06)', () => {
    const MAS_NUEVO = '2025-09-01T00:00:00.000Z'
    const MAS_VIEJO = '2025-07-01T00:00:00.000Z'

    // Desde la fase 3.5 (opcion 2) para actualizar una factura hay que mandar su _id
    it('una factura con timestamp mas reciente actualiza la guardada', async () => {
        const [gas] = await crearFacturas('Gas')
        const res = await post('/sync/Facturas', { tipoFactura: [{ ...factura('Gas'), _id: gas, empresa: 'Vanti', timestamp: MAS_NUEVO }] })

        expect(res.status).toBe(200)
        expect(res.body.syncedCount).toBe(1)
        expect((await casa()).tipoFactura[0]).toMatchObject({ empresa: 'Vanti', timestamp: MAS_NUEVO })
    })

    it('una factura con timestamp mas viejo se ignora', async () => {
        const [gas] = await crearFacturas('Gas')
        const res = await post('/sync/Facturas', { tipoFactura: [{ ...factura('Gas'), _id: gas, empresa: 'Vanti', timestamp: MAS_VIEJO }] })

        expect(res.body.syncedCount).toBe(0)
        expect((await casa()).tipoFactura[0]!.empresa).toBe('Empresa Gas')
    })

    it('al actualizarse conserva su _id y su lastSyncedTimestamp (los recibos siguen apuntando a ella)', async () => {
        const [gas] = await crearFacturas('Gas')
        await post('/sync/Recibos', { tipo: 'Facturas', recibos: [recibo('r1', gas!)] })
        const syncAntes = (await casa()).tipoFactura[0]!.lastSyncedTimestamp

        const res = await post('/sync/Facturas', { tipoFactura: [{ ...factura('Gas'), _id: gas, empresa: 'Vanti', timestamp: MAS_NUEVO }] })

        const actualizada = (await casa()).tipoFactura[0]!
        expect(actualizada._id.toString()).toBe(gas)
        expect(res.body.ids).toEqual([['Gas', gas]])
        expect(actualizada.lastSyncedTimestamp).toEqual(syncAntes)
    })

    it('una factura guardada antes de que existiera el campo (sin timestamp) se puede actualizar', async () => {
        const house = await casa()
        house.tipoFactura.push({ ...factura('Gas'), timestamp: null } as never)
        await house.save()
        const gas = (await casa()).tipoFactura[0]!._id.toString()

        const res = await post('/sync/Facturas', { tipoFactura: [{ ...factura('Gas'), _id: gas, empresa: 'Vanti', timestamp: MAS_VIEJO }] })

        expect(res.body.syncedCount).toBe(1)
        expect((await casa()).tipoFactura[0]!.empresa).toBe('Vanti')
    })

    it('responde 400 si una factura no trae timestamp', async () => {
        const { timestamp, ...sinTimestamp } = factura('Gas')
        const res = await post('/sync/Facturas', { tipoFactura: [sinTimestamp] })

        expect(res.status).toBe(400)
        expect(res.body.errors).toEqual(['tipoFactura[0].timestamp: es obligatorio y debe ser una fecha valida (ISO)'])
    })
})

// Fase 3.5, opcion 2 (2026-12-06): solo puede sobrescribir una factura quien ya conoce su _id.
// Si hay cualquier conflicto se rechaza el lote completo con 409.
describe('POST /sync/Facturas — conflictos (exigir _id)', () => {
    const AHORA = () => new Date().toISOString()

    it('PROTEGIDO: un usuario nuevo de la casa ya no puede sobrescribir una factura existente', async () => {
        await crearFacturas('Gas')
        const { token: tokenNuevo } = await registrar('nuevo', DIRECCION)
        // Esta al dia con la fecha de la casa (opcion 3) pero nunca descargo las facturas:
        // no conoce el _id de "Gas"
        await cliente(tokenNuevo).get('/sync/Ahorros')

        const res = await cliente(tokenNuevo).post('/sync/Facturas', { tipoFactura: [{ ...factura('Gas'), empresa: 'Dato erroneo', timestamp: AHORA() }] })

        expect(res.status).toBe(409)
        expect(res.body.code).toBe('CONFLICTO_FACTURAS')
        expect(res.body.conflictos).toEqual([
            { tipo: 'Gas', motivo: 'SIN_ID', servidor: expect.objectContaining({ tipo: 'Gas', empresa: 'Empresa Gas' }) },
        ])
        expect((await casa()).tipoFactura[0]!.empresa).toBe('Empresa Gas')
    })

    it('despues de descargar la factura (GET) el usuario nuevo si puede actualizarla con su _id', async () => {
        await crearFacturas('Gas')
        const { token: tokenNuevo } = await registrar('nuevo', DIRECCION)
        const [gas] = (await cliente(tokenNuevo).get('/sync/Facturas')).body.tipoFactura

        const res = await cliente(tokenNuevo).post('/sync/Facturas', { tipoFactura: [{ ...factura('Gas'), _id: gas._id, empresa: 'Vanti', timestamp: AHORA() }] })

        expect(res.status).toBe(200)
        expect((await casa()).tipoFactura[0]!.empresa).toBe('Vanti')
    })

    it('responde 409 ID_NO_COINCIDE si el _id no es el de la factura de ese tipo', async () => {
        const [, luz] = await crearFacturas('Gas', 'Luz')
        const res = await post('/sync/Facturas', { tipoFactura: [{ ...factura('Gas'), _id: luz, timestamp: AHORA() }] })

        expect(res.status).toBe(409)
        expect(res.body.conflictos).toEqual([
            { tipo: 'Gas', motivo: 'ID_NO_COINCIDE', servidor: expect.objectContaining({ tipo: 'Gas' }) },
        ])
    })

    it('responde 409 ID_NO_COINCIDE si trae _id pero ese tipo no existe en la casa', async () => {
        const res = await post('/sync/Facturas', { tipoFactura: [{ ...factura('Gas'), _id: '000000000000000000000000' }] })

        expect(res.status).toBe(409)
        expect(res.body.conflictos).toEqual([{ tipo: 'Gas', motivo: 'ID_NO_COINCIDE', servidor: null }])
        expect((await casa()).tipoFactura).toHaveLength(0)
    })

    it('un conflicto rechaza el lote completo: tampoco se guardan las facturas sin conflicto', async () => {
        await crearFacturas('Gas')
        const res = await post('/sync/Facturas', { tipoFactura: [factura('Luz'), { ...factura('Gas'), timestamp: AHORA() }] })

        expect(res.status).toBe(409)
        expect((await casa()).tipoFactura.map(f => f.tipo)).toEqual(['Gas'])
    })

    it.each([null, '', 'null'])('_id %j cuenta como factura nueva (convencion del cliente)', async (_id) => {
        const res = await post('/sync/Facturas', { tipoFactura: [{ ...factura('Gas'), _id }] })

        expect(res.status).toBe(200)
        expect((await casa()).tipoFactura).toHaveLength(1)
    })

    it('responde 400 si _id no es texto', async () => {
        const res = await post('/sync/Facturas', { tipoFactura: [{ ...factura('Gas'), _id: 123 }] })

        expect(res.status).toBe(400)
        expect(res.body.errors).toEqual(['tipoFactura[0]._id: debe ser texto (el _id que devolvio el servidor) o no enviarse'])
    })
})
