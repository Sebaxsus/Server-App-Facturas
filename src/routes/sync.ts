// Imports de Librerias/Dependencias
import { Router, type Request, type Response, type NextFunction } from "express"

// Imports Mios
import type { UserDataDTO, UserData, MovimientoAhorro, TipoFactura, Arriendo, Recibo } from "../interfaces/interfaces.js"
import type { DocRequest, SyncRequest } from "../interfaces/authInterface.js"
// Imports Modelos Mongoose
import { User } from "../schemas/Mongo/User.js"
import { House } from "../schemas/Mongo/House.js"
// Imports MiddleWares
import { authToken } from "../middleware/authMiddleware.js"
import { validateDoc } from "../middleware/documentValidation.js"
import { requireUpToDate } from "../middleware/upToDate.js"
import { validateBody, validateQuery, ahorrosValidator, facturasValidator, recibosValidator, arriendoValidator, ahorrosQueryValidator, recibosQueryValidator } from "../middleware/bodyValidation.js"
import { logger } from "../utils/logger.js"

const syncRouter = Router()

// Al ser un Pull based synchronization model, Esta
// Ruta expone la ultima fecha que el server recibio una sincronización
// de un usuario, En lugar de exponer la ultima fecha de Sync de el user
// Ya que esa debe estar en local, Para sincronizar esos datos se necesita otra
// Ruta.
syncRouter.get('/last-sync', authToken, validateDoc, async (req: DocRequest, res: Response) => {
    try {
        const houseId = req.user?.houseId
        // const userId = req.user?.userId

        const house = await House.findById(houseId).select("lastSyncedTimestamp")
        logger.debug("sync/last-sync", `Last sync id: ${houseId}, house: ${house}`)
        // const user = await User.findById({ userId })  
        if (!house) {
            return res.status(404).json({
                message: "La casa registrada en su usuario No se encuentra en la Base de Datos!."
            })
        }
        // if (!user) {
        //     return res.status(404).json({ message: 'Usuario no encontrado.' })
        // }

        // Si por alguna razon existe el campo pero esta vacio en lugar de que salte error
        // Establesco que es null para que el cliente entienda que no hay una fecha aun. 
        const lastSyncedTimestamp = typeof house.lastSyncedTimestamp === undefined ? null : house.lastSyncedTimestamp

        logger.trace("sync/last-sync", "Elemento Casa desde Mongo: ",house, house.lastSyncedTimestamp, typeof house.lastSyncedTimestamp, typeof house.lastSyncedTimestamp === "undefined", typeof house.lastSyncedTimestamp === undefined, lastSyncedTimestamp)

        res.status(200).json({ lastSyncedTimestamp })
    } catch (err) {
        logger.error("sync/last-sync", "Fallo /last-sync Error:", err)
        res.status(500).json({ message: 'Error en el servidor'})
    }
})

// syncRouter.post('/sync', authToken, async (req: AuthRequest, res: Response) => {
//     try {
//         const { Ahorros, Facturas, Arriendo, lastSyncedTimestamp } = req.body
//         const userId = req.user?.userId
//         let syncedCount = { value: 0}

//         if (!userId) {
//             return res.status(401).json({ message: 'Usuario no autenticado'})
//         }

//         const user = await User.findOne({ userId })
//     } catch (err) {
//         res.status(500).json({ message: 'Error en el Servidor' })
//     }
// })

