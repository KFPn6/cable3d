/* IBM i JYDWMP00 から図面メタ／BLOB を読む（透かしなし） */
const fs = require("fs");
const odbc = require("odbc");

const HBCD_LEN = 52;
const DEFAULT_LIMIT = 40;
const MAX_FIELD_LEN = 2097152;

var poolPromise = null;

function isIbmI() {
  // Node 24 は os400。古い Node は aix なので、/QSYS.LIB の有無で判定する。
  return process.platform === "os400" || fs.existsSync("/QSYS.LIB");
}

function connStr() {
  // IBM i 上では rpm の ibm-iaccess が作る *LOCAL を使う。
  // UserID=*CURRENT なので、起動したユーザーの権限で接続し、パスワードファイルは要らない。
  if (isIbmI()) return "DSN=*LOCAL";

  var s = process.env.IBMI_ODBC || "";
  if (!s) {
    var err = new Error("IBMI_ODBC が未設定です。.env を確認してください。");
    err.status = 503;
    throw err;
  }
  // Windows の IBM i Access ODBC は既定バッファが小さく BLOB で CWB0111 になる
  if (!/Max Field Length=/i.test(s)) {
    s += (s.slice(-1) === ";" ? "" : ";") + "Max Field Length=" + MAX_FIELD_LEN;
  }
  return s;
}

function libName() {
  return String(process.env.IBMI_LIB || "WAKDLIB").replace(/[^A-Za-z0-9_]/g, "") || "WAKDLIB";
}

function tableRef() {
  return libName() + ".JYDWMP00";
}

function trimStr(v) {
  return v == null ? "" : String(v).replace(/\0/g, "").trim();
}

function odbcMessage(e) {
  var base = (e && e.message) || String(e || "ODBC error");
  var details = e && e.odbcErrors;
  if (!details || !details.length) return base;
  var extra = details.map(function (d) {
    return (d && d.message) || "";
  }).filter(Boolean).join(" / ");
  return extra ? (base + " — " + extra) : base;
}

async function getPool() {
  if (!poolPromise) {
    poolPromise = odbc.pool(connStr()).catch(function (e) {
      poolPromise = null;
      var err = new Error(odbcMessage(e));
      err.status = 500;
      throw err;
    });
  }
  return poolPromise;
}

function bufferFromBlob(value) {
  if (value == null) return null;
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof ArrayBuffer) return Buffer.from(value);
  if (ArrayBuffer.isView(value)) {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  }
  if (typeof value === "string") {
    if (/^[A-Za-z0-9+/=\r\n]+$/.test(value) && value.length > 64 && value.length % 4 === 0) {
      try {
        return Buffer.from(value, "base64");
      } catch (e) { /* fall through */ }
    }
    return Buffer.from(value, "binary");
  }
  if (typeof value === "object" && value.type === "Buffer" && Array.isArray(value.data)) {
    return Buffer.from(value.data);
  }
  // node-odbc が ArrayBuffer を空オブジェクトっぽく見せる場合
  if (typeof value === "object" && value.byteLength > 0) {
    try {
      return Buffer.from(value);
    } catch (e) { /* ignore */ }
  }
  return null;
}

function detectMediaType(buf, wmfifm) {
  var fmt = trimStr(wmfifm).toLowerCase();
  if (fmt.indexOf("png") >= 0) return "image/png";
  if (fmt.indexOf("jpeg") >= 0 || fmt.indexOf("jpg") >= 0) return "image/jpeg";
  if (fmt.indexOf("gif") >= 0) return "image/gif";
  if (fmt.indexOf("webp") >= 0) return "image/webp";
  if (fmt.indexOf("pdf") >= 0) return "application/pdf";
  if (fmt.indexOf("image/") === 0) return fmt;

  if (!buf || buf.length < 4) return "application/octet-stream";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf[0] === 0xff && buf[1] === 0xd8) return "image/jpeg";
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return "image/gif";
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) return "image/webp";
  if (buf.slice(0, 4).toString("ascii") === "%PDF") return "application/pdf";
  return "application/octet-stream";
}

