// /cdn (2026-12-06): gateway hacia el servicio interno de archivos (src/fileServer/), que usa
// multer. Se agrego al actualizar multer 2.0.2 -> 2.5.0 por npm audit, para comprobar que la
// subida y descarga siguen funcionando. El servicio interno escucha en FILE_SERVER_PORT=4199
// (ver tests/setup.ts) y guarda en ./uploads; los archivos creados se borran al terminar.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { api, bearer, registrar, DIRECCION } from './helpers.js'
import { startFileServer } from '../src/fileServer/fileServer.js'
import { File } from '../src/schemas/Mongo/File.js'

const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads')
const creados: string[] = []

// Un PNG minimo (1x1) basta: el servicio solo mira el mimetype y el tamano
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')

const subir = (token: string, contenido: Buffer, nombre: string, contentType: string) =>
    api().post('/cdn').set(bearer(token)).attach('file', contenido, { filename: nombre, contentType })

beforeAll(async () => {
    startFileServer()
    // Esperar a que el servicio interno este escuchando
    for (let i = 0; i < 50; i++) {
        try {
            await fetch('http://127.0.0.1:4199/retrieve/no-existe')
            return
        } catch {
            await new Promise(r => setTimeout(r, 100))
        }
    }
    throw new Error('El servicio interno de archivos no arranco')
})

afterAll(() => {
    for (const id of creados) fs.rmSync(path.join(UPLOAD_DIR, id), { force: true })
})

describe('POST /cdn y GET /cdn/:id', () => {
    it('sube un archivo, guarda su metadata y lo descarga con su content-type', async () => {
        const { token } = await registrar()

        const res = await subir(token, PNG, 'comprobante.png', 'image/png')
        expect(res.status).toBe(201)
        expect(res.body).toEqual({ id: expect.any(String), url: `/cdn/${res.body.id}` })
        creados.push(res.body.id)

        const meta = await File.findById(res.body.id)
        expect(meta).toMatchObject({ mimetype: 'image/png', originalName: 'comprobante.png', size: PNG.length })

        const descarga = await api().get(res.body.url).set(bearer(token)).buffer(true).parse((r, cb) => {
            const chunks: Buffer[] = []
            r.on('data', (c: Buffer) => chunks.push(c))
            r.on('end', () => cb(null, Buffer.concat(chunks)))
        })
        expect(descarga.status).toBe(200)
        expect(descarga.headers['content-type']).toBe('image/png')
        expect(Buffer.compare(descarga.body, PNG)).toBe(0)
    })

    it('rechaza tipos de archivo no permitidos con 400', async () => {
        const { token } = await registrar()
        const res = await subir(token, Buffer.from('hola'), 'nota.txt', 'text/plain')

        expect(res.status).toBe(400)
    })

    it('un usuario de otra casa no puede descargar el archivo (403)', async () => {
        const { token } = await registrar('sebas', DIRECCION)
        const { token: vecino } = await registrar('vecino', 'otra direccion')

        const { body } = await subir(token, PNG, 'comprobante.png', 'image/png')
        creados.push(body.id)

        expect((await api().get(body.url).set(bearer(vecino))).status).toBe(403)
    })

    it('exige token', async () => {
        expect((await api().post('/cdn')).status).toBe(400)
        expect((await api().get('/cdn/cualquiera')).status).toBe(400)
    })

    it('GET de un id que no existe responde 404', async () => {
        const { token } = await registrar()
        expect((await api().get('/cdn/no-existe').set(bearer(token))).status).toBe(404)
    })
})
