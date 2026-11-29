/* マネーフォワード形式CSV変換 — DOMに依存しない純粋関数。
 * 公式仕様：マネーフォワード クラウド会計 サポート
 * 「『仕訳帳』をインポートする」
 * https://biz.moneyforward.com/support/account/guide/import-books/ib01.html
 * （更新日：2026年07月09日）
 *
 * 公式ページで確認できたこと：
 * - 27列（A-AA）。項目名は公式ページの表のとおり。
 * - 1行目はラベル行。編集しないこと。
 * - 取引日は yyyy/MM/dd 形式。
 * - 必須：取引日、勘定科目、金額。取引Noは9桁以下。
 * - 借方税額・貸方税額は「0」または空欄。
 * - 複合仕訳は、同じ取引No・同じ取引日で借方合計＝貸方合計。
 * - 税区分は正式名称または省略名（「税区分」画面の名称と合わない場合は
 *   インポート時のマッチング画面で変換を選ぶか、科目のデフォルト税区分になる）。
 * - 借方インボイスが空欄の場合は「適格」として取り込まれる。
 * - 摘要・仕訳メモは200字まで。勘定科目・補助科目は30字まで。部門は20字まで。
 * - X-AA列（作成日時・作成者・最終更新日時・最終更新者）はインポートに使われない。
 * - 当年度の仕訳のみ取り込める。取り込むたびに新しい仕訳が作成される。
 *
 * 公式ページで確認できなかったこと（推測で作らず、ここに記録する）：
 * - サンプルファイル journal_sample.csv のヘッダー行の文字列そのもの。
 *   公式ページでは画像でしか示されていないため、ヘッダーには公式ページの
 *   表に載っている27項目の名称をそのまま使っている。
 * - 文字コード。公式ページに記載なし。CSVの文字コードは事業者の設定による
 *   という第三者まとめがあり、Excelで文字化けせずに開けるよう Shift_JIS
 *   （CRLF）で出力する。Excelで開けない場合は UTF-8 への切替を検討する。
 * - 税区分の名称「課対仕入10%」「課対仕入8%（軽）」はマネーフォワードの
 *   標準の初期名称。事業者ごとに名称が違う場合は、インポート時の
 *   マッチング画面で対応する。
 *
 * 設計（公式ガイドの条件に沿う範囲での判断）：
 * - 1件の請求書＝1つの取引No。10％だけ・8％だけの請求書は仕訳1行
 *   （借方・貸方を同じ行に書く）。
 * - 10％と8％が混在する請求書は、同じ取引No・同じ取引日で借方を税率ごとに
 *   行に分け、貸方（未払金）は合計額で1行にする複合仕訳にする。
 *   税率を1行にまとめると税区分が1つしか書けず税額が正しくならないため。
 * - 税率がどちらも抽出できず合計金額だけある場合は、借方税区分を空欄にして
 *   1行で出力する（空欄の場合は科目のデフォルト税区分で取り込まれる）。
 * - 仕訳メモには登録番号（1行目のみ）を入れる。借方取引先には発行者名を入れる。
 * - 借方科目・貸方科目・取引日・金額がそろわない請求書は出力せず、理由を返す。
 */
