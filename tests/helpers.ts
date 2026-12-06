import request from 'supertest'
import app from '../src/app.js'

export const api = () => request(app)

export const DIRECCION = 'Cra73#63-28Sur'

// Registra un usuario y devuelve el body de la respuesta (token, refreshToken, ...)
export const registrar = async (username = 'sebas', direccion = DIRECCION, password = 'test') => {
    const res = await api().post('/auth/register').send({ username, password, direccion })
    if (res.status !== 201) {
        throw new Error(`No se pudo registrar ${username}: ${res.status} ${JSON.stringify(res.body)}`)
    }
    return res.body as { token: string, refreshToken: string, lastSyncedTimestamp: string }
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` })
