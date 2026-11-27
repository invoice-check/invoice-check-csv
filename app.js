/* Day 1〜3：PDF読み込み（ドラッグ＆ドロップ／ファイル選択）、
 * PDF.jsによるテキスト抽出（Day 2）、項目抽出結果の表示（Day 3）。
 * すべての処理はブラウザ内で完結する。PDFや抽出データを外部へ送信しない。
 */
(function () {
  'use strict';

  var dropZone = document.getElementById('drop-zone');
  var fileInput = document.getElementById('file-input');
  var resultsEl = document.getElementById('results');

  pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';

  var NTA_URL = 'https://www.invoice-kohyo.nta.go.jp/';
  var UNREADABLE_MESSAGE = 'テキストが抽出できないPDFです。スキャンPDFは現在未対応です';

  dropZone.addEventListener('click', function (e) {
    if (e.target !== fileInput) fileInput.click();
  });
  dropZone.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
  });
  ['dragenter', 'dragover'].forEach(function (name) {
    dropZone.addEventListener(name, function (e) {
      e.preventDefault();
      dropZone.classList.add('drag-over');
    });
  });
  ['dragleave', 'drop'].forEach(function (name) {
    dropZone.addEventListener(name, function (e) {
      e.preventDefault();
      dropZone.classList.remove('drag-over');
    });
  });
  dropZone.addEventListener('drop', function (e) {
    handleFiles(e.dataTransfer.files);
  });
  fileInput.addEventListener('change', function () {
    handleFiles(fileInput.files);
    fileInput.value = '';
  });

  function handleFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    files.forEach(function (file) {
      if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
        renderError(file.name, 'PDFファイルを選択してください。');
        return;
      }
      processPdf(file);
    });
  }

  function processPdf(file) {
    var card = document.createElement('div');
    card.className = 'file-card';
    var heading = document.createElement('h2');
    heading.textContent = file.name;
    card.appendChild(heading);
    var status = document.createElement('p');
    status.textContent = '読み込み中…';
    card.appendChild(status);
    resultsEl.appendChild(card);

    file.arrayBuffer().then(function (buffer) {
      return pdfjsLib.getDocument({ data: buffer }).promise;
    }).then(function (pdf) {
      var pagePromises = [];
      for (var i = 1; i <= pdf.numPages; i++) {
        pagePromises.push(pdf.getPage(i).then(function (page) {
          return page.getTextContent().then(function (content) {
            return InvoiceExtractor.extractPageText(content.items);
          });
        }));
      }
      return Promise.all(pagePromises);
    }).then(function (pageTexts) {
      var fullText = pageTexts.join('\n');
      card.removeChild(status);
      if (!fullText.trim()) {
        renderUnreadable(card);
      } else {
        renderExtracted(card, fullText);
      }
    }).catch(function (err) {
      card.removeChild(status);
      renderError(file.name, 'PDFを読み込めませんでした。' + (err && err.message ? '（' + err.message + '）' : ''), card);
    });
  }

  function renderUnreadable(card) {
    var p = document.createElement('p');
    p.className = 'error';
    p.textContent = UNREADABLE_MESSAGE;
    card.appendChild(p);
  }

  function renderError(fileName, message, card) {
    var target = card;
    if (!target) {
      target = document.createElement('div');
      target.className = 'file-card';
      var heading = document.createElement('h2');
      heading.textContent = fileName;
      target.appendChild(heading);
      resultsEl.appendChild(target);
    }
    var p = document.createElement('p');
    p.className = 'error';
    p.textContent = message;
    target.appendChild(p);
  }

  var FIELD_LABELS = [
    ['registrationNumber', '登録番号'],
    ['issuerName', '発行者名'],
    ['transactionDate', '取引年月日'],
    ['transactionDetails', '取引内容'],
    ['recipientName', '受領者名'],
    ['amount10', '10％対象の対価の額'],
    ['tax10', '10％分の消費税額'],
    ['amount8', '8％対象の対価の額'],
    ['tax8', '8％分の消費税額'],
    ['taxTotal', '消費税額（合計）'],
    ['totalAmount', '合計金額']
  ];

  function renderExtracted(card, fullText) {
    var items = InvoiceExtractor.extractItems(fullText);

    var table = document.createElement('table');
    table.className = 'items';
    var thead = document.createElement('thead');
    var headRow = document.createElement('tr');
    ['項目', '抽出値（目視で修正できます）', 'PDFの記載（根拠）'].forEach(function (label) {
      var th = document.createElement('th');
      th.textContent = label;
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);
    var tbody = document.createElement('tbody');

    FIELD_LABELS.forEach(function (pair) {
      var key = pair[0];
      var label = pair[1];
      var item = items[key];
      if (!item) return;
      // 消費税額（合計）は税率別の消費税が取れた場合は表示しない
      if (key === 'taxTotal' && !item.value) return;
      var tr = document.createElement('tr');

      var th = document.createElement('th');
      th.textContent = label;
      tr.appendChild(th);

      var tdValue = document.createElement('td');
      var input = document.createElement('input');
      input.type = 'text';
      input.value = item.value || '';
      input.placeholder = '抽出できませんでした';
      input.setAttribute('aria-label', label);
      tdValue.appendChild(input);
      if (key === 'registrationNumber' && item.value) {
        var v = item.validation;
        var note = document.createElement('p');
        note.className = 'check-note';
        if (!v.formatOk) {
          note.textContent = '形式エラー：T＋13桁の数字ではありません。';
        } else if (v.checkDigitOk) {
          note.textContent = 'チェックディジット：一致';
        } else {
          note.textContent = 'チェックディジット：不一致（正しい検査用数字は ' + v.expected + ' です）';
        }
        tdValue.appendChild(note);
        var link = document.createElement('a');
        link.href = NTA_URL;
        link.target = '_blank';
        link.rel = 'noopener';
        link.textContent = '国税庁 適格請求書発行事業者公表サイトで確認する（自動照合はしません）';
        tdValue.appendChild(link);
      }
      tr.appendChild(tdValue);

      var tdSource = document.createElement('td');
      tdSource.className = 'source';
      tdSource.textContent = item.source || '—';
      tr.appendChild(tdSource);

      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    card.appendChild(table);

    var details = document.createElement('details');
    details.className = 'extracted-text';
    var summary = document.createElement('summary');
    summary.textContent = '抽出テキスト（全ページ）';
    details.appendChild(summary);
    var pre = document.createElement('pre');
    pre.textContent = fullText;
    details.appendChild(pre);
    card.appendChild(details);
  }
})();
