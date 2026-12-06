import { describe, expect, it } from 'vitest'
import jwt from 'jsonwebtoken'
import { api, registrar, DIRECCION } from './helpers.js'
import { User } from '../src/schemas/Mongo/User.js'
import { House } from '../src/schemas/Mongo/House.js'

describe('POST /auth/register', () => {
    it('crea el usuario y su casa, y devuelve token y refreshToken', async () => {
        const res = await api().post('/auth/register').send({ username: 'sebas', password: 'test', direccion: DIRECCION })

        expect(res.status).toBe(201)
        expect(res.body.token).toEqual(expect.any(String))
        expect(res.body.refreshToken).toEqual(expect.any(String))

        const user = await User.findOne({ username: 'sebas' })
        expect(user).not.toBeNull()
        // La password se guarda hasheada
        expect(user!.passwordHash).not.toBe('test')

        // La direccion se guarda en minusculas
        const house = await House.findById(user!.houseId)
        expect(house?.direccion).toBe(DIRECCION.toLowerCase())
    })

    it('firma los tokens con el JWT_SECRET del entorno (no con un valor hardcodeado)', async () => {
        const { token, refreshToken } = await registrar()

        expect(() => jwt.verify(token, 'jwt-secret-de-prueba')).not.toThrow()
        expect(jwt.verify(refreshToken, 'jwt-secret-de-prueba')).toMatchObject({ type: 'refresh' })
    })

    it('responde 400 si falta la direccion', async () => {
        const res = await api().post('/auth/register').send({ username: 'sebas', password: 'test' })
        expect(res.status).toBe(400)
    })

    it('responde 409 si el usuario ya existe', async () => {
        await registrar('sebas')
        const res = await api().post('/auth/register').send({ username: 'sebas', password: 'otra', direccion: 'otra casa' })
        expect(res.status).toBe(409)
    })

    it('un segundo usuario con la misma direccion (sin importar mayusculas) se une a la misma casa', async () => {
        await registrar('sebas', DIRECCION)
        await registrar('papa', DIRECCION.toUpperCase())

        expect(await House.countDocuments()).toBe(1)
        const [a, b] = await User.find().sort({ username: 1 })
        expect(a!.houseId.toString()).toBe(b!.houseId.toString())
    })
})

describe('POST /auth/login', () => {
    it('devuelve tokens con credenciales correctas', async () => {
        await registrar('sebas', DIRECCION, 'test')
        const res = await api().post('/auth/login').send({ username: 'sebas', password: 'test' })

        expect(res.status).toBe(200)
        expect(res.body.token).toEqual(expect.any(String))
        expect(res.body.refreshToken).toEqual(expect.any(String))
    })

    it('responde 401 con password incorrecta', async () => {
        await registrar('sebas', DIRECCION, 'test')
        const res = await api().post('/auth/login').send({ username: 'sebas', password: 'mala' })
        expect(res.status).toBe(401)
    })

    it('responde 401 si el usuario no existe', async () => {
        const res = await api().post('/auth/login').send({ username: 'nadie', password: 'test' })
        expect(res.status).toBe(401)
    })

    it('responde 400 si faltan campos', async () => {
        const res = await api().post('/auth/login').send({ username: 'sebas' })
        expect(res.status).toBe(400)
    })
})

describe('POST /auth/refresh', () => {
    it('devuelve un token nuevo a partir del refreshToken', async () => {
        const { refreshToken } = await registrar()
        const res = await api().post('/auth/refresh').send({ refreshToken })

        expect(res.status).toBe(200)
        expect(res.body.token).toEqual(expect.any(String))
        expect(res.body.refreshToken).toEqual(expect.any(String))
    })

    it('rechaza un token de acceso usado como refreshToken', async () => {
        const { token } = await registrar()
        const res = await api().post('/auth/refresh').send({ refreshToken: token })
        expect(res.status).toBe(401)
    })

    it('rechaza un refreshToken firmado con otro secreto', async () => {
        const falso = jwt.sign({ userId: 'x', type: 'refresh' }, 'otro-secreto')
        const res = await api().post('/auth/refresh').send({ refreshToken: falso })
        expect(res.status).toBe(401)
    })

    it('responde 400 si no se envia refreshToken', async () => {
        const res = await api().post('/auth/refresh').send({})
        expect(res.status).toBe(400)
    })
})