// const syncCollection = (dbCollection: any[], incomingData: any[] | undefined, syncedCount: { value: number }, propiedadUnica: String) => {
// (2026-12-06) Nuevo parametro `camposDelServidor`: campos que se conservan del item de la BD
// al sobrescribirlo. Hace falta en Facturas, donde se compara por "tipo": el _id lo genera
// Mongo (y los recibos lo referencian en tipoFacturaId) y lastSyncedTimestamp lo pone el
// servidor, asi que una actualizacion del cliente no debe cambiar ninguno de los dos.
const syncCollection = (dbCollection: any[], incomingData: any[] | undefined, syncedCount: { value: number }, propiedadUnica: String, camposDelServidor: string[] = []) => {
    // Propiedad unica como su nombre lo indica es la propiedad de el Sub-esquema o Documento
    // Por la cual voy a comparar si ya existe o no
    logger.trace("syncCollection", `Entro a syncCollection dbCollection: ${dbCollection} | ${dbCollection.length}, incomingData: ${incomingData} | ${incomingData?.length}, syncedCount: ${syncedCount.value}`)
    // Si no hay datos en la Peticion pues no sincronizo nada 👍
    if (!incomingData || !Array.isArray(incomingData)) {
        return dbCollection
    }

    incomingData.forEach(incomingItem => {
        // Buscando en la dbCollection (user.Ahorros/Facturas/(Arriendo.pagos) ) si ya esta guardado
        // En caso de que no este Guardado / No Exita devuelve "-1",
        // En caso de que si exista Devuelve el Indice.
        const dbItemIndex = dbCollection.findIndex(item => item[`${propiedadUnica}`] === incomingItem[`${propiedadUnica}`])
        // Si el Indice es 0 o Mayor entra, (Es decir existe un Item).
        logger.trace("syncCollection", `Item #${dbItemIndex}: ${dbItemIndex >= 0 ? dbCollection[dbItemIndex][`${propiedadUnica}`] : incomingItem[`${propiedadUnica}`]}`)
        if (dbItemIndex > -1) {
            // Obtengo la fecha de Creacion de el Item en BD y lo Parseo a un Obj Date.
            const dbTimestamp = new Date(dbCollection[dbItemIndex].timestamp)
            // Obtengo la fecha de Creacion de el Item en la Peticion y lo Parseo a un Obj Date.
            const incomingTimestamp = new Date(incomingItem.timestamp)
            // Si la fecha de el Item en la Peticion es Mayor (Mas Reciente), Sobre-escribo ese Item
            // Con los nuevos datos, Luego actualizo el contador de Items Sincronizados.
            // (2026-12-06) Si el item de la BD no tiene un timestamp valido (facturas guardadas
            // antes de que TipoFactura tuviera ese campo), gana el entrante.
            // if (incomingTimestamp > dbTimestamp) {
            //     dbCollection[dbItemIndex] = incomingItem
            if (Number.isNaN(dbTimestamp.getTime()) || incomingTimestamp > dbTimestamp) {
                const dbItem = dbCollection[dbItemIndex]
                const conservados = Object.fromEntries(camposDelServidor.map(campo => [campo, dbItem[campo]]))
                dbCollection[dbItemIndex] = { ...incomingItem, ...conservados }
                syncedCount.value++
            }
        // En caso de que el Item en la Peticion no este en la BD 
        } else {
            // Añado el item en la Ultima posicion de el Arreglo
            dbCollection.push(incomingItem)
            // Aumento el contador de Items Sincronizados
            syncedCount.value++
        }
    })
    // Devuelvo el Arreglo con los nuevos Datos.
    return dbCollection
}

