import { defineConfig } from 'vitest/config'

export default defineConfig({
    test: {
        environment: 'node',
        include: ['tests/**/*.test.ts'],
        // Antes de cada archivo de test: variables de entorno de prueba y Mongo en memoria
        setupFiles: ['tests/setup.ts'],
        // Levantar mongod en memoria puede tardar la primera vez
        hookTimeout: 60_000,
        testTimeout: 15_000,
    },
})
