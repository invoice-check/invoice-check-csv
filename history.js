/* 履歴のローカル保存＋月3件の無料枠カウント（第2週 Day 1）。
 * DOMに依存しない純粋関数。localStorage（ブラウザ内のみ）を使う。
 * PDFや抽出データの外部送信は一切しない。
 *
 * 履歴1件＝チェック完了時のスナップショット。
 * PDF本体や抽出テキスト全文は保存しない。
 * 保存する項目：チェック日時、ファイル名、判定結果（○×10項目）、
 * 登録番号・発行者名・取引年月日・合計金額。
 *
 * 無料枠カウントは履歴とは別の月別カウンタ（キー：ローカル時刻の YYYY-MM）。
 * 履歴を削除しても枠は戻らない（削除で無料枠を増やせないようにするため）。
 * 月が変わるとキーが変わるため、カウントは自動で0から始まる。
 *
 * Stripe決済リンクURLは PAYMENT_URL（12/1分で設定する。現時点では空欄＝未設定）。
 * 11/30分では料金案内は文面のみで、リンクは出さない。
 */
(function (global) {
  'use strict';

  var HISTORY_KEY = 'invoice-check-history-v1';
  var USAGE_KEY = 'invoice-check-usage-v1';
  var FREE_LIMIT = 3;
  var PAYMENT_URL = '';

  function monthKey(date) {
    var d = date instanceof Date ? date : new Date(date);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }

  function safeParse(text) {
    try {
      return JSON.parse(text);
    } catch (e) {
      return null;
    }
  }

  function loadHistory(storage) {
    var raw = storage.getItem(HISTORY_KEY);
    if (!raw) return [];
    var v = safeParse(raw);
    return Array.isArray(v) ? v : [];
  }

  function saveHistory(storage, entries) {
    storage.setItem(HISTORY_KEY, JSON.stringify(entries || []));
  }

  function loadUsage(storage) {
    var raw = storage.getItem(USAGE_KEY);
    if (!raw) return {};
    var v = safeParse(raw);
    return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
  }

  function saveUsage(storage, usage) {
    storage.setItem(USAGE_KEY, JSON.stringify(usage || {}));
  }

  function countThisMonth(usage, now) {
    var u = usage || {};
    var n = Number(u[monthKey(now || new Date())]);
    return isNaN(n) ? 0 : n;
  }

  function canCheck(usage, now) {
    return countThisMonth(usage, now) < FREE_LIMIT;
  }

  // 履歴に1件追加するだけ。無料枠カウンタには触れない。
  // 有料期間中のチェックは無料枠を消費しないための分離
  // （消費すると、期限切れ直後に無料枠が0になって
  // 「期限切れ後は無料枠に戻る」が成り立たなくなるため）。
  function addHistoryEntry(storage, entry) {
    var entries = loadHistory(storage);
    entries.push(entry);
    saveHistory(storage, entries);
    return entries;
  }

  // チェック完了時に呼ぶ。履歴に1件追加し、月別カウンタを+1する。
  // 履歴削除ではカウンタは減らない（recordCheck 以外でカウンタは増えない）。
  function recordCheck(storage, entry, now) {
    addHistoryEntry(storage, entry);
    var usage = loadUsage(storage);
    var key = monthKey(now || new Date());
    var cur = Number(usage[key]);
    usage[key] = (isNaN(cur) ? 0 : cur) + 1;
    saveUsage(storage, usage);
    return { entries: loadHistory(storage), usage: usage };
  }

  function deleteEntry(storage, id) {
    var entries = loadHistory(storage).filter(function (e) { return e.id !== id; });
    saveHistory(storage, entries);
    return entries;
  }

  function clearHistory(storage) {
    saveHistory(storage, []);
    return [];
  }

  // チェック完了時のスナップショットを作る。checks は check.js の判定結果配列、
  // summary は InvoiceChecker.summarize の戻り値。
  function makeEntry(fileName, values, checks, summary, now) {
    var d = now instanceof Date ? now : new Date(now || Date.now());
    return {
      id: 'h' + d.getTime() + '-' + Math.floor(Math.random() * 100000).toString(36),
      checkedAt: d.toISOString(),
      fileName: fileName || '',
      checks: (checks || []).map(function (c) {
        return { id: c.id, label: c.label, status: c.status };
      }),
      summary: { ok: summary.ok, ng: summary.ng, na: summary.na },
      registrationNumber: values.registrationNumber || '',
      issuerName: values.issuerName || '',
      transactionDate: values.transactionDate || '',
      totalAmount: values.totalAmount || ''
    };
  }

  function formatCount(count) {
    return '今月 ' + count + '/' + FREE_LIMIT + '件';
  }

  global.InvoiceHistory = {
    HISTORY_KEY: HISTORY_KEY,
    USAGE_KEY: USAGE_KEY,
    FREE_LIMIT: FREE_LIMIT,
    PAYMENT_URL: PAYMENT_URL,
    monthKey: monthKey,
    loadHistory: loadHistory,
    saveHistory: saveHistory,
    loadUsage: loadUsage,
    saveUsage: saveUsage,
    countThisMonth: countThisMonth,
    canCheck: canCheck,
    addHistoryEntry: addHistoryEntry,
    recordCheck: recordCheck,
    deleteEntry: deleteEntry,
    clearHistory: clearHistory,
    makeEntry: makeEntry,
    formatCount: formatCount
  };
})(typeof window !== 'undefined' ? window : globalThis);
