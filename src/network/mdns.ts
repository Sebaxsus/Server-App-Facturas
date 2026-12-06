// (2026-12-06) Fase 5: anuncio del servidor en la red local con mDNS / DNS-SD (Bonjour).
//
// Para que el cliente encuentre el servidor sin escribir la IP:
//  - Servicio DNS-SD `_app-facturas._tcp.local` (tipo propio, no `_http._tcp`, para no mezclarse
//    con impresoras, routers, etc. que anuncian http). El cliente lo busca con
//    `bonjour.find({ type: 'app-facturas' })` y lee las IPs y el puerto del servicio.
//  - Nombre de host `<MDNS_NAME>.local` (default `app-facturas.local`): el mismo responder
//    contesta las consultas A de ese nombre, asi que en equipos con resolver mDNS (Windows 10+,
//    macOS, Linux con avahi) tambien funciona `http://app-facturas.local:3000` directamente.
//
// Limitaciones (ver Doc/CONTRATO_SERVIDOR.md, "Descubrimiento en la red local"):
//  - mDNS no cruza subredes/VLANs y algunos routers lo filtran: el cliente debe mantener una IP
//    manual como respaldo.
//  - Se anuncian las IPv4 de todas las interfaces no internas (incluidas las virtuales de
//    Hyper-V/WSL/VPN): el cliente debe probar cada una con GET /ping.
import { Bonjour, type Service } from 'bonjour-service'
import { logger } from '../utils/logger.js'
import { getLocalIPAddress } from '../utils/utils.js'

// Tipo de servicio DNS-SD: es parte del contrato con el cliente, no se configura por env
export const MDNS_SERVICE_TYPE = 'app-facturas'

interface OpcionesMdns {
    port: number,
    name: string,
}

// Configuracion del anuncio (separada para poder testearla sin abrir sockets)
export const mdnsServiceConfig = ({ port, name }: OpcionesMdns) => ({
    name,
    type: MDNS_SERVICE_TYPE,
    protocol: 'tcp' as const,
    port,
    host: `${name}.local`,
    // Solo IPv4: las IPv6 link-local (fe80::) obligan al cliente a manejar el scope de la
    // interfaz y no aportan nada en una red domestica
    disableIPv6: true,
    txt: {
        app: 'server-app-facturas',
        ping: '/ping',
    },
})

let bonjour: Bonjour | null = null
let service: Service | null = null

export const startMdns = (opciones: OpcionesMdns) => {
    if (bonjour) return service

    // Sin este callback, bonjour-service lanza la excepcion y tumba todo el servidor (p. ej. si
    // el puerto 5353 esta ocupado o la red no permite multicast). Sin mDNS el servidor sigue
    // sirviendo por IP.
    bonjour = new Bonjour({}, (err: unknown) => {
        logger.warn('mDNS', 'Error en el anuncio mDNS (el servidor sigue funcionando por IP): ', err)
    })

    const config = mdnsServiceConfig(opciones)
    service = bonjour.publish(config)
    service.on('up', () => {
        logger.info('mDNS', `Anunciado como _${MDNS_SERVICE_TYPE}._tcp.local ("${config.name}") en http://${config.host}:${config.port} (IP local: ${getLocalIPAddress()})`)
    })
    service.on('error', (err: unknown) => {
        logger.warn('mDNS', 'No se pudo anunciar el servicio: ', err)
    })
    return service
}

// Envia el "goodbye" para que los clientes olviden el servicio enseguida, y cierra el socket
export const stopMdns = () => new Promise<void>((resolve) => {
    if (!bonjour) return resolve()
    const actual = bonjour
    bonjour = null
    service = null
    // Si la red no responde, no bloquear el apagado
    const timeout = setTimeout(() => { actual.destroy(); resolve() }, 1000)
    actual.unpublishAll(() => {
        clearTimeout(timeout)
        actual.destroy()
        resolve()
    })
})
