import { defineConfig } from 'vitepress';

export default defineConfig({
  title: 'Digital Kiosk Docs',
  description: 'Documentation fonctionnelle, technique et Windows packaging pour Digital Kiosk',
  base: '/docs/',
  outDir: '../public/docs',
  srcExclude: ['security-audit/**', 'architecture/**'],
  head: [
    ['link', { rel: 'icon', href: '/branding/kiosk-icon.svg' }]
  ],
  locales: {
    root: {
      label: 'Français',
      lang: 'fr-FR',
      title: 'Documentation Digital Kiosk',
      description: 'Documentation fonctionnelle, technique et packaging Windows pour Digital Kiosk'
    },
    en: {
      label: 'English',
      lang: 'en-US',
      title: 'Digital Kiosk Documentation',
      description: 'Functional, technical, and Windows packaging documentation for Digital Kiosk',
      themeConfig: {
        nav: [
          { text: 'Home', link: '/en/' },
          { text: 'Guide', link: '/en/guide/overview' },
          { text: 'Product overview', link: '/en/guide/product-overview' },
          { text: 'User manual', link: '/en/guide/user-manual' },
          { text: 'Developer guide', link: '/en/guide/developer-handbook' },
          { text: 'API reference', link: '/en/reference/api' }
        ],
        sidebar: [
          {
            text: 'Getting started',
            items: [
              { text: 'Home', link: '/en/' },
              { text: 'Overview', link: '/en/guide/overview' },
              { text: 'Product overview', link: '/en/guide/product-overview' },
              { text: 'Installation', link: '/en/guide/installation' },
              { text: 'User manual', link: '/en/guide/user-manual' },
              { text: 'Page index', link: '/en/guide/manual/' }
            ]
          },
          {
            text: 'Operator manual',
            items: [
              { text: 'Dashboard', link: '/en/guide/manual/dashboard' },
              { text: 'Screens', link: '/en/guide/manual/screens' },
              { text: 'Rooms', link: '/en/guide/manual/rooms' },
              { text: 'Media', link: '/en/guide/manual/assets' },
              { text: 'Playlists', link: '/en/guide/manual/playlists' },
              { text: 'Calendar', link: '/en/guide/manual/calendar' },
              { text: 'Announcements', link: '/en/guide/manual/announcements' },
              { text: 'Layouts', link: '/en/guide/manual/layouts' },
              { text: 'Templates', link: '/en/guide/manual/templates' },
              { text: 'Alerts', link: '/en/guide/manual/alerts' },
              { text: 'Logs', link: '/en/guide/manual/logs' },
              { text: 'Settings', link: '/en/guide/manual/settings' },
              { text: 'Storage', link: '/en/guide/manual/storage' },
              { text: 'Fleet', link: '/en/guide/manual/fleet' },
              { text: 'Operations', link: '/en/guide/manual/ops' },
              { text: 'Player', link: '/en/guide/manual/player' },
              { text: 'Updates', link: '/en/guide/manual/updater' },
              { text: 'Validation checklist', link: '/en/guide/manual/manual-validation-checklist' },
              { text: 'Player pairing', link: '/en/guide/player-pairing' }
            ]
          },
          {
            text: 'Administration and technical',
            items: [
              { text: 'Authentication', link: '/en/guide/authentication' },
              { text: 'OIDC configuration', link: '/en/guide/oidc-configuration' },
              { text: 'Operations', link: '/en/guide/operations' },
              { text: 'Troubleshooting', link: '/en/guide/troubleshooting' },
              { text: 'Deployment', link: '/en/guide/deployment' },
              { text: 'Run modes', link: '/en/guide/run-modes' },
              { text: 'Developer handbook', link: '/en/guide/developer-handbook' },
              { text: 'Player runtimes', link: '/en/guide/player-runtime' },
              { text: 'Mobile app', link: '/en/guide/mobile-app' },
              { text: 'Compatibility', link: '/en/guide/compatibility' },
              { text: 'Operational metrics', link: '/en/guide/operational-metrics' }
            ]
          },
          {
            text: 'Reference',
            items: [
              { text: 'Full V2 API', link: '/en/reference/api' }
            ]
          }
        ]
      }
    }
  },
  ignoreDeadLinks: [
    '/docs/api/index.html'
  ],
  themeConfig: {
    i18nRouting: false,
    langMenuLabel: 'Change documentation language',
    nav: [
      { text: 'Accueil', link: '/' },
      { text: 'Guide', link: '/guide/overview' },
      { text: 'Manuel utilisateur', link: '/guide/user-manual' },
      { text: 'Guide développeur', link: '/guide/developer-handbook' },
      { text: 'API', link: '/reference/api' }
    ],
    sidebar: [
      {
        text: 'Démarrage',
        items: [
          { text: 'Accueil', link: '/' },
          { text: 'Vue d’ensemble', link: '/guide/overview' },
          { text: 'Installation', link: '/guide/installation' },
          { text: 'Mode dev/prod (tout-en-un)', link: '/guide/run-modes' },
          { text: 'Guide développeur complet', link: '/guide/developer-handbook' },
          { text: 'Addons recommandés', link: '/guide/addons-recommandes' }
        ]
      },
      {
        text: 'Système',
        items: [
          { text: 'Manuel utilisateur (hub)', link: '/guide/user-manual' },
          { text: 'Index des pages et outils', link: '/guide/manual/' },
          { text: 'Dashboard', link: '/guide/manual/dashboard' },
          { text: 'Screens', link: '/guide/manual/screens' },
          { text: 'Rooms', link: '/guide/manual/rooms' },
          { text: 'Playlists', link: '/guide/manual/playlists' },
          { text: 'Assets', link: '/guide/manual/assets' },
          { text: 'Calendar', link: '/guide/manual/calendar' },
          { text: 'Layouts', link: '/guide/manual/layouts' },
          { text: 'Templates', link: '/guide/manual/templates' },
          { text: 'Storage', link: '/guide/manual/storage' },
          { text: 'Logs', link: '/guide/manual/logs' },
          { text: 'Fleet', link: '/guide/manual/fleet' },
          { text: 'Alerts', link: '/guide/manual/alerts' },
          { text: 'Ops', link: '/guide/manual/ops' },
          { text: 'Settings', link: '/guide/manual/settings' },
          { text: 'Player', link: '/guide/manual/player' },
          { text: 'Updater', link: '/guide/manual/updater' },
          { text: 'Checklist de validation manuelle', link: '/guide/manual/manual-validation-checklist' },
          { text: 'Configuration OIDC', link: '/guide/oidc-configuration' },
          { text: 'À propos', link: '/guide/manual/about' },
          { text: 'Types de configuration', link: '/guide/manual/configuration-types' },
          { text: 'Authentification', link: '/guide/authentication' },
          { text: 'Player & Pairing PIN', link: '/guide/player-pairing' },
          { text: 'Déploiement', link: '/guide/deployment' },
          { text: 'Exploitation', link: '/guide/operations' },
          { text: 'Dépannage', link: '/guide/troubleshooting' }
        ]
      },
      {
        text: 'Référence',
        items: [
          { text: 'API & Endpoints (complet)', link: '/reference/api' }
        ]
      }
    ],
    socialLinks: [
      { icon: 'github', link: 'https://github.com/Stravaxx/Digital-Kiosk' }
    ]
  }
});
