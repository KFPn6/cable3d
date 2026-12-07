/* fixtures の寸法JSON → 座標が正解と一致するか確認する */
const fs = require("fs");
const path = require("path");
const { toCoords, pointsToArrays } = require("./dimensionsToCoords");

const fixturesDir = path.join(__dirname, "fixtures");
const names = ["02YE104-00", "02YE324-00"];
var failed = 0;

function nearly(a, b, eps) {
  return Math.abs(a - b) <= (eps || 0.001);
}

names.forEach(function (name) {
  var dim = JSON.parse(fs.readFileSync(path.join(fixturesDir, name + ".dimensions.json"), "utf8"));
  var expected = JSON.parse(fs.readFileSync(path.join(fixturesDir, name + ".coords.json"), "utf8"));
  var got = toCoords(dim);
  var pts = pointsToArrays(got);
  var ok = true;
  if (got.part !== expected.part) {
    console.error(name + ": part mismatch", got.part, expected.part);
    ok = false;
  }
  if (pts.length !== expected.points.length) {
    console.error(name + ": point count", pts.length, "!=", expected.points.length);
    ok = false;
  } else {
    for (var i = 0; i < pts.length; i++) {
      for (var j = 0; j < 4; j++) {
        if (!nearly(pts[i][j], expected.points[i][j])) {
          console.error(name + ": point " + (i + 1) + " mismatch", pts[i], expected.points[i]);
          ok = false;
          break;
        }
      }
    }
  }
  if (got.warnings.length) console.log(name + " warnings:", got.warnings.join("; "));
  if (ok) console.log("OK " + name + " (" + pts.length + " points)");
  else failed++;
});

if (failed) {
  console.error("FAILED " + failed);
  process.exit(1);
}
console.log("all fixtures passed");