// Ruta de Sync para Ahorros
syncRouter.post("/Ahorros", authToken, validateBody(ahorrosValidator), validateDoc, requireUpToDate, async (req: SyncRequest<{ ahorros: MovimientoAhorro[], type?: 'personal' | 'casa' }>, res: Response) => {
    // console.log("Entro a Ahorros: ")
    try {
        const { ahorros, lastSyncedTimestamp } = req.body
        // Campo type para diferenciar entre ahorros personales (User.ahorros) y de Casa (House.ahorros)
        // Default 'casa' para no romper a clientes que aun no mandan este campo
        const type = req.body.type === 'personal' ? 'personal' : 'casa'
        let syncedCount = { value: 0}
        const userId = req.user?.userId
        const houseId = req.user?.houseId

        // console.log(`Datos desesctructurados\nAhorros: ${ahorros}\nlastSyncedTimestamp: ${lastSyncedTimestamp} ${lastSyncedTimestamp === undefined} ${lastSyncedTimestamp === "undefined"}\nuserId: ${userId}\nhouseId: ${houseId}`)

        if (!ahorros) {
            return res.status(400).json({
                message: "Verifique el cuerpo de la Peticion!, Faltan propiedades/Parametros!"
            })
        }
        
        if (!userId) {
            return res.status(401).json({ message: 'Usuario no autenticado'})
        }
       
        if (!houseId) {
            
            return res.status(404).json({ message: 'No cuenta con una casa registrada a su usuario, Porfavor registre una!'})
        }
        // Separo los dos casos para tener un mensaje mas especifico para cada problema/Error

        // Uso findById en lugar de findOne porque es mas rapido y tiene el mismo resultado
        // Lo encuentra o no 
        const user = await User.findById(userId).select("ahorros lastSyncedTimestamp")
        const house = await House.findById(houseId).select("ahorros lastSyncedTimestamp")

        // console.log(`User data Mg: ${user} | House data Mg: ${house}`)

        // Porque primero verifico la casa y no el usuario
        // Porqué el usuario se relaciona con la casa, Por ende la casa debe existir
        // Antes que el usuario, Esto es por como esta el modelo diseñado
        // Una casa a muchos usuarios

        // Cuando hago un Model.create() realmente hace new Model.create({data}).save()
        // Por eso al resolver la promesa en user se guarda el Documento que creé
        // [Mas INFO](https://mongoosejs.com/docs/api/model.html#Model.create())
        // [Mas INFO Save()](https://mongoosejs.com/docs/api/model.html#Model.prototype.save())
        if (!house) {
            return res.status(404).json({
                message: "La casa registrada en su usuario No se encuentra en la Base de Datos!."
            })
        } 
        
        if (!user) {
            return res.status(404).json({
                message: "Su informacion de usuario no se encuentra en la Base de Datos!."
            })
        }

        // En caso de ya esten los Documentos y Colecciones creadas solo agruego lo necesario
        // Filtrando los datos existentes de los que no.
        // Agruegando los nuevos datos
        // type 'personal' sincroniza contra User.ahorros, type 'casa' (default) contra House.ahorros
        if (type === 'personal') {
            user.ahorros = syncCollection(user.ahorros, ahorros, syncedCount, "_id")
        } else {
            house.ahorros = syncCollection(house.ahorros, ahorros, syncedCount, "_id")
        }
        house.lastSyncedTimestamp = new Date()  // Ultima actualizacion de datos en BD - Es decir cuando se llegue hasta aqui
        user.lastSyncedTimestamp = lastSyncedTimestamp ? new Date(lastSyncedTimestamp) : null // La fecha de el Cliente
        // Cambie la interfaz de HouseData y UserData para que reciba String|Date|Null,
        // Esto asumiendo que mongo lo parsea con el Set que tiene lastSyncedTimestamp
        // console.log(`Pre Save:\nHouse: ${house}\nUser: ${user} TimeStamp: ${lastSyncedTimestamp === undefined ? new Date() : new Date(lastSyncedTimestamp)}`)
        // Persistiendo (Guardando) los datos en Mongo
        // La promesa de un Model.save() devolvera el modelo actual
        // Es decir hago un user.save(), Para verificar que se guardó
        // Debo comparar user con user.save(): user === await user.save()
        // [Mas INFO Save()](https://mongoosejs.com/docs/api/model.html#Model.prototype.save())
        await house.save()
        await user.save()

        // console.log(`Result House: ${house === resultHouse} | Result User: ${user === resultUser}`)

        res.status(200).json({
            message: 'Sincronizacion de Ahorros completada',
            syncedCount: syncedCount.value,
            lastSyncedTimestamp: {
                user: user.lastSyncedTimestamp,
                house: house.lastSyncedTimestamp
            }
        })

    } catch (err) {
        logger.error("sync/Ahorros", "Fallo /Ahorros, Error: ", err)
        res.status(500).json({ message: 'Error en el Servidor' })
    }
})

