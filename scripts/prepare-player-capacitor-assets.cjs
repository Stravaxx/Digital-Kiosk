const fs = require("node:fs")
const path = require("node:path")
const sharp = require(
  require.resolve("sharp", {
    paths: [path.resolve(__dirname, "../clients/player")],
  }),
)

const projectRoot = path.resolve(__dirname, "..")
const source = path.join(projectRoot, "public/branding/kiosk-icon.png")
const faviconSource = path.join(projectRoot, "public/branding/kiosk-icon.svg")
const playerRoot = path.join(projectRoot, "clients/player")

if (!fs.existsSync(source) || !fs.existsSync(faviconSource)) {
  throw new Error(
    `Player branding assets are missing under ${path.dirname(source)}`,
  )
}

const faviconDestination = path.join(playerRoot, "public/favicon.svg")
fs.copyFileSync(faviconSource, faviconDestination)

const appleIconSet = path.join(
  playerRoot,
  "ios/App/App/Assets.xcassets/AppIcon.appiconset",
)
const androidResources = path.join(playerRoot, "android/app/src/main/res")
const background = "#0D1C33"

async function renderIcon(destination, size) {
  fs.mkdirSync(path.dirname(destination), { recursive: true })
  await sharp(source)
    .resize(size, size, { fit: "contain", background })
    .flatten({ background })
    .png()
    .toFile(destination)
}

async function generateAppleIcons() {
  const images = []
  const legacyIcon = path.join(appleIconSet, "AppIcon-512@2x.png")
  if (fs.existsSync(legacyIcon)) fs.unlinkSync(legacyIcon)
  const entries = [
    ["iphone", "20", 2],
    ["iphone", "20", 3],
    ["iphone", "29", 2],
    ["iphone", "29", 3],
    ["iphone", "40", 2],
    ["iphone", "40", 3],
    ["iphone", "60", 2],
    ["iphone", "60", 3],
    ["ipad", "20", 1],
    ["ipad", "20", 2],
    ["ipad", "29", 1],
    ["ipad", "29", 2],
    ["ipad", "40", 1],
    ["ipad", "40", 2],
    ["ipad", "76", 1],
    ["ipad", "76", 2],
    ["ipad", "83.5", 2],
    ["ios-marketing", "1024", 1],
  ]

  for (const [idiom, pointSize, scale] of entries) {
    const filename = `icon-${pointSize.replace(".", "-")}pt-${scale}x.png`
    await renderIcon(
      path.join(appleIconSet, filename),
      Math.round(Number(pointSize) * scale),
    )
    images.push({
      filename,
      idiom,
      scale: `${scale}x`,
      size: `${pointSize}x${pointSize}`,
    })
  }

  fs.mkdirSync(appleIconSet, { recursive: true })
  fs.writeFileSync(
    path.join(appleIconSet, "Contents.json"),
    `${JSON.stringify({ images, info: { author: "xcode", version: 1 } }, null, 2)}\n`,
  )
}

async function generateAndroidIcons() {
  const densities = [
    ["mdpi", 48],
    ["hdpi", 72],
    ["xhdpi", 96],
    ["xxhdpi", 144],
    ["xxxhdpi", 192],
  ]

  for (const [density, size] of densities) {
    const directory = path.join(androidResources, `mipmap-${density}`)
    await renderIcon(path.join(directory, "ic_launcher.png"), size)
    await renderIcon(path.join(directory, "ic_launcher_round.png"), size)
  }
}

async function main() {
  console.log(`Prepared Player favicon from ${faviconSource}`)
  if (fs.existsSync(path.dirname(appleIconSet))) {
    await generateAppleIcons()
    console.log(`Generated iOS app icons in ${appleIconSet}`)
  }
  if (fs.existsSync(androidResources)) {
    await generateAndroidIcons()
    console.log(`Generated Android launcher icons in ${androidResources}`)
  }
}

main().catch((error) => {
  console.error("Could not prepare Player branding assets:", error)
  process.exitCode = 1
})
