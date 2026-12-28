    (function () {
      "use strict";

      // =========================================================
      // Difficulty Configurations (Rectangular Board & Larger 1:1 Square Pieces)
      // =========================================================
      const DIFFICULTIES = {
        beginner: {
          key: "beginner",
          label: "初級",
          cols: 60,
          rows: 40,
          boardW: 1200,
          boardH: 800,
          total: 2400,
          workZoom: 4.2,
          maxZoom: 11,
          desc: "60 × 40 ＝ 2,400ピース（大きめピースでじっくり楽しめる本格入門）"
        },
        intermediate: {
          key: "intermediate",
          label: "中級",
          cols: 125,
          rows: 80,
          boardW: 1250,
          boardH: 800,
          total: 10000,
          workZoom: 8.4,
          maxZoom: 22,
          desc: "125 × 80 ＝ 10,000ピース（純白1万ピースの大台）"
        },
        advanced: {
          key: "advanced",
          label: "上級",
          cols: 250,
          rows: 160,
          boardW: 1250,
          boardH: 800,
          total: 40000,
          workZoom: 16.8,
          maxZoom: 42,
          desc: "250 × 160 ＝ 40,000ピース（250×160の究極ホワイトパズル）"
        }
      };

      let BOARD_W = DIFFICULTIES.beginner.boardW;
      let BOARD_H = DIFFICULTIES.beginner.boardH;
      const FRAME_PAD = 150;
      const TABLE_MARGIN_X = 420;
      const TABLE_MARGIN_TOP = 260;
      const TABLE_MARGIN_BOT = 220;
      let TABLE_MIN_X = -BOARD_W / 2 - TABLE_MARGIN_X;
      let TABLE_MAX_X = BOARD_W / 2 + TABLE_MARGIN_X;
      let TABLE_MIN_Y = -BOARD_H / 2 - TABLE_MARGIN_TOP;
      let TABLE_MAX_Y = BOARD_H / 2 + TABLE_MARGIN_BOT;
      const CLICK_MOVE_THRESHOLD = 6;
      const MAX_BOX_SURFACE = 120;
      const BOX_PIECE_VISUAL_SIZE = 32; // Crisp uniform visual piece size inside the box!
      const BASE_GAME_MIN_PER_REAL_SEC = 0.5; // 1 in-game hour = 2 real minutes

      let NOTEBOOK_WORLD_X = -BOARD_W / 2 - 116;
      const NOTEBOOK_WORLD_Y = -50;
      const NOTEBOOK_WORLD_ROT = -0.06;

      const APP_VERSION = "2.0";
      const STORAGE_BASE = "TeamRYO_WhitePuzzleProd_v1_";
      // 12時間ごとのループBGM（6:00〜18:00 昼用 / 18:00〜翌6:00 夜用）
      const BGM_DAY_SRC = "./assets/audio/bgm_day.mp3";
      const BGM_NIGHT_SRC = "./assets/audio/bgm_night.mp3";
      const BGM_MAX_VOL = 0.38;
      const BGM_FADE_SEC = 2.5;
      const LAST_DIFF_KEY = STORAGE_BASE + "last_difficulty";
      const ORIENT_KEY = STORAGE_BASE + "board_orientation";

      // Active stage metrics (updated on loadDifficulty / syncBoardGeometry)
      let currentDiff = DIFFICULTIES.beginner;
      let COLS = currentDiff.cols;
      let ROWS = currentDiff.rows;
      let TOTAL_PIECES = currentDiff.total;
      let PW = currentDiff.boardW / COLS;
      let PH = currentDiff.boardH / ROWS;
      let SNAP_DIST = PW * 0.36;

      // High-performance Typed Arrays for up to 40,000 pieces
      let pInBox = new Uint8Array(0);
      let pX = new Float32Array(0);
      let pY = new Float32Array(0);
      let pRot = new Uint8Array(0);
      let pGroup = new Int32Array(0);
      let pZ = new Int32Array(0);
      let pTop = new Int8Array(0);
      let pRight = new Int8Array(0);
      let pBottom = new Int8Array(0);
      let pLeft = new Int8Array(0);

      // Sparse board structures for O(visible) rendering & O(cluster) movement/snap
      let boardIds = []; // Active piece IDs on board (ordered by z)
      let groupMembers = new Map(); // groupId -> number[] (only for pieces on board)
      let boxPool = []; // Remaining piece IDs in box (shuffled)
      let boxSurface = []; // Top-layer visible grabbable items: { id, bx, by, bz }

      const state = {
        seed: 20261224,
        cleared: false,
        gameMinutes: 600,
        dayCount: 1,
        timeSpeed: 1,
        playSeconds: 0,
        muted: false,
        bgmEnabled: false,
        immersive: false,

        camX: 0,
        camY: -28,
        zoom: 0.72,
        targetZoom: 0.72,

        dragGroupId: null,
        dragAnchorPieceId: -1,
        dragStartScreenX: 0,
        dragStartScreenY: 0,
        dragLastWorldX: 0,
        dragLastWorldY: 0,
        dragMoved: false,
        snapPreview: null,

        zCounter: 10,
        boxZCounter: 1000,
        boxDragPieceId: -1,
        boxDragPointerId: null,
        boxDragMoved: false,
        boxDragStartX: 0,
        boxDragStartY: 0,

        vcX: window.innerWidth * 0.5,
        vcY: window.innerHeight * 0.5,
        vcVisible: false,
        vcGrabSource: null,
        vcHoveredBtn: null,
        notebookHovered: false,
        loupeEnabled: true,
        touchLoupeActive: false,
        touchLoupeX: 0,
        touchLoupeY: 0,

        snapFx: [],
        maxClusterSize: 0,
        boardOrientation: "landscape",
        onTitleScreen: true
      };

      function syncBoardGeometry() {
        const isPortrait = state.boardOrientation === "portrait";
        BOARD_W = isPortrait ? currentDiff.boardH : currentDiff.boardW;
        BOARD_H = isPortrait ? currentDiff.boardW : currentDiff.boardH;
        TABLE_MIN_X = -BOARD_W / 2 - TABLE_MARGIN_X;
        TABLE_MAX_X = BOARD_W / 2 + TABLE_MARGIN_X;
        TABLE_MIN_Y = -BOARD_H / 2 - TABLE_MARGIN_TOP;
        TABLE_MAX_Y = BOARD_H / 2 + TABLE_MARGIN_BOT;
        NOTEBOOK_WORLD_X = -BOARD_W / 2 - 116;
        PW = currentDiff.boardW / COLS;
        PH = currentDiff.boardH / ROWS;
        SNAP_DIST = PW * 0.36;
      }

      function updateBoardOrientButton() {
        const btn = document.getElementById("btn-board-orient");
        if (!btn) return;
        const isPortrait = state.boardOrientation === "portrait";
        btn.textContent = isPortrait ? "↕ 縦盤面" : "↔ 横盤面";
        btn.classList.toggle("active", isPortrait);
      }

      function setBoardOrientation(nextOrient, silent) {
        const normalized = nextOrient === "portrait" ? "portrait" : "landscape";
        if (state.boardOrientation === normalized) {
          syncBoardGeometry();
          updateBoardOrientButton();
          return;
        }
        const prev = state.boardOrientation;
        state.boardOrientation = normalized;
        syncBoardGeometry();

        // Rotate all placed/merged pieces 90 deg in-place without breaking clusters
        if (prev === "landscape" && normalized === "portrait") {
          for (let i = 0; i < boardIds.length; i++) {
            const id = boardIds[i];
            const nx = -pY[id];
            const ny = pX[id];
            pX[id] = nx;
            pY[id] = ny;
            pRot[id] = (pRot[id] + 1) % 4;
          }
        } else if (prev === "portrait" && normalized === "landscape") {
          for (let i = 0; i < boardIds.length; i++) {
            const id = boardIds[i];
            const nx = pY[id];
            const ny = -pX[id];
            pX[id] = nx;
            pY[id] = ny;
            pRot[id] = (pRot[id] + 3) % 4;
          }
        }

        try {
          localStorage.setItem(ORIENT_KEY, normalized);
        } catch (e) {}
        updateBoardOrientButton();
        fitCameraToTable();
        saveToStorage(getAutoSaveKey(), true);
        if (!silent) {
          const dimLabel = normalized === "portrait"
            ? currentDiff.rows + "×" + currentDiff.cols
            : currentDiff.cols + "×" + currentDiff.rows;
          showToast("盤面を" + (normalized === "portrait" ? "縦長" : "横長") + "（" + dimLabel + "）に切り替えました");
        }
      }

      function fmtNum(n) {
        return Number(n).toLocaleString("ja-JP");
      }

      // =========================================================
      // Seeded PRNG
      // =========================================================
      function mulberry32(a) {
        return function () {
          let t = (a += 0x6d2b79f5);
          t = Math.imul(t ^ (t >>> 15), t | 1);
          t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
      }

      function shuffleInPlace(arr, rng) {
        for (let i = arr.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          const tmp = arr[i];
          arr[i] = arr[j];
          arr[j] = tmp;
        }
      }

      // =========================================================
      // Web Audio Synthesized Tactile Sounds
      // =========================================================
      let audioCtx = null;
      function ensureAudio() {
        if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
          audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        }
        if (audioCtx && audioCtx.state === "suspended") {
          audioCtx.resume().catch(() => {});
        }
      }

      function playTone(freq, dur, type, vol, slideTo) {
        if (state.muted || !audioCtx) return;
        try {
          const now = audioCtx.currentTime;
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = type || "triangle";
          osc.frequency.setValueAtTime(freq, now);
          if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + dur);
          gain.gain.setValueAtTime(vol || 0.08, now);
          gain.gain.exponentialRampToValueAtTime(0.0008, now + dur);
          osc.connect(gain);
          gain.connect(audioCtx.destination);
          osc.start(now);
          osc.stop(now + dur + 0.02);
        } catch (e) {}
      }

      function playPickSound() {
        playTone(320, 0.06, "sine", 0.065, 420);
      }

      function playRotateSound() {
        playTone(460, 0.055, "triangle", 0.055, 580);
      }

      function playSnapSound() {
        playTone(540, 0.09, "triangle", 0.11, 780);
        setTimeout(() => playTone(820, 0.12, "sine", 0.09, 1080), 42);
      }

      function playClearSound() {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
          setTimeout(() => playTone(f, 0.34, "triangle", 0.11), idx * 110);
        });
      }

      // =========================================================
      // Storage Keys & Delta Save / Load (Lightweight for 40,000!)
      // =========================================================
      function getAutoSaveKey(diffKey) {
        return STORAGE_BASE + (diffKey || currentDiff.key) + "_autosave";
      }

      function getSlotKey(slotNum, diffKey) {
        return STORAGE_BASE + (diffKey || currentDiff.key) + "_slot_" + slotNum;
      }

      function buildSavePayload() {
        const isPortrait = state.boardOrientation === "portrait";
        const boardData = [];
        for (let i = 0; i < boardIds.length; i++) {
          const id = boardIds[i];
          const lx = isPortrait ? pY[id] : pX[id];
          const ly = isPortrait ? -pX[id] : pY[id];
          const lrot = isPortrait ? (pRot[id] + 3) % 4 : pRot[id];
          boardData.push([
            id,
            Math.round(lx * 100) / 100,
            Math.round(ly * 100) / 100,
            lrot,
            pGroup[id]
          ]);
        }
        return {
          version: 4,
          diffKey: currentDiff.key,
          cols: COLS,
          rows: ROWS,
          seed: state.seed,
          cleared: state.cleared,
          gameMinutes: state.gameMinutes,
          dayCount: state.dayCount,
          playSeconds: Math.floor(state.playSeconds),
          maxClusterSize: state.maxClusterSize,
          board: boardData,
          savedAt: new Date().toISOString()
        };
      }

      function saveToStorage(key, silent) {
        try {
          const payload = buildSavePayload();
          localStorage.setItem(key, JSON.stringify(payload));
          if (!silent) showToast("進行状況を保存しました");
          return true;
        } catch (e) {
          if (!silent) showToast("保存容量の上限です。JSON書き出しをご利用ください");
          return false;
        }
      }

      function readStorageMeta(key) {
        try {
          const raw = localStorage.getItem(key);
          if (!raw) return null;
          return JSON.parse(raw);
        } catch (e) {
          return null;
        }
      }

      function isCompatibleSave(data, diffKey) {
        const cfg = DIFFICULTIES[diffKey];
        if (!cfg || !data) return false;
        return data.diffKey === cfg.key && data.cols === cfg.cols && data.rows === cfg.rows;
      }

      function migrateLegacySavesIfNeeded() {
        let removedCount = 0;
        try {
          Object.keys(DIFFICULTIES).forEach((k) => {
            const keys = [getAutoSaveKey(k), getSlotKey(1, k), getSlotKey(2, k), getSlotKey(3, k)];
            keys.forEach((storageKey) => {
              const raw = localStorage.getItem(storageKey);
              if (!raw) return;
              try {
                const parsed = JSON.parse(raw);
                if (!isCompatibleSave(parsed, k)) {
                  localStorage.removeItem(storageKey);
                  removedCount++;
                }
              } catch (e) {
                localStorage.removeItem(storageKey);
                removedCount++;
              }
            });
          });
        } catch (e) {}
        return removedCount;
      }

      function updateTitleScreenUI() {
        const labelEl = document.getElementById("title-start-label");
        const metaEl = document.getElementById("title-start-meta");
        if (!labelEl || !metaEl) return;
        const meta = readStorageMeta(getAutoSaveKey(currentDiff.key));
        const hasProgress =
          meta &&
          isCompatibleSave(meta, currentDiff.key) &&
          ((Array.isArray(meta.board) && meta.board.length > 0) || (meta.playSeconds || 0) > 5);
        const dimStr =
          state.boardOrientation === "portrait"
            ? currentDiff.rows + "×" + currentDiff.cols
            : currentDiff.cols + "×" + currentDiff.rows;
        if (hasProgress) {
          const linked = meta.maxClusterSize >= 2 ? meta.maxClusterSize : 0;
          labelEl.textContent = "▶ つづきから";
          metaEl.textContent =
            currentDiff.label +
            " " +
            fmtNum(currentDiff.total) +
            "（" +
            dimStr +
            "） · 連結 " +
            fmtNum(linked) +
            " · ⏱ " +
            formatDuration(meta.playSeconds || 0);
        } else {
          labelEl.textContent = "🧩 パズルをはじめる";
          metaEl.textContent = currentDiff.label + " " + fmtNum(currentDiff.total) + "ピース（" + dimStr + "）";
        }
      }

      function showTitleScreen() {
        state.onTitleScreen = true;
        updateTitleScreenUI();
        const el = document.getElementById("title-screen");
        if (el) el.classList.remove("hidden");
      }

      function dismissTitleScreen() {
        state.onTitleScreen = false;
        const el = document.getElementById("title-screen");
        if (el) el.classList.add("hidden");
        ensureAudio();
        fitCameraToTable();
      }

      function applySavePayload(data) {
        if (!data || data.diffKey !== currentDiff.key || data.cols !== COLS || data.rows !== ROWS) return false;
        const backup = buildSavePayload();
        try {
          initPiecesData(data.seed || state.seed);
          state.cleared = Boolean(data.cleared);
          state.gameMinutes = typeof data.gameMinutes === "number" ? data.gameMinutes : 600;
          state.dayCount = typeof data.dayCount === "number" ? data.dayCount : 1;
          state.playSeconds = typeof data.playSeconds === "number" ? data.playSeconds : 0;

          const isPortrait = state.boardOrientation === "portrait";
          const boardList = Array.isArray(data.board) ? data.board : [];
          const onBoardSet = new Set();
          boardIds = [];
          groupMembers = new Map();
          state.zCounter = 10;

          for (let i = 0; i < boardList.length; i++) {
            const row = boardList[i];
            if (!Array.isArray(row) || row.length < 5) continue;
            const id = row[0] | 0;
            if (id < 0 || id >= TOTAL_PIECES) continue;
            pInBox[id] = 0;
            const lx = Number(row[1]) || 0;
            const ly = Number(row[2]) || 0;
            const lrot = ((row[3] | 0) % 4 + 4) % 4;
            pX[id] = isPortrait ? -ly : lx;
            pY[id] = isPortrait ? lx : ly;
            pRot[id] = isPortrait ? (lrot + 1) % 4 : lrot;
            const gid = row[4] | 0;
            pGroup[id] = gid >= 0 && gid < TOTAL_PIECES ? gid : id;
            pZ[id] = ++state.zCounter;
            boardIds.push(id);
            onBoardSet.add(id);
            let arr = groupMembers.get(pGroup[id]);
            if (!arr) {
              arr = [];
              groupMembers.set(pGroup[id], arr);
            }
            arr.push(id);
          }

          // Rebuild boxPool excluding pieces already on board
          rebuildBoxPoolAndSurface(onBoardSet);
          recomputeMaxCluster();
          updateHUDCounts();
          drawBoxPile();
          document.getElementById("clear-banner").classList.toggle("show", state.cleared);
          return true;
        } catch (e) {
          applySavePayload(backup);
          return false;
        }
      }

      // =========================================================
      // Piece Generation & Box Surface Management
      // =========================================================
      function initPiecesData(seed) {
        state.seed = seed || 20261224;
        const rng = mulberry32(state.seed);
        pInBox = new Uint8Array(TOTAL_PIECES);
        pInBox.fill(1);
        pX = new Float32Array(TOTAL_PIECES);
        pY = new Float32Array(TOTAL_PIECES);
        pRot = new Uint8Array(TOTAL_PIECES);
        pGroup = new Int32Array(TOTAL_PIECES);
        pZ = new Int32Array(TOTAL_PIECES);
        pTop = new Int8Array(TOTAL_PIECES);
        pRight = new Int8Array(TOTAL_PIECES);
        pBottom = new Int8Array(TOTAL_PIECES);
        pLeft = new Int8Array(TOTAL_PIECES);

        for (let r = 0; r < ROWS; r++) {
          for (let c = 0; c < COLS; c++) {
            const id = r * COLS + c;
            pGroup[id] = id;
            pRot[id] = Math.floor(rng() * 4);
            // Horizontal edges (top/bottom)
            pTop[id] = r === 0 ? 0 : -pBottom[(r - 1) * COLS + c];
            pBottom[id] = r === ROWS - 1 ? 0 : (rng() < 0.5 ? 1 : -1);
            // Vertical edges (left/right)
            pLeft[id] = c === 0 ? 0 : -pRight[r * COLS + (c - 1)];
            pRight[id] = c === COLS - 1 ? 0 : (rng() < 0.5 ? 1 : -1);
          }
        }

        boardIds = [];
        groupMembers = new Map();
        state.dragGroupId = null;
        state.dragAnchorPieceId = -1;
        state.boxDragPieceId = -1;
        state.snapPreview = null;
        state.vcGrabSource = null;
        state.maxClusterSize = 0;
        rebuildBoxPoolAndSurface(null);
      }

      function rebuildBoxPoolAndSurface(excludeSet) {
        const rng = mulberry32((state.seed ^ (Date.now() & 0xffff)) >>> 0);
        boxPool = [];
        for (let i = 0; i < TOTAL_PIECES; i++) {
          if (excludeSet && excludeSet.has(i)) continue;
          if (pInBox[i]) boxPool.push(i);
        }
        shuffleInPlace(boxPool, rng);
        boxSurface = [];
        refillBoxSurface();
      }

      function refillBoxSurface() {
        const surfaceSet = new Set(boxSurface.map((it) => it.id));
        while (boxSurface.length < MAX_BOX_SURFACE && boxPool.length > 0) {
          const id = boxPool.pop();
          if (!pInBox[id] || surfaceSet.has(id)) continue;
          surfaceSet.add(id);
          state.boxZCounter += 1;
          boxSurface.push({
            id,
            bx: 0.1 + Math.random() * 0.8,
            by: 0.08 + Math.random() * 0.84,
            bz: state.boxZCounter
          });
        }
      }

      function shakeBoxPieces() {
        const totalInBox = TOTAL_PIECES - boardIds.length;
        if (totalInBox === 0) {
          showToast("パズルの箱は空です");
          return;
        }
        // Return current surface items into boxPool, shuffle all, and draw a fresh surface layer!
        for (let i = 0; i < boxSurface.length; i++) {
          if (pInBox[boxSurface[i].id]) boxPool.push(boxSurface[i].id);
        }
        boxSurface = [];
        const rng = mulberry32((Date.now() ^ (Math.random() * 1e9)) >>> 0);
        shuffleInPlace(boxPool, rng);
        refillBoxSurface();
        for (let i = 0; i < boxSurface.length; i++) {
          pRot[boxSurface[i].id] = Math.floor(Math.random() * 4);
        }
        playPickSound();
        drawBoxPile();
        showToast("箱の中をゆすって新しいピースを上にしました");
      }

      function removeFromBoxSurface(id) {
        const idx = boxSurface.findIndex((it) => it.id === id);
        if (idx >= 0) boxSurface.splice(idx, 1);
      }

      function addPieceToBoard(id, wx, wy) {
        if (!pInBox[id]) return;
        pInBox[id] = 0;
        pX[id] = wx;
        pY[id] = wy;
        pGroup[id] = id;
        pZ[id] = ++state.zCounter;
        boardIds.push(id);
        groupMembers.set(id, [id]);
        removeFromBoxSurface(id);
        if (boxSurface.length < MAX_BOX_SURFACE - 16) refillBoxSurface();
        recomputeMaxCluster();
        updateHUDCounts();
      }

      function returnGroupToBoxAt(gid, clientX, clientY) {
        const members = groupMembers.get(gid);
        if (!members || members.length === 0) return;
        const rect = boxCanvas.getBoundingClientRect();
        const baseBx = Math.max(0.1, Math.min(0.9, (clientX - rect.left) / Math.max(1, rect.width)));
        const baseBy = Math.max(0.1, Math.min(0.9, (clientY - rect.top) / Math.max(1, rect.height)));
        const removeSet = new Set(members);

        for (let i = 0; i < members.length; i++) {
          const id = members[i];
          pInBox[id] = 1;
          pGroup[id] = id;
          pRot[id] = Math.floor(Math.random() * 4);
          state.boxZCounter += 1;
          const jitterX = i === 0 ? 0 : (Math.random() - 0.5) * 0.14;
          const jitterY = i === 0 ? 0 : (Math.random() - 0.5) * 0.14;
          if (boxSurface.length < MAX_BOX_SURFACE + 20) {
            boxSurface.push({
              id,
              bx: Math.max(0.08, Math.min(0.92, baseBx + jitterX)),
              by: Math.max(0.08, Math.min(0.92, baseBy + jitterY)),
              bz: state.boxZCounter
            });
          } else {
            boxPool.push(id);
          }
        }

        groupMembers.delete(gid);
        boardIds = boardIds.filter((id) => !removeSet.has(id));
        playPickSound();
        recomputeMaxCluster();
        updateHUDCounts();
        drawBoxPile();
        saveToStorage(getAutoSaveKey(), true);
      }

      function returnAllBoardPiecesToBox() {
        if (boardIds.length === 0) {
          showToast("盤面に戻すピースはありません");
          return;
        }
        const looseIds = [];
        const keptIds = [];
        for (let i = 0; i < boardIds.length; i++) {
          const id = boardIds[i];
          const members = groupMembers.get(pGroup[id]);
          if (members && members.length >= 2) {
            keptIds.push(id);
          } else {
            looseIds.push(id);
          }
        }
        if (looseIds.length === 0) {
          showToast("合体済みのピースはそのまま残しています（戻せるバラのピースはありません）");
          return;
        }

        state.dragGroupId = null;
        state.dragAnchorPieceId = -1;
        state.boxDragPieceId = -1;
        state.snapPreview = null;
        state.vcGrabSource = null;
        boxContainer.classList.remove("drop-hover");
        if (keptIds.length === 0) {
          state.cleared = false;
          document.getElementById("clear-banner").classList.remove("show");
        }

        for (let i = 0; i < looseIds.length; i++) {
          const id = looseIds[i];
          groupMembers.delete(pGroup[id]);
          pInBox[id] = 1;
          pGroup[id] = id;
          pRot[id] = Math.floor(Math.random() * 4);
        }
        boardIds = keptIds;
        rebuildBoxPoolAndSurface(null);
        recomputeMaxCluster();
        playPickSound();
        updateHUDCounts();
        drawBoxPile();
        saveToStorage(getAutoSaveKey(), true);
        if (keptIds.length > 0) {
          showToast("バラの " + fmtNum(looseIds.length) + " ピースを箱に戻しました（合体済みの " + fmtNum(keptIds.length) + " ピースは残しています）");
        } else {
          showToast("盤面の " + fmtNum(looseIds.length) + " ピースを箱に戻しました");
        }
      }

      function drawRandomPieceFromBox(targetWx, targetWy, silent) {
        refillBoxSurface();
        let chosenId = -1;
        if (boxSurface.length > 0) {
          const idx = Math.floor(Math.random() * boxSurface.length);
          chosenId = boxSurface[idx].id;
        } else if (boxPool.length > 0) {
          while (boxPool.length > 0) {
            const id = boxPool.pop();
            if (pInBox[id]) {
              chosenId = id;
              break;
            }
          }
        }
        if (chosenId < 0) {
          if (!silent) showToast("パズルの箱は空です");
          return -1;
        }

        const spread = Math.max(PW * 2.2, 18 / Math.max(0.5, state.zoom));
        const wx = typeof targetWx === "number" ? targetWx : state.camX + (Math.random() - 0.5) * spread * 2;
        const wy = typeof targetWy === "number" ? targetWy : state.camY + (Math.random() - 0.5) * spread * 2;
        const clampedX = Math.max(-BOARD_W / 2 - FRAME_PAD + PW, Math.min(BOARD_W / 2 + FRAME_PAD - PW, wx));
        const clampedY = Math.max(-BOARD_H / 2 - FRAME_PAD + PH, Math.min(BOARD_H / 2 + FRAME_PAD - PH, wy));

        addPieceToBoard(chosenId, clampedX, clampedY);
        if (!silent) {
          playPickSound();
          drawBoxPile();
          saveToStorage(getAutoSaveKey(), true);
        }
        return chosenId;
      }

      function bringGroupToFront(gid) {
        const members = groupMembers.get(gid);
        if (!members) return;
        const mSet = new Set(members);
        boardIds = boardIds.filter((id) => !mSet.has(id));
        for (let i = 0; i < members.length; i++) {
          const id = members[i];
          pZ[id] = ++state.zCounter;
          boardIds.push(id);
        }
      }

      function recomputeMaxCluster() {
        let best = 0;
        groupMembers.forEach((arr) => {
          if (arr.length > best) best = arr.length;
        });
        state.maxClusterSize = best;
      }

      function updateHUDCounts() {
        const remaining = TOTAL_PIECES - boardIds.length;
        document.getElementById("box-count-text").textContent = "残り " + fmtNum(remaining);
        const linked = state.maxClusterSize >= 2 || (boardIds.length === TOTAL_PIECES && state.cleared) ? state.maxClusterSize : 0;
        document.getElementById("progress-text").textContent = "連結 " + fmtNum(linked) + " / " + fmtNum(TOTAL_PIECES);
        document.getElementById("btn-diff-modal").textContent = "🎯 " + currentDiff.label + " " + fmtNum(TOTAL_PIECES);
      }

      // =========================================================
      // Rotation, Snapping & Cluster Merging (O(cluster) fast!)
      // =========================================================
      function rotateVec90(dx, dy) {
        return [-dy, dx];
      }

      function rotateGroup90(gid, anchorId) {
        const members = groupMembers.get(gid);
        if (!members || members.length === 0) return;
        const ax = anchorId >= 0 ? pX[anchorId] : pX[members[0]];
        const ay = anchorId >= 0 ? pY[anchorId] : pY[members[0]];
        for (let i = 0; i < members.length; i++) {
          const id = members[i];
          const dx = pX[id] - ax;
          const dy = pY[id] - ay;
          const [rx, ry] = rotateVec90(dx, dy);
          pX[id] = ax + rx;
          pY[id] = ay + ry;
          pRot[id] = (pRot[id] + 1) % 4;
        }
        playRotateSound();
        const snap = findSnapForGroup(gid);
        if (snap) {
          commitGroupSnap(gid, snap);
        } else {
          saveToStorage(getAutoSaveKey(), true);
        }
      }

      function expectedOffsetForNeighbor(dc, dr, rot) {
        const ox = dc * PW;
        const oy = dr * PH;
        if (rot === 0) return [ox, oy];
        if (rot === 1) return [-oy, ox];
        if (rot === 2) return [-ox, -oy];
        return [oy, -ox];
      }

      function findSnapForGroup(gid) {
        const members = groupMembers.get(gid);
        if (!members || members.length === 0) return null;
        let best = null;
        let bestDist = SNAP_DIST;

        const dirs = [
          [0, -1],
          [1, 0],
          [0, 1],
          [-1, 0]
        ];

        for (let i = 0; i < members.length; i++) {
          const id = members[i];
          const c = id % COLS;
          const r = (id / COLS) | 0;
          const rot = pRot[id];

          for (let d = 0; d < 4; d++) {
            const nc = c + dirs[d][0];
            const nr = r + dirs[d][1];
            if (nc < 0 || nc >= COLS || nr < 0 || nr >= ROWS) continue;
            const nid = nr * COLS + nc;
            if (pInBox[nid] || pGroup[nid] === gid) continue;
            if (pRot[nid] !== rot) continue;

            const [ex, ey] = expectedOffsetForNeighbor(dirs[d][0], dirs[d][1], rot);
            const targetX = pX[nid] - ex;
            const targetY = pY[nid] - ey;
            const dist = Math.hypot(pX[id] - targetX, pY[id] - targetY);
            if (dist < bestDist) {
              bestDist = dist;
              best = {
                targetGroupId: pGroup[nid],
                dx: targetX - pX[id],
                dy: targetY - pY[id],
                fxX: (pX[nid] + targetX) * 0.5,
                fxY: (pY[nid] + targetY) * 0.5
              };
            }
          }
        }
        return best;
      }

      function commitGroupSnap(gid, snap) {
        const moving = groupMembers.get(gid);
        const target = groupMembers.get(snap.targetGroupId);
        if (!moving || !target) return;

        for (let i = 0; i < moving.length; i++) {
          const id = moving[i];
          pX[id] += snap.dx;
          pY[id] += snap.dy;
          pGroup[id] = snap.targetGroupId;
          target.push(id);
        }
        groupMembers.delete(gid);
        bringGroupToFront(snap.targetGroupId);
        state.snapFx.push({ x: snap.fxX, y: snap.fxY, t: 0 });
        playSnapSound();

        // Check for chain snaps with other adjacent groups
        const chainSnap = findSnapForGroup(snap.targetGroupId);
        if (chainSnap) {
          commitGroupSnap(snap.targetGroupId, chainSnap);
          return;
        }

        recomputeMaxCluster();
        updateHUDCounts();
        if (state.maxClusterSize === TOTAL_PIECES && !state.cleared) {
          state.cleared = true;
          playClearSound();
          document.getElementById("clear-title").textContent = "✨ " + currentDiff.label + " " + fmtNum(TOTAL_PIECES) + "ピース完成！";
          document.getElementById("clear-summary").textContent =
            "窓辺のホワイトパズル 完成 / 累計プレイ時間 " + formatDuration(state.playSeconds);
          document.getElementById("clear-banner").classList.add("show");
        }
        saveToStorage(getAutoSaveKey(), true);
      }

      function clampGroupInsideWorkArea(gid) {
        const members = groupMembers.get(gid);
        if (!members || members.length === 0) return;
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (let i = 0; i < members.length; i++) {
          const id = members[i];
          if (pX[id] < minX) minX = pX[id];
          if (pX[id] > maxX) maxX = pX[id];
          if (pY[id] < minY) minY = pY[id];
          if (pY[id] > maxY) maxY = pY[id];
        }
        const limX = BOARD_W / 2 + FRAME_PAD;
        const limY = BOARD_H / 2 + FRAME_PAD;
        let shiftX = 0, shiftY = 0;
        if (maxX < -limX) shiftX = -limX - maxX;
        if (minX > limX) shiftX = limX - minX;
        if (maxY < -limY) shiftY = -limY - maxY;
        if (minY > limY) shiftY = limY - minY;
        if (shiftX !== 0 || shiftY !== 0) {
          for (let i = 0; i < members.length; i++) {
            pX[members[i]] += shiftX;
            pY[members[i]] += shiftY;
          }
        }
      }

      // =========================================================
      // Jigsaw Piece Path Drawing (Cached unit path helper)
      // =========================================================
      function traceEdge(ctx, x1, y1, x2, y2, tab) {
        if (tab === 0) {
          ctx.lineTo(x2, y2);
          return;
        }
        const dx = x2 - x1;
        const dy = y2 - y1;
        const len = Math.hypot(dx, dy);
        const ux = dx / len;
        const uy = dy / len;
        const nx = -uy * tab;
        const ny = ux * tab;
        const p = (t, n) => [x1 + ux * len * t + nx * len * n, y1 + uy * len * t + ny * len * n];

        const [a1x, a1y] = p(0.35, 0);
        const [c1x, c1y] = p(0.38, -0.04);
        const [c2x, c2y] = p(0.33, 0.22);
        const [mx, my] = p(0.5, 0.23);
        const [c3x, c3y] = p(0.67, 0.22);
        const [c4x, c4y] = p(0.62, -0.04);
        const [a2x, a2y] = p(0.65, 0);

        ctx.lineTo(a1x, a1y);
        ctx.bezierCurveTo(c1x, c1y, c2x, c2y, mx, my);
        ctx.bezierCurveTo(c3x, c3y, c4x, c4y, a2x, a2y);
        ctx.lineTo(x2, y2);
      }

      function tracePieceSilhouette(ctx, id, w, h) {
        const hw = w / 2;
        const hh = h / 2;
        ctx.beginPath();
        ctx.moveTo(-hw, -hh);
        traceEdge(ctx, -hw, -hh, hw, -hh, pTop[id]);
        traceEdge(ctx, hw, -hh, hw, hh, pRight[id]);
        traceEdge(ctx, hw, hh, -hw, hh, pBottom[id]);
        traceEdge(ctx, -hw, hh, -hw, -hh, pLeft[id]);
        ctx.closePath();
      }

      // =========================================================
      // 24-Hour Window Daylight & Study Desk Lamp Lighting
      // =========================================================
      function lerp(a, b, t) {
        return a + (b - a) * t;
      }

      function lerpColor(c1, c2, t) {
        const r = Math.round(lerp(c1[0], c2[0], t));
        const g = Math.round(lerp(c1[1], c2[1], t));
        const b = Math.round(lerp(c1[2], c2[2], t));
        return `rgb(${r},${g},${b})`;
      }

      function getLightingState(mins) {
        const h = (mins / 60) % 24;
        const stops = [
          { h: 0, skyTop: [12, 18, 38], skyBot: [24, 34, 62], lamp: 0.95, sunAlpha: 0, roomDark: 0.48, paper: [248, 240, 224], icon: "🌙" },
          { h: 5, skyTop: [22, 30, 58], skyBot: [64, 52, 78], lamp: 0.85, sunAlpha: 0.08, roomDark: 0.36, paper: [249, 241, 228], icon: "🌌" },
          { h: 6.5, skyTop: [72, 118, 178], skyBot: [248, 176, 120], lamp: 0.25, sunAlpha: 0.35, roomDark: 0.14, paper: [253, 247, 238], icon: "🌅" },
          { h: 9.5, skyTop: [78, 152, 226], skyBot: [195, 228, 250], lamp: 0.0, sunAlpha: 0.42, roomDark: 0.0, paper: [255, 254, 251], icon: "☀️" },
          { h: 13.5, skyTop: [62, 142, 222], skyBot: [188, 225, 252], lamp: 0.0, sunAlpha: 0.45, roomDark: 0.0, paper: [255, 255, 253], icon: "☀️" },
          { h: 17.5, skyTop: [68, 86, 148], skyBot: [245, 136, 86], lamp: 0.42, sunAlpha: 0.34, roomDark: 0.18, paper: [252, 242, 226], icon: "🌇" },
          { h: 19.5, skyTop: [20, 28, 56], skyBot: [48, 44, 76], lamp: 0.88, sunAlpha: 0.04, roomDark: 0.42, paper: [248, 239, 222], icon: "🌃" },
          { h: 24, skyTop: [12, 18, 38], skyBot: [24, 34, 62], lamp: 0.95, sunAlpha: 0, roomDark: 0.48, paper: [248, 240, 224], icon: "🌙" }
        ];
        let a = stops[0], b = stops[stops.length - 1];
        for (let i = 0; i < stops.length - 1; i++) {
          if (h >= stops[i].h && h <= stops[i + 1].h) {
            a = stops[i];
            b = stops[i + 1];
            break;
          }
        }
        const t = a.h === b.h ? 0 : (h - a.h) / (b.h - a.h);
        return {
          h,
          skyTop: lerpColor(a.skyTop, b.skyTop, t),
          skyBot: lerpColor(a.skyBot, b.skyBot, t),
          lamp: lerp(a.lamp, b.lamp, t),
          sunAlpha: lerp(a.sunAlpha, b.sunAlpha, t),
          roomDark: lerp(a.roomDark, b.roomDark, t),
          paperFill: lerpColor(a.paper, b.paper, t),
          icon: t < 0.5 ? a.icon : b.icon
        };
      }

      // =========================================================
      // Procedural Honey-Oak Study Desk Wood Texture
      // =========================================================
      const woodCanvas = document.createElement("canvas");
      woodCanvas.width = 512;
      woodCanvas.height = 512;
      (function generateWood() {
        const wctx = woodCanvas.getContext("2d");
        wctx.fillStyle = "#c9a374";
        wctx.fillRect(0, 0, 512, 512);
        for (let y = 0; y < 512; y += 2) {
          const wave = Math.sin(y * 0.045) * 8 + Math.sin(y * 0.13) * 4;
          const alpha = 0.04 + (Math.sin(y * 0.08) + 1) * 0.03;
          wctx.fillStyle = `rgba(98, 66, 34, ${alpha.toFixed(3)})`;
          wctx.fillRect(0, y, 512, 1.5);
          wctx.fillStyle = `rgba(255, 238, 210, ${(alpha * 0.55).toFixed(3)})`;
          wctx.fillRect(0, y + 1, 512, 1);
          if (y % 64 === 0) {
            wctx.fillStyle = "rgba(86, 58, 28, 0.07)";
            wctx.fillRect(0, y + wave * 0.1, 512, 2);
          }
        }
      })();
      let woodPattern = null;

      // =========================================================
      // Main Board Canvas & Camera Controls
      // =========================================================
      const canvas = document.getElementById("board-canvas");
      const ctx = canvas.getContext("2d");
      const boxCanvas = document.getElementById("box-pile-canvas");
      const boxCtx = boxCanvas.getContext("2d");
      const boxContainer = document.getElementById("puzzle-box-btn");

      function resizeCanvases() {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const bw = Math.max(1, canvas.clientWidth);
        const bh = Math.max(1, canvas.clientHeight);
        canvas.width = Math.round(bw * dpr);
        canvas.height = Math.round(bh * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const pw = Math.max(1, boxCanvas.clientWidth);
        const ph = Math.max(1, boxCanvas.clientHeight);
        boxCanvas.width = Math.round(pw * dpr);
        boxCanvas.height = Math.round(ph * dpr);
        boxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        clampCamera();
        drawBoxPile();
      }

      function screenToWorld(sx, sy) {
        const cw = canvas.clientWidth;
        const ch = canvas.clientHeight;
        return [
          (sx - cw / 2) / state.zoom + state.camX,
          (sy - ch / 2) / state.zoom + state.camY
        ];
      }

      function worldToScreen(wx, wy) {
        const cw = canvas.clientWidth;
        const ch = canvas.clientHeight;
        return [
          (wx - state.camX) * state.zoom + cw / 2,
          (wy - state.camY) * state.zoom + ch / 2
        ];
      }

      function getMinZoom() {
        const cw = Math.max(1, canvas.clientWidth);
        const ch = Math.max(1, canvas.clientHeight);
        const tableW = TABLE_MAX_X - TABLE_MIN_X;
        const tableH = TABLE_MAX_Y - TABLE_MIN_Y;
        return Math.max(cw / tableW, ch / tableH, 0.35);
      }

      function clampCamera() {
        const cw = Math.max(1, canvas.clientWidth);
        const ch = Math.max(1, canvas.clientHeight);
        const minZ = getMinZoom();
        if (state.targetZoom < minZ) state.targetZoom = minZ;
        if (state.zoom < minZ) state.zoom = minZ;
        if (state.targetZoom > currentDiff.maxZoom) state.targetZoom = currentDiff.maxZoom;
        if (state.zoom > currentDiff.maxZoom) state.zoom = currentDiff.maxZoom;

        const halfW = cw / (2 * state.zoom);
        const halfH = ch / (2 * state.zoom);
        const minCamX = TABLE_MIN_X + halfW;
        const maxCamX = TABLE_MAX_X - halfW;
        const minCamY = TABLE_MIN_Y + halfH;
        const maxCamY = TABLE_MAX_Y - halfH;

        if (minCamX > maxCamX) {
          state.camX = (TABLE_MIN_X + TABLE_MAX_X) / 2;
        } else {
          state.camX = Math.max(minCamX, Math.min(maxCamX, state.camX));
        }
        if (minCamY > maxCamY) {
          state.camY = (TABLE_MIN_Y + TABLE_MAX_Y) / 2;
        } else {
          state.camY = Math.max(minCamY, Math.min(maxCamY, state.camY));
        }
      }

      function isCompactViewport() {
        return window.innerWidth <= 960 || window.innerHeight <= 540;
      }

      function fitCameraToTable() {
        const w = Math.max(1, canvas.clientWidth);
        const h = Math.max(1, canvas.clientHeight);
        const compact = isCompactViewport();
        const fitW = compact ? BOARD_W + 90 : BOARD_W + 360;
        const fitH = compact ? BOARD_H + 140 : BOARD_H + 260;
        const z = Math.max(getMinZoom(), Math.min(currentDiff.maxZoom, Math.min(w / fitW, h / fitH)));
        state.targetZoom = z;
        state.zoom = z;
        state.camX = compact ? 0 : 36;
        state.camY = compact ? -10 : -24;
        clampCamera();
      }

      function zoomToWorkScale() {
        state.targetZoom = Math.min(currentDiff.maxZoom, currentDiff.workZoom);
        clampCamera();
        showToast("ピースをつまみやすい作業倍率に拡大しました");
      }

      // =========================================================
      // Rendering: Study Desk, 2-Pane Window, Board & LOD Pieces
      // =========================================================
      function drawWindowAndTable(L) {
        const cw = canvas.clientWidth;
        const ch = canvas.clientHeight;
        ctx.clearRect(0, 0, cw, ch);

        ctx.save();
        ctx.translate(cw / 2, ch / 2);
        ctx.scale(state.zoom, state.zoom);
        ctx.translate(-state.camX, -state.camY);

        // 1. Honey-Oak Study Desk Surface
        if (!woodPattern) woodPattern = ctx.createPattern(woodCanvas, "repeat");
        ctx.fillStyle = woodPattern || "#c9a374";
        ctx.fillRect(TABLE_MIN_X - 80, TABLE_MIN_Y - 80, (TABLE_MAX_X - TABLE_MIN_X) + 160, (TABLE_MAX_Y - TABLE_MIN_Y) + 160);

        // Subtle warm desk vignette
        const boardMaxDim = Math.max(BOARD_W, BOARD_H);
        const vGrad = ctx.createRadialGradient(0, 0, boardMaxDim * 0.25, 0, 0, boardMaxDim * 1.15);
        vGrad.addColorStop(0, "rgba(255, 245, 228, 0.08)");
        vGrad.addColorStop(1, "rgba(42, 26, 12, 0.24)");
        ctx.fillStyle = vGrad;
        ctx.fillRect(TABLE_MIN_X - 80, TABLE_MIN_Y - 80, (TABLE_MAX_X - TABLE_MIN_X) + 160, (TABLE_MAX_Y - TABLE_MIN_Y) + 160);

        // 2. 2-Pane Window extending beyond the top viewport edge
        const winW = BOARD_W * 1.06;
        const winX = -winW / 2;
        const winSillY = -BOARD_H / 2 - 74;
        const winTopY = winSillY - 460;
        const winH = winSillY - winTopY;

        const skyGrad = ctx.createLinearGradient(0, winTopY + 260, 0, winSillY);
        skyGrad.addColorStop(0, L.skyTop);
        skyGrad.addColorStop(1, L.skyBot);
        ctx.fillStyle = skyGrad;
        ctx.fillRect(winX, winTopY, winW, winH);

        // Stars at night
        if (L.lamp > 0.55) {
          ctx.fillStyle = `rgba(255, 252, 235, ${((L.lamp - 0.5) * 1.4).toFixed(2)})`;
          for (let i = 0; i < 24; i++) {
            const sx = winX + 36 + ((i * 193) % Math.floor(winW - 72));
            const sy = winSillY - 26 - ((i * 71) % 140);
            ctx.beginPath();
            ctx.arc(sx, sy, (i % 3 === 0 ? 1.8 : 1.1), 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Sun / Moon glow
        if (L.sunAlpha > 0.05) {
          const sunX = winX + winW * (0.18 + ((L.h - 6) / 12) * 0.64);
          const sunY = winSillY - 76 - Math.sin(Math.max(0, Math.min(1, (L.h - 6) / 12)) * Math.PI) * 58;
          const sg = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 88);
          sg.addColorStop(0, `rgba(255, 248, 210, ${(L.sunAlpha * 1.8).toFixed(2)})`);
          sg.addColorStop(1, "rgba(255, 248, 210, 0)");
          ctx.fillStyle = sg;
          ctx.fillRect(sunX - 90, sunY - 90, 180, 180);
        }

        // 2-pane wooden window frame (left, right, center mullion, bottom sill — open top!)
        ctx.fillStyle = "#5b3f28";
        ctx.fillRect(winX - 16, winTopY, 16, winH + 14);
        ctx.fillRect(winX + winW, winTopY, 16, winH + 14);
        ctx.fillRect(-7, winTopY, 14, winH + 10);
        ctx.fillStyle = "#6e4c31";
        ctx.fillRect(winX - 30, winSillY, winW + 60, 18);
        ctx.fillStyle = "rgba(0,0,0,0.22)";
        ctx.fillRect(winX - 30, winSillY + 18, winW + 60, 10);

        // Daylight window beam across desk
        if (L.sunAlpha > 0.02) {
          const beamShift = (L.h - 12) * -32;
          const bGrad = ctx.createLinearGradient(0, winSillY + 14, beamShift, BOARD_H / 2 + 180);
          bGrad.addColorStop(0, `rgba(255, 246, 220, ${(L.sunAlpha * 0.42).toFixed(3)})`);
          bGrad.addColorStop(1, "rgba(255, 246, 220, 0)");
          ctx.fillStyle = bGrad;
          ctx.beginPath();
          ctx.moveTo(winX + 12, winSillY + 18);
          ctx.lineTo(winX + winW - 12, winSillY + 18);
          ctx.lineTo(winX + winW + beamShift + 90, BOARD_H / 2 + 240);
          ctx.lineTo(winX + beamShift - 90, BOARD_H / 2 + 240);
          ctx.closePath();
          ctx.fill();
        }

        // 2b. Study Desk Props (Desk Lamp, Mug, Eraser, Pen Stand, Interactive Manual Notebook, Ruler)
        // Top-Left Articulated Desk Lamp
        const lampBaseX = -BOARD_W / 2 - 120;
        const lampBaseY = -BOARD_H / 2 - 16;
        ctx.save();
        ctx.shadowColor = "rgba(35, 22, 10, 0.3)";
        ctx.shadowBlur = 12;
        ctx.shadowOffsetX = 4;
        ctx.shadowOffsetY = 6;
        ctx.fillStyle = "#334155";
        ctx.beginPath();
        ctx.arc(lampBaseX, lampBaseY, 34, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 8;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(lampBaseX, lampBaseY);
        ctx.lineTo(lampBaseX + 66, lampBaseY + 66);
        ctx.stroke();
        ctx.translate(lampBaseX + 74, lampBaseY + 74);
        ctx.rotate(Math.PI * 0.25);
        ctx.fillStyle = "#475569";
        ctx.beginPath();
        ctx.ellipse(0, 0, 20, 32, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Bottom-Left Mug & Eraser
        const mugX = -BOARD_W / 2 - 115;
        const mugY = 175;
        ctx.save();
        ctx.shadowColor = "rgba(35, 22, 10, 0.26)";
        ctx.shadowBlur = 10;
        ctx.shadowOffsetX = 3;
        ctx.shadowOffsetY = 5;
        ctx.strokeStyle = "#f1f5f9";
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(mugX - 30, mugY + 8, 12, Math.PI * 0.4, Math.PI * 1.6);
        ctx.stroke();
        ctx.fillStyle = "#f8fafc";
        ctx.beginPath();
        ctx.arc(mugX, mugY, 32, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowColor = "transparent";
        ctx.fillStyle = "#6f4528";
        ctx.beginPath();
        ctx.arc(mugX, mugY, 24, 0, Math.PI * 2);
        ctx.fill();
        ctx.translate(mugX + 20, mugY + 95);
        ctx.rotate(-0.22);
        ctx.shadowColor = "rgba(35, 22, 10, 0.25)";
        ctx.shadowBlur = 6;
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(-26, -12, 52, 24);
        ctx.fillStyle = "#2563eb";
        ctx.fillRect(-10, -12, 30, 24);
        ctx.fillStyle = "#1e293b";
        ctx.fillRect(-10, -12, 6, 24);
        ctx.restore();

        // Top-Right Pen Stand & Interactive Manual Notebook + Ruler
        const penX = BOARD_W / 2 + 102;
        const penY = -BOARD_H / 2 + 6;
        ctx.save();
        ctx.shadowColor = "rgba(35, 22, 10, 0.28)";
        ctx.shadowBlur = 10;
        ctx.shadowOffsetX = 3;
        ctx.shadowOffsetY = 5;
        ctx.fillStyle = "#8d633b";
        ctx.beginPath();
        ctx.arc(penX, penY, 34, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowColor = "transparent";
        ctx.fillStyle = "#4b321d";
        ctx.beginPath();
        ctx.arc(penX, penY, 26, 0, Math.PI * 2);
        ctx.fill();
        [
          { dx: -9, dy: -6, col: "#f59e0b" },
          { dx: 8, dy: -8, col: "#ef4444" },
          { dx: -4, dy: 9, col: "#3b82f6" },
          { dx: 11, dy: 6, col: "#10b981" }
        ].forEach((pen) => {
          ctx.fillStyle = pen.col;
          ctx.beginPath();
          ctx.arc(penX + pen.dx, penY + pen.dy, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#fef3c7";
          ctx.beginPath();
          ctx.arc(penX + pen.dx, penY + pen.dy, 2.2, 0, Math.PI * 2);
          ctx.fill();
        });

        // Closed study notebook (Interactive Manual!)
        ctx.translate(NOTEBOOK_WORLD_X, NOTEBOOK_WORLD_Y);
        ctx.rotate(NOTEBOOK_WORLD_ROT);
        if (state.notebookHovered) {
          ctx.shadowColor = "rgba(251, 191, 36, 0.72)";
          ctx.shadowBlur = 22;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 0;
          ctx.fillStyle = "#457e9e";
          ctx.fillRect(-64, -94, 128, 188);
          ctx.strokeStyle = "#fde68a";
          ctx.lineWidth = 3;
          ctx.strokeRect(-64, -94, 128, 188);
        } else {
          ctx.shadowColor = "rgba(35, 22, 10, 0.26)";
          ctx.shadowBlur = 10;
          ctx.shadowOffsetX = 4;
          ctx.shadowOffsetY = 6;
          ctx.fillStyle = "#3b6e8c";
          ctx.fillRect(-62, -92, 124, 184);
        }
        ctx.shadowColor = "transparent";
        ctx.fillStyle = "#264b61";
        ctx.fillRect(-62, -92, 18, 184);
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(-30, -60, 78, 42);
        ctx.fillStyle = "#1e3a5f";
        ctx.font = "bold 17px 'Inter', 'Hiragino Kaku Gothic ProN', 'Yu Gothic UI', sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("取説", 9, -43);
        ctx.fillStyle = "#64748b";
        ctx.font = "600 9px 'Inter', 'Hiragino Kaku Gothic ProN', 'Yu Gothic UI', sans-serif";
        ctx.fillText("MANUAL", 9, -27);
        if (state.notebookHovered) {
          ctx.fillStyle = "rgba(20, 18, 16, 0.86)";
          ctx.beginPath();
          if (ctx.roundRect) {
            ctx.roundRect(-56, -124, 112, 24, 8);
          } else {
            ctx.rect(-56, -124, 112, 24);
          }
          ctx.fill();
          ctx.fillStyle = "#fef3c7";
          ctx.font = "bold 11px 'Inter', 'Hiragino Kaku Gothic ProN', 'Yu Gothic UI', sans-serif";
          ctx.fillText("📖 クリックで開く", 0, -112);
        }

        // Wooden ruler resting next to notebook
        ctx.rotate(0.14);
        ctx.fillStyle = "#deb887";
        ctx.fillRect(72, -108, 20, 206);
        ctx.strokeStyle = "#7c5a34";
        ctx.lineWidth = 1.2;
        ctx.strokeRect(72, -108, 20, 206);
        for (let r = -98; r <= 88; r += 10) {
          ctx.beginPath();
          ctx.moveTo(72, r);
          ctx.lineTo(r % 50 === 0 ? 84 : 79, r);
          ctx.stroke();
        }
        ctx.restore();

        // 3. Recessed Wooden Square Puzzle Frame (Zero internal traces!)
        const frameOuter = 18;
        const fx = -BOARD_W / 2 - frameOuter;
        const fy = -BOARD_H / 2 - frameOuter;
        const fw = BOARD_W + frameOuter * 2;
        const fh = BOARD_H + frameOuter * 2;

        ctx.fillStyle = "#4b3525";
        ctx.shadowColor = "rgba(0,0,0,0.42)";
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 8;
        ctx.fillRect(fx, fy, fw, fh);
        ctx.shadowColor = "transparent";

        ctx.fillStyle = "#3f3a35";
        ctx.fillRect(-BOARD_W / 2, -BOARD_H / 2, BOARD_W, BOARD_H);
        ctx.strokeStyle = "rgba(0,0,0,0.48)";
        ctx.lineWidth = 3;
        ctx.strokeRect(-BOARD_W / 2 + 1.5, -BOARD_H / 2 + 1.5, BOARD_W - 3, BOARD_H - 3);

        // 4. Viewport-Culled + LOD Board Pieces
        const halfW = cw / (2 * state.zoom);
        const halfH = ch / (2 * state.zoom);
        const viewMinX = state.camX - halfW - PW * 1.5;
        const viewMaxX = state.camX + halfW + PW * 1.5;
        const viewMinY = state.camY - halfH - PH * 1.5;
        const viewMaxY = state.camY + halfH + PH * 1.5;
        const pieceScreenPx = PW * state.zoom;
        const useDetailed = pieceScreenPx >= 10;

        for (let i = 0; i < boardIds.length; i++) {
          const id = boardIds[i];
          const px = pX[id];
          const py = pY[id];
          if (px < viewMinX || px > viewMaxX || py < viewMinY || py > viewMaxY) continue;

          const isDragged = state.dragGroupId !== null && pGroup[id] === state.dragGroupId;

          if (!useDetailed) {
            ctx.fillStyle = isDragged ? "#fffbeb" : L.paperFill;
            ctx.fillRect(px - PW / 2, py - PH / 2, PW + 0.35, PH + 0.35);
            continue;
          }

          ctx.save();
          ctx.translate(px, py);
          if (pRot[id] !== 0) ctx.rotate((pRot[id] * Math.PI) / 2);

          if (isDragged) {
            ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
            ctx.shadowBlur = Math.max(4, PW * 0.25);
            ctx.shadowOffsetX = PW * 0.06;
            ctx.shadowOffsetY = PW * 0.1;
          } else {
            ctx.shadowColor = "rgba(0, 0, 0, 0.28)";
            ctx.shadowBlur = Math.max(1.5, PW * 0.08);
            ctx.shadowOffsetX = PW * 0.02;
            ctx.shadowOffsetY = PW * 0.03;
          }

          tracePieceSilhouette(ctx, id, PW, PH);
          ctx.fillStyle = L.paperFill;
          ctx.fill();

          ctx.shadowColor = "transparent";
          ctx.strokeStyle = isDragged ? "rgba(251, 191, 36, 0.85)" : "rgba(180, 172, 160, 0.72)";
          ctx.lineWidth = Math.max(0.5, PW * 0.022);
          ctx.stroke();

          ctx.restore();
        }

        // Magnetic snap golden shimmer right before attachment!
        if (state.snapPreview && state.dragGroupId !== null) {
          const sp = state.snapPreview;
          ctx.save();
          ctx.strokeStyle = "rgba(251, 191, 36, 0.92)";
          ctx.lineWidth = Math.max(1.2, PW * 0.08);
          ctx.beginPath();
          ctx.arc(sp.fxX, sp.fxY, PW * 0.45, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Snap burst FX
        for (let i = state.snapFx.length - 1; i >= 0; i--) {
          const fx = state.snapFx[i];
          fx.t += 0.06;
          if (fx.t >= 1) {
            state.snapFx.splice(i, 1);
            continue;
          }
          ctx.save();
          ctx.strokeStyle = `rgba(253, 224, 71, ${(1 - fx.t).toFixed(2)})`;
          ctx.lineWidth = Math.max(1, PW * 0.06);
          ctx.beginPath();
          ctx.arc(fx.x, fx.y, PW * (0.2 + fx.t * 0.9), 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // 5. Night Room Dimming + Warm Incandescent Desk Lamp Glow
        if (L.roomDark > 0.02) {
          ctx.fillStyle = `rgba(12, 14, 28, ${(L.roomDark * 0.7).toFixed(3)})`;
          ctx.fillRect(TABLE_MIN_X - 80, TABLE_MIN_Y - 80, (TABLE_MAX_X - TABLE_MIN_X) + 160, (TABLE_MAX_Y - TABLE_MIN_Y) + 160);
        }
        if (L.lamp > 0.04) {
          const lg = ctx.createRadialGradient(lampBaseX + 140, lampBaseY + 140, 40, 0, 0, Math.max(BOARD_W, BOARD_H) * 1.05);
          lg.addColorStop(0, `rgba(255, 206, 128, ${(L.lamp * 0.36).toFixed(3)})`);
          lg.addColorStop(0.55, `rgba(255, 184, 96, ${(L.lamp * 0.14).toFixed(3)})`);
          lg.addColorStop(1, "rgba(255, 184, 96, 0)");
          ctx.fillStyle = lg;
          ctx.fillRect(TABLE_MIN_X - 80, TABLE_MIN_Y - 80, (TABLE_MAX_X - TABLE_MIN_X) + 160, (TABLE_MAX_Y - TABLE_MIN_Y) + 160);
        }

        ctx.restore();

        // 6. Real-Time Magnifying Glass Loupe when ✋ is inside the puzzle frame
        drawMagnifyingLoupe(L);
      }

      function drawMagnifyingLoupe(L) {
        if (!state.loupeEnabled || isAnyModalOpen()) return;
        const isTouchMode = state.touchLoupeActive;
        if (!isTouchMode && !state.vcVisible) return;
        if (!isTouchMode && (state.vcHoveredBtn || state.notebookHovered)) return;

        const targetScreenX = isTouchMode ? state.touchLoupeX : state.vcX;
        const targetScreenY = isTouchMode ? state.touchLoupeY : state.vcY;
        if (!isOverBoardCanvas(targetScreenX, targetScreenY)) return;

        // Auto-hide loupe if main board is already zoomed in deeply enough
        if (PW * state.zoom >= 56) return;

        const rect = canvas.getBoundingClientRect();
        const px = targetScreenX - rect.left;
        const py = targetScreenY - rect.top;
        let [wx, wy] = screenToWorld(px, py);

        // When touching/dragging a piece, center the lens cleanly on that piece so there is zero offset!
        if (state.dragAnchorPieceId >= 0 && pInBox[state.dragAnchorPieceId] === 0) {
          wx = pX[state.dragAnchorPieceId];
          wy = pY[state.dragAnchorPieceId];
        }

        // Activate when cursor/finger is inside (or right along the border of) the square puzzle board
        if (Math.abs(wx) > BOARD_W / 2 + 26 || Math.abs(wy) > BOARD_H / 2 + 26) return;

        const LOUPE_R = isTouchMode ? 88 : 96;
        const [focusSx, focusSy] = worldToScreen(wx, wy);
        // On touch, float lens above the focus point so the finger never hides the magnified view
        const cx = Math.max(LOUPE_R + 10, Math.min(rect.width - LOUPE_R - 10, focusSx));
        const cy = isTouchMode
          ? (focusSy - LOUPE_R - 42 >= 12 ? focusSy - LOUPE_R - 42 : Math.min(rect.height - LOUPE_R - 10, focusSy + LOUPE_R + 42))
          : py;
        const loupeZoom = Math.max(state.zoom * 2.4, 68 / PW);
        const halfWorld = LOUPE_R / loupeZoom + PW * 1.6;

        ctx.save();

        // On touch, show a subtle target ring & guide line from the exact magnified spot up to the lens
        if (isTouchMode) {
          ctx.save();
          ctx.strokeStyle = "rgba(251, 191, 36, 0.72)";
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(focusSx, focusSy);
          ctx.lineTo(cx, cy);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(focusSx, focusSy, 7, 0, Math.PI * 2);
          ctx.strokeStyle = "rgba(251, 191, 36, 0.92)";
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
        }

        // Handle extending down-right (45°) behind the brass rim
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(Math.PI * 0.25);
        ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
        ctx.shadowBlur = 12;
        ctx.shadowOffsetY = 5;
        // Brass ferrule
        ctx.fillStyle = "#c89646";
        ctx.fillRect(LOUPE_R - 2, -9, 16, 18);
        // Walnut wood handle
        const hGrad = ctx.createLinearGradient(0, -10, 0, 10);
        hGrad.addColorStop(0, "#7c4d2b");
        hGrad.addColorStop(0.5, "#59341b");
        hGrad.addColorStop(1, "#3b200e");
        ctx.fillStyle = hGrad;
        ctx.beginPath();
        if (ctx.roundRect) {
          ctx.roundRect(LOUPE_R + 12, -10, 56, 20, 9);
        } else {
          ctx.rect(LOUPE_R + 12, -10, 56, 20);
        }
        ctx.fill();
        ctx.restore();

        // Drop shadow under lens ring
        ctx.save();
        ctx.shadowColor = "rgba(0, 0, 0, 0.52)";
        ctx.shadowBlur = 20;
        ctx.shadowOffsetY = 8;
        ctx.beginPath();
        ctx.arc(cx, cy, LOUPE_R + 4, 0, Math.PI * 2);
        ctx.fillStyle = "#2b241e";
        ctx.fill();
        ctx.restore();

        // Clipped Magnified Lens Interior
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, LOUPE_R, 0, Math.PI * 2);
        ctx.clip();

        // Transform to magnified world centered at (wx, wy)
        ctx.translate(cx, cy);
        ctx.scale(loupeZoom, loupeZoom);
        ctx.translate(-wx, -wy);

        // Desk wood around frame + recessed dark board inside frame
        ctx.fillStyle = woodPattern || "#c9a374";
        ctx.fillRect(wx - halfWorld - 20, wy - halfWorld - 20, (halfWorld + 20) * 2, (halfWorld + 20) * 2);

        const frameOuter = 18;
        ctx.fillStyle = "#4b3525";
        ctx.fillRect(-BOARD_W / 2 - frameOuter, -BOARD_H / 2 - frameOuter, BOARD_W + frameOuter * 2, BOARD_H + frameOuter * 2);
        ctx.fillStyle = "#3f3a35";
        ctx.fillRect(-BOARD_W / 2, -BOARD_H / 2, BOARD_W, BOARD_H);
        ctx.strokeStyle = "rgba(0, 0, 0, 0.55)";
        ctx.lineWidth = Math.max(0.6, 2 / loupeZoom);
        ctx.strokeRect(-BOARD_W / 2, -BOARD_H / 2, BOARD_W, BOARD_H);

        // Draw magnified pieces inside lens at full crisp Bezier detail!
        for (let i = 0; i < boardIds.length; i++) {
          const id = boardIds[i];
          const px = pX[id];
          const py = pY[id];
          if (Math.abs(px - wx) > halfWorld || Math.abs(py - wy) > halfWorld) continue;

          const isDragged = state.dragGroupId !== null && pGroup[id] === state.dragGroupId;
          ctx.save();
          ctx.translate(px, py);
          if (pRot[id] !== 0) ctx.rotate((pRot[id] * Math.PI) / 2);

          ctx.shadowColor = isDragged ? "rgba(0, 0, 0, 0.48)" : "rgba(0, 0, 0, 0.3)";
          ctx.shadowBlur = isDragged ? PW * 0.22 : PW * 0.09;
          ctx.shadowOffsetX = PW * 0.03;
          ctx.shadowOffsetY = PW * 0.05;

          tracePieceSilhouette(ctx, id, PW, PH);
          ctx.fillStyle = L.paperFill;
          ctx.fill();

          ctx.shadowColor = "transparent";
          ctx.strokeStyle = isDragged ? "rgba(251, 191, 36, 0.92)" : "rgba(175, 166, 154, 0.78)";
          ctx.lineWidth = Math.max(0.25, PW * 0.024);
          ctx.stroke();
          ctx.restore();
        }

        // Magnified snap preview shimmer
        if (state.snapPreview && state.dragGroupId !== null) {
          const sp = state.snapPreview;
          ctx.strokeStyle = "rgba(251, 191, 36, 0.95)";
          ctx.lineWidth = PW * 0.08;
          ctx.beginPath();
          ctx.arc(sp.fxX, sp.fxY, PW * 0.45, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Subtle warm night tint inside lens
        if (L.roomDark > 0.04) {
          ctx.fillStyle = `rgba(18, 16, 26, ${(L.roomDark * 0.35).toFixed(3)})`;
          ctx.fillRect(wx - halfWorld - 20, wy - halfWorld - 20, (halfWorld + 20) * 2, (halfWorld + 20) * 2);
        }
        ctx.restore();

        // Glass lens specular highlight & inner rim shadow
        const sheen = ctx.createRadialGradient(cx - LOUPE_R * 0.35, cy - LOUPE_R * 0.35, 6, cx, cy, LOUPE_R);
        sheen.addColorStop(0, "rgba(255, 255, 255, 0.22)");
        sheen.addColorStop(0.45, "rgba(255, 255, 255, 0.04)");
        sheen.addColorStop(0.85, "rgba(0, 0, 0, 0.06)");
        sheen.addColorStop(1, "rgba(0, 0, 0, 0.28)");
        ctx.beginPath();
        ctx.arc(cx, cy, LOUPE_R, 0, Math.PI * 2);
        ctx.fillStyle = sheen;
        ctx.fill();

        // Subtle center reticle dot so aiming is pinpoint under the ✋ cursor
        ctx.beginPath();
        ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(251, 191, 36, 0.72)";
        ctx.fill();

        // Brass-gold outer bezel ring
        const rimGrad = ctx.createLinearGradient(cx - LOUPE_R, cy - LOUPE_R, cx + LOUPE_R, cy + LOUPE_R);
        rimGrad.addColorStop(0, "#fde68a");
        rimGrad.addColorStop(0.45, "#d9a043");
        rimGrad.addColorStop(1, "#85581b");
        ctx.beginPath();
        ctx.arc(cx, cy, LOUPE_R + 2, 0, Math.PI * 2);
        ctx.strokeStyle = rimGrad;
        ctx.lineWidth = 5.5;
        ctx.stroke();

        // Small magnification badge at top of lens rim
        const mag = Math.max(2, Math.round(loupeZoom / Math.max(0.1, state.zoom)));
        ctx.fillStyle = "rgba(20, 18, 16, 0.84)";
        ctx.beginPath();
        if (ctx.roundRect) {
          ctx.roundRect(cx - 24, cy - LOUPE_R - 14, 48, 18, 7);
        } else {
          ctx.rect(cx - 24, cy - LOUPE_R - 14, 48, 18);
        }
        ctx.fill();
        ctx.fillStyle = "#fef3c7";
        ctx.font = "bold 10px 'Inter', sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("×" + mag, cx, cy - LOUPE_R - 5);

        ctx.restore();
      }

      // =========================================================
      // Rendering: Individually Grabbable Puzzle Box Surface
      // =========================================================
      function drawBoxPile() {
        const w = boxCanvas.clientWidth;
        const h = boxCanvas.clientHeight;
        if (w <= 0 || h <= 0) return;
        boxCtx.clearRect(0, 0, w, h);

        const L = getLightingState(state.gameMinutes);
        const sorted = boxSurface.slice().sort((a, b) => a.bz - b.bz);

        for (let i = 0; i < sorted.length; i++) {
          const item = sorted[i];
          const id = item.id;
          if (!pInBox[id]) continue;
          const x = item.bx * w;
          const y = item.by * h;
          const isHeld = state.boxDragPieceId === id;

          boxCtx.save();
          boxCtx.translate(x, y);
          if (pRot[id] !== 0) boxCtx.rotate((pRot[id] * Math.PI) / 2);

          boxCtx.shadowColor = isHeld ? "rgba(251, 191, 36, 0.72)" : "rgba(0, 0, 0, 0.48)";
          boxCtx.shadowBlur = isHeld ? 12 : 5;
          boxCtx.shadowOffsetX = isHeld ? 0 : 2;
          boxCtx.shadowOffsetY = isHeld ? 0 : 3;

          tracePieceSilhouette(boxCtx, id, BOX_PIECE_VISUAL_SIZE, BOX_PIECE_VISUAL_SIZE);
          boxCtx.fillStyle = L.paperFill;
          boxCtx.fill();

          boxCtx.shadowColor = "transparent";
          boxCtx.strokeStyle = isHeld ? "#fbbf24" : "rgba(165, 156, 144, 0.78)";
          boxCtx.lineWidth = isHeld ? 1.8 : 0.9;
          boxCtx.stroke();
          boxCtx.restore();
        }
      }

      // =========================================================
      // Hit Testing (Board Pieces, Box Surface, Desk Notebook)
      // =========================================================
      function isOverBoxPanel(clientX, clientY) {
        const r = boxContainer.getBoundingClientRect();
        return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
      }

      function isOverBoardCanvas(clientX, clientY) {
        const r = canvas.getBoundingClientRect();
        return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
      }

      function hitTestPieceAtWorld(wx, wy, isTouch) {
        const directPad = PW * 0.65;
        for (let i = boardIds.length - 1; i >= 0; i--) {
          const id = boardIds[i];
          if (Math.abs(wx - pX[id]) <= directPad && Math.abs(wy - pY[id]) <= directPad) {
            return id;
          }
        }
        const touchScreenPx = isTouch ? 26 : 14;
        const hitPad = Math.max(directPad, touchScreenPx / Math.max(0.12, state.zoom));
        let bestId = -1;
        let bestDistSq = hitPad * hitPad;
        for (let i = boardIds.length - 1; i >= 0; i--) {
          const id = boardIds[i];
          const dx = wx - pX[id];
          const dy = wy - pY[id];
          const d2 = dx * dx + dy * dy;
          if (d2 <= bestDistSq) {
            bestDistSq = d2;
            bestId = id;
          }
        }
        return bestId;
      }

      function hitTestBoxPiece(clientX, clientY) {
        const rect = boxCanvas.getBoundingClientRect();
        const lx = clientX - rect.left;
        const ly = clientY - rect.top;
        const w = Math.max(1, rect.width);
        const h = Math.max(1, rect.height);
        const sorted = boxSurface.slice().sort((a, b) => b.bz - a.bz);
        const rHit = BOX_PIECE_VISUAL_SIZE * 0.66;
        for (let i = 0; i < sorted.length; i++) {
          const item = sorted[i];
          if (!pInBox[item.id]) continue;
          if (Math.hypot(lx - item.bx * w, ly - item.by * h) <= rHit) {
            return item;
          }
        }
        return null;
      }

      function hitTestNotebookAtWorld(wx, wy) {
        const dx = wx - NOTEBOOK_WORLD_X;
        const dy = wy - NOTEBOOK_WORLD_Y;
        const c = Math.cos(-NOTEBOOK_WORLD_ROT);
        const sn = Math.sin(-NOTEBOOK_WORLD_ROT);
        const lx = dx * c - dy * sn;
        const ly = dx * sn + dy * c;
        return lx >= -64 && lx <= 64 && ly >= -94 && ly <= 94;
      }

      function isCursorOverDeskNotebook() {
        if (isAnyModalOpen()) return false;
        if (!isOverBoardCanvas(state.vcX, state.vcY)) return false;
        const rect = canvas.getBoundingClientRect();
        const [wx, wy] = screenToWorld(state.vcX - rect.left, state.vcY - rect.top);
        if (hitTestPieceAtWorld(wx, wy) >= 0) return false;
        return hitTestNotebookAtWorld(wx, wy);
      }

      // =========================================================
      // Mouse / Touch Pointer Handling on Board & Box
      // =========================================================
      let isPanning = false;
      let panLastX = 0;
      let panLastY = 0;
      const activePointers = new Map();
      let lastPinchDist = 0;

      function handleBoardDragMove(clientX, clientY, isTouch) {
        const rect = canvas.getBoundingClientRect();
        const [wx, wy] = screenToWorld(clientX - rect.left, clientY - rect.top);
        if (state.dragGroupId !== null) {
          if (!state.dragMoved) {
            const tapThreshold = isTouch ? 16 : CLICK_MOVE_THRESHOLD;
            if (Math.hypot(clientX - state.dragStartScreenX, clientY - state.dragStartScreenY) >= tapThreshold) {
              state.dragMoved = true;
            }
          }
          if (state.dragMoved) {
            const dx = wx - state.dragLastWorldX;
            const dy = wy - state.dragLastWorldY;
            state.dragLastWorldX = wx;
            state.dragLastWorldY = wy;
            const members = groupMembers.get(state.dragGroupId);
            if (members) {
              for (let i = 0; i < members.length; i++) {
                pX[members[i]] += dx;
                pY[members[i]] += dy;
              }
            }
            state.snapPreview = findSnapForGroup(state.dragGroupId);
            boxContainer.classList.toggle("drop-hover", isOverBoxPanel(clientX, clientY));
          }
        }
      }

      function handleBoardDragEnd(clientX, clientY) {
        boxContainer.classList.remove("drop-hover");
        if (state.dragGroupId !== null) {
          const gid = state.dragGroupId;
          const anchor = state.dragAnchorPieceId;
          const moved = state.dragMoved;
          const snap = state.snapPreview;

          state.dragGroupId = null;
          state.dragAnchorPieceId = -1;
          state.snapPreview = null;
          canvas.classList.remove("grabbing");

          if (!moved) {
            rotateGroup90(gid, anchor);
          } else if (isOverBoxPanel(clientX, clientY)) {
            returnGroupToBoxAt(gid, clientX, clientY);
          } else if (snap) {
            commitGroupSnap(gid, snap);
          } else {
            clampGroupInsideWorkArea(gid);
            saveToStorage(getAutoSaveKey(), true);
          }
        }
      }

      canvas.addEventListener("pointerdown", (e) => {
        ensureAudio();
        canvas.setPointerCapture(e.pointerId);
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (e.pointerType === "touch") {
          state.touchLoupeActive = activePointers.size === 1;
          state.touchLoupeX = e.clientX;
          state.touchLoupeY = e.clientY;
        }

        if (activePointers.size === 2) {
          state.touchLoupeActive = false;
          isPanning = false;
          state.dragGroupId = null;
          const pts = Array.from(activePointers.values());
          lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
          state.lastPinchMidX = (pts[0].x + pts[1].x) * 0.5;
          state.lastPinchMidY = (pts[0].y + pts[1].y) * 0.5;
          return;
        }

        const rect = canvas.getBoundingClientRect();
        const [wx, wy] = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
        const hitId = hitTestPieceAtWorld(wx, wy, e.pointerType === "touch");

        if (hitId >= 0 && !state.cleared) {
          state.dragGroupId = pGroup[hitId];
          state.dragAnchorPieceId = hitId;
          state.dragStartScreenX = e.clientX;
          state.dragStartScreenY = e.clientY;
          state.dragLastWorldX = wx;
          state.dragLastWorldY = wy;
          state.dragMoved = false;
          state.snapPreview = null;
          bringGroupToFront(state.dragGroupId);
          canvas.classList.add("grabbing");
        } else if (hitTestNotebookAtWorld(wx, wy)) {
          openManualModal();
        } else {
          // On touch with Magnifying Loupe active over the board, lock board pan so 1 finger glides the loupe!
          const loupeScanLock =
            e.pointerType === "touch" &&
            state.loupeEnabled &&
            PW * state.zoom < 56 &&
            Math.abs(wx) <= BOARD_W / 2 + 26 &&
            Math.abs(wy) <= BOARD_H / 2 + 26;
          if (!loupeScanLock) {
            isPanning = true;
            panLastX = e.clientX;
            panLastY = e.clientY;
            canvas.classList.add("grabbing");
          }
        }
      });

      canvas.addEventListener("pointermove", (e) => {
        if (activePointers.has(e.pointerId)) {
          activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }
        if (e.pointerType === "touch" && activePointers.size === 1) {
          state.touchLoupeActive = true;
          state.touchLoupeX = e.clientX;
          state.touchLoupeY = e.clientY;
        }
        if (activePointers.size === 2) {
          const pts = Array.from(activePointers.values());
          const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
          const midX = (pts[0].x + pts[1].x) * 0.5;
          const midY = (pts[0].y + pts[1].y) * 0.5;
          if (lastPinchDist > 0) {
            state.targetZoom = Math.max(getMinZoom(), Math.min(currentDiff.maxZoom, state.targetZoom * (dist / lastPinchDist)));
          }
          if (typeof state.lastPinchMidX === "number") {
            state.camX -= (midX - state.lastPinchMidX) / state.zoom;
            state.camY -= (midY - state.lastPinchMidY) / state.zoom;
            clampCamera();
          }
          lastPinchDist = dist;
          state.lastPinchMidX = midX;
          state.lastPinchMidY = midY;
          return;
        }
        if (state.dragGroupId !== null && state.boxDragPointerId === null) {
          handleBoardDragMove(e.clientX, e.clientY, e.pointerType === "touch");
        } else if (isPanning) {
          const dx = (e.clientX - panLastX) / state.zoom;
          const dy = (e.clientY - panLastY) / state.zoom;
          panLastX = e.clientX;
          panLastY = e.clientY;
          state.camX -= dx;
          state.camY -= dy;
          clampCamera();
        }
      });

      function onCanvasPointerUp(e) {
        activePointers.delete(e.pointerId);
        if (activePointers.size < 2) lastPinchDist = 0;
        if (state.dragGroupId !== null && state.boxDragPointerId === null) {
          handleBoardDragEnd(e.clientX, e.clientY);
        }
        if (activePointers.size === 0) {
          isPanning = false;
          state.touchLoupeActive = false;
          canvas.classList.remove("grabbing");
        }
      }
      canvas.addEventListener("pointerup", onCanvasPointerUp);
      canvas.addEventListener("pointercancel", onCanvasPointerUp);

      canvas.addEventListener(
        "wheel",
        (e) => {
          e.preventDefault();
          const rect = canvas.getBoundingClientRect();
          const [beforeWx, beforeWy] = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
          const factor = e.deltaY > 0 ? 0.86 : 1.16;
          const nextZoom = Math.max(getMinZoom(), Math.min(currentDiff.maxZoom, state.targetZoom * factor));
          state.targetZoom = nextZoom;
          state.zoom = nextZoom;
          const [afterWx, afterWy] = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
          state.camX += beforeWx - afterWx;
          state.camY += beforeWy - afterWy;
          clampCamera();
        },
        { passive: false }
      );

      // Puzzle Box Dragging (Seamless Box <-> Board)
      boxCanvas.addEventListener("pointerdown", (e) => {
        ensureAudio();
        if (state.cleared) return;
        const item = hitTestBoxPiece(e.clientX, e.clientY);
        if (!item) return;

        state.boxZCounter += 1;
        item.bz = state.boxZCounter;
        state.boxDragPieceId = item.id;
        state.boxDragPointerId = e.pointerId;
        state.boxDragMoved = false;
        state.boxDragStartX = e.clientX;
        state.boxDragStartY = e.clientY;
        boxContainer.classList.add("grabbing");
        playPickSound();
        drawBoxPile();
      });

      window.addEventListener("pointermove", (e) => {
        if (state.boxDragPieceId < 0 || state.boxDragPointerId !== e.pointerId) return;
        const id = state.boxDragPieceId;
        if (!state.boxDragMoved && Math.hypot(e.clientX - state.boxDragStartX, e.clientY - state.boxDragStartY) >= CLICK_MOVE_THRESHOLD) {
          state.boxDragMoved = true;
        }
        if (isOverBoardCanvas(e.clientX, e.clientY)) {
          const rect = canvas.getBoundingClientRect();
          const [wx, wy] = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
          if (pInBox[id]) {
            addPieceToBoard(id, wx, wy);
            state.dragGroupId = id;
            state.dragAnchorPieceId = id;
            state.dragLastWorldX = wx;
            state.dragLastWorldY = wy;
            state.dragMoved = true;
            drawBoxPile();
          } else {
            handleBoardDragMove(e.clientX, e.clientY);
          }
        } else if (isOverBoxPanel(e.clientX, e.clientY)) {
          const rect = boxCanvas.getBoundingClientRect();
          if (!pInBox[id]) {
            returnGroupToBoxAt(pGroup[id], e.clientX, e.clientY);
            state.dragGroupId = null;
            state.snapPreview = null;
          }
          const item = boxSurface.find((it) => it.id === id);
          if (item) {
            item.bx = Math.max(0.08, Math.min(0.92, (e.clientX - rect.left) / Math.max(1, rect.width)));
            item.by = Math.max(0.08, Math.min(0.92, (e.clientY - rect.top) / Math.max(1, rect.height)));
          }
          drawBoxPile();
        }
      });

      window.addEventListener("pointerup", (e) => {
        if (state.boxDragPieceId < 0 || state.boxDragPointerId !== e.pointerId) return;
        const id = state.boxDragPieceId;
        const moved = state.boxDragMoved;
        state.boxDragPieceId = -1;
        state.boxDragPointerId = null;
        boxContainer.classList.remove("grabbing");
        boxContainer.classList.remove("drop-hover");

        if (!pInBox[id] && state.dragGroupId !== null) {
          handleBoardDragEnd(e.clientX, e.clientY);
        } else if (pInBox[id] && !moved) {
          pRot[id] = (pRot[id] + 1) % 4;
          playRotateSound();
          drawBoxPile();
        } else {
          drawBoxPile();
        }
      });

      // =========================================================
      // Unified Full-Viewport ✋ Hand Cursor (Mouse, Keyboard WASD/Arrows+Space, Gamepad ○/×)
      // =========================================================
      const vcEl = document.getElementById("virtual-cursor");
      const vcHandEl = vcEl.querySelector(".vc-hand");
      const keysDown = new Set();
      let padConnectedUI = false;
      let vcInputMode = "mouse";

      function showVirtualCursor(mode) {
        if (mode) vcInputMode = mode;
        document.body.classList.add("unified-hand-cursor");
        if (!state.vcVisible) {
          state.vcVisible = true;
          state.vcX = Math.max(20, Math.min(window.innerWidth - 20, state.vcX || window.innerWidth * 0.5));
          state.vcY = Math.max(20, Math.min(window.innerHeight - 20, state.vcY || window.innerHeight * 0.5));
          vcEl.classList.add("visible");
        }
      }

      function hideVirtualCursor() {
        if (state.vcVisible && !state.vcGrabSource) {
          state.vcVisible = false;
          vcEl.classList.remove("visible");
          document.body.classList.remove("unified-hand-cursor");
          setHoveredButton(null);
          state.notebookHovered = false;
        }
      }

      window.addEventListener("pointermove", (e) => {
        if ((e.pointerType === "mouse" || e.pointerType === "pen") && !state.vcGrabSource) {
          state.vcX = e.clientX;
          state.vcY = e.clientY;
          showVirtualCursor("mouse");
          updateVirtualCursorDOM();
        }
      });

      window.addEventListener("pointerdown", (e) => {
        if (e.pointerType === "touch") {
          hideVirtualCursor();
        } else if (e.pointerType === "mouse" || e.pointerType === "pen") {
          state.vcX = e.clientX;
          state.vcY = e.clientY;
          showVirtualCursor("mouse");
          updateVirtualCursorDOM();
        }
      });

      window.addEventListener("pointerup", (e) => {
        if (e.pointerType === "mouse" || e.pointerType === "pen") {
          updateVirtualCursorDOM();
        }
      });

      document.addEventListener("mouseleave", () => {
        if (vcInputMode === "mouse" && !state.vcGrabSource) hideVirtualCursor();
      });

      function setHoveredButton(el) {
        if (state.vcHoveredBtn && state.vcHoveredBtn !== el) {
          state.vcHoveredBtn.classList.remove("vcursor-hover");
        }
        state.vcHoveredBtn = el;
        if (el) el.classList.add("vcursor-hover");
      }

      function getInteractiveUnderVC() {
        const el = document.elementFromPoint(state.vcX, state.vcY);
        if (!el) return null;
        return el.closest("button, input[type='range'], [role='button']");
      }

      function isAnyModalOpen() {
        return (
          document.getElementById("diff-modal").classList.contains("open") ||
          document.getElementById("save-modal").classList.contains("open") ||
          document.getElementById("manual-modal").classList.contains("open")
        );
      }

      function closeAllModals() {
        document.getElementById("diff-modal").classList.remove("open");
        document.getElementById("save-modal").classList.remove("open");
        document.getElementById("manual-modal").classList.remove("open");
      }

      function openManualModal() {
        ensureAudio();
        playPickSound();
        document.getElementById("manual-modal").classList.add("open");
        state.notebookHovered = false;
      }

      function updateVirtualCursorDOM() {
        if (!state.vcVisible) {
          state.notebookHovered = false;
          return;
        }
        vcEl.style.left = state.vcX + "px";
        vcEl.style.top = state.vcY + "px";
        const isHolding = state.dragGroupId !== null || state.boxDragPieceId >= 0 || isPanning;
        vcEl.classList.toggle("grabbing", isHolding);
        if (vcHandEl) vcHandEl.textContent = isHolding ? "✊" : "✋";

        const targetBtn = !isHolding ? getInteractiveUnderVC() : null;
        const overNotebook = !isHolding && !targetBtn && isCursorOverDeskNotebook();
        state.notebookHovered = overNotebook;
        setHoveredButton(vcInputMode === "mouse" ? null : targetBtn);
        vcEl.classList.toggle("over-btn", Boolean(targetBtn) || overNotebook);
      }

      function clickButtonUnderVC() {
        const target = getInteractiveUnderVC();
        if (!target) return false;
        ensureAudio();
        if (target.tagName === "INPUT" && target.type === "range") {
          const r = target.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (state.vcX - r.left) / Math.max(1, r.width)));
          const min = Number(target.min) || 0;
          const max = Number(target.max) || 1439;
          target.value = String(Math.round(min + ratio * (max - min)));
          target.dispatchEvent(new Event("input", { bubbles: true }));
          return true;
        }
        target.click();
        return true;
      }

      function vcBeginGrab(source) {
        ensureAudio();
        if (state.cleared || isAnyModalOpen()) return false;
        if (state.dragGroupId !== null || state.boxDragPieceId >= 0) return false;

        if (isOverBoxPanel(state.vcX, state.vcY)) {
          const item = hitTestBoxPiece(state.vcX, state.vcY);
          if (item) {
            state.boxZCounter += 1;
            item.bz = state.boxZCounter;
            state.boxDragPieceId = item.id;
            state.boxDragMoved = false;
            state.boxDragStartX = state.vcX;
            state.boxDragStartY = state.vcY;
            state.vcGrabSource = source;
            playPickSound();
            drawBoxPile();
            return true;
          }
          return false;
        }

        if (isOverBoardCanvas(state.vcX, state.vcY)) {
          const rect = canvas.getBoundingClientRect();
          const [wx, wy] = screenToWorld(state.vcX - rect.left, state.vcY - rect.top);
          const hitId = hitTestPieceAtWorld(wx, wy);
          if (hitId >= 0) {
            state.dragGroupId = pGroup[hitId];
            state.dragAnchorPieceId = hitId;
            state.dragStartScreenX = state.vcX;
            state.dragStartScreenY = state.vcY;
            state.dragLastWorldX = wx;
            state.dragLastWorldY = wy;
            state.dragMoved = false;
            state.snapPreview = null;
            state.vcGrabSource = source;
            bringGroupToFront(state.dragGroupId);
            playPickSound();
            return true;
          }
          if (hitTestNotebookAtWorld(wx, wy)) {
            openManualModal();
            return true;
          }
        }
        return false;
      }

      function vcMoveHeldToCursor() {
        if (state.boxDragPieceId >= 0) {
          const id = state.boxDragPieceId;
          if (!state.boxDragMoved && Math.hypot(state.vcX - state.boxDragStartX, state.vcY - state.boxDragStartY) >= CLICK_MOVE_THRESHOLD) {
            state.boxDragMoved = true;
          }
          if (isOverBoardCanvas(state.vcX, state.vcY)) {
            const rect = canvas.getBoundingClientRect();
            const [wx, wy] = screenToWorld(state.vcX - rect.left, state.vcY - rect.top);
            if (pInBox[id]) {
              addPieceToBoard(id, wx, wy);
              state.dragGroupId = id;
              state.dragAnchorPieceId = id;
              state.dragLastWorldX = wx;
              state.dragLastWorldY = wy;
              state.dragMoved = true;
              drawBoxPile();
            } else {
              handleBoardDragMove(state.vcX, state.vcY);
            }
          } else if (isOverBoxPanel(state.vcX, state.vcY)) {
            const rect = boxCanvas.getBoundingClientRect();
            if (!pInBox[id]) {
              returnGroupToBoxAt(pGroup[id], state.vcX, state.vcY);
              state.dragGroupId = null;
              state.snapPreview = null;
            }
            const item = boxSurface.find((it) => it.id === id);
            if (item) {
              item.bx = Math.max(0.08, Math.min(0.92, (state.vcX - rect.left) / Math.max(1, rect.width)));
              item.by = Math.max(0.08, Math.min(0.92, (state.vcY - rect.top) / Math.max(1, rect.height)));
            }
            drawBoxPile();
          }
          return;
        }
        if (state.dragGroupId !== null) {
          handleBoardDragMove(state.vcX, state.vcY);
        }
      }

      function vcReleaseGrab() {
        const wasBoxId = state.boxDragPieceId;
        const wasBoxMoved = state.boxDragMoved;
        state.vcGrabSource = null;

        if (wasBoxId >= 0) {
          state.boxDragPieceId = -1;
          boxContainer.classList.remove("drop-hover");
          if (!pInBox[wasBoxId] && state.dragGroupId !== null) {
            handleBoardDragEnd(state.vcX, state.vcY);
          } else if (pInBox[wasBoxId] && !wasBoxMoved) {
            pRot[wasBoxId] = (pRot[wasBoxId] + 1) % 4;
            playRotateSound();
            drawBoxPile();
          } else {
            drawBoxPile();
          }
          return;
        }
        if (state.dragGroupId !== null) {
          handleBoardDragEnd(state.vcX, state.vcY);
        }
      }

      function vcRotateUnderCursor() {
        ensureAudio();
        if (state.cleared) return;
        if (state.dragGroupId !== null) {
          rotateGroup90(state.dragGroupId, state.dragAnchorPieceId);
          return;
        }
        if (state.boxDragPieceId >= 0) {
          pRot[state.boxDragPieceId] = (pRot[state.boxDragPieceId] + 1) % 4;
          playRotateSound();
          drawBoxPile();
          return;
        }
        if (isOverBoxPanel(state.vcX, state.vcY)) {
          const item = hitTestBoxPiece(state.vcX, state.vcY);
          if (item) {
            pRot[item.id] = (pRot[item.id] + 1) % 4;
            playRotateSound();
            drawBoxPile();
          }
          return;
        }
        if (isOverBoardCanvas(state.vcX, state.vcY)) {
          const rect = canvas.getBoundingClientRect();
          const [wx, wy] = screenToWorld(state.vcX - rect.left, state.vcY - rect.top);
          const hitId = hitTestPieceAtWorld(wx, wy);
          if (hitId >= 0) rotateGroup90(pGroup[hitId], hitId);
        }
      }

      // Keyboard: WASD / Arrows move cursor, Space grabs/confirms, Enter/R rotates, Esc closes modals
      window.addEventListener("keydown", (e) => {
        const code = e.code;
        if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyW", "KeyA", "KeyS", "KeyD"].includes(code)) {
          e.preventDefault();
          keysDown.add(code);
          showVirtualCursor("keyboard");
        } else if (code === "Space") {
          e.preventDefault();
          if (!e.repeat) {
            showVirtualCursor("keyboard");
            const holdTarget = getHoldButtonUnderVC();
            if (holdTarget) {
              startHoldAction(holdTarget, "keyboard");
            } else if (!clickButtonUnderVC()) {
              vcBeginGrab("keyboard");
            }
          }
        } else if (code === "Enter") {
          if (state.vcVisible) {
            e.preventDefault();
            if (!clickButtonUnderVC()) {
              if (isCursorOverDeskNotebook()) {
                openManualModal();
              } else {
                vcRotateUnderCursor();
              }
            }
          }
        } else if (code === "KeyR") {
          vcRotateUnderCursor();
        } else if (code === "KeyM") {
          toggleLoupe();
        } else if (code === "Escape") {
          closeAllModals();
          if (state.vcGrabSource) vcReleaseGrab();
        }
      });

      window.addEventListener("keyup", (e) => {
        const code = e.code;
        keysDown.delete(code);
        if (code === "Space") {
          if (activeHoldSource === "keyboard") cancelHoldAction(true);
          if (state.vcGrabSource === "keyboard") vcReleaseGrab();
        }
      });

      window.addEventListener("blur", () => {
        keysDown.clear();
        if (activeHoldSource) cancelHoldAction(false);
        if (state.vcGrabSource === "keyboard") vcReleaseGrab();
      });

      // Gamepad polling
      const padPrev = new Map();
      function padPressed(gp, idx) {
        const now = Boolean(gp.buttons[idx] && gp.buttons[idx].pressed);
        const prev = padPrev.get(idx) || false;
        padPrev.set(idx, now);
        return now && !prev;
      }

      function pollVirtualInputs(dt) {
        let kx = 0, ky = 0;
        if (keysDown.has("ArrowLeft") || keysDown.has("KeyA")) kx -= 1;
        if (keysDown.has("ArrowRight") || keysDown.has("KeyD")) kx += 1;
        if (keysDown.has("ArrowUp") || keysDown.has("KeyW")) ky -= 1;
        if (keysDown.has("ArrowDown") || keysDown.has("KeyS")) ky += 1;

        let movedVC = false;
        if (kx !== 0 || ky !== 0) {
          const len = Math.hypot(kx, ky);
          const speed = 520;
          state.vcX = Math.max(8, Math.min(window.innerWidth - 8, state.vcX + (kx / len) * speed * dt));
          state.vcY = Math.max(8, Math.min(window.innerHeight - 8, state.vcY + (ky / len) * speed * dt));
          movedVC = true;
        }

        let gp = null;
        if (navigator.getGamepads) {
          const pads = navigator.getGamepads();
          for (let i = 0; i < pads.length; i++) {
            if (pads[i] && pads[i].connected) {
              gp = pads[i];
              break;
            }
          }
        }

        if (gp) {
          if (!padConnectedUI) {
            padConnectedUI = true;
            document.getElementById("pad-pill").style.display = "inline-flex";
          }

          const dead = 0.16;
          let lx = Math.abs(gp.axes[0] || 0) > dead ? gp.axes[0] : 0;
          let ly = Math.abs(gp.axes[1] || 0) > dead ? gp.axes[1] : 0;
          if (gp.buttons[14] && gp.buttons[14].pressed) lx = -0.85;
          if (gp.buttons[15] && gp.buttons[15].pressed) lx = 0.85;
          if (gp.buttons[12] && gp.buttons[12].pressed) ly = -0.85;
          if (gp.buttons[13] && gp.buttons[13].pressed) ly = 0.85;

          const rx = Math.abs(gp.axes[2] || 0) > dead ? gp.axes[2] : 0;
          const ry = Math.abs(gp.axes[3] || 0) > dead ? gp.axes[3] : 0;

          if (lx !== 0 || ly !== 0) {
            showVirtualCursor("gamepad");
            state.vcX = Math.max(8, Math.min(window.innerWidth - 8, state.vcX + lx * dt * 560));
            state.vcY = Math.max(8, Math.min(window.innerHeight - 8, state.vcY + ly * dt * 560));
            movedVC = true;
          }

          if (rx !== 0 || ry !== 0) {
            state.camX += (rx * dt * 420) / state.zoom;
            state.camY += (ry * dt * 420) / state.zoom;
            clampCamera();
          }

          const lt = gp.buttons[6] ? gp.buttons[6].value : 0;
          const rt = gp.buttons[7] ? gp.buttons[7].value : 0;
          if (lt > 0.1 || rt > 0.1) {
            const factor = 1 + (rt - lt) * dt * 1.8;
            state.targetZoom = Math.max(getMinZoom(), Math.min(currentDiff.maxZoom, state.targetZoom * factor));
          }

          // Both ○ (1) and × (0) act as Confirm / Grab / Drop
          const padBtn0 = padPressed(gp, 0);
          const padBtn1 = padPressed(gp, 1);
          if (padBtn0 || padBtn1) {
            showVirtualCursor("gamepad");
            const holdTarget = getHoldButtonUnderVC();
            if (state.vcGrabSource === "gamepad") {
              vcReleaseGrab();
            } else if (holdTarget) {
              startHoldAction(holdTarget, "gamepad");
            } else if (!clickButtonUnderVC()) {
              vcBeginGrab("gamepad");
            }
          }
          if (activeHoldSource === "gamepad") {
            const heldNow = Boolean((gp.buttons[0] && gp.buttons[0].pressed) || (gp.buttons[1] && gp.buttons[1].pressed));
            if (!heldNow || getInteractiveUnderVC() !== activeHoldBtn) {
              cancelHoldAction(true);
            }
          }

          // □ / X (2): Rotate 90°
          if (padPressed(gp, 2)) {
            showVirtualCursor("gamepad");
            vcRotateUnderCursor();
          }

          // △ / Y (3): Close modal / release grab / pop 1 piece
          if (padPressed(gp, 3)) {
            showVirtualCursor("gamepad");
            if (isAnyModalOpen()) {
              closeAllModals();
            } else if (state.vcGrabSource === "gamepad") {
              vcReleaseGrab();
            } else {
              const rect = canvas.getBoundingClientRect();
              const [wx, wy] = screenToWorld(
                Math.max(0, Math.min(rect.width, state.vcX - rect.left)),
                Math.max(0, Math.min(rect.height, state.vcY - rect.top))
              );
              drawRandomPieceFromBox(wx, wy, false);
            }
          }
        }

        if (movedVC && activeHoldSource === "keyboard" && getInteractiveUnderVC() !== activeHoldBtn) {
          cancelHoldAction(false);
        }
        if (movedVC && state.vcGrabSource) {
          vcMoveHeldToCursor();
        }
        updateVirtualCursorDOM();
      }

      // =========================================================
      // Difficulty Switching, Save Slots & Utility Tools
      // =========================================================
      function formatDuration(sec) {
        const s = Math.max(0, Math.floor(sec));
        const hh = Math.floor(s / 3600);
        const mm = Math.floor((s % 3600) / 60);
        const ss = s % 60;
        return String(hh).padStart(2, "0") + ":" + String(mm).padStart(2, "0") + ":" + String(ss).padStart(2, "0");
      }

      function showToast(msg) {
        const t = document.getElementById("toast");
        t.textContent = msg;
        t.classList.add("show");
        clearTimeout(showToast._tid);
        showToast._tid = setTimeout(() => t.classList.remove("show"), 2600);
      }

      function loadDifficulty(diffKey, forceFresh) {
        const cfg = DIFFICULTIES[diffKey] || DIFFICULTIES.beginner;
        currentDiff = cfg;
        COLS = cfg.cols;
        ROWS = cfg.rows;
        TOTAL_PIECES = cfg.total;
        syncBoardGeometry();
        updateBoardOrientButton();

        try {
          localStorage.setItem(LAST_DIFF_KEY, cfg.key);
        } catch (e) {}

        state.cleared = false;
        state.playSeconds = 0;
        document.getElementById("clear-banner").classList.remove("show");

        const saved = !forceFresh ? readStorageMeta(getAutoSaveKey(cfg.key)) : null;
        if (saved && applySavePayload(saved)) {
          showToast(cfg.label + "（" + fmtNum(cfg.total) + "ピース）の続きを読み込みました");
        } else {
          initPiecesData(20261224 + cfg.cols * 31 + cfg.rows * 17);
          updateHUDCounts();
          drawBoxPile();
          saveToStorage(getAutoSaveKey(cfg.key), true);
          const dimText = state.boardOrientation === "portrait"
            ? cfg.rows + "×" + cfg.cols
            : cfg.cols + "×" + cfg.rows;
          showToast(cfg.label + "（" + dimText + "＝" + fmtNum(cfg.total) + "ピース）を開始しました");
        }
        fitCameraToTable();
      }

      function renderDifficultyList() {
        const container = document.getElementById("diff-list");
        container.innerHTML = "";
        ["beginner", "intermediate", "advanced"].forEach((key) => {
          const cfg = DIFFICULTIES[key];
          const meta = readStorageMeta(getAutoSaveKey(key));
          const linked = meta && meta.maxClusterSize >= 2 ? meta.maxClusterSize : 0;
          const onBoard = meta && Array.isArray(meta.board) ? meta.board.length : 0;
          const timeStr = meta ? formatDuration(meta.playSeconds || 0) : "00:00:00";

          const btn = document.createElement("button");
          btn.className = "diff-card" + (currentDiff.key === key ? " active" : "");
          btn.innerHTML = `
            <div class="diff-meta">
              <strong>${cfg.label} — ${fmtNum(cfg.total)}ピース（${cfg.cols}×${cfg.rows}）</strong>
              <span>${cfg.desc}</span><br />
              <span>進捗：連結 ${fmtNum(linked)} / 盤面 ${fmtNum(onBoard)}個 / ⏱ ${timeStr}</span>
            </div>
            <span class="diff-badge">${currentDiff.key === key ? "プレイ中" : "選ぶ"}</span>
          `;
          btn.addEventListener("click", () => {
            if (currentDiff.key !== key) {
              saveToStorage(getAutoSaveKey(), true);
              loadDifficulty(key, false);
            }
            document.getElementById("diff-modal").classList.remove("open");
            if (state.onTitleScreen) dismissTitleScreen();
          });
          container.appendChild(btn);
        });
      }

      function renderSaveSlots() {
        document.getElementById("save-modal-title").textContent = "💾 セーブ＆ロード（" + currentDiff.label + " " + fmtNum(TOTAL_PIECES) + "）";
        const container = document.getElementById("slot-container");
        container.innerHTML = "";
        for (let slot = 1; slot <= 3; slot++) {
          const key = getSlotKey(slot);
          const data = readStorageMeta(key);
          const row = document.createElement("div");
          row.className = "slot-row";
          const info = document.createElement("div");
          info.className = "slot-info";
          if (data) {
            const linked = data.maxClusterSize >= 2 ? data.maxClusterSize : 0;
            const dStr = data.savedAt ? new Date(data.savedAt).toLocaleString("ja-JP") : "";
            info.innerHTML = `<strong>スロット ${slot}</strong>連結 ${fmtNum(linked)} / ${fmtNum(TOTAL_PIECES)} ・ ⏱ ${formatDuration(data.playSeconds || 0)}<br />${dStr}`;
          } else {
            info.innerHTML = `<strong>スロット ${slot}</strong>空きスロット`;
          }
          const btns = document.createElement("div");
          btns.style.display = "flex";
          btns.style.gap = "6px";

          const saveBtn = document.createElement("button");
          saveBtn.className = "btn sm primary";
          saveBtn.textContent = "保存";
          saveBtn.addEventListener("click", () => {
            saveToStorage(key, false);
            renderSaveSlots();
          });

          const loadBtn = document.createElement("button");
          loadBtn.className = "btn sm";
          loadBtn.textContent = "読込";
          loadBtn.disabled = !data;
          loadBtn.style.opacity = data ? "1" : "0.4";
          loadBtn.addEventListener("click", () => {
            if (data && applySavePayload(data)) {
              showToast("スロット " + slot + " を読み込みました");
              document.getElementById("save-modal").classList.remove("open");
            }
          });

          const delBtn = document.createElement("button");
          delBtn.className = "btn sm danger";
          delBtn.textContent = "削除";
          delBtn.disabled = !data;
          delBtn.style.opacity = data ? "1" : "0.35";
          let armed = false;
          let armTimer = null;
          delBtn.addEventListener("click", () => {
            if (!data) return;
            if (!armed) {
              armed = true;
              delBtn.textContent = "本当に削除？";
              armTimer = setTimeout(() => {
                armed = false;
                delBtn.textContent = "削除";
              }, 3000);
              return;
            }
            clearTimeout(armTimer);
            try {
              localStorage.removeItem(key);
            } catch (e) {}
            showToast("スロット " + slot + " のセーブデータを削除しました");
            renderSaveSlots();
          });

          btns.appendChild(saveBtn);
          btns.appendChild(loadBtn);
          btns.appendChild(delBtn);
          row.appendChild(info);
          row.appendChild(btns);
          container.appendChild(row);
        }
      }

      // =========================================================
      // UI Event Bindings
      // =========================================================
      document.getElementById("btn-shake-box").addEventListener("click", () => {
        ensureAudio();
        shakeBoxPieces();
      });
      document.getElementById("btn-draw-one").addEventListener("click", () => {
        ensureAudio();
        drawRandomPieceFromBox(undefined, undefined, false);
      });
      function getInBoxNeighbors(id) {
        const c = id % COLS;
        const r = (id / COLS) | 0;
        const out = [];
        if (r > 0 && pInBox[id - COLS]) out.push(id - COLS);
        if (c < COLS - 1 && pInBox[id + 1]) out.push(id + 1);
        if (r < ROWS - 1 && pInBox[id + COLS]) out.push(id + COLS);
        if (c > 0 && pInBox[id - 1]) out.push(id - 1);
        return out;
      }

      function pickRandomInBoxId(excludeSet) {
        refillBoxSurface();
        const candidates = [];
        for (let i = 0; i < boxSurface.length; i++) {
          const id = boxSurface[i].id;
          if (pInBox[id] && !excludeSet.has(id)) candidates.push(id);
        }
        if (candidates.length > 0) {
          return candidates[Math.floor(Math.random() * candidates.length)];
        }
        for (let i = boxPool.length - 1; i >= 0; i--) {
          const id = boxPool[i];
          if (pInBox[id] && !excludeSet.has(id)) return id;
        }
        for (let id = 0; id < TOTAL_PIECES; id++) {
          if (pInBox[id] && !excludeSet.has(id)) return id;
        }
        return -1;
      }

      function drawFiveSmartFromBox() {
        const remaining = TOTAL_PIECES - boardIds.length;
        if (remaining <= 0) {
          showToast("パズルの箱は空です");
          return;
        }
        const totalToDraw = Math.min(5, remaining);
        // Randomly decide how many interlocking pieces (2 to 5) appear in this 5-piece draw
        const matchTarget = Math.min(totalToDraw, 2 + Math.floor(Math.random() * 4));
        const chosen = [];
        const chosenSet = new Set();

        // Pick a seed piece in the box that has at least 1 in-box neighbor
        let seedId = -1;
        for (let attempt = 0; attempt < 60; attempt++) {
          const cand = pickRandomInBoxId(chosenSet);
          if (cand < 0) break;
          if (getInBoxNeighbors(cand).length > 0) {
            seedId = cand;
            break;
          }
          if (seedId < 0) seedId = cand;
        }

        if (seedId >= 0) {
          chosen.push(seedId);
          chosenSet.add(seedId);
          // Grow a connected interlocking cluster of size up to matchTarget
          const frontier = [seedId];
          while (chosen.length < matchTarget && frontier.length > 0) {
            const fIdx = Math.floor(Math.random() * frontier.length);
            const cur = frontier[fIdx];
            const nbrs = getInBoxNeighbors(cur).filter((nid) => !chosenSet.has(nid));
            if (nbrs.length === 0) {
              frontier.splice(fIdx, 1);
              continue;
            }
            const nextId = nbrs[Math.floor(Math.random() * nbrs.length)];
            chosen.push(nextId);
            chosenSet.add(nextId);
            frontier.push(nextId);
          }
        }

        // Fill remaining slots (up to 5) with random other pieces from the box
        while (chosen.length < totalToDraw) {
          const extra = pickRandomInBoxId(chosenSet);
          if (extra < 0) break;
          chosen.push(extra);
          chosenSet.add(extra);
        }

        // Shuffle placement order and lay out cleanly around the current camera center
        const rng = mulberry32((Date.now() ^ (Math.random() * 1e9)) >>> 0);
        shuffleInPlace(chosen, rng);
        const step = Math.max(PW * 1.65, 22 / Math.max(0.5, state.zoom));
        const offsets = [
          [-step, -step * 0.65],
          [0, -step * 0.75],
          [step, -step * 0.65],
          [-step * 0.55, step * 0.65],
          [step * 0.55, step * 0.65]
        ];

        for (let i = 0; i < chosen.length; i++) {
          const id = chosen[i];
          pRot[id] = Math.floor(Math.random() * 4);
          const ox = offsets[i][0] + (Math.random() - 0.5) * PW * 0.25;
          const oy = offsets[i][1] + (Math.random() - 0.5) * PH * 0.25;
          const wx = Math.max(-BOARD_W / 2 - FRAME_PAD + PW, Math.min(BOARD_W / 2 + FRAME_PAD - PW, state.camX + ox));
          const wy = Math.max(-BOARD_H / 2 - FRAME_PAD + PH, Math.min(BOARD_H / 2 + FRAME_PAD - PH, state.camY + oy));
          addPieceToBoard(id, wx, wy);
        }

        playPickSound();
        drawBoxPile();
        saveToStorage(getAutoSaveKey(), true);
      }

      document.getElementById("btn-draw-five").addEventListener("click", () => {
        ensureAudio();
        drawFiveSmartFromBox();
      });
      document.getElementById("btn-return-all").addEventListener("click", () => {
        ensureAudio();
        returnAllBoardPiecesToBox();
      });

      const resetHoldBtn = document.getElementById("btn-reset-hold");
      const resetAllHoldBtn = document.getElementById("btn-reset-all-hold");
      const exitHoldBtn = document.getElementById("btn-exit-hold");
      const exitModalEl = document.getElementById("exit-modal");

      function resetEverythingFresh() {
        try {
          Object.keys(DIFFICULTIES).forEach((k) => {
            localStorage.removeItem(getAutoSaveKey(k));
            for (let slot = 1; slot <= 3; slot++) {
              localStorage.removeItem(getSlotKey(slot, k));
            }
          });
          localStorage.removeItem(LAST_DIFF_KEY);
        } catch (e) {}
        state.dayCount = 1;
        state.gameMinutes = 600;
        state.playSeconds = 0;
        state.cleared = false;
        loadDifficulty("beginner", true);
        if (state.bgmEnabled) updateBgmButtonUI();
        showToast("全難易度のセーブデータを初期化し、初級・Day 1から再開しました");
      }

      function performSafeExit() {
        saveToStorage(getAutoSaveKey(), true);
        if (state.bgmEnabled) {
          state.bgmEnabled = false;
          bgmDayEl.pause();
          bgmDayEl.volume = 0;
          bgmNightEl.pause();
          bgmNightEl.volume = 0;
          activeBgmPhase = null;
          updateBgmButtonUI();
        }
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
        const summary = document.getElementById("exit-summary");
        if (summary) {
          summary.innerHTML =
            "<strong>" + currentDiff.label + "</strong>（連結 " + fmtNum(state.maxClusterSize) + " / " + fmtNum(TOTAL_PIECES) +
            "）を自動保存して終了しました。<br />このままブラウザのタブを閉じて大丈夫です。";
        }
        if (exitModalEl) exitModalEl.classList.add("open");
        try {
          window.close();
        } catch (e) {}
      }

      document.getElementById("btn-resume-from-exit").addEventListener("click", () => {
        if (exitModalEl) exitModalEl.classList.remove("open");
        showToast("パズルに戻りました");
      });

      const holdButtonConfigs = new Map();
      if (resetHoldBtn) {
        holdButtonConfigs.set(resetHoldBtn, {
          ms: 1500,
          hint: "リセットするには1.5秒ほど長押ししてください",
          onComplete: () => {
            playPickSound();
            loadDifficulty(currentDiff.key, true);
            showToast(currentDiff.label + " を最初からリセットしました");
          }
        });
      }
      if (resetAllHoldBtn) {
        holdButtonConfigs.set(resetAllHoldBtn, {
          ms: 2000,
          hint: "すべてリセットするには2秒ほど長押ししてください",
          onComplete: () => {
            playPickSound();
            resetEverythingFresh();
          }
        });
      }
      if (exitHoldBtn) {
        holdButtonConfigs.set(exitHoldBtn, {
          ms: 1500,
          hint: "終了するには1.5秒ほど長押ししてください",
          onComplete: () => {
            playPickSound();
            performSafeExit();
          }
        });
      }

      let activeHoldBtn = null;
      let activeHoldStart = 0;
      let activeHoldRaf = 0;
      let activeHoldSource = null;
      let activeHoldTriggeredBtn = null;

      function getHoldButtonUnderVC() {
        const el = getInteractiveUnderVC();
        return el && holdButtonConfigs.has(el) ? el : null;
      }

      function updateHoldVisual(btn, pct) {
        if (!btn) return;
        btn.style.setProperty("--hold-pct", pct.toFixed(1) + "%");
        btn.classList.toggle("holding", pct > 0);
      }

      function stepHoldAction() {
        if (!activeHoldSource || !activeHoldBtn) return;
        const cfg = holdButtonConfigs.get(activeHoldBtn);
        if (!cfg) return;
        const elapsed = performance.now() - activeHoldStart;
        const pct = Math.min(100, (elapsed / cfg.ms) * 100);
        updateHoldVisual(activeHoldBtn, pct);
        if (elapsed >= cfg.ms) {
          const doneBtn = activeHoldBtn;
          activeHoldBtn = null;
          activeHoldSource = null;
          activeHoldTriggeredBtn = doneBtn;
          cancelAnimationFrame(activeHoldRaf);
          activeHoldRaf = 0;
          updateHoldVisual(doneBtn, 0);
          cfg.onComplete();
          return;
        }
        activeHoldRaf = requestAnimationFrame(stepHoldAction);
      }

      function startHoldAction(btn, source) {
        if (!btn || !holdButtonConfigs.has(btn) || activeHoldSource) return;
        ensureAudio();
        activeHoldBtn = btn;
        activeHoldSource = source;
        activeHoldTriggeredBtn = null;
        activeHoldStart = performance.now();
        updateHoldVisual(btn, 2);
        cancelAnimationFrame(activeHoldRaf);
        activeHoldRaf = requestAnimationFrame(stepHoldAction);
      }

      function cancelHoldAction(showHint) {
        if (!activeHoldSource || !activeHoldBtn) return;
        const btn = activeHoldBtn;
        const cfg = holdButtonConfigs.get(btn);
        const wasShort = cfg ? performance.now() - activeHoldStart < cfg.ms : false;
        activeHoldBtn = null;
        activeHoldSource = null;
        cancelAnimationFrame(activeHoldRaf);
        activeHoldRaf = 0;
        updateHoldVisual(btn, 0);
        if (showHint && wasShort && activeHoldTriggeredBtn !== btn && cfg) {
          showToast(cfg.hint);
        }
      }

      holdButtonConfigs.forEach((cfg, btn) => {
        btn.addEventListener("pointerdown", (e) => {
          if (e.pointerType === "mouse" && e.button !== 0) return;
          e.preventDefault();
          startHoldAction(btn, "pointer");
        });
        btn.addEventListener("pointerup", () => cancelHoldAction(true));
        btn.addEventListener("pointerleave", () => cancelHoldAction(false));
        btn.addEventListener("pointercancel", () => cancelHoldAction(false));
        btn.addEventListener("click", (e) => {
          if (activeHoldTriggeredBtn === btn) {
            activeHoldTriggeredBtn = null;
            return;
          }
          if (e.detail === 0) {
            showToast(cfg.hint);
          }
        });
      });

      document.getElementById("btn-diff-modal").addEventListener("click", () => {
        saveToStorage(getAutoSaveKey(), true);
        renderDifficultyList();
        document.getElementById("diff-modal").classList.add("open");
      });
      document.getElementById("btn-close-diff").addEventListener("click", () => {
        document.getElementById("diff-modal").classList.remove("open");
      });

      document.getElementById("btn-save-modal").addEventListener("click", () => {
        renderSaveSlots();
        document.getElementById("save-modal").classList.add("open");
      });
      document.getElementById("btn-close-save").addEventListener("click", () => {
        document.getElementById("save-modal").classList.remove("open");
      });



      document.getElementById("btn-close-manual").addEventListener("click", () => {
        document.getElementById("manual-modal").classList.remove("open");
      });

      ["diff-modal", "save-modal", "manual-modal"].forEach((id) => {
        document.getElementById(id).addEventListener("click", (e) => {
          if (e.target === e.currentTarget) e.currentTarget.classList.remove("open");
        });
      });

      function updateFullscreenBtnUI() {
        const isFs = Boolean(document.fullscreenElement);
        const btn = document.getElementById("btn-fullscreen");
        btn.classList.toggle("active", isFs);
        btn.textContent = isFs ? "⛶ 全画面 ON" : "⛶ 全画面 OFF";
      }

      document.getElementById("btn-fullscreen").addEventListener("click", () => {
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
          document.documentElement.requestFullscreen().then(() => {
            updateFullscreenBtnUI();
            setTimeout(resizeCanvases, 80);
          }).catch(() => {});
        } else if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().then(() => {
            updateFullscreenBtnUI();
            setTimeout(resizeCanvases, 80);
          }).catch(() => {});
        }
      });
      document.addEventListener("fullscreenchange", () => {
        updateFullscreenBtnUI();
        setTimeout(resizeCanvases, 80);
      });

      const bgmDayEl = document.getElementById("bgm-audio");
      const bgmNightEl = document.getElementById("bgm-audio-night");
      const bgmBtnEl = document.getElementById("btn-bgm");
      bgmDayEl.volume = 0;
      bgmNightEl.volume = 0;
      if (BGM_DAY_SRC) bgmDayEl.src = BGM_DAY_SRC;
      if (BGM_NIGHT_SRC) bgmNightEl.src = BGM_NIGHT_SRC;
      let activeBgmPhase = null;

      function getDesiredBgmPhase() {
        const m = ((state.gameMinutes % 1440) + 1440) % 1440;
        return m >= 360 && m < 1080 ? "day" : "night";
      }

      function updateBgmButtonUI() {
        if (!bgmBtnEl) return;
        bgmBtnEl.classList.toggle("active", state.bgmEnabled);
        if (!state.bgmEnabled) {
          bgmBtnEl.textContent = "🎵 BGM";
        } else {
          const phase = getDesiredBgmPhase();
          bgmBtnEl.textContent = phase === "day" ? "🎵 BGM 昼" : "🎵 BGM 夜";
        }
      }

      function stepAudioVolume(el, targetVol, dt) {
        if (!el || !el.src) return;
        if (targetVol > 0 && el.paused) {
          el.play().catch(() => {});
        }
        const rate = BGM_MAX_VOL / Math.max(0.2, BGM_FADE_SEC);
        const cur = el.volume;
        if (Math.abs(cur - targetVol) <= rate * dt) {
          el.volume = targetVol;
        } else if (cur < targetVol) {
          el.volume = Math.min(targetVol, cur + rate * dt);
        } else {
          el.volume = Math.max(targetVol, cur - rate * dt);
        }
        if (targetVol === 0 && el.volume <= 0.002) {
          el.volume = 0;
          if (!el.paused) el.pause();
        }
      }

      function updateBgmCrossfade(dt) {
        if (!state.bgmEnabled) return;
        const phase = getDesiredBgmPhase();
        if (activeBgmPhase && activeBgmPhase !== phase) {
          updateBgmButtonUI();
          showToast(
            phase === "day"
              ? "☀️ 朝〜夕方のBGM（6:00〜18:00）に切り替わりました"
              : "🌙 夕方〜明け方のBGM（18:00〜6:00）に切り替わりました"
          );
        }
        activeBgmPhase = phase;
        stepAudioVolume(bgmDayEl, phase === "day" ? BGM_MAX_VOL : 0, dt);
        stepAudioVolume(bgmNightEl, phase === "night" ? BGM_MAX_VOL : 0, dt);
      }

      document.getElementById("btn-mute").addEventListener("click", (e) => {
        state.muted = !state.muted;
        e.currentTarget.textContent = state.muted ? "🔇 効果音" : "🔊 効果音";
        e.currentTarget.classList.toggle("active", !state.muted);
        showToast(state.muted ? "効果音をOFFにしました" : "効果音をONにしました");
      });

      bgmBtnEl.addEventListener("click", () => {
        state.bgmEnabled = !state.bgmEnabled;
        if (state.bgmEnabled) {
          const phase = getDesiredBgmPhase();
          activeBgmPhase = phase;
          const targetEl = phase === "day" ? bgmDayEl : bgmNightEl;
          const otherEl = phase === "day" ? bgmNightEl : bgmDayEl;
          otherEl.pause();
          otherEl.volume = 0;
          if (targetEl.src) {
            targetEl.volume = Math.max(targetEl.volume, 0.05);
            targetEl.play().catch(() => {});
          }
          updateBgmButtonUI();
          showToast(
            phase === "day"
              ? "🎵 BGM ON（朝〜夕方：6:00〜18:00）"
              : "🎵 BGM ON（夕方〜明け方：18:00〜6:00）"
          );
        } else {
          bgmDayEl.pause();
          bgmDayEl.volume = 0;
          bgmNightEl.pause();
          bgmNightEl.volume = 0;
          activeBgmPhase = null;
          updateBgmButtonUI();
          showToast("BGMをOFFにしました");
        }
      });

      document.getElementById("btn-zoom-in").addEventListener("click", () => {
        state.targetZoom = Math.min(currentDiff.maxZoom, state.targetZoom * 1.45);
        clampCamera();
      });
      document.getElementById("btn-zoom-out").addEventListener("click", () => {
        state.targetZoom = Math.max(getMinZoom(), state.targetZoom / 1.45);
        clampCamera();
      });
      function toggleLoupe() {
        state.loupeEnabled = !state.loupeEnabled;
        const btn = document.getElementById("btn-loupe-toggle");
        btn.classList.toggle("active", state.loupeEnabled);
        btn.textContent = state.loupeEnabled ? "🔎 虫眼鏡 ON" : "🔎 虫眼鏡 OFF";
        const mBtn = document.getElementById("btn-m-loupe");
        if (mBtn) mBtn.classList.toggle("active", state.loupeEnabled);
        showToast(state.loupeEnabled ? "盤面内の虫眼鏡をONにしました" : "盤面内の虫眼鏡をOFFにしました");
      }

      document.getElementById("btn-loupe-toggle").addEventListener("click", toggleLoupe);
      document.getElementById("btn-board-orient").addEventListener("click", () => {
        setBoardOrientation(state.boardOrientation === "portrait" ? "landscape" : "portrait", false);
      });

      document.getElementById("btn-title-start").addEventListener("click", () => {
        dismissTitleScreen();
      });
      document.getElementById("btn-title-diff").addEventListener("click", () => {
        renderDifficultyList();
        document.getElementById("diff-modal").classList.add("open");
      });
      document.getElementById("btn-title-manual").addEventListener("click", () => {
        document.getElementById("manual-modal").classList.add("open");
      });
      document.getElementById("btn-exit-to-title").addEventListener("click", () => {
        document.getElementById("exit-modal").classList.remove("open");
        showTitleScreen();
      });
      document.getElementById("btn-view-work").addEventListener("click", zoomToWorkScale);
      document.getElementById("btn-view-fit").addEventListener("click", fitCameraToTable);

      const rightDeskDockEl = document.getElementById("right-desk-dock");
      const mobileMenuBtnEl = document.getElementById("btn-mobile-menu");
      function setMobileMenuOpen(open) {
        if (!rightDeskDockEl || !mobileMenuBtnEl) return;
        rightDeskDockEl.classList.toggle("mobile-open", open);
        mobileMenuBtnEl.textContent = open ? "✕ 閉じる" : "☰ メニュー";
      }
      if (mobileMenuBtnEl) {
        mobileMenuBtnEl.addEventListener("click", () => {
          const isOpen = rightDeskDockEl.classList.contains("mobile-open");
          setMobileMenuOpen(!isOpen);
        });
      }
      document.getElementById("btn-m-zoom-in").addEventListener("click", () => {
        state.targetZoom = Math.min(currentDiff.maxZoom, state.targetZoom * 1.45);
        clampCamera();
      });
      document.getElementById("btn-m-zoom-out").addEventListener("click", () => {
        state.targetZoom = Math.max(getMinZoom(), state.targetZoom / 1.45);
        clampCamera();
      });
      document.getElementById("btn-m-loupe").addEventListener("click", toggleLoupe);
      document.getElementById("btn-m-fit").addEventListener("click", () => {
        fitCameraToTable();
        showToast("盤面全体を表示しました");
      });
      canvas.addEventListener("pointerdown", () => {
        if (isCompactViewport() && rightDeskDockEl && rightDeskDockEl.classList.contains("mobile-open")) {
          setMobileMenuOpen(false);
        }
      });
      window.addEventListener("orientationchange", () => {
        setTimeout(() => {
          resizeCanvases();
          fitCameraToTable();
        }, 160);
      });



      // Manual Auto-Save Delete (2-click safe confirmation)
      let autoDelArmed = false;
      let autoDelTimer = null;
      const btnDelAuto = document.getElementById("btn-delete-autosave");
      btnDelAuto.addEventListener("click", () => {
        if (!autoDelArmed) {
          autoDelArmed = true;
          btnDelAuto.textContent = "本当に初期化？";
          autoDelTimer = setTimeout(() => {
            autoDelArmed = false;
            btnDelAuto.textContent = "🗑 自動セーブ削除";
          }, 3000);
          return;
        }
        clearTimeout(autoDelTimer);
        autoDelArmed = false;
        btnDelAuto.textContent = "🗑 自動セーブ削除";
        try {
          localStorage.removeItem(getAutoSaveKey());
        } catch (e) {}
        loadDifficulty(currentDiff.key, true);
        document.getElementById("save-modal").classList.remove("open");
        showToast(currentDiff.label + " の自動セーブを削除して最初からにしました");
      });

      // JSON Export / Import
      document.getElementById("btn-export-json").addEventListener("click", () => {
        const blob = new Blob([JSON.stringify(buildSavePayload())], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "white_puzzle_" + currentDiff.key + "_save.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast("JSONセーブを書き出しました");
      });

      document.getElementById("btn-import-json").addEventListener("click", () => {
        document.getElementById("import-file-input").click();
      });

      document.getElementById("import-file-input").addEventListener("change", (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const data = JSON.parse(String(reader.result));
            if (data.diffKey && DIFFICULTIES[data.diffKey] && data.diffKey !== currentDiff.key) {
              loadDifficulty(data.diffKey, true);
            }
            if (applySavePayload(data)) {
              saveToStorage(getAutoSaveKey(), true);
              document.getElementById("save-modal").classList.remove("open");
              showToast("JSONセーブを読み込みました");
            } else {
              showToast("セーブデータの形式が合いませんでした");
            }
          } catch (err) {
            showToast("JSONの読み込みに失敗しました");
          }
        };
        reader.readAsText(file);
        e.target.value = "";
      });



      document.getElementById("btn-admire").addEventListener("click", () => {
        document.getElementById("clear-banner").classList.remove("show");
      });

      document.getElementById("btn-replay").addEventListener("click", () => {
        loadDifficulty(currentDiff.key, true);
      });

      // =========================================================
      // Main Animation Loop
      // =========================================================
      let lastTime = performance.now();
      let hudTick = 0;
      let autoSaveTick = 0;

      function loop(now) {
        const dt = Math.min(0.05, (now - lastTime) / 1000);
        lastTime = now;

        // Smooth zoom interpolation
        if (Math.abs(state.targetZoom - state.zoom) > 0.001) {
          state.zoom += (state.targetZoom - state.zoom) * Math.min(1, dt * 14);
          clampCamera();
        }

        // 24h clock & play timer
        state.gameMinutes += dt * BASE_GAME_MIN_PER_REAL_SEC * state.timeSpeed;
        if (state.gameMinutes >= 1440) {
          state.gameMinutes -= 1440;
          state.dayCount += 1;
        }
        if (!state.cleared && !state.onTitleScreen) {
          state.playSeconds += dt;
        }
        updateBgmCrossfade(dt);

        hudTick += dt;
        if (hudTick >= 0.4) {
          hudTick = 0;
          const L = getLightingState(state.gameMinutes);
          const hh = Math.floor(state.gameMinutes / 60) % 24;
          const mm = Math.floor(state.gameMinutes % 60);
          document.getElementById("sky-icon").textContent = L.icon;
          document.getElementById("clock-text").textContent =
            "Day " + state.dayCount + " " + String(hh).padStart(2, "0") + ":" + String(mm).padStart(2, "0");
          document.getElementById("playtime-text").textContent = formatDuration(state.playSeconds);
        }

        autoSaveTick += dt;
        if (autoSaveTick >= 20) {
          autoSaveTick = 0;
          saveToStorage(getAutoSaveKey(), true);
        }

        requestAnimationFrame(loop);
        pollVirtualInputs(dt);
        drawWindowAndTable(getLightingState(state.gameMinutes));
      }

      // =========================================================
      // Boot
      // =========================================================
      window.addEventListener("resize", resizeCanvases);
      window.addEventListener("load", () => {
        resizeCanvases();
        const migratedCount = migrateLegacySavesIfNeeded();
        if (migratedCount > 0) {
          const noteEl = document.getElementById("title-migration-note");
          if (noteEl) noteEl.classList.add("show");
        }
        let startKey = "beginner";
        try {
          const last = localStorage.getItem(LAST_DIFF_KEY);
          if (last && DIFFICULTIES[last]) startKey = last;
          const savedOrient = localStorage.getItem(ORIENT_KEY);
          if (savedOrient === "portrait" || savedOrient === "landscape") {
            state.boardOrientation = savedOrient;
          }
        } catch (e) {}
        loadDifficulty(startKey, false);
        showTitleScreen();
        requestAnimationFrame(loop);
      });
    })();