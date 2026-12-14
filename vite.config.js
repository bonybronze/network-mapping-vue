import { configureSseProxy } from './src/dev/sseProxy.js'
import { fileURLToPath, URL } from 'node:url'
import fs from 'node:fs'
import path from 'node:path'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'
import tailwindcss from "@tailwindcss/vite";

// 证书路径（基于当前配置文件所在目录解析，避免相对路径受执行位置影响）
const keyPath = fileURLToPath(new URL('../ssl/key.pem', import.meta.url))
const certPath = fileURLToPath(new URL('../ssl/cert.pem', import.meta.url))
const hasSSL = fs.existsSync(keyPath) && fs.existsSync(certPath)

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    vue(),
    vueDevTools(),
    tailwindcss({
      config: './tailwindcss.config.js'
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    rolldownOptions: {
      input: {
        main: 'index.html',
        search: 'search.html',
        asset: 'asset.html',
        login: 'login.html'
      },
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'codemirror-core',
              priority: 2,
              test: /[\\/]node_modules[\\/](?:@codemirror[\\/](?:state|view)|@lezer[\\/]common|@marijn[\\/]find-cluster-break|crelt|style-mod|w3c-keyname)[\\/]/
            },
            {
              name: 'codemirror-language',
              priority: 1,
              test: /[\\/]node_modules[\\/](?:@codemirror|@lezer)[\\/]/
            }
          ]
        }
      }
    }
  },
  server: {
    https: hasSSL
      ? {
          key: fs.readFileSync(keyPath),
          cert: fs.readFileSync(certPath),
        }
      : undefined,
    proxy: {
      '/api': {
        configure: configureSseProxy,
        target: 'https://localhost:9999',
        changeOrigin: true,
        secure: false,
      },
      '/mail/report-images': {
        target: 'https://localhost:9999',
        changeOrigin: true,
        secure: false,
      },
      '/logout': {
        target: 'https://localhost:9999',
        changeOrigin: true,
        secure: false,
      }
    }
  }
})
