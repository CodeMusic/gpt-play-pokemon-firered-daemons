#!/usr/bin/env node
//  T-819: read a file all the while another process saves it. What a reader sees is what a kill at that moment would leave, so
//  every read must be whole. The old way, in place, is tried too and must fail, or the test proves nothing.
//  Run: node server/tools/wholefiletest.js (about ten seconds)
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

if (process.argv[2] === "write") {
    const { writeFileWhole } = require("../src/utils/fileUtils");
    const write = process.argv[4] === "inplace" ? fs.promises.writeFile : writeFileWhole;
    (async () => { for (let n = 0; ; n++) await write(process.argv[3], JSON.stringify({ n, notes: "x".repeat(3000000) })); })();
} else {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wholefile-"));
    const watch = (how) => new Promise((done) => {
        const file = path.join(dir, how);
        const child = spawn(process.execPath, [__filename, "write", file, how], { stdio: ["ignore", "ignore", "inherit"] });
        let reads = 0, broken = 0, since = 0;
        const look = () => {
            if (fs.existsSync(file)) {
                since = since || Date.now();
                reads++;
                try { JSON.parse(fs.readFileSync(file, "utf8")); } catch { broken++; }
            }
            if (since && Date.now() - since > 3000) { child.kill("SIGKILL"); child.on("exit", () => done({ reads, broken })); } else setImmediate(look);
        };
        look();
    });
    (async () => {
        const [inplace, whole] = await Promise.all([watch("inplace"), watch("whole")]);
        fs.rmSync(dir, { recursive: true, force: true });
        console.log(`in place: ${inplace.broken} of ${inplace.reads} reads broken; whole: ${whole.broken} of ${whole.reads}`);
        assert(inplace.broken > 0 && whole.reads > 50, "this proved nothing: run it again");
        assert.strictEqual(whole.broken, 0);
    })();
}