// Ruta de Sync para Guardar una nueva Factura (empresa, sitioDePago, fechaDellegada, etc...)
// (2026-12-06, fase 3.5 opcion 2) Conflictos de facturas: evita que alguien que no conoce la
// version del servidor (por ejemplo un usuario nuevo de la casa) la sobrescriba solo por tener
// un timestamp mas reciente.
//   - Factura SIN _id: es nueva; si ya existe una con ese tipo en la casa -> conflicto "SIN_ID".
//   - Factura CON _id: tiene que coincidir con el _id de la factura de ese tipo; si no coincide
//     o ese tipo no existe en la casa -> conflicto "ID_NO_COINCIDE".
// `servidor` es la version guardada (null si no hay) para que el cliente pueda adoptarla.
type ConflictoFactura = { tipo: string, motivo: "SIN_ID" | "ID_NO_COINCIDE", servidor: unknown }

// Sin _id = factura nueva. El cliente marca las facturas sin sincronizar con _id "null" (texto),
// asi que null, "" y "null" cuentan como "sin _id".
const tieneId = (factura: { _id?: unknown }): factura is { _id: string } =>
    typeof factura._id === 'string' && factura._id !== '' && factura._id !== 'null'

const detectarConflictosFacturas = (dbFacturas: any[], entrantes: Partial<TipoFactura>[]): ConflictoFactura[] => {
    const conflictos: ConflictoFactura[] = []
    for (const entrante of entrantes) {
        const guardada = dbFacturas.find(factura => factura.tipo === entrante.tipo)
        const tipo = entrante.tipo ?? ''

        if (!tieneId(entrante)) {
            if (guardada) conflictos.push({ tipo, motivo: "SIN_ID", servidor: guardada })
        } else if (!guardada || guardada._id.toString() !== entrante._id) {
            conflictos.push({ tipo, motivo: "ID_NO_COINCIDE", servidor: guardada ?? null })
        }
    }
    return conflictos
}

