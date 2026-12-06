import { Router, type Request, type Response } from "express"
import bcrypt from 'bcrypt'
import jwt from "jsonwebtoken"
import { User, type IUser } from "../schemas/Mongo/User.js"
import { House, type IHouse } from "../schemas/Mongo/House.js"
import mongoose, { Schema, type Document } from "mongoose"
import { logger } from "../utils/logger.js"
import { JWT_SECRET } from "../config/env.js"
import { rateLimit } from "../middleware/rateLimit.js"
import { authToken } from "../middleware/authMiddleware.js"
import type { AuthRequest } from "../interfaces/authInterface.js"
// import { json } from "stream/consumers"

const authRouter = Router()
// const JWT_SECRET = process.env.JWT_SECRET || "putoDotEnv&PutoTS"
const SALT = 10
const REFRESH_TOKEN_EXPIRES_IN = '7d'

// (2026-12-06) Fase 4: un solo lugar para firmar los dos tokens. `tv` es la version de sesion del
// usuario (User.tokenVersion): al cambiar la password o hacer logout se incrementa y los tokens
// con la version anterior dejan de servir.
const emitirTokens = (userId: unknown, tokenVersion = 0) => ({
    token: jwt.sign({ userId, tv: tokenVersion }, JWT_SECRET, { expiresIn: '1h' }),
    refreshToken: jwt.sign({ userId, type: 'refresh', tv: tokenVersion }, JWT_SECRET, { expiresIn: REFRESH_TOKEN_EXPIRES_IN }),
})

// (2026-12-06) Fase 4: limite de intentos por IP (ver src/middleware/rateLimit.ts)
const QUINCE_MINUTOS = 15 * 60 * 1000
// Login: 10 intentos fallidos cada 15 min. Los logins exitosos no cuentan.
const loginLimit = rateLimit({ nombre: 'auth/login', ventanaMs: QUINCE_MINUTOS, max: 10, soloFallidos: true })
// Registro: 10 registros por hora (cuentan todos, exitosos o no)
const registerLimit = rateLimit({ nombre: 'auth/register', ventanaMs: 60 * 60 * 1000, max: 10 })
// Refresh: 30 intentos fallidos cada 15 min
const refreshLimit = rateLimit({ nombre: 'auth/refresh', ventanaMs: QUINCE_MINUTOS, max: 30, soloFallidos: true })
// PATCH /auth/me: pide la password actual, asi que tambien se limita como un login
const meLimit = rateLimit({ nombre: 'auth/me', ventanaMs: QUINCE_MINUTOS, max: 10, soloFallidos: true })

// logger.debug("auth", "Secrent en AUTH: ", JWT_SECRET)

// if (!JWT_SECRET) {
//     throw new Error('JWT_SECRET debe ser definida y cargada correctamente como variable de entorno')
// }
// (2026-12-06) JWT_SECRET ahora sale de src/config/env.ts, que ya valida que exista y hace
// fallar el arranque si no. Se dejo de loguear el secreto.

// Ruta de registro
// authRouter.post('/register', async (req: Request, res: Response) => {
authRouter.post('/register', registerLimit, async (req: Request, res: Response) => {
    try {
        const { username, password } = req.body
        let direccion:string = req.body.direccion

        logger.debug("auth/register", "Registro de usuario: ", username, direccion)

        if (!username || !password || !direccion) {
            return res.status(400).json({ message: 'Username, password y direccion son requeridos' })
        }

        direccion = direccion.toLowerCase()

        const existingUser = await User.findOne({ username })
        if (existingUser) {
            return res.status(409).json({ message: 'El usuario ya existe' })
        }

        const existingAddress = await House.findOne({ direccion }).select("_id")

        logger.debug("auth/register", "ExistingAddress: ", existingAddress)

        let houseId
        const timestamp = new Date().toISOString()

        if (!existingAddress) {

            const newHouse = new House({
                // houseId: new mongoose.Types.ObjectId().toHexString(), // Generando un ID unico
                direccion
            })

            const house = await newHouse.save()
            logger.debug("auth/register", "Se creo una Casa nueva: ", house)
            houseId = house._id
            // if (newHouse !== resultHosue) {
            //     return res.status(424).json({
            //         message: 'El servidor no pudo persistir los datos de Casa, Intentelo Nuevamente!'
            //     })
            // } <--- Esto lo hace mongoose con el Try/Catch ya que al fallar el guardado Mongoose tira una excepcion 
        } else {
            houseId = existingAddress
        }

        const passwordHash = await bcrypt.hash(password, SALT)

        const newUser = new User({
            // userId: new mongoose.Types.ObjectId().toHexString(), // Generando un ID unico
            username,
            passwordHash,
            houseId,
            lastSyncedTimestamp: timestamp,
        })

        const user = await newUser.save()

        logger.debug("auth/register", "Se creo el usuario", user._id, user.username)

        // const token = jwt.sign({ userId: user._id }, JWT_SECRET, { expiresIn: '1h' })
        // const refreshToken = jwt.sign({ userId: user._id, type: 'refresh' }, JWT_SECRET, { expiresIn: REFRESH_TOKEN_EXPIRES_IN })
        // (2026-12-06) Fase 4: los tokens llevan la version de sesion (tv), ver emitirTokens()
        const { token, refreshToken } = emitirTokens(user._id, user.tokenVersion)
        res.status(201).json({
            message: 'Usuario registrado con exito.',
            token,
            refreshToken,
            lastSyncedTimestamp: user.lastSyncedTimestamp
        })
    } catch (err) {
        logger.error("auth/register", err)
        res.status(500).json({message: 'Error Interno en el Servidor'})
    }
})

