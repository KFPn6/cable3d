/* 座標抽出結果を saved/ に JSON 保存 */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "saved");

function ensureDir() {
  if (!fs.existsSync(ROOT)) fs.mkdirSync(ROOT, { recursive: true });
}

function safeId(id) {
  var s = String(id || "").trim();
  if (!/^[A-Za-z0-9._-]+$/.test(s)) return null;
  if (s.includes("..")) return null;
  return s;
}

function safePartSlug(part) {
  var s = String(part || "unknown").trim() || "unknown";
  s = s.replace(/[^\w.\-]+/g, "_").replace(/_+/g, "_").slice(0, 80);
  return s || "unknown";
}

function japanTimeISO(date) {
  var d = date || new Date();
  var parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  }).formatToParts(d);
  function pick(type) {
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].type === type) return parts[i].value;
    }
    return "00";
  }
  var ms = String(d.getMilliseconds()).padStart(3, "0");
  return pick("year") + "-" + pick("month") + "-" + pick("day") + "T" +
    pick("hour") + ":" + pick("minute") + ":" + pick("second") + "." + ms + "+09:00";
}

function stamp() {
  var iso = japanTimeISO(new Date());
  return iso.slice(0, 4) + iso.slice(5, 7) + iso.slice(8, 10) + "-" +
    iso.slice(11, 13) + iso.slice(14, 16) + iso.slice(17, 19);
}

function filePath(id) {
  var sid = safeId(id);
  if (!sid) return null;
  return path.join(ROOT, sid + ".json");
}

function listResults() {
  ensureDir();
  var files = fs.readdirSync(ROOT).filter(function (f) {
    return f.toLowerCase().endsWith(".json");
  });
  var items = [];
  files.forEach(function (f) {
    var id = f.replace(/\.json$/i, "");
    var full = path.join(ROOT, f);
    try {
      var raw = fs.readFileSync(full, "utf8");
      var data = JSON.parse(raw);
      var st = fs.statSync(full);
      items.push({
        id: id,
        part: data.part || "",
        bendRadius: data.bendRadius,
        pointCount: Array.isArray(data.points) ? data.points.length : 0,
        model: data.model || "",
        provider: data.provider || "",
        source: data.source || "",
        savedAt: data.savedAt || japanTimeISO(st.mtime),
        mtimeMs: st.mtimeMs
      });
    } catch (e) {
      items.push({
        id: id,
        part: "(読取失敗)",
        pointCount: 0,
        savedAt: "",
        mtimeMs: 0,
        error: e.message
      });
    }
  });
  items.sort(function (a, b) {
    var ta = Date.parse(a.savedAt) || a.mtimeMs || 0;
    var tb = Date.parse(b.savedAt) || b.mtimeMs || 0;
    return tb - ta; // 新しい保存が上
  });
  return items;
}

function getResult(id) {
  var fp = filePath(id);
  if (!fp) {
    var err = new Error("不正な id です");
    err.status = 400;
    throw err;
  }
  if (!fs.existsSync(fp)) {
    var err404 = new Error("結果が見つかりません: " + id);
    err404.status = 404;
    throw err404;
  }
  return JSON.parse(fs.readFileSync(fp, "utf8"));
}

function pruneOtherSavesForPart(part, keepId) {
  var partKey = String(part || "").trim();
  if (!partKey) return;
  var slug = safePartSlug(partKey);
  listResults().forEach(function (r) {
    if (!r || r.id === keepId) return;
    var samePart = String(r.part || "").trim() === partKey;
    var sameSlug = r.id === slug || String(r.id).indexOf(slug + "_") === 0;
    if (samePart || sameSlug) {
      try { deleteResult(r.id); } catch (e) { /* ignore */ }
    }
  });
}

function saveResult(payload) {
  ensureDir();
  var body = payload || {};
  var part = String(body.part || "").trim();
  var points = body.points;
  if (!Array.isArray(points) || points.length < 2) {
    var err = new Error("points が不足しています（2点以上）");
    err.status = 400;
    throw err;
  }
  // 品番単位で1件（再取得は上書き）。品番なしのみタイムスタンプ付与
  var id = safeId(body.id) || (part ? safePartSlug(part) : ("result_" + stamp()));
  pruneOtherSavesForPart(part, id);
  var record = {
    id: id,
    savedAt: japanTimeISO(new Date()),
    part: part,
    bendRadius: body.bendRadius != null ? Number(body.bendRadius) : null,
    nr: body.nr != null ? Number(body.nr) : null,
    dimensions: body.dimensions || null,
    points: points,
    warnings: body.warnings || [],
    model: body.model || "",
    provider: body.provider || "",
    source: body.source || "coords",
    note: body.note || ""
  };
  var fp = filePath(id);
  fs.writeFileSync(fp, JSON.stringify(record, null, 2), "utf8");
  return record;
}

function deleteResult(id) {
  var fp = filePath(id);
  if (!fp) {
    var err = new Error("不正な id です");
    err.status = 400;
    throw err;
  }
  if (!fs.existsSync(fp)) {
    var err404 = new Error("結果が見つかりません: " + id);
    err404.status = 404;
    throw err404;
  }
  fs.unlinkSync(fp);
  return { ok: true, id: id };
}

module.exports = {
  listResults: listResults,
  getResult: getResult,
  saveResult: saveResult,
  deleteResult: deleteResult,
  ROOT: ROOT
};