syncRouter.post('/Facturas', authToken, validateBody(facturasValidator), validateDoc, requireUpToDate, async (req: SyncRequest<{ tipoFactura: TipoFactura[] }>, res: Response) => {
    logger.debug("sync/Facturas", "Entro a Facturas(Tipo):")
    try {
        const { tipoFactura, lastSyncedTimestamp } = req.body
        const syncedCount = { value: 0 }
        const userId = req.user?.userId
        const houseId = req.user?.houseId

        // TODO: Migrarlo a un Middle que verifique el cuerpo de la Peticion (Request)
        // (2026-12-06) Resuelto: validateBody() en src/middleware/bodyValidation.ts, el body ya llega validado.
        if (!tipoFactura) {
            return res.status(400).json({
                message: "Verifique el cuerpo de la Peticion!, Faltan propiedades/Parametros!"
            })
        }

        if (!userId) {
            return res.status(401).json({ message: 'Usuario no autenticado' })
        }

        if (!houseId) {
            return res.status(404).json({ message: 'No cuenta con una casa registrada a su usuario, Porfavor registre una!' })
        }

        const user = await User.findById(userId).select("lastSyncedTimestamp")
        const house = await House.findById(houseId).select("tipoFactura lastSyncedTimestamp")

        // Pregunta: Si se crea aqui, Mongo generara las colecciones vacias de tiposFacturas,recibos, etc...?
        // Respuesta: No, AL ser "Schemeless" mongo no lo necesita definidos ya que es un base de Esquema Dinamico
        //  Es decir solo crea los campos que se le pasan para guardar algo.
        //  Ahora el esquema que se define en Mongoose es para asegurarse que no se guarden campos fuera de ese esquema
        //  Y como mongo no necesita guardar el esquema Por defecto Mongoose solo guarda y crear los campos que tienen datos
        //  Y para que se genere uno toca definir un valor por defecto para un campo, Con esto Mongose y Mongo Guardaran ese campo
        //  Aunque no se le pase ningun dato ya que usaria el valor por defecto definido en el esquema.

        if (!house) {
            return res.status(404).json({
                message: "La casa registrada en su usuario No se encuentra en la Base de Datos!."
            })
        } 
        
        if (!user) {
            return res.status(404).json({
                message: "Su informacion de usuario no se encuentra en la Base de Datos!."
            })
        }

        // (2026-12-06, fase 3.5 opcion 2) Solo puede sobrescribir una factura quien ya la conoce
        // (tiene su _id). Si hay cualquier conflicto se rechaza el lote completo y no se guarda nada.
        const conflictos = detectarConflictosFacturas(house.tipoFactura, tipoFactura)
        if (conflictos.length > 0) {
            return res.status(409).json({
                message: "Hay facturas en conflicto con las del servidor. Descargue las facturas (GET /sync/Facturas) y vuelva a intentar.",
                code: "CONFLICTO_FACTURAS",
                conflictos
            })
        }

        // Filtrando los datos que ya estan guardados de los que no y persistiendolos en la BD
        // house.tipoFactura = syncCollection(house.tipoFactura, tipoFactura, syncedCount, "tipo")
        // (2026-12-06) El lastSyncedTimestamp de cada factura lo genera el servidor (en /Recibos):
        // se descarta el que venga del cliente.
        // const facturasEntrantes = tipoFactura.map(({ lastSyncedTimestamp: _ignorado, ...factura }) => factura)
        // (2026-12-06) Tambien se quita un _id "vacio" (null, "", "null"): Mongoose no puede
        // convertir "null" a ObjectId y las facturas nuevas reciben su _id de Mongo.
        const facturasEntrantes = tipoFactura.map(({ lastSyncedTimestamp: _ignorado, _id, ...factura }) =>
            tieneId({ _id }) ? { ...factura, _id } : factura)
        // (2026-12-06) TipoFactura ya tiene timestamp: una factura existente se actualiza si el
        // entrante es mas reciente, conservando su _id y su lastSyncedTimestamp.
        house.tipoFactura = syncCollection(house.tipoFactura, facturasEntrantes, syncedCount, "tipo", ["_id", "lastSyncedTimestamp"])
        // Actualizando las fechas de Sync
        house.lastSyncedTimestamp = new Date() // Ultima actualizacion de datos en BD - Es decir cuando se llegue hasta aqui
        user.lastSyncedTimestamp = lastSyncedTimestamp ? new Date(lastSyncedTimestamp) : null // Se supone que mongo podria parsear el String Formato Date ISO con el setter \(シ)/
        
        // La promesa de un save devolvera el modole actual
        // Es decir hago un user.save(), Para verificar que se guardo
        // Debo comparar user con user.save(): user === await user.save()
        // [Mas INFO Save()](https://mongoosejs.com/docs/api/model.html#Model.prototype.save())
        const savedHouse = await house.save()
        await user.save() 

        res.status(200).json({
            message: 'Sincronización de Facturas completada',
            syncedCount: syncedCount.value,
            ids: savedHouse.tipoFactura.map((factura) => [factura.tipo, factura._id]),
            lastSyncedTimestamp: {
                user: user.lastSyncedTimestamp,
                house: house.lastSyncedTimestamp
            }
        })

    } catch (err) {
        logger.error("sync/Facturas", "Fallo /Facturas, Error: ", err)
        return res.status(500).json({ message: 'Error en el Servidor' })
    }
})

