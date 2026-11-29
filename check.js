/* ○×チェック判定ロジック（Day 4）— DOMに依存しない純粋関数。
 * Day 3の抽出値（または手修正後の値）に対し、実装指示書§1のチェック項目を判定する。
 * 登録番号のチェックディジット検証は extract.js の既存ロジック
 * （InvoiceExtractor.validateRegistrationNumber）を使う。再実装しない。
 * 判定は ○（ok）／×（ng）／—（na：対象なし・判定不能）の3値。
 * 消費税額の整合は、金額が税込・税抜のどちらの表記でも判定できるよう、
 * 両方の計算式のどちらか一方と一致（±1円の丸め誤差を許容）すれば○とする。
 */
(function (global) {
  'use strict';

  function hasValue(v) {
    return v !== null && v !== undefined && String(v).trim() !== '';
  }

  // 金額文字列（カンマ・円・空白付き可）から数値を取り出す。取れなければ null。
  function parseAmount(str) {
    if (!hasValue(str)) return null;
    var s = String(str).replace(/[,\s　円]/g, '').trim();
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    return Number(s);
  }

  function fmt(n) {
    return Number(n).toLocaleString('ja-JP');
  }

  function checkInvoice(values, validateFn) {
    values = values || {};
    if (typeof validateFn !== 'function') {
      validateFn = (global.InvoiceExtractor && global.InvoiceExtractor.validateRegistrationNumber) || null;
    }
    var checks = [];

    // 1. 登録番号の形式（T＋13桁）
    var regRaw = hasValue(values.registrationNumber) ? String(values.registrationNumber).replace(/\s+/g, '') : '';
    var regMatch = regRaw.match(/^T(\d{13})$/);
    if (!hasValue(values.registrationNumber)) {
      checks.push({ id: 'reg-format', label: '登録番号がある（T＋13桁）', status: 'ng', detail: '登録番号が抽出できませんでした' });
    } else if (!regMatch) {
      checks.push({ id: 'reg-format', label: '登録番号がある（T＋13桁）', status: 'ng', detail: '形式エラー：T＋13桁の数字ではありません（入力値：' + values.registrationNumber + '）' });
    } else {
      checks.push({ id: 'reg-format', label: '登録番号がある（T＋13桁）', status: 'ok', detail: 'T＋13桁の形式です' });
    }

    // 2. 登録番号のチェックディジット（形式エラーとは区別して表示する）
    if (!regMatch) {
      checks.push({ id: 'reg-checkdigit', label: '登録番号のチェックディジットが一致', status: 'na', detail: '形式が正しくないため判定できません' });
    } else if (!validateFn) {
      checks.push({ id: 'reg-checkdigit', label: '登録番号のチェックディジットが一致', status: 'na', detail: '検証ロジックが読み込まれていません' });
    } else {
      var v = validateFn(regMatch[1]);
      if (v.checkDigitOk) {
        checks.push({ id: 'reg-checkdigit', label: '登録番号のチェックディジットが一致', status: 'ok', detail: 'チェックディジットが一致しています' });
      } else {
        checks.push({ id: 'reg-checkdigit', label: '登録番号のチェックディジットが一致', status: 'ng', detail: 'チェックディジットが不一致です（正しい検査用数字は ' + v.expected + ' です）' });
      }
    }

    // 3〜5. 必須項目の有無（発行者名・取引内容・受領者名）
    [
      ['issuerName', '発行者名がある'],
      ['transactionDetails', '取引内容がある'],
      ['recipientName', '受領者名がある']
    ].forEach(function (pair) {
      var key = pair[0];
      var label = pair[1];
      checks.push({
        id: key,
        label: label,
        status: hasValue(values[key]) ? 'ok' : 'ng',
        detail: hasValue(values[key]) ? '抽出できています' : '抽出できませんでした'
      });
    });

    // 6. 取引年月日（有無＋実在する日付か）
    var dateOk = false;
    var dateDetail = '抽出できませんでした';
    if (hasValue(values.transactionDate)) {
      var dm = String(values.transactionDate).trim().match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
      if (dm) {
        var d = new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]));
        if (d.getFullYear() === Number(dm[1]) && d.getMonth() === Number(dm[2]) - 1 && d.getDate() === Number(dm[3])) {
          dateOk = true;
          dateDetail = '抽出できています';
        } else {
          dateDetail = '日付として正しくありません（入力値：' + values.transactionDate + '）';
        }
      } else {
        dateDetail = '日付の形式が正しくありません（YYYY/MM/DDで入力してください。入力値：' + values.transactionDate + '）';
      }
    }
    checks.push({ id: 'transactionDate', label: '取引年月日がある', status: dateOk ? 'ok' : 'ng', detail: dateDetail });

    // 7・8. 税率区分（10％／8％）ごとに対価の額と消費税額がそろっているか
    [
      ['10', 'amount10', 'tax10'],
      ['8', 'amount8', 'tax8']
    ].forEach(function (row) {
      var rate = row[0];
      var aKey = row[1];
      var tKey = row[2];
      var a = hasValue(values[aKey]);
      var t = hasValue(values[tKey]);
      if (a && t) {
        checks.push({ id: 'rate' + rate, label: rate + '％区分：対価の額と消費税額がそろっている', status: 'ok', detail: rate + '％対象の対価と消費税額があります' });
      } else if (!a && !t) {
        checks.push({ id: 'rate' + rate, label: rate + '％区分：対価の額と消費税額がそろっている', status: 'na', detail: rate + '％対象の取引はありません' });
      } else {
        checks.push({ id: 'rate' + rate, label: rate + '％区分：対価の額と消費税額がそろっている', status: 'ng', detail: rate + '％対象の' + (a ? '消費税額' : '対価の額') + 'がありません' });
      }
    });

    // 9. 消費税額が金額と整合しているか（税込・税抜のどちらかの計算と一致すれば○）
    var taxDetails = [];
    var taxChecked = 0;
    var taxNg = 0;
    [
      ['10', 'amount10', 'tax10'],
      ['8', 'amount8', 'tax8']
    ].forEach(function (row) {
      var rate = Number(row[0]);
      var amount = parseAmount(values[row[1]]);
      var tax = parseAmount(values[row[2]]);
      if (amount === null || tax === null) return;
      taxChecked++;
      var inclusive = Math.round(amount * rate / (100 + rate));
      var exclusive = Math.round(amount * rate / 100);
      if (Math.abs(tax - inclusive) <= 1 || Math.abs(tax - exclusive) <= 1) return;
      taxNg++;
      taxDetails.push(rate + '％対象：対価' + fmt(amount) + '円に対し、消費税額は税込計算で' + fmt(inclusive) + '円、税抜計算で' + fmt(exclusive) + '円のはずですが、入力値は' + fmt(tax) + '円です');
    });
    if (taxChecked === 0) {
      checks.push({ id: 'tax-consistency', label: '消費税額が金額と整合している', status: 'na', detail: '判定できる税率区分がありません' });
    } else if (taxNg === 0) {
      checks.push({ id: 'tax-consistency', label: '消費税額が金額と整合している', status: 'ok', detail: '金額と消費税額が整合しています（税込・税抜のどちらかの計算と一致）' });
    } else {
      checks.push({ id: 'tax-consistency', label: '消費税額が金額と整合している', status: 'ng', detail: taxDetails.join('／') });
    }

    // 10. 合計金額が税率別の対価の合計と一致
    var total = parseAmount(values.totalAmount);
    var sum = 0;
    var hasAmount = false;
    ['amount10', 'amount8'].forEach(function (key) {
      var a = parseAmount(values[key]);
      if (a !== null) { sum += a; hasAmount = true; }
    });
    if (total === null || !hasAmount) {
      checks.push({ id: 'total', label: '合計金額が税率別の対価の合計と一致', status: 'na', detail: '判定に必要な金額がそろっていません' });
    } else if (Math.abs(total - sum) <= 1) {
      checks.push({ id: 'total', label: '合計金額が税率別の対価の合計と一致', status: 'ok', detail: '合計金額が税率別の対価の合計と一致しています' });
    } else {
      checks.push({ id: 'total', label: '合計金額が税率別の対価の合計と一致', status: 'ng', detail: '合計金額（' + fmt(total) + '円）が税率別の対価の合計（' + fmt(sum) + '円）と一致しません' });
    }

    return checks;
  }

  function summarize(checks) {
    var s = { ok: 0, ng: 0, na: 0 };
    checks.forEach(function (c) { s[c.status]++; });
    s.total = checks.length;
    s.allOk = s.ng === 0;
    return s;
  }

  global.InvoiceChecker = {
    parseAmount: parseAmount,
    checkInvoice: checkInvoice,
    summarize: summarize
  };
})(typeof window !== 'undefined' ? window : globalThis);
