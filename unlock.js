/* 解除コード入力＋有料有効化（第2週 Day 3）。
* DOMに依存しない純粋関数。localStorage（ブラウザ内のみ）を使う。
* PDFや抽出データの外部送信は一切しない。
*
* 仕組み（実装指示書 §2）：
* - 解除コードは推測しにくいランダム文字列。コード自体に個人情報を含めない。
* - コードの発行・送付は手動で行い、自動化しない。
* - 有料状態はブラウザ内（LocalStorage）にだけ保存する。
* サーバー認証、アカウント、ログインは作らない。
* - 有料状態の有効期限は「有効化した日から30日後」。
* コードごとに期限を変える運用（例：月末まで等）はMVPでは実装しない。
* - 期限切れ後は自動で無料枠（月3件）に戻る。履歴は消さない。
*
*
* このファイルに入っているのはテスト用コード（TEST-20261202-UNLIMITED）のみ。
* 公開リポジトリに入れた文字列は誰でも読めるため、本番の有料ユーザーに
* 渡す解除コードをここに書いてはいけない。本番コードの運用
* （どこに置き、どう差し替えるか）はリリース前に Muse が別途決める。
* 候補：本番コードのSHA-256ハッシュだけをこのファイルに置き、
* 入力値をハッシュ化して照合する方式（ハッシュからはコードを復元できないため、
* 公開リポジトリに置いてもコード自体は漏れない）。ただし実装は未定。
*
* 有料期間中のチェックは無料枠のカウンタを消費しない。
* （消費すると、期限切れ直後に無料枠が0になって「無料枠に戻る」が
* 成り立たなくなるため。app.js の saveHistoryForCard が切り分ける。）
*/
(function (global) {
'use strict';

var PAID_KEY = 'invoice-check-paid-v1';
var PAID_VALID_DAYS = 30;

// テスト用コード。テスト用とはっきり分かる文字列にすること。
// 本番コードはここに書かない（上記の注意を参照）。
var TEST_CODE = 'TEST-20261202-UNLIMITED';

function safeParse(text) {
try {
return JSON.parse(text);
} catch (e) {
return null;
}
}

// コードの照合。空白を除いた完全一致（大文字・小文字は区別する）。
function isValidCode(code) {
return (code || '').trim() === TEST_CODE;
}

// 解除コードを検証し、正しければ有料状態を保存する。
// now はテスト用に注入できる現在日時（省略時は現在時刻）。
// 戻り値：{ ok: true, paid: {...}} または
// { ok: false, error: 'コードが正しくありません'}
function activatePaid(storage, code, now) {
if (!isValidCode(code)) {
return { ok: false, error: 'コードが正しくありません'};
}
var d = now instanceof Date? now: new Date(now || Date.now());
var expires = new Date(d.getTime() + PAID_VALID_DAYS * 24 * 60 * 60 * 1000);
var record = {
code: TEST_CODE,
activatedAt: d.toISOString(),
expiresAt: expires.toISOString()
};
storage.setItem(PAID_KEY, JSON.stringify(record));
return { ok: true, paid: record};
}

// 保存されている有料状態の記録を読み出す（壊れていれば null）。
function loadPaid(storage) {
var raw = storage.getItem(PAID_KEY);
if (!raw) return null;
var v = safeParse(raw);
return (v && typeof v === 'object' &&!Array.isArray(v))? v: null;
}

// 有料状態の判定。期限切れの記録はここで消す（無料枠に戻す。履歴は消さない）。
// 戻り値：{ active: 真偽, paid: 記録またはnull, expired: 期限切れだったか}
function getPaidStatus(storage, now) {
var record = loadPaid(storage);
if (!record ||!record.expiresAt) {
return { active: false, paid: null, expired: false};
}
var exp = new Date(record.expiresAt);
if (isNaN(exp.getTime())) {
return { active: false, paid: null, expired: false};
}
var d = now instanceof Date? now: new Date(now || Date.now());
if (d.getTime() >= exp.getTime()) {
storage.removeItem(PAID_KEY);
return { active: false, paid: record, expired: true};
}
return { active: true, paid: record, expired: false};
}

// チェック無制限かどうか（無料枠のゲートを迂回してよいか）。
function isUnlimited(storage, now) {
return getPaidStatus(storage, now).active;
}

// 有効期限（ISO文字列）を「YYYY年MM月DD日」（ローカル時刻）で表示する。
function formatPaidUntil(iso) {
var d = new Date(iso);
if (isNaN(d.getTime())) return iso || '';
return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
}

function clearPaid(storage) {
storage.removeItem(PAID_KEY);
}

global.InvoiceUnlock = {
PAID_KEY: PAID_KEY,
PAID_VALID_DAYS: PAID_VALID_DAYS,
TEST_CODE: TEST_CODE,
isValidCode: isValidCode,
activatePaid: activatePaid,
loadPaid: loadPaid,
getPaidStatus: getPaidStatus,
isUnlimited: isUnlimited,
formatPaidUntil: formatPaidUntil,
clearPaid: clearPaid
};
})(typeof window!== 'undefined'? window: globalThis);
