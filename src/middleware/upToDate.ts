import type { Response, NextFunction } from "express"
import type { DocRequest } from "../interfaces/authInterface.js"
import { House } from "../schemas/Mongo/House.js"
import { logger } from "../utils/logger.js"

// Rechazar clientes desactualizados — 2026-12-06, fase 3.5 opcion 3.
//
// El cliente manda en el body de cada POST de /sync su `lastSyncedTimestamp`: su fecha global
// de "ultima vez que sincronice con el servidor" (en el cliente vive al nivel mas alto de
// LocalFiles.json, y es lo que el servidor guarda en user.lastSyncedTimestamp). Despues de cada
// sincronizacion el cliente la reemplaza por la fecha de la casa que devuelve el servidor
// (lastSyncedTimestamp.house en los POST, lastSyncedTimestamp en los GET).
//
// Si esa fecha es anterior a house.lastSyncedTimestamp, alguien mas cambio datos de la casa
// despues de la ultima vez que este cliente sincronizo: no se aplica el push y se responde 409
// con un codigo fijo que el cliente usa como hook para descargar (GET /sync/...) y reintentar.
//
// Casos:
//   - La casa nunca se sincronizo (house.lastSyncedTimestamp null) -> pasa.
//   - El cliente no manda fecha (o null) y la casa ya tiene datos -> 409: es un cliente que
//     nunca descargo, por ejemplo el de un usuario nuevo de la casa.
//   - Fecha del cliente >= fecha de la casa -> pasa.
export const CLIENTE_DESACTUALIZADO = "CLIENTE_DESACTUALIZADO"

export const requireUpToDate = async (req: DocRequest, res: Response, next: NextFunction) => {
    const house = await House.findById(req.user?.houseId).select("lastSyncedTimestamp")
    const houseTimestamp = house?.lastSyncedTimestamp ? new Date(house.lastSyncedTimestamp as Date) : null

    // Casa sin sincronizaciones previas: no hay nada que el cliente se pueda haber perdido
    if (!houseTimestamp) return next()

    const clientValue = req.body?.lastSyncedTimestamp
    const clientTimestamp = clientValue ? new Date(clientValue) : null

    if (!clientTimestamp || clientTimestamp < houseTimestamp) {
        logger.debug("requireUpToDate", `Cliente desactualizado: cliente=${clientValue ?? null} casa=${houseTimestamp.toISOString()}`)
        return res.status(409).json({
            message: "Hay cambios en el servidor que este cliente no tiene. Descargue los datos (GET /sync/...) y vuelva a intentar.",
            code: CLIENTE_DESACTUALIZADO,
            lastSyncedTimestamp: houseTimestamp
        })
    }

    next()
}
