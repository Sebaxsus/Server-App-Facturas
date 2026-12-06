export interface MovimientoAhorro {
    _id: string, // Se crea en el Cliente
    movimiento: string,
    fecha: string,
    monto: number,
    usuario: string, // Id del usuario que lo creo
    timestamp: string,
    // syncStatus?: 'pending' | 'synced', Este campo DEBE ser solo de el Cliente 
    // para verificar si tiene Datos por sincronizar
}
// el Signo de Interrogacion al final de syncStatus '?'
// Indica que ese Atributo / Parametro es opcional

export interface Recibo {
    _id: string, // Se crea en el Cliente
    tipoFacturaId: string,
    fechaDePago: string,
    // Id de referencia al File guardado via POST /cdn. Obligatorio solo si estado es "Pagado"
    comprobanteId?: string,
    timestamp: string,
    // estado:  "Pagado" | "Pendiente",
    estado:  "Pagado" | "Pendiente" | "Por llegar", // (2026-12-06) mismos estados que el cliente
    // syncStatus?: 'pending' | 'synced', Este campo DEBE ser solo de el Cliente 
    // para verificar si tiene Datos por sincronizar
}

export interface TipoFactura {
    _id: string, // Se crea en mongo
    tipo: string,
    empresa: string,
    paginaDePago: string,
    fechaDeLlegada: string,
    bimestral: boolean,
    // (2026-12-06) Fecha ISO de la ultima modificacion en el cliente (null en facturas viejas)
    timestamp: string | null,
    // (2026-12-06) Numero de referencia / cuenta contrato ("" si el cliente no lo conoce)
    REFERENCIA?: string,
    lastSyncedTimestamp: String | Date | null, // Cadena de caracterser con Formato Date ISO
}

export interface Arriendo {
    _id: string, // Se crea en mongo
    fechaDePago: string,
    direccion: string,
    arrendatario: string,
    valor: number,
    lastSyncedTimestamp: String | Date | null, // Cadena de caracterser con Formato Date ISO
}

export interface UserData {
    lastSyncedTimestamp: String | Date | null,
}

export interface HouseData {
    lastSyncedTimestamp: String | Date | null,
}

/* 
    Esta es una solucion para el problema que genera
    la comunicacion entre el Cliente y Servidor usando
    Objetos como JSON en el cual no existe el Tipo Date,

    Por ende al usar la Interfaz con el Tipo String a un
    Esquema el cual debe tener un Tipo Date genera errores
    de tipos.

    Para solucionar esto encontre dos opciones:
        1. Separar las interfaces entre la que recibo
        Data Transfer Object (DTO) y la que Persisto,
        Con este tendria que agruegar la logica de Parseo/Conversion
        de Tipo String a Date

        2. Usar un **set** (setter), De esta manera Mongoose
        se encargara de convertir los String Formato Date ISO
        a un Date.
*/
export interface UserDataDTO {
    ahorros: MovimientoAhorro[],
    facturas: TipoFactura[],
    arriendo: Arriendo,
    lastSyncedTimestamp: string,
}

// export interface UserData {
//     Ahorros: MovimientoAhorro[]
//     Facturas: Factura[]
//     Arriendo: Arriendo
//     lastSyncedTimestamp: string
// }