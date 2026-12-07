/* 245.bas の直線交点（座標型 T=0）と同じ中心線計算。
   接線長 EST、円周 EN、全長 ZN は program.txt 2000-2360 の式。
   曲げ角は隣り合う直線のなす角（KAK(I,12)）。 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CableBend = factory();
})(typeof self !== "undefined" ? self : this, function () {
  var RAD2DEG = 180 / Math.PI;

  function sub(a, b) {
    return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
  }
  function add(a, b) {
    return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
  }
  function mul(a, s) {
    return { x: a.x * s, y: a.y * s, z: a.z * s };
  }
  function dot(a, b) {
    return a.x * b.x + a.y * b.y + a.z * b.z;
  }
  function cross(a, b) {
    return {
      x: a.y * b.z - a.z * b.y,
      y: a.z * b.x - a.x * b.z,
      z: a.x * b.y - a.y * b.x,
    };
  }
  function len(a) {
    return Math.hypot(a.x, a.y, a.z);
  }
  function norm(a) {
    var l = len(a);
    if (l < 1e-12) return { x: 0, y: 0, z: 0 };
    return mul(a, 1 / l);
  }
  function clamp(v, a, b) {
    return Math.max(a, Math.min(b, v));
  }

  function radiusAt(points, i, nr, useDrawingRadius) {
    if (!useDrawingRadius) return nr;
    var ri = Number(points[i].r);
    if (ri) return ri;
    var drawing = Number(points[i].drawingR);
    if (drawing) return drawing;
    return nr;
  }

  /* 頂点 i の曲げ。戻るのは角度（ラジアン）、入出方向、接線点、円中心。 */
  function bendAt(points, i, radius) {
    var u = norm(sub(points[i], points[i - 1]));
    var v = norm(sub(points[i + 1], points[i]));
    var c = clamp(dot(u, v), -1, 1);
    var phi = Math.acos(c);
    if (phi < 1e-4 || radius <= 0) {
      return { phi: phi < 1e-4 ? 0 : phi, u: u, v: v, setback: 0, tIn: points[i], tOut: points[i], center: null, axis: null };
    }
    var axis = norm(cross(u, v));
    if (len(axis) < 1e-8) {
      return { phi: phi, u: u, v: v, setback: Infinity, tIn: null, tOut: null, center: null, axis: null };
    }
    var setback = radius * Math.tan(phi / 2);
    var tIn = sub(points[i], mul(u, setback));
    var tOut = add(points[i], mul(v, setback));
    var toward = norm(cross(axis, u));
    var center = add(tIn, mul(toward, radius));
    return { phi: phi, u: u, v: v, setback: setback, tIn: tIn, tOut: tOut, center: center, axis: axis, start: sub(tIn, center) };
  }

  function sampleArc(bend, radius) {
    var pts = [];
    var steps = Math.max(6, Math.ceil((bend.phi * RAD2DEG) / 4));
    var axis = bend.axis;
    var start = bend.start;
    for (var s = 0; s <= steps; s++) {
      var a = (bend.phi * s) / steps;
      var p = add(
        bend.center,
        add(mul(start, Math.cos(a)), mul(cross(axis, start), Math.sin(a)))
      );
      pts.push(p);
    }
    return pts;
  }

  /* 4000行の Y/X・Z/X・Z/Y と、5000行先頭の符号補正。度は印刷と同じ 57.296 倍。 */
  function segmentAngles(dx, dy, dz) {
    var x = dx;
    var y = dy;
    var z = dz;
    var right = Math.PI / 2;
    var kak1;
    var kak2;
    var kak3;
    if (Math.abs(x) < 0.001) x = 0;
    if (x === 0) {
      if (Math.abs(y) < 0.0001) y = 0;
      kak1 = y === 0 ? 0 : (y > 0 ? right : -right);
    } else {
      kak1 = Math.atan(y / x);
    }
    if (Math.abs(x) < 0.001) x = 0;
    if (x === 0) {
      if (Math.abs(z) < 0.0001) z = 0;
      kak2 = z === 0 ? 0 : (z > 0 ? right : -right);
    } else {
      kak2 = Math.atan(z / x);
    }
    if (Math.abs(y) < 0.001) y = 0;
    if (y === 0) {
      if (Math.abs(z) < 0.0001) z = 0;
      kak3 = z === 0 ? 0 : (z > 0 ? right : -right);
    } else {
      kak3 = Math.atan(z / y);
    }
    if (x < 0) {
      kak1 = kak1 <= 0 ? Math.PI + kak1 : -Math.PI + kak1;
      kak2 = kak2 <= 0 ? Math.PI + kak2 : -Math.PI + kak2;
    }
    if (y < 0) {
      kak3 = kak3 <= 0 ? Math.PI + kak3 : -Math.PI + kak3;
    }
    var deg = 57.296;
    return { yx: kak1 * deg, zx: kak2 * deg, zy: kak3 * deg };
  }

  function signedAngle(a, b, axis) {
    if (len(a) < 1e-8 || len(b) < 1e-8 || len(axis) < 1e-8) return 0;
    return Math.atan2(dot(cross(a, b), axis), dot(a, b));
  }

  function compute(input) {
    var points = input.points.map(function (p) {
      return { x: Number(p.x) || 0, y: Number(p.y) || 0, z: Number(p.z) || 0, r: Number(p.r) || 0 };
    });
    var nr = Number(input.nr);
    if (!isFinite(nr)) nr = 0;
    var drawingR = Number(input.drawingR);
    if (!isFinite(drawingR)) drawingR = nr;
    var useDrawingRadius = !!input.useDrawingRadius;
    var warnings = [];
    var n = points.length;
    if (n < 2) {
      return { rows: [], total: 0, path: [], markers: points, warnings: ["座標は2点以上必要です。"] };
    }

    var bend = new Array(n);
    var rad = new Array(n).fill(0);
    for (var i = 0; i < n; i++) bend[i] = null;
    for (i = 1; i <= n - 2; i++) {
      rad[i] = radiusAt(points, i, nr, useDrawingRadius);
      bend[i] = bendAt(points, i, rad[i]);
      if (bend[i].setback === Infinity) {
        warnings.push("点 " + (i + 1) + " の曲げが180度で、円弧を置けません。");
      }
    }

    var binormal = new Array(n);
    for (i = 1; i <= n - 2; i++) {
      if (bend[i] && bend[i].axis) binormal[i] = bend[i].axis;
    }
    var rotation = new Array(n).fill(0);
    var prev = 0;
    for (i = 1; i <= n - 2; i++) {
      if (!binormal[i]) continue;
      if (prev === 0) {
        rotation[i] = 0;
      } else {
        /* 曲げ機の B は右ねじと逆。プラスが CW、マイナスが CCW。 */
        rotation[i] = -signedAngle(binormal[prev], binormal[i], bend[i].u);
      }
      prev = i;
    }

    var rows = [];
    var total = 0;
    for (var s = 0; s < n - 1; s++) {
      var delta = sub(points[s + 1], points[s]);
      var st = len(delta);
      var b0 = bend[s] && isFinite(bend[s].setback) ? bend[s].phi : 0;
      var b1 = bend[s + 1] && isFinite(bend[s + 1].setback) ? bend[s + 1].phi : 0;
      var r0 = rad[s] || 0;
      var r1 = rad[s + 1] || 0;
      var tan0 = b0 > 0 ? Math.abs(Math.tan(b0 / 2)) * r0 : 0;
      var tan1 = b1 > 0 ? Math.abs(Math.tan(b1 / 2)) * r1 : 0;
      var est = st - tan0 - tan1;
      var en = b1 * r1;
      if (est < -0.01) {
        warnings.push("区間 " + (s + 1) + " の接線長が負です。半径が交点間に対して大きすぎます。");
      }
      total += est + en;
      var showR = s === n - 2 ? 0 : r1;
      rows.push({
        no: s + 1,
        bendDeg: b1 * 57.296,
        rotDeg: (rotation[s + 1] || 0) * 57.296,
        est: est,
        en: en,
        st: st,
        r: showR,
        x: delta.x,
        y: delta.y,
        z: delta.z,
      });
    }

    var path = [];
    function pushPt(p, kind) {
      var last = path[path.length - 1];
      if (last && len(sub(last, p)) < 1e-6) {
        last.kind = kind;
        return;
      }
      path.push({ x: p.x, y: p.y, z: p.z, kind: kind });
    }
    pushPt(points[0], "straight");
    for (i = 1; i <= n - 2; i++) {
      var b = bend[i];
      if (!b || !b.center || !isFinite(b.setback)) {
        pushPt(points[i], "straight");
        continue;
      }
      pushPt(b.tIn, "straight");
      var arcPts = sampleArc(b, rad[i]);
      for (var k = 0; k < arcPts.length; k++) pushPt(arcPts[k], "arc");
      pushPt(b.tOut, "straight");
    }
    pushPt(points[n - 1], "straight");

    function shownDrawingR(p) {
      var ri = Number(p.r);
      return ri ? ri : drawingR;
    }
    function shownMr(i) {
      if (!useDrawingRadius) return nr;
      return shownDrawingR(points[i]);
    }
    var coords = [];
    for (i = 0; i < n; i++) {
      var ang = i === 0 ? { yx: 0, zx: 0, zy: 0 } : segmentAngles(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y, points[i].z - points[i - 1].z);
      coords.push({
        no: i + 1,
        x: points[i].x,
        y: points[i].y,
        z: points[i].z,
        t: 0,
        drawingR: shownDrawingR(points[i]),
        yx: ang.yx,
        zx: ang.zx,
        zy: ang.zy,
        mr: shownMr(i),
      });
    }

    return {
      rows: rows,
      coords: coords,
      total: total,
      path: path,
      markers: points,
      bends: bend,
      warnings: warnings,
    };
  }

  return { compute: compute };
});
