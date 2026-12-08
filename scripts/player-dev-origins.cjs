const { networkInterfaces } = require("node:os")

function isLanIpv4(address) {
  const octets = address.split(".").map(Number)
  if (
    octets.length !== 4 ||
    octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)
  ) {
    return false
  }

  const [first, second] = octets
  return (
    first === 10 ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 169 && second === 254)
  )
}

function getPlayerDevAllowedOrigins({
  environment = process.env,
  interfaces = networkInterfaces(),
  webPort = environment.PORT || "8443",
  backendPort = Number(environment.PLAYER_BACKEND_PORT || 4175),
} = {}) {
  const configuredOrigins = environment.PLAYER_BACKEND_ALLOWED_ORIGINS
  const webOrigins = configuredOrigins
    ? configuredOrigins.split(",")
    : [
        `http://127.0.0.1:${webPort}`,
        `http://localhost:${webPort}`,
        ...Object.values(interfaces)
          .flatMap((addresses) => addresses || [])
          .filter(
            (address) =>
              address.family === "IPv4" &&
              !address.internal &&
              isLanIpv4(address.address),
          )
          .map((address) => `http://${address.address}:${webPort}`),
      ]

  return [
    ...new Set([
      ...webOrigins.map((origin) => origin.trim()).filter(Boolean),
      `http://127.0.0.1:${backendPort}`,
      `http://localhost:${backendPort}`,
    ]),
  ].join(",")
}

module.exports = { getPlayerDevAllowedOrigins }
