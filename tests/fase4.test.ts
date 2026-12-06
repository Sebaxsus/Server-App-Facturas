// Fase 4 (2026-12-06): REFERENCIA en facturas, GET/PATCH /auth/me, logout (revocacion de
// sesiones con tokenVersion) y limite de intentos en /auth.
import { describe, expect, it } from 'vitest'
import { api, bearer, cliente, registrar, DIRECCION } from './helpers.js'
import { User } from '../src/schemas/Mongo/User.js'
import { House } from '../src/schemas/Mongo/House.js'

const factura = (tipo: string, extra: object = {}) => ({
    tipo,
    empresa: `Empresa ${tipo}`,
    paginaDePago: 'http://pago.com',
    fechaDeLlegada: '2025-08-15T00:00:00',
    bimestral: false,
    timestamp: '2025-08-01T00:00:00.000Z',
    ...extra,
})

const ahorro = {
    _id: 'p1',
    movimiento: 'Ingreso',
    fecha: '2025-08-18T13:25',
    monto: 50000,
    usuario: 'Sebas',
    timestamp: '2025-08-18T14:30:00.000Z',
}

const patchMe = (token: string, body: object) => api().patch('/auth/me').set(bearer(token)).send(body)

describe('REFERENCIA (cuenta contrato) en las facturas', () => {
    it('se guarda y se devuelve en GET /sync/Facturas', async () => {
        const { token } = await registrar()
        const c = cliente(token)

        const push = await c.post('/sync/Facturas', { tipoFactura: [factura('Gas', { REFERENCIA: '60925589' })] })
        expect(push.status).toBe(200)

        const res = await c.get('/sync/Facturas')
        expect(res.body.tipoFactura[0].REFERENCIA).toBe('60925589')
    })

    it('es opcional: sin REFERENCIA queda en ""', async () => {
        const { token } = await registrar()
        await cliente(token).post('/sync/Facturas', { tipoFactura: [factura('Gas')] })

        expect((await House.findOne())!.tipoFactura[0]!.REFERENCIA).toBe('')
    })

    it('se actualiza con el resto de la factura', async () => {
        const { token } = await registrar()
        const c = cliente(token)
        const [[, id]] = (await c.post('/sync/Facturas', { tipoFactura: [factura('Gas', { REFERENCIA: '' })] })).body.ids

        await c.post('/sync/Facturas', { tipoFactura: [factura('Gas', { _id: id, REFERENCIA: '0260356-5', timestamp: '2025-09-01T00:00:00.000Z' })] })

        expect((await House.findOne())!.tipoFactura[0]!.REFERENCIA).toBe('0260356-5')
    })

    it('responde 400 si REFERENCIA no es texto', async () => {
        const { token } = await registrar()
        const res = await cliente(token).post('/sync/Facturas', { tipoFactura: [factura('Gas', { REFERENCIA: 60925589 })] })

        expect(res.status).toBe(400)
        expect(res.body.errors).toEqual(['tipoFactura[0].REFERENCIA: debe ser texto (puede ir vacio)'])
    })
})

describe('GET /auth/me', () => {
    it('devuelve el username y la direccion de la casa', async () => {
        const { token } = await registrar('sebas', DIRECCION)
        const res = await api().get('/auth/me').set(bearer(token))

        expect(res.status).toBe(200)
        expect(res.body).toMatchObject({ username: 'sebas', direccion: DIRECCION.toLowerCase() })
    })

    it('exige token', async () => {
        expect((await api().get('/auth/me')).status).toBe(400)
    })
})