(function (global) {
  'use strict';

  var MF_COLUMNS = [
    '取引No', '取引日',
    '借方勘定科目', '借方補助科目', '借方部門', '借方取引先', '借方税区分', '借方インボイス', '借方金額(円)', '借方税額',
    '貸方勘定科目', '貸方補助科目', '貸方部門', '貸方取引先', '貸方税区分', '貸方インボイス', '貸方金額(円)', '貸方税額',
    '摘要', '仕訳メモ', 'タグ', 'MF仕訳タイプ', '決算整理仕訳',
    '作成日時', '作成者', '最終更新日時', '最終更新者'
  ];

  // 税区分の名称はマネーフォワードの標準の初期名称（上記の注意を参照）。
  var TAX_10 = '課対仕入10%';
  var TAX_8 = '課対仕入8%（軽）';

  function hasValue(v) {
    return v !== null && v !== undefined && String(v).trim() !== '';
  }

  function parseAmount(str) {
    if (!hasValue(str)) return null;
    var s = String(str).replace(/[,\s　円]/g, '').trim();
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    return Number(s);
  }

  function trunc(str, max) {
    var s = str == null ? '' : String(str);
    return s.length > max ? s.slice(0, max) : s;
  }

  function csvEscape(field) {
    var s = field == null ? '' : String(field);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function emptyRow() {
    var row = {};
    MF_COLUMNS.forEach(function (c) { row[c] = ''; });
    return row;
  }

  // 請求書1件からCSV行（1〜3行）を作る。
  // invoice: { fileName, values, debitAccount, creditAccount }
  // values は card._invoiceState.values と同じ形（11項目）。
  // 戻り値：{ rows: [...], skippedReason: null | string }
  function invoiceToRows(invoice, transactionNo) {
    var values = invoice.values || {};
    var debit = hasValue(invoice.debitAccount) ? String(invoice.debitAccount).trim() : '';
    var credit = hasValue(invoice.creditAccount) ? String(invoice.creditAccount).trim() : '';
    var date = hasValue(values.transactionDate) ? String(values.transactionDate).trim() : '';
    var amount10 = parseAmount(values.amount10);
    var amount8 = parseAmount(values.amount8);
    var total = parseAmount(values.totalAmount);

    if (!debit) return { rows: [], skippedReason: '借方科目が選択されていません' };
    if (!credit) return { rows: [], skippedReason: '貸方科目が入力されていません' };
    if (!date) return { rows: [], skippedReason: '取引日が抽出できていません' };
    if (amount10 === null && amount8 === null && total === null) {
      return { rows: [], skippedReason: '金額が抽出できていません' };
    }

    var issuer = trunc(values.issuerName || '', 255);
    var details = trunc(values.transactionDetails || '', 200);
    var memo = hasValue(values.registrationNumber)
      ? trunc('登録番号：' + String(values.registrationNumber).trim(), 200) : '';
    var no = String(transactionNo);

    // 借方だけの行（複合仕訳の借方部分）
    function debitOnlyRow(amount, taxCategory, withMemo) {
      var row = emptyRow();
      row['取引No'] = no;
      row['取引日'] = date;
      row['借方勘定科目'] = debit;
      row['借方取引先'] = issuer;
      row['借方税区分'] = taxCategory;
      row['借方金額(円)'] = String(amount);
      row['借方税額'] = '0';
      row['摘要'] = details;
      if (withMemo) row['仕訳メモ'] = memo;
      return row;
    }
    // 貸方だけの行（複合仕訳の貸方部分）
    function creditOnlyRow(amount) {
      var row = emptyRow();
      row['取引No'] = no;
      row['取引日'] = date;
      row['貸方勘定科目'] = credit;
      row['貸方金額(円)'] = String(amount);
      row['貸方税額'] = '0';
      return row;
    }
    // 借方・貸方を同じ行に書く1行仕訳
    function singleRow(amount, taxCategory) {
      var row = emptyRow();
      row['取引No'] = no;
      row['取引日'] = date;
      row['借方勘定科目'] = debit;
      row['借方取引先'] = issuer;
      row['借方税区分'] = taxCategory;
      row['借方金額(円)'] = String(amount);
      row['借方税額'] = '0';
      row['貸方勘定科目'] = credit;
      row['貸方金額(円)'] = String(amount);
      row['貸方税額'] = '0';
      row['摘要'] = details;
      row['仕訳メモ'] = memo;
      return row;
    }

    var rows = [];
    if (amount10 !== null && amount8 !== null) {
      rows.push(debitOnlyRow(amount10, TAX_10, true));
      rows.push(debitOnlyRow(amount8, TAX_8, false));
      rows.push(creditOnlyRow(amount10 + amount8));
    } else if (amount10 !== null) {
      rows.push(singleRow(amount10, TAX_10));
    } else if (amount8 !== null) {
      rows.push(singleRow(amount8, TAX_8));
    } else {
      rows.push(singleRow(total, ''));
    }
    return { rows: rows, skippedReason: null };
  }

  // 複数の請求書を1つのCSVにまとめる。
  // invoices: [{ fileName, values, debitAccount, creditAccount }, ...]
  // 戻り値：{ columns, rows, rowCount, invoiceCount, totalAmount,
  //   exported: [{fileName, rows}], skipped: [{fileName, reason}],
  //   filename, text (Shift_JIS 変換前の文字列), bytes (Shift_JIS の Uint8Array。ShiftJIS 未読込なら null) }
  function buildMoneyForwardCsv(invoices) {
    var rows = [];
    var exported = [];
    var skipped = [];
    var totalAmount = 0;
    var months = [];
    var no = 0;
    (invoices || []).forEach(function (inv) {
      no++;
      var r = invoiceToRows(inv, no);
      if (r.rows.length === 0) {
        skipped.push({ fileName: inv.fileName || '', reason: r.skippedReason });
        return;
      }
      rows = rows.concat(r.rows);
      exported.push({ fileName: inv.fileName || '', rows: r.rows.length });
      r.rows.forEach(function (row) {
        var c = parseAmount(row['貸方金額(円)']);
        if (c !== null) totalAmount += c;
      });
      var m = String((inv.values || {}).transactionDate || '').trim()
        .match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
      if (m) months.push(m[1] + String(Number(m[2])).padStart(2, '0'));
    });
    var ym = months.length ? months.slice().sort()[0] : null;
    if (!ym) {
      var now = new Date();
      ym = now.getFullYear() + String(now.getMonth() + 1).padStart(2, '0');
    }
    var lines = [MF_COLUMNS.join(',')];
    rows.forEach(function (row) {
      lines.push(MF_COLUMNS.map(function (c) { return csvEscape(row[c]); }).join(','));
    });
    var text = lines.join('\r\n') + '\r\n';
    var bytes = null;
    if (global.ShiftJIS && global.ShiftJIS.encode) {
      bytes = global.ShiftJIS.encode(text);
    }
    return {
      columns: MF_COLUMNS.slice(),
      rows: rows,
      rowCount: rows.length,
      invoiceCount: exported.length,
      totalAmount: totalAmount,
      exported: exported,
      skipped: skipped,
      filename: 'moneyforward-' + ym + '.csv',
      text: text,
      bytes: bytes
    };
  }

  global.MoneyForwardCsv = {
    COLUMNS: MF_COLUMNS,
    TAX_10: TAX_10,
    TAX_8: TAX_8,
    parseAmount: parseAmount,
    invoiceToRows: invoiceToRows,
    build: buildMoneyForwardCsv
  };
})(typeof window !== 'undefined' ? window : globalThis);
