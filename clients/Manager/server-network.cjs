function isPrivateIpv4(address) {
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
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 169 && second === 254)
  )
}

function getPrivateIpv4Origins(port, interfaces) {
  const parsedPort = Number(port)
  if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
    return []
  }

  const origins = new Set()
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries || []) {
      if (
        entry.internal ||
        !["IPv4", 4].includes(entry.family) ||
        !isPrivateIpv4(entry.address)
      ) {
        continue
      }
      origins.add(`http://${entry.address}:${parsedPort}`)
    }
  }
  return [...origins]
}

module.exports = { getPrivateIpv4Origins }
