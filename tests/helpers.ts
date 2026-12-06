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

// Simula un cliente que sigue el contrato de la fase 3.5 (opcion 3): guarda la fecha de la casa
// de cada respuesta exitosa (lastSyncedTimestamp en los GET, lastSyncedTimestamp.house en los
// POST) y la manda como lastSyncedTimestamp en el siguiente POST. Sin esto el servidor responde
// 409 CLIENTE_DESACTUALIZADO a partir del segundo POST.
// Si el body ya trae lastSyncedTimestamp, se respeta el del body.
// Un cliente por token (los tokens son unicos por usuario y por test).
const clientes = new Map<string, ReturnType<typeof crearCliente>>()

const crearCliente = (token: string) => {
    let fecha: string | null = null

    const guardarFecha = (res: request.Response) => {
        if (!res.ok) return
        const ts = res.body?.lastSyncedTimestamp
        const casa = ts !== null && typeof ts === 'object' ? ts.house : ts
        if (casa !== undefined) fecha = casa
    }

    return {
        get fecha() { return fecha },
        get: async (ruta: string) => {
            const res = await api().get(ruta).set(bearer(token))
            guardarFecha(res)
            return res
        },
        post: async (ruta: string, body: object) => {
            const res = await api().post(ruta).set(bearer(token)).send({ lastSyncedTimestamp: fecha, ...body })
            guardarFecha(res)
            return res
        },
    }
}

export const cliente = (token: string) => {
    if (!clientes.has(token)) clientes.set(token, crearCliente(token))
    return clientes.get(token)!
}