function isRasterMedia(mediaType) {
  return (
    mediaType === "image/png" ||
    mediaType === "image/jpeg" ||
    mediaType === "image/gif" ||
    mediaType === "image/webp"
  );
}

async function searchParts(q, limit) {
  var query = trimStr(q);
  if (!query) {
    var err = new Error("検索文字列 q が空です");
    err.status = 400;
    throw err;
  }
  var lim = Math.min(Math.max(Number(limit) || DEFAULT_LIMIT, 1), 100);
  var pool = await getPool();
  var sql =
    "SELECT TRIM(WMHBCD) AS WMHBCD, TRIM(WMFINM) AS WMFINM, TRIM(WMFIFM) AS WMFIFM, " +
    "WMFISZ, WMFICD, WMFIUD, TRIM(WMEDIT) AS WMEDIT " +
    "FROM " + tableRef() + " " +
    "WHERE WMDFLG <> 'D' AND UPPER(TRIM(WMHBCD)) LIKE ? " +
    "ORDER BY WMHBCD " +
    "FETCH FIRST " + lim + " ROWS ONLY";
  var pattern = "%" + query.toUpperCase() + "%";
  var rows;
  try {
    rows = await pool.query(sql, [pattern]);
  } catch (e) {
    var errQ = new Error(odbcMessage(e));
    errQ.status = 500;
    throw errQ;
  }
  return (rows || []).map(function (r) {
    return {
      part: trimStr(r.WMHBCD),
      fileName: trimStr(r.WMFINM),
      format: trimStr(r.WMFIFM),
      size: r.WMFISZ != null ? Number(r.WMFISZ) : null,
      created: r.WMFICD != null ? String(r.WMFICD) : "",
      updated: r.WMFIUD != null ? String(r.WMFIUD) : "",
      edit: trimStr(r.WMEDIT)
    };
  }).filter(function (r) { return r.part; });
}

async function getDrawing(part) {
  var hbcd = trimStr(part);
  if (!hbcd) {
    var err = new Error("品番 part が空です");
    err.status = 400;
    throw err;
  }
  var pool = await getPool();
  // TRIM 比較のみ（固定長パディング付き = は BLOB 取得時にパラメータ長エラーになりやすい）
  var sql =
    "SELECT TRIM(WMHBCD) AS WMHBCD, TRIM(WMFINM) AS WMFINM, TRIM(WMFIFM) AS WMFIFM, " +
    "WMFISZ, WMFIDT " +
    "FROM " + tableRef() + " " +
    "WHERE WMDFLG <> 'D' AND TRIM(WMHBCD) = ? " +
    "FETCH FIRST 1 ROWS ONLY";
  var rows;
  try {
    rows = await pool.query(sql, [hbcd]);
  } catch (e) {
    var errSql = new Error(odbcMessage(e));
    errSql.status = 500;
    throw errSql;
  }
  if (!rows || !rows.length) {
    var err404 = new Error("図面が見つかりません: " + hbcd);
    err404.status = 404;
    throw err404;
  }
  var row = rows[0];
  var buf = bufferFromBlob(row.WMFIDT);
  if (!buf || !buf.length) {
    var errEmpty = new Error(
      "図面データが空です: " + hbcd +
      " (WMFISZ=" + row.WMFISZ + ", type=" + (row.WMFIDT && row.WMFIDT.constructor && row.WMFIDT.constructor.name) + ")"
    );
    errEmpty.status = 404;
    throw errEmpty;
  }
  var mediaType = detectMediaType(buf, row.WMFIFM);
  return {
    part: trimStr(row.WMHBCD) || hbcd,
    fileName: trimStr(row.WMFINM),
    format: trimStr(row.WMFIFM),
    size: row.WMFISZ != null ? Number(row.WMFISZ) : buf.length,
    mediaType: mediaType,
    data: buf
  };
}

module.exports = {
  searchParts: searchParts,
  getDrawing: getDrawing,
  detectMediaType: detectMediaType,
  isRasterMedia: isRasterMedia,
  isIbmI: isIbmI,
  HBCD_LEN: HBCD_LEN
};