describe('PATCH /auth/me', () => {
    it('cambia el username', async () => {
        const { token } = await registrar('sebas', DIRECCION, 'test')
        const res = await patchMe(token, { currentPassword: 'test', username: 'sebastian' })

        expect(res.status).toBe(200)
        expect(res.body).toMatchObject({ username: 'sebastian', cambioDeCasa: false })
        expect(res.body.token).toBeUndefined() // sin cambio de password no hay tokens nuevos
        expect((await api().post('/auth/login').send({ username: 'sebastian', password: 'test' })).status).toBe(200)
    })

    it('responde 409 si el username ya esta en uso', async () => {
        const { token } = await registrar('sebas', DIRECCION, 'test')
        await registrar('papa', DIRECCION)

        const res = await patchMe(token, { currentPassword: 'test', username: 'papa' })
        expect(res.status).toBe(409)
    })

    it('responde 401 si la password actual no es correcta', async () => {
        const { token } = await registrar('sebas', DIRECCION, 'test')
        const res = await patchMe(token, { currentPassword: 'mala', username: 'otro' })

        expect(res.status).toBe(401)
        expect((await User.findOne())!.username).toBe('sebas')
    })

    it.each([
        [{ username: 'otro' }, 'currentPassword: es obligatorio'],
        [{ currentPassword: 'test' }, 'Envie al menos uno de: username, password, direccion'],
        [{ currentPassword: 'test', username: '' }, 'username: si se envia debe ser texto no vacio'],
    ])('responde 400 con %j', async (body, error) => {
        const { token } = await registrar('sebas', DIRECCION, 'test')
        const res = await patchMe(token, body)

        expect(res.status).toBe(400)
        expect(res.body.errors).toContain(error)
    })

    it('cambiar la password devuelve tokens nuevos y revoca los anteriores', async () => {
        const viejo = await registrar('sebas', DIRECCION, 'test')
        const res = await patchMe(viejo.token, { currentPassword: 'test', password: 'nueva' })

        expect(res.status).toBe(200)
        expect(res.body.token).toEqual(expect.any(String))
        expect(res.body.refreshToken).toEqual(expect.any(String))

        // Los tokens anteriores ya no sirven
        expect((await api().get('/sync/last-sync').set(bearer(viejo.token))).status).toBe(498)
        expect((await api().post('/auth/refresh').send({ refreshToken: viejo.refreshToken })).status).toBe(401)
        // Los nuevos si
        expect((await api().get('/sync/last-sync').set(bearer(res.body.token))).status).toBe(200)
        expect((await api().post('/auth/refresh').send({ refreshToken: res.body.refreshToken })).status).toBe(200)
        // Login con la password nueva
        expect((await api().post('/auth/login').send({ username: 'sebas', password: 'nueva' })).status).toBe(200)
        expect((await api().post('/auth/login').send({ username: 'sebas', password: 'test' })).status).toBe(401)
    })

    it('cambiar la direccion mueve al usuario a otra casa (la crea si no existe)', async () => {
        const { token } = await registrar('sebas', DIRECCION, 'test')
        await cliente(token).post('/sync/Ahorros', { type: 'personal', ahorros: [ahorro] })
        await cliente(token).post('/sync/Facturas', { tipoFactura: [factura('Gas')] })

        const res = await patchMe(token, { currentPassword: 'test', direccion: 'Otra Casa' })

        expect(res.status).toBe(200)
        expect(res.body).toMatchObject({ direccion: 'otra casa', cambioDeCasa: true })
        expect(await House.countDocuments()).toBe(2)

        const user = (await User.findOne())!
        const nueva = (await House.findById(user.houseId))!
        expect(nueva.direccion).toBe('otra casa')
        expect(nueva.tipoFactura).toHaveLength(0)        // las facturas se quedan en la casa anterior
        expect(user.ahorros.map(a => a._id)).toEqual(['p1']) // los ahorros personales viajan con el usuario
        expect(user.lastSyncedTimestamp).toBeNull()

        // El mismo token sigue sirviendo y ya apunta a la casa nueva
        const facturas = await api().get('/sync/Facturas').set(bearer(token))
        expect(facturas.body.tipoFactura).toEqual([])
    })

    it('cambiar a una direccion que ya existe une al usuario a esa casa', async () => {
        await registrar('papa', 'Casa de Papa')
        const { token } = await registrar('sebas', DIRECCION, 'test')

        const res = await patchMe(token, { currentPassword: 'test', direccion: 'CASA DE PAPA' })

        expect(res.body.cambioDeCasa).toBe(true)
        const [papa, sebas] = await User.find().sort({ username: 1 })
        expect(sebas!.houseId.toString()).toBe(papa!.houseId.toString())
    })

    it('la misma direccion (con otras mayusculas) no cuenta como cambio de casa', async () => {
        const { token } = await registrar('sebas', DIRECCION, 'test')
        const res = await patchMe(token, { currentPassword: 'test', direccion: DIRECCION.toUpperCase() })

        expect(res.body.cambioDeCasa).toBe(false)
        expect(await House.countDocuments()).toBe(1)
    })
})