// Ruta para guardar los Recibos (reciboFactura y reciboArriendo)
syncRouter.post('/Recibos', authToken, validateBody(recibosValidator), validateDoc, requireUpToDate, async (req: SyncRequest<{ recibos: Recibo[], tipo: "Arriendo" | "Facturas" }>, res: Response) => {
    logger.debug("sync/Recibos", `Entro a recibos, Tipo: ${req.body.tipo}`)
    try {
        const { recibos, tipo, lastSyncedTimestamp } = req.body
        const houseId = req.user?.houseId
        const userId = req.user?.userId
        const syncedCount = { value: 0 }

        // TODO: Migrarlo a un Middle que verifique el cuerpo de la Peticion (Request)
        // (2026-12-06) Resuelto: validateBody() en src/middleware/bodyValidation.ts, el body ya llega validado.

        if (!recibos || !Array.isArray(recibos)) {
            return res.status(400).json({
                message: "Verifique el cuerpo de la Peticion!, Faltan propiedades/Parametros!"
            })
        }

        // El tipo arma el nombre de la coleccion (recibos${tipo}), si no se valida
        // se podria escribir en un campo inventado como "recibosundefined".
        if (tipo !== "Facturas" && tipo !== "Arriendo") {
            return res.status(400).json({
                message: 'El campo tipo debe ser "Facturas" o "Arriendo".'
            })
        }

        if (!userId) {
            return res.status(401).json({ message: 'Usuario no autenticado.' })
        }
        
        if (!houseId) {
            return res.status(404).json({ message: 'No cuenta con una Casa registrada a su usuario, Porfavor registre una!' })
        }
        
        const user = await User.findById(userId).select("lastSyncedTimestamp")
        const house = await House.findById(houseId).select(`tipoFactura recibos${tipo} lastSyncedTimestamp`)

        logger.trace("sync/Recibos", "Casa Data: ", house, " Casa Facturas: ", house?.tipoFactura)
        
        if (!house) {
            return res.status(404).json({
                message: "La casa registrada en su usuario No se encuentra en la Base de Datos!."
            })
        } 
        
        if (!user) {
            return res.status(404).json({
                message: "Su informacion de usuario no se encuentra en la Base de Datos!."
            })
        }
        
        // Los recibos de Arriendo no pertenecen a ningun tipo de Factura, asi que solo
        // los recibos de Facturas necesitan buscar su tipoFactura (FacturaIndex queda en -1 para Arriendo).
        let FacturaIndex = -1
        let factura: (typeof house.tipoFactura)[number] | undefined = undefined
        if (tipo === "Facturas") {
            if (!house.tipoFactura) {
                return res.status(404).json({
                    message: "No hay ningun tipo de factura en la Base de Datos!."
                })
            }

            FacturaIndex = house.tipoFactura.findIndex(factura => factura._id.toString() === recibos[0]?.tipoFacturaId)
            logger.trace("sync/Recibos", "FacturaIndex: ", FacturaIndex)

            // Verificando que exista el tipo de factura en la lista de Facturas.
            factura = house.tipoFactura[FacturaIndex]
            if (!factura) {
                return res.status(400).json({
                    message: "No se encontro ese tipo de Factura en la Base de Datos!."
                })
            }
        }

        const TODAY = new Date() // En caso de que no halla timeStamp desde el cliente
        // El servidor como "Idicador de Verdad Absoluta" creara la fecha de Sync
        // En caso contrario se usara la fecha de el Cliente (Segundos de Diferencia)
        
        // ################## Esto me pone a pensar que como el server es el "Indicador de Verdad Absoluta"
        // El server siempre deberia ser el que crea la fecha de lastSyncTimestamp. (Esto confunde muchoo aaaaaaaaaaaa 😠)
        // (2026-12-06) Decidido: si, lo genera siempre el servidor. La fecha del cliente solo se
        // guarda en user.lastSyncedTimestamp.
        
        house[`recibos${tipo}`] = syncCollection(house[`recibos${tipo}`], recibos, syncedCount, "_id")

        // Esta modificacion en tipoFactura es condicional dependiendo del tipo declarado en la peticion,
        // Arriendo no tiene tipoFactura asociado (antes reventaba con FacturaIndex = -1).
        if (factura) {
            // factura.lastSyncedTimestamp =lastSyncedTimestamp === undefined ? TODAY : new Date(lastSyncedTimestamp)
            factura.lastSyncedTimestamp = TODAY
        }
        house.lastSyncedTimestamp = TODAY // Ultima actualizacion de datos en BD - Es decir cuando se llegue hasta aqui
        user.lastSyncedTimestamp = lastSyncedTimestamp ? new Date(lastSyncedTimestamp) : null

        await house.save()
        await user.save()

        res.status(200).json({
            message: `Sincronización de Recibos (${tipo}) completada`,
            syncedCount: syncedCount.value,
            // Todo id entrante queda representado en la BD tras el merge (nuevo, actualizado, o ya vigente)
            // El cliente puede usar esto para marcar esos recibos locales como 'synced'
            ids: recibos.map(recibo => recibo._id),
            lastSyncedTimestamp: {
                user: user.lastSyncedTimestamp,
                house: house.lastSyncedTimestamp
            }
        })

    } catch (err) {
        logger.error("sync/Recibos", "Fallo /Recibos, Error: ", err)
        return res.status(500).json({ message: 'Error en el Servidor.' })
    }
})

