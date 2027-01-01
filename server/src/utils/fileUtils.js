const fs = require("fs").promises;
const path = require("path");
const { config } = require("../config");

async function readImageAsBase64(relativePath) {
  const fullPath = path.join(config.paths.baseDir, relativePath);
  try {
    const imageBuffer = await fs.readFile(fullPath);
    return imageBuffer.toString("base64");
  } catch (error) {
    console.error(`Error reading image ${fullPath}:`, error.message);
    return null;
  }
}

//  T-819: written beside the file, then renamed over it, so a stop in the middle leaves the old file and never half of a
//  new one. An unreadable file is read as empty at the next start: notes lost, or the turn count, and CAP with it.
let writes = 0;
async function writeFileWhole(filePath, text) {
  const tmp = `${filePath}.${process.pid}.${++writes}.tmp`;
  try {
    await fs.writeFile(tmp, text);
    await fs.rename(tmp, filePath);
  } catch (error) {
    await fs.unlink(tmp).catch(() => {});
    throw error;
  }
}

module.exports = { readImageAsBase64, writeFileWhole };

