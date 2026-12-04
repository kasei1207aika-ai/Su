(() => {
  "use strict";

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const scoreElement = document.getElementById("score");
  const comboElement = document.getElementById("combo");
  const progressElement = document.getElementById("progress");
  const feedbackElement = document.getElementById("feedback");
  const startScreen = document.getElementById("start-screen");
  const resultScreen = document.getElementById("result-screen");
  const songSelect = document.getElementById("song-select");
  const bpmInput = document.getElementById("bpm-input");
  const fileInput = document.getElementById("audio-file");
  const fileStatus = document.getElementById("file-status");

  const songs = {
    festival: {
      title: "オリジナル・フェス",
      bpm: 120,
      melody: [523.25, 659.25, 783.99, 659.25, 587.33, 698.46, 880, 698.46],
    },
    starlight: {
      title: "星空ランナー（オリジナル）",
      bpm: 108,
      melody: [659.25, 783.99, 987.77, 880, 783.99, 659.25, 587.33, 783.99],
    },
    adventure: {
      title: "すすめ！冒険団（オリジナル）",
      bpm: 132,
      melody: [392, 523.25, 587.33, 783.99, 698.46, 587.33, 523.25, 659.25],
    },
  };
  const difficultySettings = {
    easy: { label: "かんたん", step: 2 },
    normal: { label: "ふつう", step: 1 },
    hard: { label: "むずかしい", step: 0.5 },
  };
  const approachTime = 2.2;
  const noteOffset = 1.5;

  let width = 0;
  let height = 0;
  let dpr = 1;
  let running = false;
  let starting = false;
  let elapsed = 0;
  let gameStart = 0;
  let songDuration = 32;
  let gameDuration = 34;
  let bpm = 120;
  let selectedSong = songs.festival;
  let customTrack = null;
  let audioContext = null;
  let scheduler = null;
  let nextBeat = 0;
  let audioStartTime = 0;
  let score = 0;
  let combo = 0;
  let maxCombo = 0;
  let perfectCount = 0;
  let goodCount = 0;
  let missCount = 0;
  let notes = [];
  let lastFrameTime = 0;
  let feedbackTimeout = 0;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function makeChart(duration, tempo, difficulty) {
    const step = difficultySettings[difficulty].step;
    const beats = duration * tempo / 60;
    const chart = [];
    let index = 0;
    for (let beat = 0; beat < beats; beat += step) {
      const pattern = [ "don", "don", "ka", "don", "ka", "don", "don", "ka" ];
      chart.push({
        time: noteOffset + beat * 60 / tempo,
        type: pattern[index % pattern.length],
        judged: false,
      });
      index++;
    }
    return chart;
  }

  function setFeedback(text, kind) {
    window.clearTimeout(feedbackTimeout);
    feedbackElement.textContent = text;
    feedbackElement.className = kind || "";
    void feedbackElement.offsetWidth;
    feedbackElement.classList.add("pop");
    feedbackTimeout = window.setTimeout(() => {
      feedbackElement.textContent = "";
      feedbackElement.className = "";
    }, 420);
  }

  function playTone(frequency, duration, when, wave = "sine", volume = 0.08) {
    if (!audioContext) return;
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = wave;
    oscillator.frequency.setValueAtTime(frequency, when);
    gain.gain.setValueAtTime(Math.max(volume, 0.001), when);
    gain.gain.exponentialRampToValueAtTime(0.001, when + duration);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start(when);
    oscillator.stop(when + duration + 0.02);
  }

  function playKick(when) {
    if (!audioContext) return;
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(135, when);
    oscillator.frequency.exponentialRampToValueAtTime(48, when + 0.12);
    gain.gain.setValueAtTime(0.12, when);
    gain.gain.exponentialRampToValueAtTime(0.001, when + 0.16);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start(when);
    oscillator.stop(when + 0.18);
  }

  function scheduleOriginalMusic() {
    if (!audioContext || !running || customTrack) return;
    const horizon = audioContext.currentTime + 0.12;
    while (audioStartTime + nextBeat * 60 / bpm < horizon) {
      const when = audioStartTime + nextBeat * 60 / bpm;
      if (nextBeat * 60 / bpm >= songDuration) break;
      playKick(when);
      playTone(selectedSong.melody[nextBeat % selectedSong.melody.length], 0.22, when + 0.025, "triangle", 0.035);
      nextBeat++;
    }
  }

  function ensureAudioContext() {
    if (!audioContext) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) throw new Error("このブラウザーでは音声を再生できません。");
      audioContext = new AudioContextClass();
    }
    return audioContext.resume();
  }

  function updateHud() {
    scoreElement.textContent = String(score).padStart(6, "0");
    comboElement.textContent = String(combo);
    progressElement.style.width = Math.min(100, elapsed / gameDuration * 100) + "%";
  }

  async function startGame() {
    if (running || starting) return;

    const custom = customTrack;
    const difficulty = document.querySelector('input[name="difficulty"]:checked').value;
    const inputBpm = Number(bpmInput.value);
    if (!Number.isFinite(inputBpm) || inputBpm < 60 || inputBpm > 240) {
      fileStatus.textContent = "テンポは60〜240 BPMで入力してください";
      bpmInput.focus();
      return;
    }
    if (custom && (!Number.isFinite(custom.duration) || custom.duration <= 0)) {
      fileStatus.textContent = "音源を読み込めませんでした。別の音源を選んでください";
      return;
    }

    starting = true;
    selectedSong = custom ? { title: custom.name, melody: [] } : songs[songSelect.value];
    bpm = custom ? inputBpm : selectedSong.bpm;
    bpmInput.value = String(bpm);
    songDuration = custom ? Math.min(custom.duration, 300) : 32;
    gameDuration = songDuration + noteOffset + 1.2;
    notes = makeChart(songDuration, bpm, difficulty);
    elapsed = 0;
    score = 0;
    combo = 0;
    maxCombo = 0;
    perfectCount = 0;
    goodCount = 0;
    missCount = 0;
    nextBeat = 0;
    updateHud();
    document.getElementById("playing-song").textContent = selectedSong.title;
    document.getElementById("playing-difficulty").textContent = difficultySettings[difficulty].label;
    startScreen.classList.add("hidden");
    resultScreen.classList.add("hidden");
    feedbackElement.textContent = "";

    try {
      await ensureAudioContext();
    } catch (error) {
      starting = false;
      fileStatus.textContent = error.message;
      startScreen.classList.remove("hidden");
      return;
    }

    running = true;
    starting = false;
    gameStart = performance.now() + (custom ? 0 : 120);
    audioStartTime = audioContext.currentTime + (custom ? 0 : 0.12);
    if (custom) {
      custom.audio.currentTime = 0;
      try {
        await custom.audio.play();
      } catch {
        running = false;
        starting = false;
        startScreen.classList.remove("hidden");
        fileStatus.textContent = "この音源を再生できません。別の音源を選んでください";
        return;
      }
    } else {
      scheduler = window.setInterval(scheduleOriginalMusic, 25);
    }
  }

  function hit(type) {
    if (!running) return;
    const candidate = notes
      .filter(note => !note.judged && Math.abs(note.time - elapsed) <= 0.23)
      .sort((a, b) => Math.abs(a.time - elapsed) - Math.abs(b.time - elapsed))[0];

    if (!candidate) {
      setFeedback("もうすこし！", "");
      playTone(type === "don" ? 170 : 260, 0.08, audioContext.currentTime, "triangle", 0.04);
      return;
    }
    if (candidate.type !== type) {
      setFeedback("色がちがう！", "");
      return;
    }

    candidate.judged = true;
    const timing = Math.abs(candidate.time - elapsed);
    const isPerfect = timing <= 0.085;
    const points = isPerfect ? 1000 : 500;
    score += points;
    combo++;
    maxCombo = Math.max(maxCombo, combo);
    if (isPerfect) perfectCount++;
    else goodCount++;
    setFeedback(isPerfect ? "良！" : "可！", isPerfect ? "perfect" : "good");
    playTone(type === "don" ? 115 : 520, type === "don" ? 0.12 : 0.08, audioContext.currentTime, type === "don" ? "sine" : "triangle", 0.12);
    const target = document.querySelector(".drum-target");
    target.classList.remove("pulse");
    void target.offsetWidth;
    target.classList.add("pulse");
    window.setTimeout(() => target.classList.remove("pulse"), 100);
    updateHud();
  }

  function endGame() {
    running = false;
    window.clearInterval(scheduler);
    scheduler = null;
    if (customTrack) customTrack.audio.pause();
    const total = perfectCount + goodCount + missCount;
    const accuracy = total ? Math.round((perfectCount + goodCount) / total * 100) : 0;
    document.getElementById("result-title").textContent = missCount === 0 ? "フルコンボ！" : "ゲームクリア！";
    document.getElementById("result-score").textContent = String(score).padStart(6, "0");
    document.getElementById("result-detail").textContent =
      `最大 ${maxCombo} コンボ ／ 良 ${perfectCount}・可 ${goodCount}・ミス ${missCount} ／ 正確さ ${accuracy}%`;
    resultScreen.classList.remove("hidden");
  }

  function drawBackground() {
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, "#253c70");
    sky.addColorStop(0.65, "#4779a3");
    sky.addColorStop(1, "#f19a79");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = "rgba(255, 220, 133, .78)";
    ctx.beginPath();
    ctx.arc(width * 0.78, height * 0.29, Math.min(width, height) * 0.085, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#304b76";
    ctx.beginPath();
    ctx.moveTo(0, height * 0.57);
    ctx.quadraticCurveTo(width * 0.2, height * 0.43, width * 0.41, height * 0.58);
    ctx.quadraticCurveTo(width * 0.74, height * 0.39, width, height * 0.59);
    ctx.lineTo(width, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.fill();

    const laneY = height * (width <= 600 ? 0.57 : 0.62);
    ctx.fillStyle = "rgba(18, 27, 55, .66)";
    ctx.fillRect(0, laneY - 43, width, 86);
    ctx.fillStyle = "rgba(255, 255, 255, .18)";
    ctx.fillRect(0, laneY - 43, width, 3);
    ctx.fillRect(0, laneY + 40, width, 3);
    ctx.fillStyle = "rgba(255, 255, 255, .12)";
    for (let x = 0; x < width; x += 44) {
      ctx.fillRect(x, laneY - 42, 2, 84);
    }
    ctx.fillStyle = "rgba(255, 216, 77, .35)";
    ctx.fillRect(width * 0.19 - 3, laneY - 46, 6, 92);
    return laneY;
  }

  function drawNote(x, y, type) {
    const radius = Math.max(18, Math.min(31, width * 0.026));
    const fill = type === "don" ? "#ff586f" : "#51caff";
    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, .35)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.lineWidth = Math.max(4, radius * 0.18);
    ctx.strokeStyle = "#fff4d2";
    ctx.stroke();
    ctx.fillStyle = "white";
    ctx.font = `900 ${Math.floor(radius * 0.9)}px "Noto Sans JP", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(type === "don" ? "ド" : "カ", x, y + 1);
    ctx.restore();
  }

  function draw() {
    const laneY = drawBackground();
    if (running) {
      const targetX = width * 0.19;
      const pixelsPerSecond = Math.min(width * 0.32, 360);
      for (const note of notes) {
        if (note.judged) continue;
        const remaining = note.time - elapsed;
        if (remaining > approachTime || remaining < -0.3) continue;
        const x = targetX + remaining * pixelsPerSecond;
        drawNote(x, laneY, note.type);
      }
    }
  }

  function loop(now) {
    const dt = Math.min(0.05, (now - lastFrameTime) / 1000 || 0);
    lastFrameTime = now;
    if (running) {
      elapsed = Math.max(0, (now - gameStart) / 1000);
      for (const note of notes) {
        if (!note.judged && elapsed > note.time + 0.23) {
          note.judged = true;
          combo = 0;
          missCount++;
          updateHud();
        }
      }
      if (elapsed >= gameDuration) endGame();
      updateHud();
    }
    draw();
    requestAnimationFrame(loop);
  }

  function clearCustomTrack() {
    if (!customTrack) return;
    customTrack.audio.pause();
    URL.revokeObjectURL(customTrack.url);
    customTrack = null;
  }

  fileInput.addEventListener("change", () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    clearCustomTrack();
    const url = URL.createObjectURL(file);
    const audio = new Audio(url);
    audio.preload = "metadata";
    customTrack = { audio, url, name: file.name.replace(/\.[^.]+$/, ""), duration: NaN };
    fileStatus.textContent = "音源を読み込み中…";
    audio.addEventListener("loadedmetadata", () => {
      if (!customTrack || customTrack.audio !== audio) return;
      customTrack.duration = audio.duration;
      fileStatus.textContent = `${customTrack.name} を読み込みました`;
      bpmInput.value = "120";
    }, { once: true });
    audio.addEventListener("error", () => {
      if (!customTrack || customTrack.audio !== audio) return;
      customTrack.duration = NaN;
      fileStatus.textContent = "音源を読み込めませんでした。別の音源を選んでください";
    }, { once: true });
  });

  songSelect.addEventListener("change", () => {
    clearCustomTrack();
    fileInput.value = "";
    fileStatus.textContent = "音源はこの端末内だけで再生されます";
    bpmInput.value = String(songs[songSelect.value].bpm);
  });

  document.getElementById("start-button").addEventListener("click", startGame);
  document.getElementById("restart-button").addEventListener("click", startGame);
  document.getElementById("don-button").addEventListener("pointerdown", event => {
    event.preventDefault();
    hit("don");
  });
  document.getElementById("ka-button").addEventListener("pointerdown", event => {
    event.preventDefault();
    hit("ka");
  });

  window.addEventListener("keydown", event => {
    if (event.ctrlKey || event.metaKey) {
      if (["+", "=", "-", "0"].includes(event.key)) event.preventDefault();
      return;
    }
    if (event.repeat) return;
    if (event.code === "KeyD" || event.code === "KeyJ") {
      event.preventDefault();
      hit("don");
    } else if (event.code === "KeyF" || event.code === "KeyK") {
      event.preventDefault();
      hit("ka");
    }
  });

  window.addEventListener("wheel", event => {
    if (event.ctrlKey || event.metaKey) event.preventDefault();
  }, { passive: false });
  document.addEventListener("gesturestart", event => event.preventDefault(), { passive: false });
  document.addEventListener("gesturechange", event => event.preventDefault(), { passive: false });
  document.addEventListener("touchmove", event => {
    if (event.touches.length > 1) event.preventDefault();
  }, { passive: false });
  window.addEventListener("resize", resize);
  window.addEventListener("beforeunload", clearCustomTrack);

  songSelect.value = "festival";
  bpmInput.value = String(songs.festival.bpm);
  resize();
  requestAnimationFrame(loop);
})();