// Ruta para guardar o Actualizar la informacion de el Arriendo (fechaDePago, direccion, arrendatario)
syncRouter.post('/Arriendo', authToken, validateBody(arriendoValidator), validateDoc, requireUpToDate, async (req: SyncRequest<{ arriendo: Arriendo }>, res: Response) => {
    try {
        const { arriendo, lastSyncedTimestamp } = req.body
        const userId = req.user?.userId
        const houseId = req.user?.houseId
        const syncedCount = { value: 0 }

        logger.trace("sync/Arriendo", "Objeto arriendo en sync/Arriendo: ", arriendo)

        if (!arriendo) {
            return res.status(400).json({
                message: "Verifique el cuerpo de la Peticion!, Faltan propiedades/Parametros!"
            })
        }

        if (!userId) {
            return res.status(401).json({ message: 'Usuario no autenticado'})
        }

        const user = await User.findById(userId).select("lastSyncedTimestamp")
        const house = await House.findById(houseId).select("arriendo direccion lastSyncedTimestamp")

        if (!house) {
            return res.status(404).json({
                message: "La casa registrada en su usuario No se encuentra en la Base de Datos!."
            })
        } 
        
        if (!user) {
            return res.status(404).json({
                message: "Su informacion de usuario no se encuentra en la Base de Datos!."
            })
        }

        if (house.direccion.toLowerCase() !== arriendo.direccion.toLowerCase()) {
            return res.status(409).json({
                message: "Su dirección registrada no es la misma que la almacenada, Revise la direccion registrada!.",
                // realErrorCode: 409 Iba a usar un 400 pero meh // JAjaj conflicto entre Cliente - BD
            })
        }

        // user.Arriendo = user.Arriendo || {} // Aqui esta guardando en caso que no exista
        // house.arriendo = arriendo
        // (2026-12-06) El lastSyncedTimestamp del arriendo lo genera el servidor, no el cliente
        const TODAY = new Date()
        house.arriendo = { ...arriendo, lastSyncedTimestamp: TODAY }
        house.lastSyncedTimestamp = TODAY // Ultima actualizacion de datos en BD - Es decir cuando se llegue hasta aqui
        user.lastSyncedTimestamp = lastSyncedTimestamp ? new Date(lastSyncedTimestamp) : null
        
        logger.trace("sync/Arriendo", "Objeto house.arriendo pre-save: ", house.arriendo)

        await house.save()
        await user.save()

        // res.status(201).json({
        // (2026-12-06) 200 como el resto de rutas de sync: se actualiza el arriendo de la casa,
        // no se crea un recurso nuevo.
        res.status(200).json({
            message: 'Sincronización de Información de Arriendo completada',
            syncedCount: 1,
            id: house.arriendo._id,
            lastSyncedTimestamp: {
                user: user.lastSyncedTimestamp,
                house: house.lastSyncedTimestamp
            }
        })
    
    } catch (err) {
        logger.error("sync/Arriendo", "Fallo /Arriendo, Error: ", err)
        return res.status(500).json({ message: 'Error en el Servidor' })
    }
})

// ##################################################################################
// Rutas de descarga (PULL) — 2026-12-06, fase 3.5
// ##################################################################################
// Hasta ahora el cliente solo podia subir sus datos (POST); no habia forma de descargar lo
// que ya estaba en el servidor. Un cliente nuevo (por ejemplo el de un usuario que se acaba de
// registrar en una casa existente) o uno desactualizado descarga primero los datos de la casa
// y despues sube sus cambios.
//
// Un GET por coleccion, igual que el push. Todas devuelven lastSyncedTimestamp = la fecha de
// la ultima sincronizacion de la casa (igual que /last-sync), para que el cliente guarde
// "hasta aqui estoy al dia". Solo leen: no modifican ninguna fecha.

