# Contributing

Thank you for helping improve Digital Kiosk.

## Before opening a pull request

- Search existing issues and pull requests before starting substantial work.
- For a large change, open an issue first to agree on scope.
- Keep each pull request focused and explain the user-visible impact.
- Include tests for changed behavior and document changes to user-facing
  configuration or workflows.
- Do not include credentials, private keys, production data, or generated
  build outputs.

## Local validation

Install the root dependencies with `npm ci --legacy-peer-deps`. Install the
Player dependencies from `clients/player` with `pnpm install --frozen-lockfile`.
Use the project versions of Node.js 22 or 24, pnpm 9, and Flutter 3.44.8.

Run the relevant checks before submitting:

```sh
npm run typecheck
npm test
npm run test:electron
npm run test:player:backend
npm run build
```

For Flutter changes, run `flutter pub get`, `flutter analyze`, and `flutter test`
from `clients/flutter-manager`. For Player changes, run the applicable
Capacitor sync/build or Electron package command for the target platform.

## License

By submitting a contribution, you agree that it may be distributed under the
project's [GNU AGPL v3 or later license](./LICENSE). Ensure that you have the
right to contribute the code and preserve third-party notices and licenses.
