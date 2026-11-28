import { createApp } from 'vue'
import App from './views/App.vue'
import './assets/main.css'
import 'leaflet/dist/leaflet.css'

createApp(App).mount('#app')

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // La app sigue disponible sin registro offline si el navegador bloquea el SW.
    })
  })
}