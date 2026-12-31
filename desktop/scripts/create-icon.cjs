const fs = require("fs");
const path = require("path");
const sharp = require(path.resolve(
  __dirname,
  "../../collector/node_modules/sharp"
));

async function createIcon() {
  const repositoryRoot = path.resolve(__dirname, "../..");
  const source = path.join(repositoryRoot, "desktop", "assets", "atlas-app-icon.svg");
  const outputDirectory = path.join(__dirname, "..", "assets");
  const output = path.join(outputDirectory, "atlas.ico");

  fs.mkdirSync(outputDirectory, { recursive: true });
  const png = await sharp(fs.readFileSync(source), { density: 384 })
    .resize(256, 256, {\n      fit: "contain",\n      background: { r: 0, g: 0, b: 0, alpha: 0 },\n    })
    .png()
    .toBuffer();

  // A Windows ICO directory containing one 256x256 PNG image.
  const header = Buffer.alloc(22);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // icon resource
  header.writeUInt16LE(1, 4); // one image
  header.writeUInt8(0, 6); // width 256
  header.writeUInt8(0, 7); // height 256
  header.writeUInt8(0, 8); // palette colors
  header.writeUInt8(0, 9); // reserved
  header.writeUInt16LE(1, 10); // color planes
  header.writeUInt16LE(32, 12); // bits per pixel
  header.writeUInt32LE(png.length, 14); // image size
  header.writeUInt32LE(22, 18); // image offset

  fs.writeFileSync(output, Buffer.concat([header, png]));
  console.log(`Created Atlas Windows icon: ${output}`);
}

createIcon().catch((error) => {
  console.error("Could not create the Atlas Windows icon:", error);
  process.exitCode = 1;
});
