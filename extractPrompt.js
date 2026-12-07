/* 図面画像 → 寸法JSON 用の固定プロンプトとスキーマ説明 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ExtractPrompt = factory();
})(typeof self !== "undefined" ? self : this, function () {
  var SYSTEM = [
    "あなたはセミリジッドケーブル図面の寸法読み取り専用アシスタントです。",
    "座標表や曲げ計算は作らないでください。印刷されている寸法と、その加減で決まる中心線の区間だけを JSON で返します。",
    "出力は JSON オブジェクト1つだけ。前後に説明文やコードフェンスを付けないでください。"
  ].join("\n");

  var USER_TEXT = [
    "添付はセミリジッドケーブルの図面画像です。文字レイヤが無い場合は画像として読んでください。",
    "245.bas に渡す座標は、この段階では作らないでください。",
    "",
    "読むもの",
    "- 品番: 表題欄の「図番」。部品番号・仕様書番号・品名は品番にしない",
    "- 曲げ半径: 「指示無き内R」の注記、曲げRの手書き、改定欄。根拠をすべて書く",
    "- 曲げ数",
    "- 中心線を、一方の端末からもう一方の端末まで順にたどる",
    "- 各直線区間について、印刷された長さ・角度・どの投影図の寸法か",
    "- 経路区間（reference:false）には、必ず axis と length、または dx/dy/dz を付ける。両方空の経路区間は出さない",
    "  軸の規則: 始端を原点、最初の直線を +Z、次に折れる主方向を +Y、直交を +X",
    "  投影の対応: 最初の直線が描かれている側面の、その直線に沿った長さは Z。もう一方の投影では、中心線どうしの上下間隔は Y、左右間隔は X。上下の寸法を dx に入れない",
    "  両端の長さは、その寸法線が実際に測っている端末側の直線に付ける。両端の数字を入れ替えない",
    "- 水平・垂直の直線は axis と length。斜め区間は axis を空にし、直交する投影寸法を dx/dy/dz に入れる",
    "- 括弧付き寸法は reference:true の行として残す。その括弧寸法が中心線のある区間の交点間長さでもあるなら、reference:false の経路区間の length または dx/dy/dz にも使う。括弧だから経路から捨てない",
    "- 区間長が1本の寸法線で直接書かれていなくても、印刷寸法の差や二つの投影寸法で決まるなら計算して入れる。計算式は evidence に書く",
    "- 端末加工、コネクタ寸法、全長、電気仕様、材質は経路に入れない",
    "",
    "読めないもの",
    "- 黒塗り、かすれ、どの寸法線か判断できない数字だけ length を空にする",
    "- 図に印刷されていない数字を、形の見た目だけで推測して埋めない。印刷寸法の加減で出る値は埋める",
    "",
    "出力スキーマ（この形の JSON のみ）:",
    "{",
    '  "part": "",',
    '  "partEvidence": "",',
    '  "bendRadius": null,',
    '  "bendRadiusEvidence": [],',
    '  "bendCount": null,',
    '  "nr": null,',
    '  "notes": "",',
    '  "segments": [',
    "    {",
    '      "order": 1,',
    '      "axis": "+Z",',
    '      "length": null,',
    '      "dx": null,',
    '      "dy": null,',
    '      "dz": null,',
    '      "angleDeg": null,',
    '      "reference": false,',
    '      "view": "",',
    '      "evidence": ""',
    "    }",
    "  ],",
    '  "ignored": [{ "text": "", "reason": "" }],',
    '  "unreadable": []',
    "}",
    "",
    "segments は始端から終端への順。reference:false の区間だけが経路になる。",
    "経路区間は切れ目なく並べ、各区間に axis+length か dx/dy/dz のどちらかを必ず付ける。",
    "水平・垂直は axis と length。斜め区間だけ dx/dy/dz を使う。"
  ].join("\n");

  function buildUserText(partHint) {
    var hint = String(partHint || "").trim();
    if (!hint) return USER_TEXT;
    var extra = [
      "",
      "【候補品番の参考情報】",
      "図面マスタ検索で選ばれた候補は「" + hint + "」です。",
      "これは正式な図番（品番）そのもの、または品番の一部である可能性が高いです。",
      "表題欄の「図番」を読むときの手がかりにしてください。",
      "仕様書番号・部品番号・客先番号など、候補と明らかに無関係な文字列を part に入れないでください。",
      "図番が候補と一致、または候補を含む／候補が図番を含む場合は、その図番を part に採用してください。",
      "どうしても図番が読めない場合のみ part に候補「" + hint + "」を入れてください。"
    ].join("\n");
    return USER_TEXT + "\n" + extra;
  }

  function buildOpenAIMessages(images, partHint) {
    var content = [{ type: "text", text: buildUserText(partHint) }];
    (images || []).forEach(function (img) {
      var media = img.mediaType || img.media_type || "image/png";
      content.push({
        type: "image_url",
        image_url: {
          url: "data:" + media + ";base64," + img.data,
          detail: "high"
        }
      });
    });
    return [
      { role: "system", content: SYSTEM },
      { role: "user", content: content }
    ];
  }

  return {
    SYSTEM: SYSTEM,
    USER_TEXT: USER_TEXT,
    buildUserText: buildUserText,
    buildOpenAIMessages: buildOpenAIMessages
  };
});
