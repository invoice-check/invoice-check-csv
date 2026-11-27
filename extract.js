/* 項目抽出ロジック（Day 3）— DOMに依存しない純粋関数。
 * PDF.jsで抽出したテキストから、請求書の各項目を抽出する。
 * 登録番号のチェックディジットは国税庁の法人番号の算式と同じ方法で検証する。
 * （国税庁「法人番号について」：検査用数字 = 9 - (ΣPn×Qn を 9 で割った余り)。
 *  Pnは基礎番号12桁の最下位を1桁目としたときのn桁目の数字、Qnはnが奇数なら1、偶数なら2。
 *  個人事業者の登録番号13桁も、公表データの実測では同じ算式が成り立つことが確認されている。）
 */
(function (global) {
  'use strict';

  // pdf.jsのgetTextContent()のitems（文字列と座標）から、行ごとのテキストを作る。
  // 同じy座標のアイテムを1行にまとめ、yの降順（上から下）で並べる。
  function extractPageText(items) {
    var linesByY = {};
    items.forEach(function (item) {
      var y = Math.round(item.transform[5]);
      (linesByY[y] = linesByY[y] || []).push(item);
    });
    return Object.keys(linesByY)
      .map(Number)
      .sort(function (a, b) { return b - a; })
      .map(function (y) {
        return linesByY[y]
          .sort(function (a, b) { return a.transform[4] - b.transform[4]; })
          .map(function (item) { return item.str; })
          .join('');
      })
      .join('\n');
  }

  // テキストを正規化し、空でない行の配列にする。
  // NFKCで全角数字・全角％・全角スペースを半角にそろえる。
  function normalizeLines(text) {
    return (text || '')
      .normalize('NFKC')
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map(function (line) { return line.replace(/[ \t]+/g, ' ').trim(); })
      .filter(function (line) { return line.length > 0; });
  }

  // 基礎番号12桁から検査用数字（チェックディジット）を計算する。
  function computeCheckDigit(base12) {
    if (!/^\d{12}$/.test(base12)) return null;
    var total = 0;
    for (var i = 0; i < 12; i++) {
      var n = i + 1; // 最下位の桁を1桁目として数える
      var d = Number(base12.charAt(11 - i));
      var q = (n % 2 === 1) ? 1 : 2;
      total += d * q;
    }
    return 9 - (total % 9);
  }

  // 登録番号の数字13桁を検証する。先頭1桁が検査用数字、残り12桁が基礎番号。
  function validateRegistrationNumber(digits13) {
    if (!/^\d{13}$/.test(digits13)) {
      return { formatOk: false, checkDigitOk: false, expected: null };
    }
    var expected = computeCheckDigit(digits13.slice(1));
    return {
      formatOk: true,
      checkDigitOk: Number(digits13.charAt(0)) === expected,
      expected: expected
    };
  }

  // 金額文字列（カンマ付き）から表示用の金額を作る。例: "110000" -> "110,000"
  function formatAmount(raw) {
    var n = String(raw).replace(/,/g, '');
    if (!/^\d+$/.test(n)) return null;
    return Number(n).toLocaleString('ja-JP');
  }

  function findDate(lines) {
    var dateRe = /(\d{4})[年\/\-](\d{1,2})[月\/\-](\d{1,2})日?/;
    // まず日付ラベル付きの行を探す
    for (var i = 0; i < lines.length; i++) {
      if (/発行日|取引日|請求日|取引年月日/.test(lines[i])) {
        var m = lines[i].match(dateRe);
        if (m) {
          return { value: m[1] + '/' + String(Number(m[2])).padStart(2, '0') + '/' + String(Number(m[3])).padStart(2, '0'), source: lines[i] };
        }
      }
    }
    // なければ最初に見つかった日付を使う
    for (var j = 0; j < lines.length; j++) {
      var m2 = lines[j].match(dateRe);
      if (m2) {
        return { value: m2[1] + '/' + String(Number(m2[2])).padStart(2, '0') + '/' + String(Number(m2[3])).padStart(2, '0'), source: lines[j] };
      }
    }
    return { value: null, source: null };
  }

  function extractItems(text) {
    var lines = normalizeLines(text);
    var joined = lines.join('\n');
    var flat = lines.join('');
    var items = {};

    // 登録番号（T+13桁）
    var regMatch = joined.match(/T\s*(\d{13})/) || flat.match(/T\s*(\d{13})/);
    if (regMatch) {
      var digits = regMatch[1];
      var validation = validateRegistrationNumber(digits);
      var srcLine = null;
      for (var i = 0; i < lines.length; i++) {
        if (lines[i].indexOf('T' + digits) !== -1 || lines[i].indexOf(digits) !== -1) { srcLine = lines[i]; break; }
      }
      items.registrationNumber = {
        value: 'T' + digits,
        digits: digits,
        validation: validation,
        source: srcLine
      };
    } else {
      items.registrationNumber = { value: null, digits: null, validation: { formatOk: false, checkDigitOk: false, expected: null }, source: null };
    }

    // 発行者名
    var issuer = null;
    for (var k = 0; k < lines.length; k++) {
      var im = lines[k].match(/(?:発行者|請求元|発行事業者|発行会社)[：:\s]*([^\s].*)$/);
      if (im && im[1]) { issuer = { value: im[1].trim(), source: lines[k] }; break; }
    }
    if (!issuer) {
      for (var k2 = 0; k2 < lines.length; k2++) {
        if (/株式会社|有限会社|合同会社|事務所|商店|個人事業主/.test(lines[k2]) && !/御中|様$/.test(lines[k2]) && lines[k2] !== '請求書') {
          issuer = { value: lines[k2], source: lines[k2] }; break;
        }
      }
    }
    items.issuerName = issuer || { value: null, source: null };

    // 取引年月日
    items.transactionDate = findDate(lines);

    // 取引内容
    var details = null;
    for (var d = 0; d < lines.length; d++) {
      var dm = lines[d].match(/(?:取引内容|品目|摘要|件名|内容)[：:\s]*([^\s].*)$/);
      if (dm && dm[1]) { details = { value: dm[1].trim(), source: lines[d] }; break; }
    }
    items.transactionDetails = details || { value: null, source: null };

    // 受領者名（「○○ 御中」「○○ 様」の行）
    var recipient = null;
    for (var r = 0; r < lines.length; r++) {
      var rm = lines[r].match(/^(.+?)\s*(御中|様)$/);
      if (rm && rm[1] && rm[1] !== '請求書') { recipient = { value: rm[1].trim(), source: lines[r] }; break; }
    }
    items.recipientName = recipient || { value: null, source: null };

    // 税率別（10％／8％）の対価の額と消費税額
    function rateAmounts(rate) {
      var result = { amount: { value: null, source: null }, tax: { value: null, source: null } };
      for (var a = 0; a < lines.length; a++) {
        var line = lines[a];
        if (line.indexOf(rate + '%') === -1) continue;
        var am = line.match(/([0-9,]+)\s*円/);
        if (am && !result.amount.value) {
          result.amount = { value: formatAmount(am[1]), source: line };
        }
        var tm = line.match(/消費税[額：:]*\s*([0-9,]+)\s*円/);
        if (tm && !result.tax.value) {
          result.tax = { value: formatAmount(tm[1]), source: line };
        }
      }
      return result;
    }
    var r10 = rateAmounts('10');
    var r8 = rateAmounts('8');
    items.amount10 = r10.amount;
    items.tax10 = r10.tax;
    items.amount8 = r8.amount;
    items.tax8 = r8.tax;

    // 消費税額（税率別の行で取れなかった場合の予備：最初に見つかった消費税額）
    if (!items.tax10.value && !items.tax8.value) {
      for (var t = 0; t < lines.length; t++) {
        var tm2 = lines[t].match(/消費税[額：:]*\s*([0-9,]+)\s*円/);
        if (tm2) { items.taxTotal = { value: formatAmount(tm2[1]), source: lines[t] }; break; }
      }
      if (!items.taxTotal) items.taxTotal = { value: null, source: null };
    } else {
      items.taxTotal = { value: null, source: null };
    }

    // 合計金額
    var total = null;
    for (var s = 0; s < lines.length; s++) {
      if (/合計/.test(lines[s])) {
        var sm = lines[s].match(/([0-9,]+)\s*円/);
        if (sm) { total = { value: formatAmount(sm[1]), source: lines[s] }; break; }
      }
    }
    items.totalAmount = total || { value: null, source: null };

    return items;
  }

  global.InvoiceExtractor = {
    normalizeLines: normalizeLines,
    extractPageText: extractPageText,
    computeCheckDigit: computeCheckDigit,
    validateRegistrationNumber: validateRegistrationNumber,
    extractItems: extractItems
  };
})(typeof window !== 'undefined' ? window : globalThis);
