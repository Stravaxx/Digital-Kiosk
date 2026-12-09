const test = require("node:test")
const assert = require("node:assert/strict")
const { getPrivateIpv4Origins } = require("../server-network.cjs")

test("packaged server trusts private IPv4 interface origins only", () => {
  const interfaces = {
    ethernet: [
      { address: "192.168.1.65", family: "IPv4", internal: false },
      { address: "8.8.8.8", family: "IPv4", internal: false },
      { address: "192.168.1.65", family: "IPv4", internal: false },
    ],
    wifi: [{ address: "10.0.0.42", family: 4, internal: false }],
    loopback: [{ address: "127.0.0.1", family: "IPv4", internal: true }],
    ipv6: [{ address: "fe80::1", family: "IPv6", internal: false }],
  }

  assert.deepEqual(getPrivateIpv4Origins(4173, interfaces), [
    "http://192.168.1.65:4173",
    "http://10.0.0.42:4173",
  ])
})

test("packaged server ignores invalid ports and public IPv4 interfaces", () => {
  assert.deepEqual(
    getPrivateIpv4Origins("not-a-port", {
      ethernet: [{ address: "192.168.1.65", family: "IPv4", internal: false }],
    }),
    [],
  )
  assert.deepEqual(
    getPrivateIpv4Origins(4173, {
      ethernet: [{ address: "172.32.0.1", family: "IPv4", internal: false }],
    }),
    [],
  )
})
