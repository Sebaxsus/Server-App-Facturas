import type { Request, Response, NextFunction } from "express"
import { logger } from "../utils/logger.js"

// Validacion del body de las rutas de /sync, ANTES de llegar al handler (2026-12-06, fase 3).
//
// Antes un campo faltante o con el tipo equivocado llegaba hasta el save() de Mongoose, que
// lanzaba un ValidationError y la ruta respondia 500. Ahora responde 400 con la lista de errores:
//   400 { message, errors: ["recibos[0].comprobanteId: es obligatorio si el estado es Pagado", ...] }
//
// Cada validador devuelve un arreglo de errores (vacio = body valido).
type BodyValidator = (body: Record<string, unknown>) => string[]

// Misma logica para el body (POST) y para los query params (GET), solo cambia de donde se lee
const validateFrom = (source: 'body' | 'query', validator: BodyValidator) => (req: Request, res: Response, next: NextFunction) => {
    const data = typeof req[source] === 'object' && req[source] !== null ? req[source] : {}
    const errors = validator(data)

    if (errors.length > 0) {
        logger.debug("validateRequest", `${req.method} ${req.originalUrl} rechazado: `, errors)
        return res.status(400).json({
            message: "Verifique el cuerpo de la Peticion!, Faltan propiedades/Parametros o son invalidos!",
            errors
        })
    }

    next()
}

export const validateBody = (validator: BodyValidator) => validateFrom('body', validator)
// (2026-12-06, fase 3.5) Para los parametros de las rutas GET de descarga (?type=, ?tipo=)
export const validateQuery = (validator: BodyValidator) => validateFrom('query', validator)

// ----------------- Helpers -----------------

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

const isNonEmptyString = (value: unknown): value is string =>
    typeof value === 'string' && value.trim() !== ''

const isValidDate = (value: unknown) =>
    typeof value === 'string' && !Number.isNaN(new Date(value).getTime())

// Acepta numeros y strings numericos ("50000"), igual que el cast de Mongoose
const isNumeric = (value: unknown) =>
    (typeof value === 'number' && Number.isFinite(value)) ||
    (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)))

// Revisa que cada campo de `fields` sea un string no vacio
const requireStrings = (item: Record<string, unknown>, fields: string[], path: string, errors: string[]) => {
    for (const field of fields) {
        if (!isNonEmptyString(item[field])) {
            errors.push(`${path}.${field}: es obligatorio y debe ser texto`)
        }
    }
}

// lastSyncedTimestamp es opcional, pero si viene tiene que ser una fecha valida (o null)
const checkLastSynced = (body: Record<string, unknown>, errors: string[]) => {
    const value = body.lastSyncedTimestamp
    if (value !== undefined && value !== null && !isValidDate(value)) {
        errors.push("lastSyncedTimestamp: debe ser una fecha valida (ISO)")
    }
}

// Revisa que `body[field]` sea un arreglo y valida cada elemento con `checkItem`
const checkArray = (
    body: Record<string, unknown>,
    field: string,
    errors: string[],
    checkItem: (item: Record<string, unknown>, path: string) => void,
) => {
    const list = body[field]
    if (!Array.isArray(list)) {
        errors.push(`${field}: es obligatorio y debe ser un arreglo`)
        return
    }
    list.forEach((item, i) => {
        const path = `${field}[${i}]`
        if (!isObject(item)) {
            errors.push(`${path}: debe ser un objeto`)
            return
        }
        checkItem(item, path)
    })
}

// ----------------- Validadores por ruta -----------------

export const ESTADOS_RECIBO = ['pagado', 'pendiente', 'por llegar'] as const
export const TIPOS_RECIBO = ['Facturas', 'Arriendo'] as const

export const ahorrosValidator: BodyValidator = (body) => {
    const errors: string[] = []
    if (body.type !== undefined && body.type !== 'personal' && body.type !== 'casa') {
        errors.push('type: debe ser "personal" o "casa"')
    }
    checkArray(body, 'ahorros', errors, (item, path) => {
        requireStrings(item, ['_id', 'movimiento', 'fecha', 'usuario', 'timestamp'], path, errors)
        if (!isNumeric(item.monto)) errors.push(`${path}.monto: es obligatorio y debe ser un numero`)
    })
    checkLastSynced(body, errors)
    return errors
}

