/* 静的配信 + 図面画像 → 寸法抽出（OpenAI）+ 品番→座標 API */
const http = require("http");
const fs = require("fs");
const path = require("path");
const { buildOpenAIMessages } = require("./extractPrompt");
const DimensionsToCoords = require("./dimensionsToCoords");
const drawingDb = require("./drawingDb");
const resultsStore = require("./resultsStore");

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 8767;
const OPENAI_URL = "https://api.openai.com/v1/chat/completions";

function loadEnvFile() {
  var envPath = path.join(ROOT, ".env");
  if (!fs.existsSync(envPath)) return;
  var text = fs.readFileSync(envPath, "utf8");
  text.split(/\r?\n/).forEach(function (line) {
    var s = line.trim();
    if (!s || s.charAt(0) === "#") return;
    var i = s.indexOf("=");
    if (i < 0) return;
    var key = s.slice(0, i).trim();
    var val = s.slice(i + 1).trim();
    if ((val.charAt(0) === '"' && val.charAt(val.length - 1) === '"') ||
        (val.charAt(0) === "'" && val.charAt(val.length - 1) === "'")) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  });
}

loadEnvFile();

function resolveModel() {
  return process.env.OPENAI_MODEL || "gpt-6.1-terra";
}

var MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".pdf": "application/pdf"
};

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Expose-Headers": "X-Part,X-Media-Type,Content-Disposition"
  };
}

function send(res, status, body, headers) {
  var h = Object.assign({ "Cache-Control": "no-store" }, corsHeaders(), headers || {});
  res.writeHead(status, h);
  res.end(body);
}

function sendJson(res, status, obj) {
  send(res, status, JSON.stringify(obj), { "Content-Type": "application/json; charset=utf-8" });
}

