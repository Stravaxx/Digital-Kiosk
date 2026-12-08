# Deployment

The V2 server is Fastify with TypeORM, and the administration panel is React +
Vite. The standalone Player has browser, Electron, and Capacitor runtimes.

Before deployment:

- configure `PORT`, database/storage paths, and secrets;
- run migrations and verify readiness;
- build the panel/server and, if needed, Player;
- create a database backup;
- verify HTTPS/proxy cookie and CORS behavior;
- test login, pairing, heartbeat, and media blob access.

Electron shell packaging is platform-specific. Legacy Express/Electron V1
workflows are not the active V2 API contract.

## Official website on Cloudflare Pages

After authenticating with `npx wrangler login`, run:

```bash
npm run website:deploy
```

This builds the documentation and website, then deploys the `digital-kiosk`
Pages project to its production `main` branch. The custom hostname
`digital-kiosk.datacores.org` must be associated with the Pages project and
have a DNS CNAME record named `digital-kiosk` pointing to
`digital-kiosk.pages.dev`. Once DNS has propagated and the TLS certificate is
active, the site is available directly at the custom hostname. Canonical URLs
and the sitemap are generated for that hostname.