export const facturasValidator: BodyValidator = (body) => {
    const errors: string[] = []
    checkArray(body, 'tipoFactura', errors, (item, path) => {
        requireStrings(item, ['tipo', 'empresa', 'paginaDePago', 'fechaDeLlegada'], path, errors)
        if (typeof item.bimestral !== 'boolean') errors.push(`${path}.bimestral: es obligatorio y debe ser true o false`)
        // (2026-12-06) _id opcional: sin _id es una factura nueva; con _id, una actualizacion
        // (el handler revisa que coincida con la del servidor, si no responde 409)
        if (item._id !== undefined && item._id !== null && typeof item._id !== 'string') {
            errors.push(`${path}._id: debe ser texto (el _id que devolvio el servidor) o no enviarse`)
        }
        // (2026-12-06) Sin timestamp no se puede decidir si la factura entrante es mas reciente
        if (!isValidDate(item.timestamp)) errors.push(`${path}.timestamp: es obligatorio y debe ser una fecha valida (ISO)`)
        // (2026-12-06) Fase 4: REFERENCIA (cuenta contrato) es opcional, pero si viene es texto
        if (item.REFERENCIA !== undefined && typeof item.REFERENCIA !== 'string') {
            errors.push(`${path}.REFERENCIA: debe ser texto (puede ir vacio)`)
        }
    })
    checkLastSynced(body, errors)
    return errors
}

export const recibosValidator: BodyValidator = (body) => {
    const errors: string[] = []
    if (!TIPOS_RECIBO.includes(body.tipo as typeof TIPOS_RECIBO[number])) {
        errors.push('tipo: debe ser "Facturas" o "Arriendo"')
    }
    checkArray(body, 'recibos', errors, (item, path) => {
        requireStrings(item, ['_id', 'tipoFacturaId', 'fechaDePago', 'timestamp'], path, errors)

        // estado es opcional (default 'Pendiente' en el schema), se compara sin mayusculas
        // porque el cliente usa tanto "Por llegar" como "Por Llegar"
        const estado = item.estado
        if (estado !== undefined && (typeof estado !== 'string' || !ESTADOS_RECIBO.includes(estado.toLowerCase() as typeof ESTADOS_RECIBO[number]))) {
            errors.push(`${path}.estado: debe ser "Pagado", "Pendiente" o "Por llegar"`)
        }

        // El comprobante solo es obligatorio si el recibo ya esta Pagado (misma regla que RecibosSchema)
        const pagado = typeof estado === 'string' && estado.toLowerCase() === 'pagado'
        if (pagado && !isNonEmptyString(item.comprobanteId)) {
            errors.push(`${path}.comprobanteId: es obligatorio si el estado es Pagado`)
        } else if (item.comprobanteId !== undefined && typeof item.comprobanteId !== 'string') {
            errors.push(`${path}.comprobanteId: debe ser texto`)
        }
    })

    // El handler busca la factura usando solo recibos[0].tipoFacturaId: todo el batch
    // tiene que pertenecer al mismo tipo de factura
    if (body.tipo === 'Facturas' && Array.isArray(body.recibos)) {
        const ids = new Set(body.recibos.map(recibo => isObject(recibo) ? recibo.tipoFacturaId : undefined))
        if (ids.size > 1) {
            errors.push('recibos: todos los recibos del batch deben tener el mismo tipoFacturaId')
        }
    }

    checkLastSynced(body, errors)
    return errors
}

// ----------------- Validadores de query (rutas GET de descarga) -----------------

// GET /sync/Ahorros?type=personal|casa (opcional, default "casa" como en el POST)
export const ahorrosQueryValidator: BodyValidator = (query) => {
    const errors: string[] = []
    if (query.type !== undefined && query.type !== 'personal' && query.type !== 'casa') {
        errors.push('type: debe ser "personal" o "casa"')
    }
    return errors
}

// GET /sync/Recibos?tipo=Facturas|Arriendo (obligatorio: son dos colecciones distintas)
export const recibosQueryValidator: BodyValidator = (query) => {
    const errors: string[] = []
    if (!TIPOS_RECIBO.includes(query.tipo as typeof TIPOS_RECIBO[number])) {
        errors.push('tipo: es obligatorio y debe ser "Facturas" o "Arriendo"')
    }
    return errors
}

export const arriendoValidator: BodyValidator = (body) => {
    const errors: string[] = []
    const arriendo = body.arriendo
    if (!isObject(arriendo)) {
        errors.push('arriendo: es obligatorio y debe ser un objeto')
    } else {
        requireStrings(arriendo, ['fechaDePago', 'direccion', 'arrendatario'], 'arriendo', errors)
        if (!isNumeric(arriendo.valor)) errors.push('arriendo.valor: es obligatorio y debe ser un numero')
    }
    checkLastSynced(body, errors)
    return errors
}