describe('POST /auth/logout', () => {
    it('revoca el access token y el refresh token de todos los dispositivos', async () => {
        const pc = await registrar('sebas', DIRECCION, 'test')
        const celular = (await api().post('/auth/login').send({ username: 'sebas', password: 'test' })).body

        const res = await api().post('/auth/logout').set(bearer(pc.token))
        expect(res.status).toBe(200)

        for (const sesion of [pc, celular]) {
            expect((await api().get('/sync/Facturas').set(bearer(sesion.token))).status).toBe(498)
            expect((await api().post('/auth/refresh').send({ refreshToken: sesion.refreshToken })).status).toBe(401)
        }
        // Un login nuevo vuelve a funcionar
        const nuevo = (await api().post('/auth/login').send({ username: 'sebas', password: 'test' })).body
        expect((await api().get('/sync/Facturas').set(bearer(nuevo.token))).status).toBe(200)
    })

    it('un token ya revocado no puede volver a cerrar la sesion', async () => {
        const { token } = await registrar()
        await api().post('/auth/logout').set(bearer(token))

        expect((await api().post('/auth/logout').set(bearer(token))).status).toBe(498)
        expect((await User.findOne())!.tokenVersion).toBe(1)
    })
})

describe('refresh', () => {
    it('responde 401 si el usuario del refreshToken ya no existe', async () => {
        const { refreshToken } = await registrar()
        await User.deleteMany({})

        expect((await api().post('/auth/refresh').send({ refreshToken })).status).toBe(401)
    })
})

describe('limite de intentos en /auth', () => {
    it('login: despues de 10 intentos fallidos responde 429 con Retry-After', async () => {
        await registrar('sebas', DIRECCION, 'test')

        for (let i = 0; i < 10; i++) {
            expect((await api().post('/auth/login').send({ username: 'sebas', password: 'mala' })).status).toBe(401)
        }
        // Bloqueado incluso con la password correcta, hasta que termine la ventana
        const res = await api().post('/auth/login').send({ username: 'sebas', password: 'test' })

        expect(res.status).toBe(429)
        expect(res.body.code).toBe('DEMASIADOS_INTENTOS')
        expect(Number(res.headers['retry-after'])).toBeGreaterThan(0)
    })

    it('login: los intentos exitosos no cuentan', async () => {
        await registrar('sebas', DIRECCION, 'test')

        for (let i = 0; i < 15; i++) {
            expect((await api().post('/auth/login').send({ username: 'sebas', password: 'test' })).status).toBe(200)
        }
    })

    it('register: maximo 10 registros por hora', async () => {
        for (let i = 0; i < 10; i++) await registrar(`user${i}`)

        const res = await api().post('/auth/register').send({ username: 'otro', password: 'x', direccion: DIRECCION })
        expect(res.status).toBe(429)
    })

    it('PATCH /auth/me: 10 passwords actuales incorrectas bloquean la ruta', async () => {
        const { token } = await registrar('sebas', DIRECCION, 'test')

        for (let i = 0; i < 10; i++) {
            expect((await patchMe(token, { currentPassword: 'mala', username: 'x' })).status).toBe(401)
        }
        expect((await patchMe(token, { currentPassword: 'test', username: 'x' })).status).toBe(429)
    })
})
