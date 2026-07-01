/* vanish:// chat
 * ニックネーム制の、一定時間で消えるチャット。
 * データは Firebase Realtime Database で共有。firebase-config.js に自分のプロジェクト情報を設定してください。
 */
(function () {
  "use strict";

  const els = {
    log: document.getElementById("log"),
    input: document.getElementById("msgInput"),
    nickBtn: document.getElementById("nickBtn"),
    promptNick: document.getElementById("promptNick"),
    connDot: document.getElementById("connDot"),
    connLabel: document.getElementById("connLabel"),
    ttlSelect: document.getElementById("ttlSelect"),
    msgCount: document.getElementById("msgCount"),
    nickModal: document.getElementById("nickModal"),
    nickInput: document.getElementById("nickInput"),
    nickSubmit: document.getElementById("nickSubmit"),
    configWarn: document.getElementById("configWarn"),
  };

  const STORAGE_KEY = "vanish_nick";
  let nickname = localStorage.getItem(STORAGE_KEY) || "";
  let ttlSeconds = 3600;
  let db = null;
  const liveMessages = new Map(); // key -> {ts, el, fillEl}
  let purgeTimer = null;

  // ---------- Firebase config check ----------
  function firebaseConfigured() {
    return (
      typeof window.VANISH_FIREBASE_CONFIG === "object" &&
      window.VANISH_FIREBASE_CONFIG.databaseURL &&
      !window.VANISH_FIREBASE_CONFIG.databaseURL.includes("YOUR_")
    );
  }

  function setConnLabel(text, live) {
    els.connLabel.textContent = text;
    els.connDot.classList.toggle("live", !!live);
  }

  // ---------- Nickname modal ----------
  function openNickModal(forceMessage) {
    els.configWarn.textContent = forceMessage || "";
    els.nickInput.value = nickname || "";
    els.nickModal.classList.remove("hidden");
    setTimeout(() => els.nickInput.focus(), 30);
  }
  function closeNickModal() {
    els.nickModal.classList.add("hidden");
  }

  els.nickSubmit.addEventListener("click", submitNick);
  els.nickInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") submitNick();
  });
  function submitNick() {
    const v = els.nickInput.value.trim().replace(/\s+/g, "_").slice(0, 20);
    if (!v) return;
    nickname = v;
    localStorage.setItem(STORAGE_KEY, nickname);
    els.promptNick.textContent = nickname;
    closeNickModal();
    els.input.disabled = false;
    els.input.focus();
  }
  els.nickBtn.addEventListener("click", () => openNickModal());

  // ---------- Rendering ----------
  function fmtTime(ts) {
    const d = new Date(ts);
    return d.toLocaleTimeString("ja-JP", { hour12: false });
  }

  function renderMessage(key, data) {
    if (liveMessages.has(key)) return;
    const ts = typeof data.ts === "number" ? data.ts : Date.now();
    const wrap = document.createElement("div");
    wrap.className = "line" + (data.nick === nickname ? " self" : "");
    wrap.innerHTML =
      '<span class="ts">' + fmtTime(ts) + '</span>' +
      '<span class="nick">' + escapeHtml(data.nick || "anon") + "</span>" +
      '<span class="body">' + escapeHtml(data.text || "") + "</span>" +
      '<div class="decay"><div class="decay-fill"></div></div>';
    els.log.appendChild(wrap);
    els.log.scrollTop = els.log.scrollHeight;
    liveMessages.set(key, { ts, el: wrap, fillEl: wrap.querySelector(".decay-fill") });
    updateCount();
  }

  function removeMessageLocal(key, animate) {
    const rec = liveMessages.get(key);
    if (!rec) return;
    liveMessages.delete(key);
    if (animate) {
      rec.el.classList.add("expiring");
      setTimeout(() => rec.el.remove(), 520);
    } else {
      rec.el.remove();
    }
    updateCount();
  }

  function updateCount() {
    els.msgCount.textContent = liveMessages.size + " lines";
  }

  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  // ---------- Decay / purge loop ----------
  function tickDecay() {
    const now = Date.now();
    liveMessages.forEach((rec, key) => {
      const age = (now - rec.ts) / 1000;
      const remain = Math.max(0, 1 - age / ttlSeconds);
      rec.fillEl.style.width = remain * 100 + "%";
      rec.fillEl.classList.toggle("warn", remain <= 0.4 && remain > 0.15);
      rec.fillEl.classList.toggle("crit", remain <= 0.15);
      if (age >= ttlSeconds) {
        removeMessageLocal(key, true);
        if (db) db.ref("messages/" + key).remove().catch(() => {});
      }
    });
  }

  // ---------- Firebase wiring ----------
  function initFirebase() {
    if (!firebaseConfigured()) {
      setConnLabel("設定が必要", false);
      openNickModal(
        "firebase-config.js に Firebase プロジェクトの設定値がまだ入力されていません。README を参照してセットアップしてください。"
      );
      els.ttlSelect.disabled = true;
      return;
    }

    firebase.initializeApp(window.VANISH_FIREBASE_CONFIG);
    db = firebase.database();

    db.ref(".info/connected").on("value", (snap) => {
      setConnLabel(snap.val() ? "live" : "reconnecting…", !!snap.val());
    });

    // 共有TTL設定
    const ttlRef = db.ref("config/ttlSeconds");
    ttlRef.on("value", (snap) => {
      const v = snap.val();
      if (typeof v === "number" && v > 0) {
        ttlSeconds = v;
        els.ttlSelect.value = String(v);
      }
    });
    els.ttlSelect.addEventListener("change", () => {
      const v = parseInt(els.ttlSelect.value, 10);
      ttlSeconds = v;
      ttlRef.set(v);
    });

    // 直近メッセージのみ購読(古いログは追わない)
    const msgsRef = db.ref("messages").orderByChild("ts").limitToLast(200);
    msgsRef.on("child_added", (snap) => {
      const data = snap.val();
      if (!data || typeof data.ts !== "number") return;
      const age = (Date.now() - data.ts) / 1000;
      if (age >= ttlSeconds) {
        snap.ref.remove().catch(() => {});
        return;
      }
      renderMessage(snap.key, data);
    });
    msgsRef.on("child_removed", (snap) => {
      removeMessageLocal(snap.key, false);
    });

    // 送信
    els.input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      const text = els.input.value.trim();
      if (!text || !nickname) return;
      db.ref("messages").push({
        nick: nickname,
        text: text,
        ts: firebase.database.ServerValue.TIMESTAMP,
      });
      els.input.value = "";
    });

    purgeTimer = setInterval(tickDecay, 300);

    if (nickname) {
      els.promptNick.textContent = nickname;
      els.input.disabled = false;
    } else {
      openNickModal();
    }
  }

  document.addEventListener("DOMContentLoaded", initFirebase);
})();
