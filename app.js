/* Day 1〜4：PDF読み込み（ドラッグ＆ドロップ／ファイル選択）、
 * PDF.jsによるテキスト抽出（Day 2）、項目抽出結果の表示（Day 3）、
 * ○×チェック判定と手修正UI・仕訳入力（Day 4）。
 * 第2週 Day 1（11/30）：履歴のローカル保存＋月3件の無料枠カウント。
 * 第2週 Day 3（12/2）：解除コード入力＋有料有効化（30日間、ブラウザ内のみ）。
 * すべての処理はブラウザ内で完結する。PDFや抽出データを外部へ送信しない。
 */
(function () {
  'use strict';

  var dropZone = document.getElementById('drop-zone');
  var fileInput = document.getElementById('file-input');
  var resultsEl = document.getElementById('results');

  // 第2週 Day 1：利用状況・履歴の表示要素（index.html にある前提。なければ表示だけ行わない）。
  var freeCountEl = document.getElementById('free-count');
  var paywallEl = document.getElementById('paywall-notice');
  var historyListEl = document.getElementById('history-list');
  var historyEmptyEl = document.getElementById('history-empty');
  var historyClearBtn = document.getElementById('history-clear');

  // 第2週 Day 3：有料状態の表示・解除コード入力の要素。
  var paidStatusEl = document.getElementById('paid-status');
  var unlockCodeInput = document.getElementById('unlock-code');
  var unlockActivateBtn = document.getElementById('unlock-activate');
  var unlockMessageEl = document.getElementById('unlock-message');

  // 履歴・無料枠の保存先。localStorageが使えない場合はメモリ内だけに保存する
  // （ブラウザを閉じると消える。その場合は履歴・カウントはセッション内のみ有効）。
  var memoryStorage = (function () {
    var data = {};
    return {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
      setItem: function (k, v) { data[k] = String(v); },
      removeItem: function (k) { delete data[k]; }
    };
  })();
  function getStorage() {
    try {
      var s = window.localStorage;
      s.setItem('__invoice-check-test__', '1');
      s.removeItem('__invoice-check-test__');
      return s;
    } catch (e) {
      return null;
    }
  }
  var storage = getStorage() || memoryStorage;

  // 料金案内に決済リンクを付ける（第2週 Day 3）。
  // PAYMENT_URL が空欄の場合は文面のみのままにする。
  // リンクURLは history.js の PAYMENT_URL を参照し、直書きしない。
  // 現時点では空欄（本番リンクは未作成）のため、リンクは出ない。
  function ensurePaywallLink() {
    if (!paywallEl || !InvoiceHistory.PAYMENT_URL) return;
    if (paywallEl.querySelector('a')) return;
    var link = document.createElement('a');
    link.href = InvoiceHistory.PAYMENT_URL;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = '決済リンクで有料プランに申し込む';
    paywallEl.appendChild(document.createTextNode(' '));
    paywallEl.appendChild(link);
  }

  // 今月の利用件数を表示し、無料枠を使い切っている場合は料金案内を表示する。
  // 有料状態のときは「有料プラン有効中（YYYY年MM月DD日まで）」を表示し、
  // 無料枠の件数表示と料金案内は出さない。
  function updateUsageDisplay() {
    var paid = InvoiceUnlock.getPaidStatus(storage, new Date());
    if (paid.active) {
      if (paidStatusEl) {
        paidStatusEl.hidden = false;
        paidStatusEl.textContent = '有料プラン有効中（' +
          InvoiceUnlock.formatPaidUntil(paid.paid.expiresAt) + 'まで）';
      }
      if (freeCountEl) freeCountEl.hidden = true;
      if (paywallEl) paywallEl.hidden = true;
      return;
    }
    if (paidStatusEl) paidStatusEl.hidden = true;
    if (!freeCountEl) return;
    freeCountEl.hidden = false;
    var used = InvoiceHistory.countThisMonth(InvoiceHistory.loadUsage(storage), new Date());
    freeCountEl.textContent = InvoiceHistory.formatCount(used);
    if (paywallEl) {
      paywallEl.hidden = used < InvoiceHistory.FREE_LIMIT;
      if (!paywallEl.hidden) ensurePaywallLink();
    }
  }

  // 無料枠を使い切っているときに料金案内を表示する（文面＋決済リンク。リンクは12/1分）。
  function showPaywall() {
    if (paywallEl) {
      paywallEl.hidden = false;
      ensurePaywallLink();
    }
    updateUsageDisplay();
  }

  // 解除コードの有効化（第2週 Day 3）。何回でも再入力できる。
  function activateUnlockCode() {
    if (!unlockCodeInput) return;
    var result = InvoiceUnlock.activatePaid(storage, unlockCodeInput.value, new Date());
    if (result.ok) {
      if (unlockMessageEl) {
        unlockMessageEl.textContent = '有料プランが有効になりました。' +
          InvoiceUnlock.formatPaidUntil(result.paid.expiresAt) +
          'までチェック無制限でご利用いただけます。';
        unlockMessageEl.className = 'unlock-message ok';
      }
      unlockCodeInput.value = '';
    } else {
      if (unlockMessageEl) {
        unlockMessageEl.textContent = result.error;
        unlockMessageEl.className = 'unlock-message error';
      }
    }
    updateUsageDisplay();
  }
  if (unlockActivateBtn) {
    unlockActivateBtn.addEventListener('click', activateUnlockCode);
  }
  if (unlockCodeInput) {
    unlockCodeInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); activateUnlockCode(); }
    });
  }

  // チェック日時（ISO文字列）を「YYYY/MM/DD HH:MM」（ローカル時刻）で表示する。
  function formatCheckedAt(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return iso || '';
    function p(n) { return String(n).padStart(2, '0'); }
    return d.getFullYear() + '/' + p(d.getMonth() + 1) + '/' + p(d.getDate()) +
      ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  // 履歴一覧を描画する（新しいものが上）。
  function renderHistory() {
    if (!historyListEl) return;
    var entries = InvoiceHistory.loadHistory(storage);
    while (historyListEl.firstChild) historyListEl.removeChild(historyListEl.firstChild);
    if (historyEmptyEl) historyEmptyEl.style.display = entries.length ? 'none' : '';
    entries.slice().reverse().forEach(function (entry) {
      var item = document.createElement('div');
      item.className = 'history-item';

      var head = document.createElement('p');
      head.className = 'history-head';
      head.textContent = formatCheckedAt(entry.checkedAt) + '　' + (entry.fileName || '');
      item.appendChild(head);

      var meta = document.createElement('p');
      meta.className = 'history-meta';
      var parts = [];
      if (entry.issuerName) parts.push('発行者：' + entry.issuerName);
      if (entry.transactionDate) parts.push('取引日：' + entry.transactionDate);
      if (entry.registrationNumber) parts.push('登録番号：' + entry.registrationNumber);
      if (entry.totalAmount) parts.push('合計：' + entry.totalAmount + '円');
      meta.textContent = parts.join('　') || '—';
      item.appendChild(meta);

      var sum = document.createElement('p');
      sum.className = 'history-summary';
      var s = entry.summary || { ok: 0, ng: 0, na: 0 };
      sum.textContent = '判定 ○ ' + s.ok + '件 ／ × ' + s.ng + '件' + (s.na ? ' ／ — ' + s.na + '件' : '');
      item.appendChild(sum);

      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'history-delete';
      del.textContent = '削除';
      del.setAttribute('aria-label', 'この履歴を削除');
      del.addEventListener('click', function () {
        InvoiceHistory.deleteEntry(storage, entry.id);
        renderHistory();
      });
      item.appendChild(del);

      historyListEl.appendChild(item);
    });
  }

  if (historyClearBtn) {
    historyClearBtn.addEventListener('click', function () {
      if (typeof window.confirm === 'function' &&
          !window.confirm('チェック履歴をすべて削除します。よろしいですか？')) return;
      InvoiceHistory.clearHistory(storage);
      renderHistory();
    });
  }

  // チェック完了時に履歴を保存する。手修正前の抽出値と判定のスナップショット。
  // テキストが抽出できないPDF・読み込みエラーはチェック未完了のため保存しない。
  function saveHistoryForCard(card) {
    var st = card._invoiceState;
    if (!st) return;
    var checks = st.lastChecks || InvoiceChecker.checkInvoice(st.values);
    var summary = st.lastSummary || InvoiceChecker.summarize(checks);
    var now = new Date();
    var fileName = '';
    var h = card.querySelector('h2');
    if (h) fileName = h.textContent;
    var entry = InvoiceHistory.makeEntry(fileName, st.values, checks, summary, now);
    // 有料期間中のチェックは無料枠のカウンタを消費しない
    // （消費すると、期限切れ直後に無料枠が0になってしまうため）。
    // 履歴そのものは有料・無料にかかわらず保存する。
    if (InvoiceUnlock.isUnlimited(storage, now)) {
      InvoiceHistory.addHistoryEntry(storage, entry);
    } else {
      InvoiceHistory.recordCheck(storage, entry, now);
    }
    updateUsageDisplay();
    renderHistory();
  }

  pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';

  var NTA_URL = 'https://www.invoice-kohyo.nta.go.jp/';
  var UNREADABLE_MESSAGE = 'テキストが抽出できないPDFです。スキャンPDFは現在未対応です';

  // 借方（経費科目）の提案一覧（Day 4）。請求書1件＝仕訳1行。
  // フリーランスが受け取る請求書で頻出するものから、短い12科目に絞った。
  // 仕入高・租税公課・支払報酬は入れていない（理由はREADME参照）。
  var EXPENSE_ACCOUNTS = [
    { name: '通信費', example: '電話・インターネット・サーバー・ドメイン代' },
    { name: '外注工賃', example: 'デザイン・ライティング等の業務委託' },
    { name: '消耗品費', example: '文具・事務用品・小額の備品' },
    { name: '広告宣伝費', example: '広告出稿・チラシ・名刺印刷' },
    { name: '旅費交通費', example: '電車・バス・タクシー・出張の交通費' },
    { name: '地代家賃', example: '事務所・作業場の家賃' },
    { name: '水道光熱費', example: '電気・ガス・水道' },
    { name: '支払手数料', example: '振込手数料・決済手数料' },
    { name: '接待交際費', example: '取引先との飲食・手土産' },
    { name: '会議費', example: '会議室利用料・会議時の飲食' },
    { name: '新聞図書費', example: '書籍・雑誌・有料記事' },
    { name: '雑費', example: '上記に当てはまらない少額の経費' }
  ];
  var DEFAULT_CREDIT_ACCOUNT = '未払金';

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
    // 無料枠のゲート：今月のチェック件数＋このバッチで受け付け済みの件数で判定する。
    // 枠を使い切っているファイルはチェックを開始せず、料金案内を表示する。
    // 有料状態（第2週 Day 3）のときは無制限のため、ゲートを迂回する。
    var unlimited = InvoiceUnlock.isUnlimited(storage, new Date());
    var acceptedInBatch = 0;
    files.forEach(function (file) {
      if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
        renderError(file.name, 'PDFファイルを選択してください。');
        return;
      }
      var used = InvoiceHistory.countThisMonth(InvoiceHistory.loadUsage(storage), new Date()) + acceptedInBatch;
      if (!unlimited && used >= InvoiceHistory.FREE_LIMIT) {
        showPaywall();
        return;
      }
      acceptedInBatch++;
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
        saveHistoryForCard(card);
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

    // この請求書の状態。抽出値を手修正すると state.values が更新され、
    // チェック判定がその場で再計算される。CSV変換（次の作業）もここを参照する。
    var state = {
      values: {},
      debitAccount: '',
      creditAccount: DEFAULT_CREDIT_ACCOUNT
    };
    FIELD_LABELS.forEach(function (pair) {
      var item = items[pair[0]];
      state.values[pair[0]] = item ? (item.value || '') : '';
    });
    card._invoiceState = state;

    // --- 抽出値テーブル（Day 3、手修正可） ---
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
      input.setAttribute('data-key', key);
      input.addEventListener('input', function () {
        state.values[key] = input.value;
        updateChecks();
      });
      tdValue.appendChild(input);
      if (key === 'registrationNumber' && item.value) {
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

    // --- ○×チェック判定（Day 4） ---
    var checkSection = document.createElement('section');
    checkSection.className = 'checks';
    var checkTitle = document.createElement('h3');
    checkTitle.textContent = 'チェック結果';
    checkSection.appendChild(checkTitle);
    var summaryEl = document.createElement('p');
    summaryEl.className = 'check-summary';
    checkSection.appendChild(summaryEl);
    var checkTable = document.createElement('table');
    checkTable.className = 'checks-table';
    var checkThead = document.createElement('thead');
    var checkHeadRow = document.createElement('tr');
    ['判定', 'チェック項目', '内容'].forEach(function (label) {
      var th = document.createElement('th');
      th.textContent = label;
      checkHeadRow.appendChild(th);
    });
    checkThead.appendChild(checkHeadRow);
    checkTable.appendChild(checkThead);
    var checkTbody = document.createElement('tbody');
    checkTable.appendChild(checkTbody);
    checkSection.appendChild(checkTable);
    var disclaimer = document.createElement('p');
    disclaimer.className = 'check-disclaimer';
    disclaimer.textContent = 'この判定は参考表示です。登録番号は国税庁の公表サイトで最終確認してください。';
    checkSection.appendChild(disclaimer);
    card.appendChild(checkSection);

    function updateChecks() {
      var checks = InvoiceChecker.checkInvoice(state.values);
      var s = InvoiceChecker.summarize(checks);
      // 履歴保存用に、表示中の判定を状態に保持する。
      state.lastChecks = checks;
      state.lastSummary = s;
      summaryEl.textContent = '○ ' + s.ok + '件 ／ × ' + s.ng + '件' +
        (s.na ? ' ／ — ' + s.na + '件' : '') +
        (s.allOk ? ' — すべてのチェックが○です。' : ' — ×の項目を確認・修正してください。');
      summaryEl.className = 'check-summary ' + (s.allOk ? 'all-ok' : 'has-ng');
      while (checkTbody.firstChild) checkTbody.removeChild(checkTbody.firstChild);
      checks.forEach(function (c) {
        var tr = document.createElement('tr');
        var tdMark = document.createElement('td');
        tdMark.className = 'mark mark-' + c.status;
        tdMark.textContent = c.status === 'ok' ? '○' : (c.status === 'ng' ? '×' : '—');
        tr.appendChild(tdMark);
        var tdLabel = document.createElement('td');
        tdLabel.textContent = c.label;
        tr.appendChild(tdLabel);
        var tdDetail = document.createElement('td');
        tdDetail.textContent = c.detail;
        tr.appendChild(tdDetail);
        checkTbody.appendChild(tr);
      });
    }
    updateChecks();

    // --- 仕訳（手修正UI、Day 4） ---
    var accountSection = document.createElement('section');
    accountSection.className = 'accounts';
    var accountTitle = document.createElement('h3');
    accountTitle.textContent = '仕訳（手修正）';
    accountSection.appendChild(accountTitle);
    var accountNote = document.createElement('p');
    accountNote.className = 'note';
    accountNote.textContent = '請求書1件＝仕訳1行です。借方は経費科目の一覧から選び、貸方は未払金で固定しています（修正できます）。';
    accountSection.appendChild(accountNote);

    var debitField = document.createElement('div');
    debitField.className = 'account-field';
    var debitLabel = document.createElement('label');
    debitLabel.textContent = '借方（経費科目）';
    debitField.appendChild(debitLabel);
    var debitSelect = document.createElement('select');
    debitSelect.setAttribute('aria-label', '借方（経費科目）');
    var placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = '経費科目を選択してください';
    debitSelect.appendChild(placeholder);
    EXPENSE_ACCOUNTS.forEach(function (a) {
      var opt = document.createElement('option');
      opt.value = a.name;
      opt.textContent = a.name;
      debitSelect.appendChild(opt);
    });
    debitSelect.addEventListener('change', function () {
      state.debitAccount = debitSelect.value;
      var found = null;
      EXPENSE_ACCOUNTS.forEach(function (a) { if (a.name === debitSelect.value) found = a; });
      debitExample.textContent = found ? '例：' + found.example : '';
    });
    debitField.appendChild(debitSelect);
    var debitExample = document.createElement('p');
    debitExample.className = 'account-example';
    debitField.appendChild(debitExample);
    accountSection.appendChild(debitField);

    var creditField = document.createElement('div');
    creditField.className = 'account-field';
    var creditLabel = document.createElement('label');
    creditLabel.textContent = '貸方';
    creditField.appendChild(creditLabel);
    var creditInput = document.createElement('input');
    creditInput.type = 'text';
    creditInput.value = state.creditAccount;
    creditInput.setAttribute('aria-label', '貸方');
    creditInput.addEventListener('input', function () {
      state.creditAccount = creditInput.value;
    });
    creditField.appendChild(creditInput);
    accountSection.appendChild(creditField);

    card.appendChild(accountSection);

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

  // CSVダウンロード（マネーフォワード形式）
  // 要素がない場合は何もしない（index.html にCSVセクションがある前提）。
  var csvButton = document.getElementById('csv-download');
  var csvStatus = document.getElementById('csv-status');
  if (csvButton && csvStatus) {
  csvButton.addEventListener('click', function () {
    var cards = Array.prototype.slice.call(resultsEl.querySelectorAll('.file-card'));
    var invoices = [];
    cards.forEach(function (card) {
      var st = card._invoiceState;
      if (!st) return;
      var fileName = '';
      var h = card.querySelector('h2');
      if (h) fileName = h.textContent;
      invoices.push({
        fileName: fileName,
        values: st.values,
        debitAccount: st.debitAccount,
        creditAccount: st.creditAccount
      });
    });
    if (invoices.length === 0) {
      csvStatus.textContent = '請求書PDFを読み込んでください。';
      csvStatus.className = 'csv-status error';
      return;
    }
    var result = MoneyForwardCsv.build(invoices);
    if (!result.bytes) {
      csvStatus.textContent = 'CSVの文字コード変換が読み込めていません。ページを再読み込みしてください。';
      csvStatus.className = 'csv-status error';
      return;
    }
    if (result.rowCount === 0) {
      var reasons = result.skipped.map(function (s) {
        return (s.fileName || '請求書') + '：' + s.reason;
      }).join('／');
      csvStatus.textContent = '出力できる請求書がありません。' + reasons;
      csvStatus.className = 'csv-status error';
      return;
    }
    var blob = new Blob([result.bytes], { type: 'text/csv;charset=shift_jis' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = result.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    var msg = result.invoiceCount + '件の請求書を出力しました（'
      + result.rowCount + '行、合計 ' + result.totalAmount.toLocaleString('ja-JP')
      + '円）。ファイル名：' + result.filename;
    if (result.skipped.length) {
      msg += ' 出力しなかった請求書：' + result.skipped.map(function (s) {
        return (s.fileName || '請求書') + '（' + s.reason + '）';
      }).join('／');
    }
    csvStatus.textContent = msg;
    csvStatus.className = 'csv-status ok';
  });
  }

  // 第2週 Day 1：初期表示（今月の利用件数と履歴一覧）。
  updateUsageDisplay();
  renderHistory();
})();