function readBody(req) {
  return new Promise(function (resolve, reject) {
    var chunks = [];
    var size = 0;
    var limit = 40 * 1024 * 1024;
    req.on("data", function (c) {
      size += c.length;
      if (size > limit) {
        reject(new Error("request too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", function () { resolve(Buffer.concat(chunks)); });
    req.on("error", reject);
  });
}

function safePath(urlPath) {
  var rel = decodeURIComponent((urlPath || "/").split("?")[0]);
  if (rel === "/") rel = "/index.html";
  rel = rel.replace(/^\/+/, "");
  if (rel.includes("..")) return null;
  var full = path.normalize(path.join(ROOT, rel));
  if (!full.startsWith(ROOT)) return null;
  return full;
}

function parseQuery(url) {
  var q = {};
  var i = (url || "").indexOf("?");
  if (i < 0) return q;
  String(url.slice(i + 1)).split("&").forEach(function (pair) {
    if (!pair) return;
    var kv = pair.split("=");
    var key = decodeURIComponent(kv[0] || "");
    var val = decodeURIComponent((kv.slice(1).join("=") || "").replace(/\+/g, " "));
    q[key] = val;
  });
  return q;
}

function extractJson(text) {
  if (!text) throw new Error("empty model response");
  var trimmed = text.trim();
  if (trimmed.charAt(0) === "{") return JSON.parse(trimmed);
  var fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) return JSON.parse(fence[1].trim());
  var start = trimmed.indexOf("{");
  var end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
  throw new Error("JSON を解析できません");
}

function requireImages(images) {
  if (!images || !images.length) {
    var err = new Error("画像がありません");
    err.status = 400;
    throw err;
  }
}

function messageText(message) {
  if (!message) return "";
  var content = message.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map(function (part) {
    if (typeof part === "string") return part;
    return part.text || "";
  }).join("");
}

async function callOpenAI(images, partHint) {
  var key = process.env.OPENAI_API_KEY;
  if (!key) {
    var err = new Error("OPENAI_API_KEY が未設定です。.env を確認してください。");
    err.status = 503;
    throw err;
  }
  requireImages(images);

  var model = resolveModel();
  var payload = {
    model: model,
    max_completion_tokens: 8192,
    reasoning_effort: "medium",
    response_format: { type: "json_object" },
    messages: buildOpenAIMessages(images, partHint)
  };

  var res = await fetch(OPENAI_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + key
    },
    body: JSON.stringify(payload)
  });

  var raw = await res.text();
  var data;
  try { data = JSON.parse(raw); } catch (e) {
    throw new Error("OpenAI 応答が JSON ではありません: " + raw.slice(0, 200));
  }
  if (!res.ok) {
    var msg = (data.error && data.error.message) || raw.slice(0, 300);
    var err3 = new Error(msg);
    err3.status = res.status;
    throw err3;
  }

  var choice = (data.choices && data.choices[0]) || {};
  var message = choice.message || {};
  if (message.refusal) throw new Error("OpenAI が拒否しました: " + message.refusal);
  var text = messageText(message);
  if (!text) throw new Error("OpenAI 応答が空です");
  return {
    dimensions: extractJson(text),
    model: data.model || model,
    provider: "openai",
    usage: data.usage || null
  };
}

async function callExtract(images, partHint) {
  return callOpenAI(images, partHint);
}

function applyPartHint(dimensions, partHint) {
  var dim = dimensions || {};
  var hint = String(partHint || "").trim();
  if (!hint) return dim;
  var got = String(dim.part || "").trim();
  var hintU = hint.toUpperCase();
  var gotU = got.toUpperCase();
  // 候補と無関係な番号を拾った／空のときはマスタ候補を採用
  if (!got) {
    dim.part = hint;
    dim.partEvidence = (dim.partEvidence ? dim.partEvidence + " / " : "") + "候補品番を採用";
  } else if (gotU.indexOf(hintU) < 0 && hintU.indexOf(gotU) < 0) {
    dim.part = hint;
    dim.partEvidence = (dim.partEvidence ? dim.partEvidence + " / " : "") +
      "候補品番を優先（抽出値: " + got + "）";
  }
  return dim;
}

async function handleExtract(req, res) {
  try {
    var buf = await readBody(req);
    var body = JSON.parse(buf.toString("utf8") || "{}");
    var images = (body.images || []).map(function (img) {
      return {
        mediaType: img.mediaType || img.media_type || "image/png",
        data: String(img.data || "").replace(/^data:[^;]+;base64,/, "")
      };
    }).filter(function (img) { return img.data; });
    var partHint = String(body.partHint || body.part || "").trim();

    var result = await callExtract(images, partHint);
    if (partHint && result.dimensions) {
      result.dimensions = applyPartHint(result.dimensions, partHint);
    }
    sendJson(res, 200, result);
  } catch (e) {
    sendJson(res, e.status || 500, { error: e.message || String(e) });
  }
}

async function handleParts(req, res) {
  try {
    var q = parseQuery(req.url);
    var parts = await drawingDb.searchParts(q.q || "", q.limit);
    sendJson(res, 200, { parts: parts });
  } catch (e) {
    sendJson(res, e.status || 500, { error: e.message || String(e) });
  }
}

async function handleDrawing(req, res) {
  try {
    var q = parseQuery(req.url);
    var drawing = await drawingDb.getDrawing(q.part || "");
    send(res, 200, drawing.data, {
      "Content-Type": drawing.mediaType || "application/octet-stream",
      "Content-Disposition": 'inline; filename="' + (drawing.part || "drawing") + '"',
      "X-Part": drawing.part || "",
      "X-Media-Type": drawing.mediaType || ""
    });
  } catch (e) {
    sendJson(res, e.status || 500, { error: e.message || String(e) });
  }
}

async function handleCoordsFromPart(req, res) {
  try {
    var buf = await readBody(req);
    var body = JSON.parse(buf.toString("utf8") || "{}");
    var part = String(body.part || body.partNumber || "").trim();
    if (!part) {
      var err = new Error("part が必要です");
      err.status = 400;
      throw err;
    }

    var drawing = await drawingDb.getDrawing(part);
    if (!drawingDb.isRasterMedia(drawing.mediaType)) {
      var errFmt = new Error(
        "ラスタ画像のみ対応です（現在: " + drawing.mediaType + "）。PDF 等は未対応。"
      );
      errFmt.status = 415;
      throw errFmt;
    }

    var partHint = drawing.part || part;
    var extract = await callExtract([{
      mediaType: drawing.mediaType,
      data: drawing.data.toString("base64")
    }], partHint);

    var dimensions = applyPartHint(extract.dimensions || {}, partHint);
    // 保存・表示の品番はマスタ候補を正とする（図番の一部でもキーと一致させる）
    dimensions.part = partHint;
    var converted = DimensionsToCoords.toCoords(dimensions);
    var points = DimensionsToCoords.pointsToArrays(converted);

    var result = {
      part: partHint,
      bendRadius: converted.bendRadius,
      nr: converted.nr,
      dimensions: dimensions,
      points: points,
      warnings: converted.warnings || [],
      model: extract.model,
      provider: extract.provider,
      usage: extract.usage
    };

    // 自動保存（失敗しても抽出結果は返す）
    try {
      if (points.length >= 2) {
        var savePart = drawing.part || part;
        var saved = resultsStore.saveResult({
          id: savePart,
          part: savePart,
          bendRadius: result.bendRadius,
          nr: result.nr,
          dimensions: dimensions,
          points: points,
          warnings: result.warnings,
          model: result.model,
          provider: result.provider,
          source: "coords-from-part"
        });
        result.savedId = saved.id;
        result.savedAt = saved.savedAt;
      }
    } catch (saveErr) {
      result.saveError = saveErr.message || String(saveErr);
    }

    sendJson(res, 200, result);
  } catch (e) {
    sendJson(res, e.status || 500, { error: e.message || String(e) });
  }
}

async function handleResultsList(req, res) {
  try {
    sendJson(res, 200, { results: resultsStore.listResults() });
  } catch (e) {
    sendJson(res, e.status || 500, { error: e.message || String(e) });
  }
}

async function handleResultGet(req, res, id) {
  try {
    sendJson(res, 200, resultsStore.getResult(id));
  } catch (e) {
    sendJson(res, e.status || 500, { error: e.message || String(e) });
  }
}

async function handleResultSave(req, res) {
  try {
    var buf = await readBody(req);
    var body = JSON.parse(buf.toString("utf8") || "{}");
    var saved = resultsStore.saveResult(body);
    sendJson(res, 200, saved);
  } catch (e) {
    sendJson(res, e.status || 500, { error: e.message || String(e) });
  }
}

async function handleResultDelete(req, res, id) {
  try {
    sendJson(res, 200, resultsStore.deleteResult(id));
  } catch (e) {
    sendJson(res, e.status || 500, { error: e.message || String(e) });
  }
}

function serveStatic(req, res) {
  var file = safePath(req.url);
  if (!file) return send(res, 400, "bad path");
  fs.readFile(file, function (err, data) {
    if (err) return send(res, 404, "not found");
    var ext = path.extname(file).toLowerCase();
    send(res, 200, data, { "Content-Type": MIME[ext] || "application/octet-stream" });
  });
}

function hasExtractKey() {
  return Boolean(process.env.OPENAI_API_KEY);
}

var server = http.createServer(function (req, res) {
  var pathname = req.url.split("?")[0];
  if (req.method === "OPTIONS") {
    return send(res, 204, "");
  }
  if (req.method === "POST" && pathname === "/api/extract") {
    return handleExtract(req, res);
  }
  if (req.method === "POST" && pathname === "/api/coords-from-part") {
    return handleCoordsFromPart(req, res);
  }
  if (req.method === "GET" && pathname === "/api/results") {
    return handleResultsList(req, res);
  }
  if (req.method === "POST" && pathname === "/api/results") {
    return handleResultSave(req, res);
  }
  if (req.method === "GET" && pathname.indexOf("/api/results/") === 0) {
    return handleResultGet(req, res, decodeURIComponent(pathname.slice("/api/results/".length)));
  }
  if (req.method === "DELETE" && pathname.indexOf("/api/results/") === 0) {
    return handleResultDelete(req, res, decodeURIComponent(pathname.slice("/api/results/".length)));
  }
  if (req.method === "GET" && pathname === "/api/parts") {
    return handleParts(req, res);
  }
  if (req.method === "GET" && pathname === "/api/drawing") {
    return handleDrawing(req, res);
  }
  if (req.method === "GET" && pathname === "/api/health") {
    return sendJson(res, 200, {
      ok: true,
      provider: "openai",
      model: resolveModel(),
      hasKey: hasExtractKey(),
      hasOpenaiKey: Boolean(process.env.OPENAI_API_KEY),
      runtime: drawingDb.isIbmI() ? "ibmi" : "windows",
      hasOdbc: drawingDb.isIbmI() || Boolean(process.env.IBMI_ODBC),
      lib: process.env.IBMI_LIB || "WAKDLIB"
    });
  }
  if (req.method === "GET") return serveStatic(req, res);
  send(res, 405, "method not allowed");
});

server.listen(PORT, function () {
  var m = resolveModel();
  console.log("cable3d http://localhost:" + PORT + "/");
  console.log("extract provider=openai model=" + m + " key=" + (hasExtractKey() ? "set" : "missing"));
  console.log(
    "odbc=" + (drawingDb.isIbmI() ? "*LOCAL" : (process.env.IBMI_ODBC ? "set" : "missing")) +
    " lib=" + (process.env.IBMI_LIB || "WAKDLIB")
  );
});
