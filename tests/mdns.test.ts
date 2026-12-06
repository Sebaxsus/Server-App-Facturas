// Fase 5 (2026-12-06): anuncio mDNS / DNS-SD del servidor en la red local.
import { afterEach, describe, expect, it } from 'vitest'
import { Bonjour, type Service } from 'bonjour-service'
import { MDNS_SERVICE_TYPE, mdnsServiceConfig, startMdns, stopMdns } from '../src/network/mdns.js'

describe('mdnsServiceConfig', () => {
    it('anuncia el tipo propio _app-facturas._tcp con host <nombre>.local y solo IPv4', () => {
        expect(mdnsServiceConfig({ port: 3000, name: 'app-facturas' })).toEqual({
            name: 'app-facturas',
            type: 'app-facturas',
            protocol: 'tcp',
            port: 3000,
            host: 'app-facturas.local',
            disableIPv6: true,
            txt: { app: 'server-app-facturas', ping: '/ping' },
        })
    })

    it('el tipo de servicio no cambia con MDNS_NAME (es parte del contrato con el cliente)', () => {
        expect(mdnsServiceConfig({ port: 3000, name: 'otro-nombre' }).type).toBe(MDNS_SERVICE_TYPE)
    })
})

// Prueba real con multicast: necesita una red que permita mDNS (puede fallar en algunas VPN o
// contenedores). Para saltarla: MDNS_TEST=false npm test
describe.skipIf(process.env.MDNS_TEST === 'false')('anuncio en la red', () => {
    let browser: Bonjour | null = null

    afterEach(async () => {
        browser?.destroy()
        browser = null
        await stopMdns()
    })

    it('un cliente con bonjour encuentra el servicio con su puerto, IPs y TXT', async () => {
        const name = `test-${process.pid}`
        startMdns({ port: 3999, name })

        browser = new Bonjour()
        const encontrado = await new Promise<Service>((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error('No se encontro el servicio por mDNS')), 8000)
            browser!.find({ type: MDNS_SERVICE_TYPE }, (service) => {
                if (service.name === name) {
                    clearTimeout(timeout)
                    resolve(service)
                }
            })
        })

        expect(encontrado).toMatchObject({
            port: 3999,
            host: `${name}.local`,
            txt: { app: 'server-app-facturas', ping: '/ping' },
        })
        expect(encontrado.addresses?.length).toBeGreaterThan(0)
        expect(encontrado.addresses!.every(ip => ip.includes('.'))).toBe(true) // solo IPv4
    }, 15000)

    it('startMdns dos veces no publica dos servicios', () => {
        const primero = startMdns({ port: 3999, name: `test-doble-${process.pid}` })
        const segundo = startMdns({ port: 3999, name: `test-doble-${process.pid}` })

        expect(segundo).toBe(primero)
    })
})
