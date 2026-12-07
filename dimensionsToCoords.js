/* 寸法JSON（人が確認した経路）→ 直線交点座標。
   始点 (0,0,0)。各区間は axis+length、または dx/dy/dz。
   reference:true の区間は座標に含めない。 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.DimensionsToCoords = factory();
})(typeof self !== "undefined" ? self : this, function () {
  var AXIS = {
    "+X": { dx: 1, dy: 0, dz: 0 },
    "-X": { dx: -1, dy: 0, dz: 0 },
    "+Y": { dx: 0, dy: 1, dz: 0 },
    "-Y": { dx: 0, dy: -1, dz: 0 },
    "+Z": { dx: 0, dy: 0, dz: 1 },
    "-Z": { dx: 0, dy: 0, dz: -1 },
    X: { dx: 1, dy: 0, dz: 0 },
    Y: { dx: 0, dy: 1, dz: 0 },
    Z: { dx: 0, dy: 0, dz: 1 }
  };

  function num(v, fallback) {
    if (v === null || v === undefined || v === "") return fallback;
    var n = Number(v);
    return isFinite(n) ? n : fallback;
  }

  function round3(n) {
    return Math.round(n * 1000) / 1000;
  }

  function parseAxis(axis) {
    if (!axis) return null;
    var key = String(axis).trim().toUpperCase();
    if (AXIS[key]) return AXIS[key];
    if (key.charAt(0) !== "+" && key.charAt(0) !== "-") {
      var signed = "+" + key;
      if (AXIS[signed]) return AXIS[signed];
    }
    return null;
  }

  function segmentDelta(seg) {
    if (!seg || seg.reference) return null;
    if (seg.skip) return null;

    var hasDx = seg.dx !== undefined && seg.dx !== null && seg.dx !== "";
    var hasDy = seg.dy !== undefined && seg.dy !== null && seg.dy !== "";
    var hasDz = seg.dz !== undefined && seg.dz !== null && seg.dz !== "";
    if (hasDx || hasDy || hasDz) {
      return {
        dx: num(seg.dx, 0),
        dy: num(seg.dy, 0),
        dz: num(seg.dz, 0)
      };
    }

    var axis = parseAxis(seg.axis || seg.direction);
    var length = num(seg.length, NaN);
    if (!axis || !isFinite(length)) return null;
    return {
      dx: axis.dx * length,
      dy: axis.dy * length,
      dz: axis.dz * length
    };
  }

  function normalizeInput(raw) {
    var data = raw || {};
    var part = data.part || data.part_no || "";
    var bendRadius = num(data.bendRadius != null ? data.bendRadius : data.bend_radius, 0);
    var nr = num(data.nr != null ? data.nr : bendRadius, bendRadius);
    var segments = data.segments || data.legs || [];
    return {
      part: String(part || ""),
      bendRadius: bendRadius,
      nr: nr,
      segments: Array.isArray(segments) ? segments : [],
      notes: data.notes || ""
    };
  }

  function toCoords(raw) {
    var input = normalizeInput(raw);
    var warnings = [];
    var points = [{ x: 0, y: 0, z: 0, r: input.bendRadius }];
    var x = 0;
    var y = 0;
    var z = 0;
    var used = 0;

    for (var i = 0; i < input.segments.length; i++) {
      var seg = input.segments[i];
      if (seg && seg.reference) continue;
      var d = segmentDelta(seg);
      if (!d) {
        if (seg && !seg.reference) {
          warnings.push("区間 " + (i + 1) + " を解釈できません（axis+length か dx/dy/dz が必要）");
        }
        continue;
      }
      if (Math.abs(d.dx) < 1e-12 && Math.abs(d.dy) < 1e-12 && Math.abs(d.dz) < 1e-12) {
        warnings.push("区間 " + (i + 1) + " の移動量が 0 です");
        continue;
      }
      x = round3(x + d.dx);
      y = round3(y + d.dy);
      z = round3(z + d.dz);
      points.push({ x: x, y: y, z: z, r: input.bendRadius });
      used++;
    }

    if (used === 0) warnings.push("有効な区間がありません");
    if (points.length < 2) warnings.push("交点は2点以上必要です");

    return {
      part: input.part,
      bendRadius: input.bendRadius,
      nr: input.nr,
      points: points,
      warnings: warnings,
      segmentCount: used
    };
  }

  function pointsToArrays(result) {
    return (result.points || []).map(function (p) {
      return [p.x, p.y, p.z, p.r];
    });
  }

  return {
    toCoords: toCoords,
    pointsToArrays: pointsToArrays,
    normalizeInput: normalizeInput,
    segmentDelta: segmentDelta
  };
});