// Ruta de Inicio de sesion
// authRouter.post('/login', async (req: Request, res: Response) => {
authRouter.post('/login', loginLimit, async (req: Request, res: Response) => {
    try {
        const { username, password } = req.body

        logger.debug("auth/login", "Login de usuario: ", username)

        if (!username || !password) {
            return res.status(400).json({ message: 'Username y password son requeridos'})
        }

        // Tipando user con la Interfaz de IUser y Document de Mongoose
        const user: (IUser & Document) | null = await User.findOne({ username })

        if (!user || !(await user.comparePassword(password))) {
            return res.status(401).json({ message: 'Credenciales invalidas'})
        }

        // const token = jwt.sign({ userId: user._id }, JWT_SECRET, {expiresIn: '1h' })
        // const refreshToken = jwt.sign({ userId: user._id, type: 'refresh' }, JWT_SECRET, { expiresIn: REFRESH_TOKEN_EXPIRES_IN })
        // (2026-12-06) Fase 4: los tokens llevan la version de sesion (tv), ver emitirTokens()
        const { token, refreshToken } = emitirTokens(user._id, user.tokenVersion)
        res.status(200).json({
            token,
            refreshToken,
            lastSyncedTimestamp: user.lastSyncedTimestamp
        })
    } catch (err) {
        logger.error("auth/login", err)
        res.status(500).json({ message: 'Error en el servidor'})
    }
})

// Ruta para renovar el token de acceso usando un refreshToken
// authRouter.post('/refresh', async (req: Request, res: Response) => {
authRouter.post('/refresh', refreshLimit, async (req: Request, res: Response) => {
    try {
        const { refreshToken } = req.body ?? {}

        if (!refreshToken) {
            return res.status(400).json({ message: 'refreshToken es requerido' })
        }

        // jwt.verify(refreshToken, JWT_SECRET, (err: any, decoded: any) => {
        //     if (err) {
        //         logger.warn("auth/refresh", "Fallo la verificacion del refreshToken: ", err)
        //         return res.status(401).json({ message: 'refreshToken invalido o expirado' })
        //     }
        //
        //     if (decoded.type !== 'refresh') {
        //         return res.status(401).json({ message: 'El token enviado no es un refreshToken valido' })
        //     }
        //
        //     const token = jwt.sign({ userId: decoded.userId }, JWT_SECRET, { expiresIn: '1h' })
        //     const newRefreshToken = jwt.sign({ userId: decoded.userId, type: 'refresh' }, JWT_SECRET, { expiresIn: REFRESH_TOKEN_EXPIRES_IN })
        //
        //     res.status(200).json({
        //         token,
        //         refreshToken: newRefreshToken
        //     })
        // })
        // (2026-12-06) Fase 4: se paso a la version sincronica de jwt.verify para poder consultar
        // al usuario con await: ahora se verifica que siga existiendo y que el token no este
        // revocado (tv distinto de user.tokenVersion por cambio de password o logout).
        let decoded: any
        try {
            decoded = jwt.verify(refreshToken, JWT_SECRET)
        } catch (err) {
            logger.warn("auth/refresh", "Fallo la verificacion del refreshToken: ", err)
            return res.status(401).json({ message: 'refreshToken invalido o expirado' })
        }

        if (decoded.type !== 'refresh') {
            return res.status(401).json({ message: 'El token enviado no es un refreshToken valido' })
        }

        const user = await User.findById(decoded.userId).select('tokenVersion')
        if (!user || (decoded.tv ?? 0) !== (user.tokenVersion ?? 0)) {
            return res.status(401).json({ message: 'refreshToken revocado, inicie sesion de nuevo' })
        }

        const tokens = emitirTokens(user._id, user.tokenVersion)
        res.status(200).json(tokens)
    } catch (err) {
        logger.error("auth/refresh", err)
        res.status(500).json({ message: 'Error en el servidor' })
    }
})

// ---------------------------------------------------------------------------------------------
// (2026-12-06) Fase 4: datos del usuario autenticado y cierre de sesion
// ---------------------------------------------------------------------------------------------

