import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { walletProto } from './vite.walletProto.js'

export default defineConfig({
    plugins: [react()],
    worker: { plugins: () => [walletProto()] },
    publicDir: false,
    build: { rollupOptions: { input: 'android-wallet.html' } },
})
