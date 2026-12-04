// Optional raster export of the generated SVG. Requires the sharp package.
const path = require("node:path");
const sharp = require("sharp");

const outputDir = process.argv[2] || path.join(__dirname, "..", "docs", "assets");
sharp(path.join(outputDir, "demo.svg"), { density: 96 })
  .png({ compressionLevel: 9, palette: true, quality: 95, dither: 0 })
  .toFile(path.join(outputDir, "demo.png"))
  .then(() => process.stdout.write("Wrote demo.png\n"))
  .catch((error) => {
    process.stderr.write(error.message + "\n");
    process.exitCode = 1;
  });