// Busca al usuario del token y verifica que la sesion no este revocada. Si algo falla, ya
// respondio y devuelve null.
const usuarioDeLaSesion = async (req: AuthRequest, res: Response) => {
    const user = await User.findById(req.user?.userId)
    if (!user) {
        res.status(404).json({ message: 'Su informacion de usuario no se encuentra en la Base de Datos!.' })
        return null
    }
    if ((req.user?.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)) {
        res.status(498).json({ message: 'La sesion fue cerrada (cambio de password o logout). Inicie sesion de nuevo.' })
        return null
    }
    return user
}

const esTextoNoVacio = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''

// Datos del usuario: para que el cliente muestre con que cuenta y en que casa esta
authRouter.get('/me', authToken, async (req: AuthRequest, res: Response) => {
    try {
        const user = await usuarioDeLaSesion(req, res)
        if (!user) return

        const house = await House.findById(user.houseId).select('direccion')
        res.status(200).json({
            username: user.username,
            direccion: house?.direccion ?? null,
            lastSyncedTimestamp: user.lastSyncedTimestamp,
        })
    } catch (err) {
        logger.error("auth/me", err)
        res.status(500).json({ message: 'Error en el servidor' })
    }
})

// Actualizar username, password y/o direccion. Siempre pide la password actual.
authRouter.patch('/me', meLimit, authToken, async (req: AuthRequest, res: Response) => {
    try {
        const { currentPassword, username, password, direccion } = req.body ?? {}

        const errors: string[] = []
        if (!esTextoNoVacio(currentPassword)) errors.push('currentPassword: es obligatorio')
        for (const [campo, valor] of Object.entries({ username, password, direccion })) {
            if (valor !== undefined && !esTextoNoVacio(valor)) errors.push(`${campo}: si se envia debe ser texto no vacio`)
        }
        if (username === undefined && password === undefined && direccion === undefined) {
            errors.push('Envie al menos uno de: username, password, direccion')
        }
        if (errors.length > 0) {
            return res.status(400).json({ message: 'Datos invalidos', errors })
        }

        const user = await usuarioDeLaSesion(req, res)
        if (!user) return

        if (!(await user.comparePassword(currentPassword))) {
            return res.status(401).json({ message: 'La password actual no es correcta' })
        }

        if (username !== undefined && username !== user.username) {
            if (await User.exists({ username })) {
                return res.status(409).json({ message: 'El usuario ya existe' })
            }
            user.username = username
        }

        // Cambiar la direccion mueve al usuario a otra casa (la crea si no existe). Los datos de
        // la casa anterior se quedan alla; los ahorros personales se mueven con el usuario.
        let cambioDeCasa = false
        let direccionActual = (await House.findById(user.houseId).select('direccion'))?.direccion ?? null
        if (direccion !== undefined) {
            const nuevaDireccion = direccion.toLowerCase()
            if (nuevaDireccion !== direccionActual) {
                const house = await House.findOne({ direccion: nuevaDireccion }).select('_id')
                    ?? await new House({ direccion: nuevaDireccion }).save()
                user.houseId = house._id as any
                // Los datos locales del cliente son de la otra casa: queda como "nunca sincronizado"
                user.lastSyncedTimestamp = null
                direccionActual = nuevaDireccion
                cambioDeCasa = true
            }
        }

        // Cambiar la password cierra todas las sesiones; este dispositivo recibe tokens nuevos
        let tokens: ReturnType<typeof emitirTokens> | undefined
        if (password !== undefined) {
            user.passwordHash = await bcrypt.hash(password, SALT)
            user.tokenVersion = (user.tokenVersion ?? 0) + 1
            tokens = emitirTokens(user._id, user.tokenVersion)
        }

        await user.save()

        res.status(200).json({
            message: 'Usuario actualizado',
            username: user.username,
            direccion: direccionActual,
            cambioDeCasa,
            ...tokens,
        })
    } catch (err: any) {
        // Carrera: otro registro tomo el mismo username entre el exists() y el save()
        if (err?.code === 11000) {
            return res.status(409).json({ message: 'El usuario ya existe' })
        }
        logger.error("auth/me", err)
        res.status(500).json({ message: 'Error en el servidor' })
    }
})

// Cierra todas las sesiones del usuario (todos sus dispositivos): sus tokens dejan de servir
authRouter.post('/logout', authToken, async (req: AuthRequest, res: Response) => {
    try {
        const user = await usuarioDeLaSesion(req, res)
        if (!user) return

        user.tokenVersion = (user.tokenVersion ?? 0) + 1
        await user.save()
        res.status(200).json({ message: 'Sesion cerrada en todos los dispositivos' })
    } catch (err) {
        logger.error("auth/logout", err)
        res.status(500).json({ message: 'Error en el servidor' })
    }
})

export default authRouter