syncRouter.get('/Ahorros', authToken, validateQuery(ahorrosQueryValidator), validateDoc, async (req: DocRequest, res: Response) => {
    try {
        // Igual que en el POST: "casa" por defecto, "personal" para los ahorros del usuario
        const type = req.query.type === 'personal' ? 'personal' : 'casa'

        const house = await House.findById(req.user?.houseId).select(type === 'casa' ? 'ahorros lastSyncedTimestamp' : 'lastSyncedTimestamp')
        const user = type === 'personal' ? await User.findById(req.user?.userId).select('ahorros') : null

        if (!house || (type === 'personal' && !user)) {
            return res.status(404).json({ message: "No se encontraron los datos en la Base de Datos!." })
        }

        res.status(200).json({
            type,
            ahorros: type === 'personal' ? user!.ahorros : house.ahorros,
            lastSyncedTimestamp: house.lastSyncedTimestamp ?? null
        })
    } catch (err) {
        logger.error("sync/GET Ahorros", "Fallo GET /Ahorros, Error: ", err)
        res.status(500).json({ message: 'Error en el Servidor' })
    }
})

syncRouter.get('/Facturas', authToken, validateDoc, async (req: DocRequest, res: Response) => {
    try {
        const house = await House.findById(req.user?.houseId).select('tipoFactura lastSyncedTimestamp')

        if (!house) {
            return res.status(404).json({ message: "La casa registrada en su usuario No se encuentra en la Base de Datos!." })
        }

        // Incluye _id, timestamp y lastSyncedTimestamp de cada factura: con el _id el cliente
        // puede referenciarla en los recibos (y, en la fase 3.5 opcion 2, actualizarla)
        res.status(200).json({
            tipoFactura: house.tipoFactura,
            lastSyncedTimestamp: house.lastSyncedTimestamp ?? null
        })
    } catch (err) {
        logger.error("sync/GET Facturas", "Fallo GET /Facturas, Error: ", err)
        res.status(500).json({ message: 'Error en el Servidor' })
    }
})

syncRouter.get('/Recibos', authToken, validateQuery(recibosQueryValidator), validateDoc, async (req: DocRequest, res: Response) => {
    try {
        // Ya validado por recibosQueryValidator: "Facturas" o "Arriendo"
        const tipo = req.query.tipo as "Facturas" | "Arriendo"
        const house = await House.findById(req.user?.houseId).select(`recibos${tipo} lastSyncedTimestamp`)

        if (!house) {
            return res.status(404).json({ message: "La casa registrada en su usuario No se encuentra en la Base de Datos!." })
        }

        res.status(200).json({
            tipo,
            recibos: house[`recibos${tipo}`],
            lastSyncedTimestamp: house.lastSyncedTimestamp ?? null
        })
    } catch (err) {
        logger.error("sync/GET Recibos", "Fallo GET /Recibos, Error: ", err)
        res.status(500).json({ message: 'Error en el Servidor' })
    }
})

syncRouter.get('/Arriendo', authToken, validateDoc, async (req: DocRequest, res: Response) => {
    try {
        const house = await House.findById(req.user?.houseId).select('arriendo lastSyncedTimestamp')

        if (!house) {
            return res.status(404).json({ message: "La casa registrada en su usuario No se encuentra en la Base de Datos!." })
        }

        // null si la casa todavia no tiene arriendo registrado
        res.status(200).json({
            arriendo: house.arriendo ?? null,
            lastSyncedTimestamp: house.lastSyncedTimestamp ?? null
        })
    } catch (err) {
        logger.error("sync/GET Arriendo", "Fallo GET /Arriendo, Error: ", err)
        res.status(500).json({ message: 'Error en el Servidor' })
    }
})

// Export Nombrado
export { syncRouter }

export default syncRouter