(() => {
  "use strict";

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const mapCanvas = document.getElementById("map");
  const mapCtx = mapCanvas.getContext("2d");

  const W = 16;
  const H = 16;
  const map = [
    "1111111111111111",
    "1000000000000001",
    "1011110011111101",
    "1000010000000101",
    "1010010111110101",
    "1010000100000101",
    "1011110101111101",
    "1000000100000001",
    "1011111110111101",
    "1010000000100001",
    "1010111110101101",
    "1000100000000101",
    "1110101111100101",
    "1000001000000001",
    "1000000000000001",
    "1111111111111111",
  ];

  let width = 0;
  let height = 0;
  let dpr = 1;
  let running = false;
  let paused = false;
  let lastTime = 0;
  let timeLeft = 180;
  let blueScore = 0;
  let pinkScore = 0;
  let ink = 100;
  let mouseDX = 0;
  let keys = {};
  let touchMoveX = 0;
  let touchMoveY = 0;
  let touchLookId = null;
  let touchLookX = 0;
  let touchMoveId = null;

  const player = { x: 1.7, y: 1.7, angle: 0.2, bob: 0, health: 100 };
  const enemies = [
    { x: 14.2, y: 14.2, angle: 3.6, health: 100, cooldown: 0, hitFlash: 0 },
    { x: 14.2, y: 1.8, angle: 2.8, health: 100, cooldown: 0, hitFlash: 0 },
    { x: 1.8, y: 14.2, angle: 5.7, health: 100, cooldown: 0, hitFlash: 0 },
  ];

  const floorPaint = new Map();
  const wallPaint = new Map();
  const projectiles = [];
  const particles = [];

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    mapCanvas.width = 150;
    mapCanvas.height = 150;
  }

  function isWall(x, y) {
    const mx = Math.floor(x);
    const my = Math.floor(y);
    return mx < 0 || my < 0 || mx >= W || my >= H || map[my][mx] === "1";
  }

  function castRay(rayAngle) {
    const rayDirX = Math.cos(rayAngle);
    const rayDirY = Math.sin(rayAngle);
    let mapX = Math.floor(player.x);
    let mapY = Math.floor(player.y);
    const deltaDistX = Math.abs(1 / (rayDirX || 0.000001));
    const deltaDistY = Math.abs(1 / (rayDirY || 0.000001));
    let stepX, stepY, sideDistX, sideDistY;

    if (rayDirX < 0) {
      stepX = -1;
      sideDistX = (player.x - mapX) * deltaDistX;
    } else {
      stepX = 1;
      sideDistX = (mapX + 1 - player.x) * deltaDistX;
    }
    if (rayDirY < 0) {
      stepY = -1;
      sideDistY = (player.y - mapY) * deltaDistY;
    } else {
      stepY = 1;
      sideDistY = (mapY + 1 - player.y) * deltaDistY;
    }

    let side = 0;
    for (let i = 0; i < 32; i++) {
      if (sideDistX < sideDistY) {
        sideDistX += deltaDistX;
        mapX += stepX;
        side = 0;
      } else {
        sideDistY += deltaDistY;
        mapY += stepY;
        side = 1;
      }
      if (mapY < 0 || mapY >= H || mapX < 0 || mapX >= W || map[mapY][mapX] === "1") break;
    }

    let distance;
    if (side === 0) distance = (mapX - player.x + (1 - stepX) / 2) / rayDirX;
    else distance = (mapY - player.y + (1 - stepY) / 2) / rayDirY;
    distance = Math.max(0.001, distance);

    let hitX = player.x + rayDirX * distance;
    let hitY = player.y + rayDirY * distance;
    let tex = side === 0 ? hitY - Math.floor(hitY) : hitX - Math.floor(hitX);
    return { distance, side, mapX, mapY, hitX, hitY, tex };
  }

  function wallKey(mapX, mapY) {
    return mapX + "," + mapY;
  }

  function paintKey(x, y) {
    return Math.floor(x) + "," + Math.floor(y);
  }

  function paintFloor(x, y) {
    floorPaint.set(paintKey(x, y), "blue");
  }

  function paintWall(hit) {
    wallPaint.set(wallKey(hit.mapX, hit.mapY) + ":" + Math.floor(hit.tex * 6), "blue");
  }

  function addBurst(x, y, color = "blue", count = 12) {
    for (let i = 0; i < count; i++) {
      particles.push({
        x, y,
        vx: (Math.random() - .5) * 3,
        vy: (Math.random() - .5) * 3,
        vz: Math.random() * 2,
        life: .4 + Math.random() * .5,
        color,
      });
    }
  }

  function shoot() {
    if (!running || ink < 4) return;
    ink -= 4;
    projectiles.push({
      x: player.x,
      y: player.y,
      z: .45,
      vx: Math.cos(player.angle) * 8,
      vy: Math.sin(player.angle) * 8,
      vz: .1,
      life: 1.15,
      owner: "blue",
    });
  }

  function spawnEnemy(enemy, index) {
    const spots = [[14.2,14.2],[14.2,1.8],[1.8,14.2],[12,8],[8,12]];
    const spot = spots[(index + Math.floor(Math.random()*spots.length)) % spots.length];
    enemy.x = spot[0];
    enemy.y = spot[1];
    enemy.health = 100;
  }

  function enemyShoot(enemy) {
    const dx = player.x - enemy.x;
    const dy = player.y - enemy.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 8 || enemy.cooldown > 0) return;
    enemy.cooldown = .8 + Math.random() * .7;
    const angle = Math.atan2(dy, dx) + (Math.random() - .5) * .12;
    projectiles.push({
      x: enemy.x,
      y: enemy.y,
      z: .45,
      vx: Math.cos(angle) * 5.8,
      vy: Math.sin(angle) * 5.8,
      vz: .08,
      life: 1.3,
      owner: "pink",
    });
  }

  function update(dt) {
    if (!running || paused) return;
    timeLeft -= dt;
    if (timeLeft <= 0) {
      endGame();
      return;
    }

    mouseDX *= 1;
    player.angle += mouseDX * 0.0022;
    mouseDX = 0;

    let moveX = 0;
    let moveY = 0;
    if (keys.KeyW) { moveX += Math.cos(player.angle); moveY += Math.sin(player.angle); }
    if (keys.KeyS) { moveX -= Math.cos(player.angle); moveY -= Math.sin(player.angle); }
    if (keys.KeyA) { moveX += Math.cos(player.angle - Math.PI/2); moveY += Math.sin(player.angle - Math.PI/2); }
    if (keys.KeyD) { moveX += Math.cos(player.angle + Math.PI/2); moveY += Math.sin(player.angle + Math.PI/2); }
    if (touchMoveX !== 0 || touchMoveY !== 0) {
      moveX += Math.cos(player.angle) * touchMoveY + Math.cos(player.angle + Math.PI/2) * touchMoveX;
      moveY += Math.sin(player.angle) * touchMoveY + Math.sin(player.angle + Math.PI/2) * touchMoveX;
    }
    const moveLength = Math.hypot(moveX, moveY) || 1;
    moveX = moveX / moveLength * 3.2 * dt;
    moveY = moveY / moveLength * 3.2 * dt;

    if (!isWall(player.x + moveX, player.y)) player.x += moveX;
    if (!isWall(player.x, player.y + moveY)) player.y += moveY;
    if (moveX || moveY) {
      player.bob += dt * 11;
      paintFloor(player.x, player.y);
    }

    ink = Math.min(100, ink + dt * 17);
    document.getElementById("ink-fill").style.width = ink + "%";
    document.getElementById("ink-label").textContent = Math.floor(ink);

    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vz -= 2.1 * dt;
      p.life -= dt;

      if (isWall(p.x, p.y) || p.life <= 0 || p.z < 0) {
        const color = p.owner;
        if (!isWall(p.x - p.vx * dt, p.y - p.vy * dt)) {
          paintFloor(p.x, p.y);
          for (let sx = -1; sx <= 1; sx++) {
            for (let sy = -1; sy <= 1; sy++) paintFloor(p.x + sx*.28, p.y + sy*.28);
          }
        } else {
          const ray = castRayFrom(p.x, p.y, Math.atan2(p.vy, p.vx));
          paintWall(ray);
        }
        addBurst(p.x, p.y, color, 8);
        projectiles.splice(i, 1);
        continue;
      }

      if (p.owner === "blue") {
        for (const enemy of enemies) {
          if (enemy.health > 0 && Math.hypot(p.x-enemy.x,p.y-enemy.y)<.38) {
            enemy.health -= 34;
            enemy.hitFlash = .12;
            addBurst(enemy.x, enemy.y, "pink", 15);
            projectiles.splice(i, 1);
            if (enemy.health <= 0) {
              showFeed("ぬりぬり！");
              pinkScore = Math.min(100, pinkScore + 8);
              setTimeout(() => spawnEnemy(enemy, enemies.indexOf(enemy)), 900);
            }
            break;
          }
        }
      } else if (Math.hypot(p.x-player.x,p.y-player.y)<.32) {
        player.health -= 12;
        addBurst(player.x, player.y, "pink", 12);
        projectiles.splice(i, 1);
        if (player.health <= 0) {
          showFeed("やられた！");
          player.health = 100;
          player.x = 1.7;
          player.y = 1.7;
        }
      }
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vz -= 2.5 * dt;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.health <= 0) continue;
      e.cooldown -= dt;
      e.hitFlash = Math.max(0, e.hitFlash-dt);
      const dx = player.x-e.x;
      const dy = player.y-e.y;
      const dist = Math.hypot(dx,dy);
      e.angle = Math.atan2(dy, dx);
      enemyShoot(e);

      if (dist > 3.2) {
        let mx = Math.cos(e.angle) * .65 * dt;
        let my = Math.sin(e.angle) * .65 * dt;
        if (!isWall(e.x+mx,e.y)) e.x += mx;
        if (!isWall(e.x,e.y+my)) e.y += my;
      } else if (dist < 2) {
        e.x -= Math.cos(e.angle) * .45 * dt;
        e.y -= Math.sin(e.angle) * .45 * dt;
      }
      e.x = Math.max(.2, Math.min(15.8,e.x));
      e.y = Math.max(.2, Math.min(15.8,e.y));
      floorPaint.set(paintKey(e.x,e.y),"pink");
    }

    blueScore = calculatePaint();
    pinkScore = calculateEnemyPaint();
    document.getElementById("blue-score").textContent = blueScore + "%";
    document.getElementById("pink-score").textContent = pinkScore + "%";
  }

  function castRayFrom(x, y, angle) {
    const playerPos = { x: player.x, y: player.y };
    player.x = x;
    player.y = y;
    const hit = castRay(angle);
    player.x = playerPos.x;
    player.y = playerPos.y;
    return hit;
  }

  function calculatePaint() {
    const count = [...floorPaint.values()].filter(v => v === "blue").length;
    return Math.min(99, Math.floor(count / 4) + 8);
  }

  function calculateEnemyPaint() {
    return Math.min(99, 8 + Math.floor(floorPaint.size / 7));
  }

  function draw() {
    const horizon = height * .48 + Math.sin(player.bob) * 2;
    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, "#6bc4e8");
    sky.addColorStop(.7, "#d0dff0");
    sky.addColorStop(1, "#fff2ba");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, horizon);

    const floor = ctx.createLinearGradient(0, horizon, 0, height);
    floor.addColorStop(0, "#dde6dc");
    floor.addColorStop(1, "#89989b");
    ctx.fillStyle = floor;
    ctx.fillRect(0, horizon, width, height-horizon);

    const FOV = Math.PI / 3;
    const rayCount = Math.ceil(width / 2);
    const zBuffer = new Float32Array(rayCount);

    for (let i = 0; i < rayCount; i++) {
      const cameraX = i / (rayCount - 1) * 2 - 1;
      const rayAngle = player.angle + Math.atan(cameraX * Math.tan(FOV/2));
      const hit = castRay(rayAngle);
      const corrected = hit.distance * Math.cos(rayAngle - player.angle);
      zBuffer[i] = corrected;
      const wallHeight = Math.min(height * 2, height / corrected * .86);
      const wallTop = horizon - wallHeight / 2;
      const wallPainted = wallPaint.has(wallKey(hit.mapX, hit.mapY) + ":" + Math.floor(hit.tex*6));
      const shade = hit.side ? .72 : 1;
      const fog = Math.max(0, 1 - corrected / 18);
      let r = 82, g = 105, b = 124;
      if (wallPainted) { r=20; g=210; b=255; }
      ctx.fillStyle = `rgb(${r*shade*fog+210*(1-fog)},${g*shade*fog+226*(1-fog)},${b*shade*fog+238*(1-fog)})`;
      ctx.fillRect(i * (width/rayCount), wallTop, width/rayCount+1, wallHeight);

      if (Math.floor(hit.tex*16)%4===0) {
        ctx.fillStyle = `rgba(18,35,52,${.12*fog})`;
        ctx.fillRect(i*(width/rayCount), wallTop, width/rayCount+1, wallHeight);
      }
    }

    drawFloor(horizon);
    drawEnemies(zBuffer, rayCount, FOV, horizon);
    drawProjectiles(horizon);

    const vignette = ctx.createRadialGradient(width/2,height/2,height*.1,width/2,height/2,height*.75);
    vignette.addColorStop(.55,"rgba(0,0,0,0)");
    vignette.addColorStop(1,"rgba(12,18,31,.28)");
    ctx.fillStyle=vignette;
    ctx.fillRect(0,0,width,height);

    drawMap();
  }

  function drawFloor(horizon) {
    const step = 8;
    ctx.save();
    ctx.globalAlpha = .78;
    for (let sy = horizon; sy < height; sy += step) {
      const ratio = (sy-horizon)/(height-horizon);
      if (ratio <= 0) continue;
      const worldDist = 1 / Math.pow(ratio, 1.35) * .95;
      const worldZ = player.x;
      void worldZ;
      const leftAngle = player.angle - Math.PI/6;
      const rightAngle = player.angle + Math.PI/6;
      for (let sx = 0; sx < width; sx += step) {
        const normalized = sx/width-.5;
        const angle = player.angle + normalized*Math.PI/3;
        const wx = player.x + Math.cos(angle)*worldDist;
        const wy = player.y + Math.sin(angle)*worldDist;
        const val = floorPaint.get(paintKey(wx,wy));
        if (val) {
          ctx.fillStyle = val==="blue" ? "#19bee8" : "#ef4f9e";
          ctx.fillRect(sx,sy,step+1,step+1);
        }
      }
    }
    ctx.restore();

    ctx.strokeStyle="rgba(255,255,255,.12)";
    ctx.lineWidth=1;
    for(let i=0;i<width;i+=64){ctx.beginPath();ctx.moveTo(width/2+(i-width/2)*.18,horizon);ctx.lineTo(i,height);ctx.stroke();}
  }

  function angleDifference(a,b) {
    let d=(a-b+Math.PI)%(Math.PI*2)-Math.PI;
    if(d<-Math.PI)d+=Math.PI*2;
    return d;
  }

  function drawEnemies(zBuffer, rayCount, FOV, horizon) {
    const sorted = enemies.filter(e => e.health>0).map(e => ({
      enemy:e,
      dist:Math.hypot(e.x-player.x,e.y-player.y),
    })).sort((a,b)=>b.dist-a.dist);

    for (const item of sorted) {
      const e=item.enemy;
      const dx=e.x-player.x, dy=e.y-player.y;
      let angle=Math.atan2(dy,dx)-player.angle;
      angle=(angle+Math.PI)%(Math.PI*2)-Math.PI;
      if(Math.abs(angle)>FOV*.72) continue;
      const dist=item.dist;
      const size=Math.min(height*1.2,height/dist*.52);
      const screenX=(.5+angle/FOV)*width;
      const rayIndex=Math.floor((screenX/width)*rayCount);
      if(rayIndex>=0&&rayIndex<rayCount&&dist>zBuffer[Math.min(rayCount-1,rayIndex)]+.15) continue;
      const base=horizon+size*.16;

      ctx.save();
      ctx.translate(screenX,base);
      ctx.fillStyle="rgba(0,0,0,.18)";
      ctx.beginPath();
      ctx.ellipse(0,size*.42,size*.42,size*.12,0,0,Math.PI*2);
      ctx.fill();

      ctx.fillStyle=e.hitFlash>0?"#ffffff":"#ec4c9a";
      ctx.beginPath();
      ctx.moveTo(-size*.34,-size*.15);
      ctx.quadraticCurveTo(-size*.34,-size*.82,0,-size*.88);
      ctx.quadraticCurveTo(size*.34,-size*.82,size*.34,-size*.15);
      ctx.lineTo(size*.28,size*.28);
      ctx.quadraticCurveTo(0,size*.42,-size*.28,size*.28);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle="#ffd2ea";
      ctx.beginPath();
      ctx.arc(-size*.12,-size*.55,size*.09,0,Math.PI*2);
      ctx.arc(size*.12,-size*.55,size*.09,0,Math.PI*2);
      ctx.fill();

      ctx.fillStyle="#6a1744";
      ctx.beginPath();
      ctx.arc(-size*.12,-size*.55,size*.045,0,Math.PI*2);
      ctx.arc(size*.12,-size*.55,size*.045,0,Math.PI*2);
      ctx.fill();

      ctx.fillStyle="#20293a";
      ctx.fillRect(-size*.34,-size*.98,size*.68*e.health/100,size*.07);
      ctx.restore();
    }
  }

  function drawProjectiles(horizon) {
    for (const p of projectiles) {
      const dx=p.x-player.x, dy=p.y-player.y;
      let angle=Math.atan2(dy,dx)-player.angle;
      angle=(angle+Math.PI)%(Math.PI*2)-Math.PI;
      if(Math.abs(angle)>Math.PI/3) continue;
      const dist=Math.hypot(dx,dy);
      const screenX=(.5+angle/(Math.PI/3))*width;
      const screenY=horizon-p.z*(height/dist)*.35+height/(dist)*.18;
      const radius=Math.max(2,Math.min(18,height/dist*.12));
      ctx.fillStyle=p.owner==="blue"?"#48e0ff":"#ff65b5";
      ctx.beginPath();
      ctx.arc(screenX,screenY,radius,0,Math.PI*2);
      ctx.fill();
      ctx.fillStyle="rgba(255,255,255,.8)";
      ctx.beginPath();
      ctx.arc(screenX-radius*.25,screenY-radius*.25,radius*.28,0,Math.PI*2);
      ctx.fill();
    }
  }

  function drawMap() {
    const s=150/W;
    mapCtx.clearRect(0,0,150,150);
    mapCtx.fillStyle="#20293a";
    mapCtx.fillRect(0,0,150,150);
    for(let y=0;y<H;y++) for(let x=0;x<W;x++) {
      if(map[y][x]==="1") {
        mapCtx.fillStyle="#647287";
      } else {
        mapCtx.fillStyle=floorPaint.get(x+","+y)==="blue"?"#19bee8":"#dce4e3";
      }
      mapCtx.fillRect(x*s,y*s,s,s);
    }
    for(const e of enemies) if(e.health>0){
      mapCtx.fillStyle="#ff3ca6";
      mapCtx.beginPath();
      mapCtx.arc(e.x*s,e.y*s,4,0,Math.PI*2);
      mapCtx.fill();
    }
    mapCtx.save();
    mapCtx.translate(player.x*s,player.y*s);
    mapCtx.rotate(player.angle);
    mapCtx.fillStyle="#ffffff";
    mapCtx.beginPath();
    mapCtx.moveTo(7,0); mapCtx.lineTo(-5,-4); mapCtx.lineTo(-3,0); mapCtx.lineTo(-5,4); mapCtx.closePath();
    mapCtx.fill();
    mapCtx.restore();
  }

  function showFeed(text) {
    const feed=document.getElementById("score-feed");
    const el=document.createElement("div");
    el.className="splat-text";
    el.textContent=text;
    feed.appendChild(el);
    setTimeout(()=>el.remove(),900);
  }

  function endGame() {
    running=false;
    document.exitPointerLock?.();
    const won=blueScore>=pinkScore;
    document.getElementById("result-title").textContent=won?"勝利！":"敗北...";
    document.getElementById("result-title").style.textShadow=won?"8px 8px 0 #13d7ff":"8px 8px 0 #ff3ca6";
    document.getElementById("result-detail").textContent=`チーム青 ${blueScore}% ／ チーム桃 ${pinkScore}%`;
    document.getElementById("result-screen").classList.remove("hidden");
  }

  function loop(now) {
    const dt=Math.min(.033,(now-lastTime)/1000||0);
    lastTime=now;
    update(dt);
    draw();
    if(running) {
      const seconds=Math.max(0,Math.ceil(timeLeft));
      document.getElementById("timer").textContent=
        Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0");
    }
    requestAnimationFrame(loop);
  }

  function startGame() {
    running=true;
    paused=false;
    timeLeft=180;
    ink=100;
    player.health=100;
    player.x=1.7; player.y=1.7; player.angle=.2;
    floorPaint.clear(); wallPaint.clear(); projectiles.length=0;
    enemies.forEach((e,i)=>spawnEnemy(e,i));
    document.getElementById("start-screen").classList.add("hidden");
    document.getElementById("result-screen").classList.add("hidden");
    canvas.requestPointerLock?.();
  }

  window.addEventListener("resize",resize);
  window.addEventListener("keydown",e=>{ keys[e.code]=true; if(e.code==="Escape") paused=!paused; });
  window.addEventListener("keyup",e=>{ keys[e.code]=false; });
  window.addEventListener("mousemove",e=>{ if(document.pointerLockElement===canvas) mouseDX+=e.movementX; });
  window.addEventListener("mousedown",e=>{ if(e.button===0 && document.pointerLockElement===canvas) shoot(); });

  const moveStick = document.getElementById("move-stick");
  const moveKnob = document.getElementById("move-knob");
  const lookZone = document.getElementById("look-zone");
  const fireButton = document.getElementById("fire-button");

  function updateMoveStick(event) {
    const rect = moveStick.getBoundingClientRect();
    const radius = rect.width * .34;
    let dx = event.clientX - (rect.left + rect.width / 2);
    let dy = event.clientY - (rect.top + rect.height / 2);
    const dist = Math.hypot(dx, dy);
    if (dist > radius) {
      dx = dx / dist * radius;
      dy = dy / dist * radius;
    }
    moveKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    touchMoveX = dx / radius;
    touchMoveY = -dy / radius;
  }

  moveStick.addEventListener("pointerdown", event => {
    touchMoveId = event.pointerId;
    moveStick.setPointerCapture(event.pointerId);
    updateMoveStick(event);
  });
  moveStick.addEventListener("pointermove", event => {
    if (event.pointerId === touchMoveId) updateMoveStick(event);
  });
  function resetMoveStick(event) {
    if (event.pointerId !== touchMoveId) return;
    touchMoveId = null;
    touchMoveX = 0;
    touchMoveY = 0;
    moveKnob.style.transform = "translate(-50%, -50%)";
  }
  moveStick.addEventListener("pointerup", resetMoveStick);
  moveStick.addEventListener("pointercancel", resetMoveStick);

  lookZone.addEventListener("pointerdown", event => {
    touchLookId = event.pointerId;
    touchLookX = event.clientX;
    lookZone.setPointerCapture(event.pointerId);
  });
  lookZone.addEventListener("pointermove", event => {
    if (event.pointerId !== touchLookId) return;
    const dx = event.clientX - touchLookX;
    touchLookX = event.clientX;
    player.angle += dx * .008;
  });
  function resetLook(event) {
    if (event.pointerId === touchLookId) touchLookId = null;
  }
  lookZone.addEventListener("pointerup", resetLook);
  lookZone.addEventListener("pointercancel", resetLook);

  fireButton.addEventListener("pointerdown", event => {
    event.preventDefault();
    fireButton.setPointerCapture(event.pointerId);
    shoot();
  });

  canvas.addEventListener("click",()=>{ if(running && document.pointerLockElement!==canvas) canvas.requestPointerLock?.(); });
  document.getElementById("start-button").addEventListener("click",startGame);
  document.getElementById("restart-button").addEventListener("click",startGame);

  resize();
  paintFloor(1.7,1.7);
  paintFloor(14.2,14.2);
  requestAnimationFrame(loop);
})();
