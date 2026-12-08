/// <reference types="vite/client" />

interface Window {
  desktopApi?: {
    getBootstrapSecret?: () => Promise<string | null>
  }
}
